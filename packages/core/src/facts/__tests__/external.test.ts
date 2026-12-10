import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ExtractorManifestSchema, runExtractor, scanWithExtractor } from "../external.js";
import { loadFacts } from "../scan.js";
import { computeDigest } from "../../verify/digest.js";

const FIXTURE_DIR = dirname(fileURLToPath(import.meta.url));
const CLI_PATH = fileURLToPath(new URL("../extractors/annotation-cli.ts", import.meta.url));

describe("external extractor protocol", () => {
  it("runs the example annotation extractor through the protocol", () => {
    const manifest = ExtractorManifestSchema.parse({
      name: "annotation",
      languages: ["c"],
      command: "pnpm",
      args: ["exec", "tsx", CLI_PATH],
      description: "example: wagui comment annotations",
    });
    const facts = runExtractor(manifest, {
      repoRoot: FIXTURE_DIR,
      files: [join(FIXTURE_DIR, "fixtures", "todo.c")],
    });
    expect(facts.length).toBe(2);
    expect(facts.every((f) => f.kind === "annotation")).toBe(true);
    expect(facts[0].digest).toMatch(/^sha256:/);
  });

  it("fails loudly when the extractor command is broken", () => {
    expect(() =>
      runExtractor(
        { name: "broken", languages: ["c"], command: "false", args: [] },
        { repoRoot: "/tmp", files: [] },
      ),
    ).toThrow(/extractor broken failed/);
  });
});

const SCAN_REPO = join(FIXTURE_DIR, "fixtures", "scan");
const STUB_EXTRACTOR = join(FIXTURE_DIR, "fixtures", "stub-extractor.py");

describe("scanWithExtractor", () => {
  function stubManifest() {
    return ExtractorManifestSchema.parse({
      name: "stub",
      languages: ["python"],
      command: "python3",
      args: [STUB_EXTRACTOR],
    });
  }

  function freshOutPath(): string {
    return join(mkdtempSync(join(tmpdir(), "wg-scan-")), "facts.json");
  }

  it("writes a loadFacts-compatible FactsFile", () => {
    const outPath = freshOutPath();
    const result = scanWithExtractor(SCAN_REPO, stubManifest(), { outPath });
    expect(result.outPath).toBe(outPath);
    const loaded = loadFacts(outPath);
    expect(loaded.fileCount).toBe(result.fileCount);
    // Only pkg/sample.py is collected; node_modules/skip.py is excluded.
    expect(loaded.fileCount).toBe(1);
    expect(loaded.facts.length).toBeGreaterThan(0);
    expect(loaded.facts.every((f) => ["function", "class"].includes(f.kind))).toBe(true);
    expect(loaded.facts.every((f) => /^sha256:/.test(f.digest))).toBe(true);
    expect(loaded.facts.every((f) => f.file === "pkg/sample.py")).toBe(true);
  });

  it("skips excluded dirs", () => {
    const outPath = freshOutPath();
    const result = scanWithExtractor(SCAN_REPO, stubManifest(), { outPath });
    expect(result.fileCount).toBe(1);
    expect(loadFacts(outPath).facts.every((f) => !f.file.includes("node_modules"))).toBe(true);
  });
});

const PROJECT_ROOT = join(FIXTURE_DIR, "..", "..", "..", "..", "..");
const PY_EXTRACTOR = join(PROJECT_ROOT, "extractors", "python", "extract.py");
const SAMPLE_PY_REL = "packages/core/src/facts/__tests__/fixtures/sample.py";

describe("python stdlib-ast extractor", () => {
  it("emits function/class facts with digests matching computeDigest", () => {
    const facts = runExtractor(
      { name: "wagui-python-ast", languages: ["python"], command: "python3", args: [PY_EXTRACTOR] },
      { repoRoot: PROJECT_ROOT, files: [SAMPLE_PY_REL] },
    );
    // Exact deterministic output: sorted by (file, startLine, name); the
    // decorator line is excluded from startLine; `import os` is not a fact.
    expect(
      facts.map((f) => ({ id: f.id, name: f.name, kind: f.kind, startLine: f.startLine, endLine: f.endLine })),
    ).toEqual([
      { id: "function:decorated:7", name: "decorated", kind: "function", startLine: 7, endLine: 8 },
      { id: "function:fetch:11", name: "fetch", kind: "function", startLine: 11, endLine: 12 },
      { id: "function:outer:15", name: "outer", kind: "function", startLine: 15, endLine: 18 },
      { id: "function:inner:16", name: "inner", kind: "function", startLine: 16, endLine: 17 },
      { id: "class:Config:21", name: "Config", kind: "class", startLine: 21, endLine: 26 },
      { id: "function:load:22", name: "load", kind: "function", startLine: 22, endLine: 23 },
      { id: "function:save:25", name: "save", kind: "function", startLine: 25, endLine: 26 },
    ]);
    expect(facts.every((f) => f.file === SAMPLE_PY_REL)).toBe(true);
    for (const f of facts) {
      expect(f.digest).toBe(computeDigest(join(PROJECT_ROOT, SAMPLE_PY_REL), f.startLine, f.endLine));
    }
  });
});