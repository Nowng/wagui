#!/usr/bin/env tsx
/**
 * characterize.ts — record / replay / report for the sed oracle corpus (Phase 4b,
 * design §4/§5). Drives implementations/sed/tools/record-shim.mjs through
 * run-testsuite.sh (record), replays a corpus against any candidate binary
 * (replay), and renders a markdown summary (report).
 *
 * Usage:
 *   npx tsx scripts/characterize.ts record --binary B --corpus OUT
 *       [--source-tree DIR] [--timeout SEC] [--filter GLOB]
 *   npx tsx scripts/characterize.ts replay --corpus IN --binary B [--out REPORT.json]
 *   npx tsx scripts/characterize.ts report --replay REPORT.json [--out MD]
 *   npx tsx scripts/characterize.ts generate --corpus OUT --binary B
 *       [--store DIR] [--max N] [--seed N]
 *
 * Exit codes: 0 success; 2 usage/data error; replay: 1 when mismatches exist
 * (the report is still written).
 */
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdtempSync,
  openSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildCorpus,
  diffOutcome,
  extractVocabulary,
  generateCases,
  readCorpus,
  writeCorpus,
  type CharRecord,
  type ReplayOutcome,
} from "../packages/core/src/index.js";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const HARNESS = join(REPO, "implementations/sed/tools/run-testsuite.sh");
const SHIM = join(REPO, "implementations/sed/tools/record-shim.mjs");

const USAGE = `usage:
  characterize.ts record --binary B --corpus OUT [--source-tree DIR] [--timeout SEC] [--filter GLOB]
  characterize.ts replay --corpus IN --binary B [--out REPORT.json]
  characterize.ts report --replay REPORT.json [--out MD]
  characterize.ts generate --corpus OUT --binary B [--store DIR] [--max N] [--seed N]`;

const [subcommand, ...rest] = process.argv.slice(2);

function arg(name: string): string | undefined {
  const i = rest.indexOf(name);
  return i >= 0 ? rest[i + 1] : undefined;
}

function usage(msg: string): never {
  console.error(`characterize: ${msg}`);
  console.error(USAGE);
  process.exit(2);
}

// ---------------------------------------------------------------- record ----

