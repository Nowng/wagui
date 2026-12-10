import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

/** One input/output file of a recorded program invocation. `content` is base64 (NUL-safe). */
export type CharFile = { origPath: string; content: string };

/** One recorded characterizing observation. All byte-ish fields are base64. */
export type CharRecord = {
  id: string;
  argv: string[];
  stdin: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  files: CharFile[];
  source: "testsuite" | "generated";
  recordedAt: string;
};

/** Observed result of running a candidate implementation on one record. */
export type Actual = {
  exitCode: number;
  stdout: string;
  stderr: string;
  spawnError?: string;
};

/** Result of diffing one record against one actual run. */
export type ReplayOutcome = {
  id: string;
  kind: "match" | "stdout" | "stderr" | "exit" | "spawn";
  detail?: { expected?: string; actual?: string };
};

/** Deterministic record id: sha256 hex over {argv, stdin, files sorted by origPath}. */
export function makeRecordId(argv: string[], stdin: string, files: CharFile[]): string {
  const sorted = [...files].sort((a, b) =>
    a.origPath < b.origPath ? -1 : a.origPath > b.origPath ? 1 : 0,
  );
  const payload = JSON.stringify({ argv, stdin, files: sorted });
  return createHash("sha256").update(payload).digest("hex");
}

/** Read a JSONL corpus, skipping blank lines. Throws naming the 1-based line number on bad lines. */
export function readCorpus(path: string): CharRecord[] {
  const text = readFileSync(path, "utf8");
  const lines = text.split("\n");
  const records: CharRecord[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line === "") continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      throw new Error(`corpus line ${i + 1}: invalid JSON`);
    }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(`corpus line ${i + 1}: not an object`);
    }
    records.push(parsed as CharRecord);
  }
  return records;
}

/** Write records as JSONL, one record per line, fixed key order, trailing newline. */
export function writeCorpus(records: CharRecord[], path: string): void {
  const lines = records.map((r) =>
    JSON.stringify({
      id: r.id,
      argv: r.argv,
      stdin: r.stdin,
      exitCode: r.exitCode,
      stdout: r.stdout,
      stderr: r.stderr,
      files: r.files.map((f) => ({ origPath: f.origPath, content: f.content })),
      source: r.source,
      recordedAt: r.recordedAt,
    }),
  );
  writeFileSync(path, lines.length > 0 ? lines.join("\n") + "\n" : "");
}

/** Compare one record against one actual run. Priority: spawn > exit > stdout > stderr. */
export function diffOutcome(rec: CharRecord, actual: Actual): ReplayOutcome {
  if (actual.spawnError !== undefined) {
    return { id: rec.id, kind: "spawn", detail: { actual: actual.spawnError } };
  }
  if (actual.exitCode !== rec.exitCode) {
    return {
      id: rec.id,
      kind: "exit",
      detail: { expected: String(rec.exitCode), actual: String(actual.exitCode) },
    };
  }
  const actualStdout = Buffer.from(actual.stdout, "utf8").toString("base64");
  if (actualStdout !== rec.stdout) {
    return { id: rec.id, kind: "stdout", detail: { expected: rec.stdout, actual: actualStdout } };
  }
  const actualStderr = Buffer.from(actual.stderr, "utf8").toString("base64");
  if (actualStderr !== rec.stderr) {
    return { id: rec.id, kind: "stderr", detail: { expected: rec.stderr, actual: actualStderr } };
  }
  return { id: rec.id, kind: "match" };
}

export * from "./generate.js";