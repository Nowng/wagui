import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  diffOutcome,
  makeRecordId,
  readCorpus,
  writeCorpus,
  type CharFile,
  type CharRecord,
} from "../index.js";

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "wagui-charlib-"));
}

function rec(overrides: Partial<CharRecord> = {}): CharRecord {
  return {
    id: "rec-1",
    argv: ["-n", "s/a/b/", "in.txt"],
    stdin: Buffer.from("").toString("base64"),
    exitCode: 0,
    stdout: Buffer.from("b\n").toString("base64"),
    stderr: "",
    files: [{ origPath: "in.txt", content: Buffer.from("a\n").toString("base64") }],
    source: "testsuite",
    recordedAt: "2026-12-08T00:00:00.000Z",
    ...overrides,
  };
}

describe("charlib", () => {
  test("makeRecordId: deterministic, argv-order sensitive, files-order insensitive", () => {
    const files: CharFile[] = [
      { origPath: "b.txt", content: "QQ==" },
      { origPath: "a.txt", content: "QQ==" },
    ];
    const id1 = makeRecordId(["-n", "p"], "", files);
    expect(id1).toMatch(/^[0-9a-f]{64}$/);
    // deterministic: same inputs, same id
    expect(makeRecordId(["-n", "p"], "", files)).toBe(id1);
    // files order differs but sorts identically by origPath -> same id
    expect(makeRecordId(["-n", "p"], "", [...files].reverse())).toBe(id1);
    // argv order matters -> different id
    expect(makeRecordId(["p", "-n"], "", files)).not.toBe(id1);
    // stdin is part of the identity
    expect(makeRecordId(["-n", "p"], "eA==", files)).not.toBe(id1);
  });

  test("writeCorpus/readCorpus round-trip preserves NUL bytes and fixed key order", () => {
    const dir = tempDir();
    const path = join(dir, "corpus.jsonl");
    const records: CharRecord[] = [
      rec(),
      rec({
        id: "nul-rec",
        stdin: Buffer.from([0, 1, 255]).toString("base64"),
        stdout: Buffer.from([0, 255]).toString("base64"),
      }),
    ];
    writeCorpus(records, path);
    expect(readCorpus(path)).toEqual(records);
    const firstLine = JSON.parse(readFileSync(path, "utf8").split("\n")[0]);
    expect(Object.keys(firstLine)).toEqual([
      "id",
      "argv",
      "stdin",
      "exitCode",
      "stdout",
      "stderr",
      "files",
      "source",
      "recordedAt",
    ]);
  });

  test("readCorpus throws on corrupt line with 1-based line number", () => {
    const dir = tempDir();
    const path = join(dir, "corpus.jsonl");
    // line 1 blank (skipped), line 2 unparseable
    writeFileSync(path, "\nnot json at all\n");
    expect(() => readCorpus(path)).toThrow(/line 2/);
    // line 3 is valid JSON but not a record object
    writeFileSync(path, "\n\n42\n");
    expect(() => readCorpus(path)).toThrow(/line 3/);
  });

  test("diffOutcome: five kinds with priority spawn > exit > stdout > stderr", () => {
    const r = rec();
    // all equal -> match, no detail
    expect(diffOutcome(r, { exitCode: 0, stdout: "b\n", stderr: "" })).toEqual({
      id: r.id,
      kind: "match",
    });
    // stderr only
    expect(diffOutcome(r, { exitCode: 0, stdout: "b\n", stderr: "oops\n" }).kind).toBe("stderr");
    // stdout only
    expect(diffOutcome(r, { exitCode: 0, stdout: "z\n", stderr: "" }).kind).toBe("stdout");
    // exit only
    expect(diffOutcome(r, { exitCode: 1, stdout: "b\n", stderr: "" }).kind).toBe("exit");
    // spawn beats everything
    const sp = diffOutcome(r, { exitCode: 9, stdout: "z", stderr: "x", spawnError: "ENOENT" });
    expect(sp.kind).toBe("spawn");
    expect(sp.detail).toEqual({ actual: "ENOENT" });
    // exit beats stdout/stderr
    expect(diffOutcome(r, { exitCode: 1, stdout: "z", stderr: "x" }).kind).toBe("exit");
    // stdout beats stderr
    expect(diffOutcome(r, { exitCode: 0, stdout: "z", stderr: "x" }).kind).toBe("stdout");
    // stdout detail carries the compared base64 strings
    expect(diffOutcome(r, { exitCode: 0, stdout: "z\n", stderr: "" }).detail).toEqual({
      expected: Buffer.from("b\n").toString("base64"),
      actual: Buffer.from("z\n").toString("base64"),
    });
  });
});