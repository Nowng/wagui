import { describe, it, expect } from "vitest";
import { computeCoverage } from "../coverage.js";
import type { FactNode, Source } from "../../models/index.js";

describe("coverage", () => {
  const facts: FactNode[] = [
    { id: "f1", kind: "function", name: "parse", file: "parse.c", startLine: 1, endLine: 10, digest: "abc" },
    { id: "f2", kind: "function", name: "util", file: "parse.c", startLine: 11, endLine: 20, digest: "def" },
    { id: "f3", kind: "macro", name: "MAX", file: "util.h", startLine: 1, endLine: 1, digest: "ghi" },
  ];

  const source = (path: string, startLine: number, endLine: number): Source => ({
    path,
    startLine,
    endLine,
    digest: "",
  });

  it("computes coverage with one cited function", () => {
    const r = computeCoverage(facts, [{ sources: [source("parse.c", 1, 10)] }]);
    expect(r.denominator).toBe(3);
    expect(r.covered).toBe(1);
    expect(r.gaps).toHaveLength(2);
    expect(r.byModule).toEqual({ "parse.c": { covered: 1, total: 2 }, "util.h": { covered: 0, total: 1 } });
  });

  it("reports zero coverage when nothing is cited", () => {
    const r = computeCoverage(facts, []);
    expect(r.denominator).toBe(3);
    expect(r.covered).toBe(0);
    expect(r.gaps).toHaveLength(3);
    expect(r.byModule).toEqual({ "parse.c": { covered: 0, total: 2 }, "util.h": { covered: 0, total: 1 } });
  });

  it("filters by module and kind", () => {
    expect(computeCoverage(facts, [], { module: "parse.c" }).denominator).toBe(2);
    expect(computeCoverage(facts, [], { kind: "macro" }).denominator).toBe(1);
  });

  it("handles an empty denominator without NaN or throw", () => {
    const r = computeCoverage([], []);
    expect(r).toMatchObject({ denominator: 0, covered: 0, gaps: [], byModule: {} });
  });
});