import { appendFileSync, cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadFacts, scanRepo } from "../scan.js";

const FIXTURE_SRC = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "scan-repo");

let repo: string;
let out: string;

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "wagui-scan-"));
  cpSync(FIXTURE_SRC, repo, { recursive: true });
  out = mkdtempSync(join(tmpdir(), "wagui-scan-out-"));
});
afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
  rmSync(out, { recursive: true, force: true });
});

describe("scanRepo", () => {
  it("scans registered languages and skips excluded dirs", () => {
    const factsPath = join(out, "facts.json");
    const r = scanRepo({ repoRoot: repo, outPath: factsPath });
    expect(r.fileCount).toBe(2);
    expect(r.byLanguage.c).toBeGreaterThanOrEqual(1);
    expect(r.byLanguage.python).toBeGreaterThanOrEqual(1);
    expect(r.byKind.function).toBeGreaterThanOrEqual(3);
    expect(loadFacts(factsPath).facts.length).toBe(r.factCount);
  });

  it("incremental rerun reuses cache; edited file re-extracts", () => {
    const factsPath = join(out, "facts.json");
    scanRepo({ repoRoot: repo, outPath: factsPath, incremental: true }); // cached: 0
    const second = scanRepo({ repoRoot: repo, outPath: factsPath, incremental: true });
    expect(second.cached).toBe(2);
    appendFileSync(join(repo, "sample.c"), "\nint extra_fn(void) { return 1; }\n");
    const third = scanRepo({ repoRoot: repo, outPath: factsPath, incremental: true });
    expect(third.cached).toBe(1); // sample.c re-extracted, sample.py cached
  });
});

describe("loadFacts", () => {
  it("throws a clear message on missing or invalid file", () => {
    expect(() => loadFacts(join(out, "missing.json"))).toThrow(/facts file/);
  });
});