/**
 * Dedicated tests for the Python fact-extraction path (first-class support,
 * same discipline as extract-c.test.ts). The generic `extractFacts` in
 * languages.ts drives Python via queries/python.scm:
 *
 *   (function_definition) @fn
 *   (class_definition)  @class
 *
 * with CAPTURE_KIND normalizing the `class` capture to kind "block".
 */
import { describe, it, expect } from "vitest";
import { join } from "node:path";
import {
  LANGUAGE_REGISTRY,
  languagesForFile,
  extractFacts,
} from "../languages.js";
import { computeDigest } from "../../verify/digest.js";

const fixtures = join(import.meta.dirname, "fixtures/langs");
const sample = join(fixtures, "sample.py");

describe("python language registration", () => {
  it("is registered with .py and .pyi extensions", () => {
    const spec = LANGUAGE_REGISTRY.python;
    expect(spec.id).toBe("python");
    expect(spec.extensions).toContain(".py");
    expect(spec.extensions).toContain(".pyi");
  });

  it("resolves python files through languagesForFile", () => {
    expect(languagesForFile("module.py")?.id).toBe("python");
    expect(languagesForFile("module.pyi")?.id).toBe("python");
    expect(languagesForFile("module.txt")).toBeUndefined();
  });
});

describe("extractFacts on sample.py", () => {
  const facts = extractFacts(sample, fixtures, LANGUAGE_REGISTRY.python);

  it("captures top-level functions and classes", () => {
    const byName = new Map(facts.map((f) => [f.name, f]));
    expect(byName.get("add")?.kind).toBe("function");
    expect(byName.get("Counter")?.kind).toBe("block"); // class -> block normalization
  });

  it("emits verifiable facts (ids, ranges, recomputable digests)", () => {
    expect(facts.length).toBeGreaterThanOrEqual(2);
    for (const f of facts) {
      expect(f.id).toBe(`${f.kind}:${f.name}:${f.startLine}`);
      expect(f.startLine).toBeGreaterThanOrEqual(1);
      expect(f.endLine).toBeGreaterThanOrEqual(f.startLine);
      expect(computeDigest(join(fixtures, f.file), f.startLine, f.endLine)).toBe(f.digest);
    }
  });

  it("ranges cover the whole definition, not just the def line", () => {
    const add = facts.find((f) => f.name === "add");
    const counter = facts.find((f) => f.name === "Counter");
    expect(add?.startLine).toBe(1);
    expect(add?.endLine).toBe(2); // def + return line
    expect(counter?.startLine).toBe(5);
    expect(counter?.endLine).toBe(7); // class + nested method body
  });
});