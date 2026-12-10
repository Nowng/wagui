import { describe, it, expect } from "vitest";
import { join } from "node:path";
import { extractCFacts } from "../extract-c.js";
import { computeDigest } from "../../verify/digest.js";

const fixtures = join(import.meta.dirname, "fixtures");

describe("extractCFacts simple.c", () => {
  const facts = extractCFacts(join(fixtures, "simple.c"), fixtures);

  it("finds both functions", () => {
    expect(
      facts
        .filter((f) => f.kind === "function")
        .map((f) => f.name)
        .sort()
    ).toEqual(["helper", "main"]);
  });

  it("finds the include and the macro", () => {
    expect(facts.some((f) => f.kind === "include")).toBe(true);
    expect(facts.some((f) => f.kind === "macro" && f.name === "MAX")).toBe(true);
  });

  it("every fact digest recomputes from source", () => {
    for (const f of facts) {
      expect(computeDigest(join(fixtures, f.file), f.startLine, f.endLine)).toBe(f.digest);
    }
  });
});

describe("extractCFacts macro-heavy.c", () => {
  const facts = extractCFacts(join(fixtures, "macro-heavy.c"), fixtures);

  it("extracts at least the top-level functions found by the parser", () => {
    expect(facts.filter((f) => f.kind === "function").length).toBeGreaterThanOrEqual(1);
  });

  it("digests still verify (block granularity fallback)", () => {
    for (const f of facts) {
      expect(computeDigest(join(fixtures, f.file), f.startLine, f.endLine)).toBe(f.digest);
    }
  });
});

describe("extractCFacts error-recovery.c", () => {
  const facts = extractCFacts(join(fixtures, "error-recovery.c"), fixtures);

  it("recovers functions the parser placed inside ERROR nodes", () => {
    // The #if/#else/#endif idiom with an unmatched `{` in a branch makes
    // tree-sitter-c wrap the tail of the file in one big ERROR node.
    // Functions recovered inside it must still be extracted.
    const names = facts.filter((f) => f.kind === "function").map((f) => f.name);
    expect(names).toContain("after_error_region");
  });

  it("every fact digest recomputes from source", () => {
    for (const f of facts) {
      expect(computeDigest(join(fixtures, f.file), f.startLine, f.endLine)).toBe(f.digest);
    }
  });
});