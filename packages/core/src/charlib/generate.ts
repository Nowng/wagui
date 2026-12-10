/**
 * generate.ts — bounded, seeded corpus generation from a spec store
 * (Phase 4b, design §5). Deterministic by construction: mulberry32 PRNG
 * seeded per run, vocabulary deduped+sorted, stdin drawn from a constant
 * pool. Same (store, seed, max) always yields the same case list; record
 * ids carry no timestamp so a rerun reproduces byte-identical corpus
 * content.
 */
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { makeRecordId, type CharRecord } from "./index.js";

export type GenOptions = { seed: number; max: number };

/**
 * Constant stdin sample pool (≥8 lines incl. the empty line and lines with
 * regex metacharacters). Never read from the environment — determinism.
 */
export const STDIN_SAMPLE_POOL: readonly string[] = [
  "",
  "hello",
  "a.b.c",
  "[bracket] line",
  "x*y+z?",
  "$var ^anchor$ (parens) {brace}",
  "pipe|and\\backslash",
  "quote'single\"double",
  "tab\tseparated",
  "unicode: 中文行",
];

/**
 * s<sep>pattern<sep>replacement<sep>flags with consistent sep ∈ / # @ %,
 * escaped delimiters tolerated (\.), single line only (lines are processed
 * individually so the match can never span a newline). The lookbehind
 * blocks lookalikes glued to word characters (e.g. "sys/" in "#include
 * <sys/types.h>").
 */
const SED_SCRIPT_RE =
  /(?<![A-Za-z0-9_-])s([\/#@%])((?:\\.|(?!\1)[^\\\n])*)\1((?:\\.|(?!\1)[^\\\n])*)\1([a-z0-9]*)/g;

function listMarkdown(dir: string): string[] {
  const out: string[] = [];
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  );
  for (const ent of entries) {
    const p = join(dir, ent.name);
    if (ent.isDirectory()) out.push(...listMarkdown(p));
    else if (ent.isFile() && ent.name.endsWith(".md")) out.push(p);
  }
  return out;
}

/**
 * Extract sed regexes + flag characters from all markdown specs under
 * specsDir (recursive). Deduped and lexicographically sorted so the output
 * is stable regardless of filesystem iteration order.
 */
export function extractVocabulary(specsDir: string): { regexes: string[]; flags: string[] } {
  const regexes = new Set<string>();
  const flags = new Set<string>();
  for (const file of listMarkdown(specsDir)) {
    const text = readFileSync(file, "utf8");
    for (const line of text.split("\n")) {
      for (const m of line.matchAll(SED_SCRIPT_RE)) {
        regexes.add(m[2]);
        for (const ch of m[4]) flags.add(ch);
      }
    }
  }
  return { regexes: [...regexes].sort(), flags: [...flags].sort() };
}

/** mulberry32 — small, fast, deterministic PRNG. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** First candidate delimiter not occurring in the regex; "/" escaped if none. */
function pickDelim(regex: string): string {
  for (const d of ["#", "@", "%", "/"]) if (!regex.includes(d)) return d;
  return "/";
}

/**
 * Bounded seeded case generation: shuffle-sample the (regex × flag-choice)
 * pool, cycle when max exceeds pool size, pair with a seeded stdin pick
 * from the constant pool. Script shape: s<delim><regex><delim>Y<delim><flag>
 * (constant replacement "Y" — the oracle records behavior, not intent).
 */
export function generateCases(
  vocab: { regexes: string[]; flags: string[] },
  opts: GenOptions,
): { argv: string[]; stdin: string }[] {
  if (opts.max <= 0 || vocab.regexes.length === 0) return [];
  const rand = mulberry32(opts.seed);
  const flagChoices = vocab.flags.length > 0 ? ["", ...vocab.flags] : [""];
  const pool: { regex: string; flag: string }[] = [];
  for (const r of vocab.regexes) for (const f of flagChoices) pool.push({ regex: r, flag: f });
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = shuffled[i];
    shuffled[i] = shuffled[j];
    shuffled[j] = tmp;
  }
  const cases: { argv: string[]; stdin: string }[] = [];
  for (let i = 0; i < opts.max; i++) {
    const e = shuffled[i % shuffled.length];
    const delim = pickDelim(e.regex);
    const pattern = delim === "/" ? e.regex.replaceAll("/", "\\/") : e.regex;
    const stdin = STDIN_SAMPLE_POOL[Math.floor(rand() * STDIN_SAMPLE_POOL.length)];
    cases.push({ argv: [`s${delim}${pattern}${delim}Y${delim}${e.flag}`], stdin });
  }
  return cases;
}

/**
 * Build the corpus: extract vocabulary from specsDir, generate cases, run
 * each against the reference binary sequentially (deterministic order), and
 * assemble CharRecords. Throws if the binary cannot be spawned.
 */
export async function buildCorpus(
  specsDir: string,
  opts: GenOptions,
  binary: string,
): Promise<CharRecord[]> {
  const cases = generateCases(extractVocabulary(specsDir), opts);
  const records: CharRecord[] = [];
  for (const c of cases) {
    // CharRecord contract (index.ts): byte-ish fields are base64, and record
    // ids are computed over the base64 stdin (same convention as the record
    // shim). Spawn with the raw bytes; store/replay through base64.
    const stdinB64 = Buffer.from(c.stdin, "utf8").toString("base64");
    const r = spawnSync(binary, c.argv, { input: c.stdin, timeout: 30_000 });
    if (r.error) throw new Error(`generate: failed to spawn ${binary}: ${r.error.message}`);
    records.push({
      id: makeRecordId(c.argv, stdinB64, []),
      argv: c.argv,
      stdin: stdinB64,
      exitCode: r.status ?? 1,
      stdout: (r.stdout ?? Buffer.alloc(0)).toString("base64"),
      stderr: (r.stderr ?? Buffer.alloc(0)).toString("base64"),
      files: [],
      source: "generated",
      recordedAt: new Date().toISOString(),
    });
  }
  return records;
}