function cmdRecord(): void {
  const binary = arg("--binary");
  const corpus = arg("--corpus");
  if (!binary || !corpus) usage("record needs --binary B and --corpus OUT");
  const binAbs = resolve(binary);
  const corpusAbs = resolve(corpus);
  if (!existsSync(binAbs)) usage(`--binary not found: ${binAbs}`);
  for (const [p, what] of [
    [SHIM, "record-shim.mjs"],
    [HARNESS, "run-testsuite.sh"],
  ] as const) {
    if (!existsSync(p)) usage(`${what} not found: ${p}`);
  }

  // PATH shim wrapper: harness symlinks `sed` -> this file; every testsuite
  // invocation of sed then flows through record-shim into the corpus.
  const shimDir = mkdtempSync(join(tmpdir(), "wagui-record-"));
  const wrapper = join(shimDir, "sed");
  writeFileSync(
    wrapper,
    `#!/bin/sh\nexec node ${JSON.stringify(SHIM)} --real ${JSON.stringify(binAbs)} --log ${JSON.stringify(corpusAbs)} -- "$@"\n`,
    { mode: 0o755 },
  );
  chmodSync(wrapper, 0o755);

  // The shim appends — start from a clean corpus.
  writeFileSync(corpusAbs, "");

  const harnessArgs = ["--binary", wrapper];
  const sourceTree = arg("--source-tree");
  const timeout = arg("--timeout");
  const filter = arg("--filter");
  if (sourceTree) harnessArgs.push("--source", resolve(sourceTree));
  if (timeout) harnessArgs.push("--timeout", timeout);
  if (filter) harnessArgs.push("--filter", filter);
  const harnessJson = join(shimDir, "harness.json");
  harnessArgs.push("--json", harnessJson);

  const r = spawnSync("bash", [HARNESS, ...harnessArgs], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  if (r.status !== 0) {
    console.error(`record: harness failed (exit ${r.status})`);
    process.exit(1);
  }

  const records = readCorpus(corpusAbs); // throws with line numbers on bad records
  let summary = "";
  try {
    const h = JSON.parse(readFileSync(harnessJson, "utf8"));
    summary = ` (harness: ${h.pass} pass, ${h.fail} fail, ${h.error} error, ${h.skipped} skip)`;
  } catch {
    // harness summary is best-effort
  }
  console.log(`record: ${records.length} invocations captured to ${corpusAbs}${summary}`);
}

// ---------------------------------------------------------------- replay ----

type ReplayReport = {
  binary: string;
  corpus: string;
  startedAt: string;
  total: number;
  matched: number;
  mismatch: number;
  mismatches: { id: string; kind: ReplayOutcome["kind"]; detail?: ReplayOutcome["detail"] }[];
  perKindCounts: Record<string, number>;
};

function replayOne(rec: CharRecord, binary: string): ReplayOutcome {
  const dir = mkdtempSync(join(tmpdir(), "wagui-replay-"));

  // Materialize snapshot files under safe flat names; argv references to the
  // original paths are rewritten to the flat names (Review Focus #4: replay
  // never touches paths outside its own fresh tmp dir).
  const nameByOrig = new Map<string, string>();
  rec.files.forEach((f, i) => {
    const base = (f.origPath.split("/").pop() ?? "f").replace(/[^A-Za-z0-9._-]/g, "_");
    const name = `f${i}-${base}`;
    nameByOrig.set(f.origPath, name);
    writeFileSync(join(dir, name), Buffer.from(f.content, "base64"));
  });
  const argv = rec.argv.map((a) => nameByOrig.get(a) ?? a);

  // stdin via a real file fd: no pipe, so a candidate that exits without
  // draining stdin cannot EPIPE or deadlock the replay.
  const stdinPath = join(dir, "__stdin__");
  writeFileSync(stdinPath, Buffer.from(rec.stdin, "base64"));
  const fd = openSync(stdinPath, "r");
  let r: ReturnType<typeof spawnSync>;
  try {
    r = spawnSync(binary, argv, { cwd: dir, stdio: [fd, "pipe", "pipe"], timeout: 30_000 });
  } finally {
    closeSync(fd);
  }

  const spawnError = r.error
    ? r.error.message
    : r.signal
      ? `killed by signal ${r.signal}`
      : undefined;
  if (spawnError !== undefined) {
    return diffOutcome(rec, { exitCode: -1, stdout: "", stderr: "", spawnError });
  }

  const rawOut = r.stdout ?? Buffer.alloc(0);
  const rawErr = r.stderr ?? Buffer.alloc(0);
  const exitCode = r.status ?? 1;

  // Byte-exact fast path: identical raw bytes are a match even when the output
  // is not valid UTF-8 (a utf8 round-trip would otherwise invent a diff).
  if (
    exitCode === rec.exitCode &&
    rawOut.toString("base64") === rec.stdout &&
    rawErr.toString("base64") === rec.stderr
  ) {
    return { id: rec.id, kind: "match" };
  }
  return diffOutcome(rec, {
    exitCode,
    stdout: rawOut.toString("utf8"),
    stderr: rawErr.toString("utf8"),
  });
}

function cmdReplay(): void {
  const corpusPath = arg("--corpus");
  const binary = arg("--binary");
  if (!corpusPath || !binary) usage("replay needs --corpus IN and --binary B");
  const binAbs = resolve(binary);
  if (!existsSync(binAbs)) usage(`--binary not found: ${binAbs}`);
  const outPath = arg("--out");

  let records: CharRecord[];
  try {
    records = readCorpus(resolve(corpusPath));
  } catch (e) {
    console.error(`characterize: ${(e as Error).message}`);
    process.exit(2);
  }

  const perKindCounts: Record<string, number> = { match: 0, stdout: 0, stderr: 0, exit: 0, spawn: 0 };
  const mismatches: ReplayReport["mismatches"] = [];
  for (const rec of records) {
    const outcome = replayOne(rec, binAbs);
    perKindCounts[outcome.kind] = (perKindCounts[outcome.kind] ?? 0) + 1;
    if (outcome.kind !== "match") {
      mismatches.push({ id: outcome.id, kind: outcome.kind, detail: outcome.detail });
    }
  }

  const report: ReplayReport = {
    binary: binAbs,
    corpus: corpusPath,
    startedAt: new Date().toISOString(),
    total: records.length,
    matched: perKindCounts.match,
    mismatch: records.length - perKindCounts.match,
    mismatches,
    perKindCounts,
  };
  const json = JSON.stringify(report, null, 2);
  if (outPath) {
    writeFileSync(resolve(outPath), json + "\n");
    console.log(`replay: wrote ${resolve(outPath)}`);
  } else {
    console.log(json);
  }
  console.log(`replay: ${report.matched}/${report.total} matched`);
  process.exit(report.mismatch > 0 ? 1 : 0);
}

// ---------------------------------------------------------------- report ----

function decodeDetail(v: string | undefined, kind: string): string {
  if (v === undefined) return "";
  if (kind === "exit" || kind === "spawn") return v;
  const text = Buffer.from(v, "base64").toString("utf8");
  return text.length > 200 ? text.slice(0, 200) + "…" : text;
}

function cmdReport(): void {
  const replayPath = arg("--replay");
  if (!replayPath) usage("report needs --replay REPORT.json");
  let report: ReplayReport;
  try {
    report = JSON.parse(readFileSync(resolve(replayPath), "utf8")) as ReplayReport;
  } catch (e) {
    console.error(`characterize: bad replay JSON: ${(e as Error).message}`);
    process.exit(2);
  }

  const lines: string[] = [];
  lines.push("# Replay report");
  lines.push("");
  lines.push(`- binary: ${report.binary}`);
  lines.push(`- corpus: ${report.corpus}`);
  lines.push(`- startedAt: ${report.startedAt}`);
  lines.push("");
  lines.push("## Totals");
  lines.push("");
  lines.push("| metric | value |");
  lines.push("| --- | --- |");
  lines.push(`| total | ${report.total} |`);
  lines.push(`| matched | ${report.matched} |`);
  lines.push(`| mismatch | ${report.mismatch} |`);
  lines.push("");
  lines.push("## Per-kind");
  lines.push("");
  lines.push("| kind | count |");
  lines.push("| --- | --- |");
  for (const [kind, count] of Object.entries(report.perKindCounts)) {
    lines.push(`| ${kind} | ${count} |`);
  }
  lines.push("");
  lines.push("## Mismatches (first 20)");
  lines.push("");
  const shown = report.mismatches.slice(0, 20);
  if (shown.length === 0) {
    lines.push("(none)");
  }
  for (const m of shown) {
    lines.push(`### ${m.id} — ${m.kind}`);
    lines.push("");
    lines.push(`- expected: \`${decodeDetail(m.detail?.expected, m.kind)}\``);
    lines.push(`- actual: \`${decodeDetail(m.detail?.actual, m.kind)}\``);
    lines.push("");
  }
  if (report.mismatches.length > shown.length) {
    lines.push(`_(${report.mismatches.length - shown.length} more mismatches omitted)_`);
    lines.push("");
  }

  const md = lines.join("\n");
  const outPath = arg("--out");
  if (outPath) {
    writeFileSync(resolve(outPath), md);
    console.log(`report: wrote ${resolve(outPath)}`);
  } else {
    console.log(md);
  }
}

// ------------------------------------------------------------- generate ----

function cmdGenerate(): void {
  const store = arg("--store") ?? join(REPO, "spike/runs/phase1/sed/specs");
  const corpus = arg("--corpus");
  const binary = arg("--binary");
  const maxRaw = arg("--max") ?? "5000";
  const seedRaw = arg("--seed") ?? "42";
  const max = Number(maxRaw);
  const seed = Number(seedRaw);
  if (!Number.isInteger(max) || max < 0) usage(`--max must be a non-negative integer, got "${maxRaw}"`);
  if (!Number.isInteger(seed)) usage(`--seed must be an integer, got "${seedRaw}"`);
  if (binary === undefined && corpus !== undefined) {
    console.warn("generate: --corpus ignored without --binary (dry run only)");
  }
  if (binary !== undefined) {
    if (corpus === undefined) usage("generate with --binary needs --corpus OUT");
    const binAbs = resolve(binary);
    if (!existsSync(binAbs)) usage(`--binary not found: ${binAbs}`);
    buildCorpus(store, { seed, max }, binAbs)
      .then((records) => {
        const outAbs = resolve(corpus);
        writeCorpus(records, outAbs);
        const back = readCorpus(outAbs);
        console.log(
          `generate: ${back.length} records (source=generated) written to ${outAbs}` +
            ` [store=${store} seed=${seed} max=${max}]`,
        );
      })
      .catch((e: unknown) => {
        console.error(`generate: ${(e as Error).message}`);
        process.exit(1);
      });
    return;
  }
  const vocab = extractVocabulary(store);
  const cases = generateCases(vocab, { seed, max });
  console.log(
    `generate: ${vocab.regexes.length} regexes, ${vocab.flags.length} flag chars → ` +
      `${cases.length} cases would be generated from ${store} (no --binary; nothing written)`,
  );
}

// --------------------------------------------------------------- dispatch ---

switch (subcommand) {
  case "record":
    cmdRecord();
    break;
  case "replay":
    cmdReplay();
    break;
  case "report":
    cmdReport();
    break;
  case "generate":
    cmdGenerate();
    break;
  default:
    usage(`unknown subcommand "${subcommand ?? ""}" (expected record | replay | report | generate)`);
}