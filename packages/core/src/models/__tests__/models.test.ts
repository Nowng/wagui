import { describe, it, expect } from "vitest";
import { parseFacts, parseCandidates } from "../index.js";

const fact = {
  id: "f1",
  kind: "function",
  name: "main",
  file: "sed.c",
  startLine: 10,
  endLine: 20,
  digest: "sha256:abc",
};
const cand = {
  id: "c1",
  type: "requirement",
  ears: "When X, the system shall Y",
  statement: "…",
  sources: [{ path: "sed.c", startLine: 10, endLine: 20, digest: "sha256:abc" }],
};

describe("models", () => {
  it("parses valid facts", () => {
    expect(parseFacts([fact])).toHaveLength(1);
  });
  it("rejects facts with bad kind", () => {
    expect(() => parseFacts([{ ...fact, kind: "route" }])).toThrow();
  });
  it("accepts the annotation kind", () => {
    expect(parseFacts([{ ...fact, kind: "annotation" }])[0].kind).toBe("annotation");
  });
  it("accepts the class and import kinds", () => {
    expect(parseFacts([{ ...fact, kind: "class" }])[0].kind).toBe("class");
    expect(parseFacts([{ ...fact, kind: "import" }])[0].kind).toBe("import");
  });
  it("parses valid candidates", () => {
    expect(parseCandidates([cand])).toHaveLength(1);
  });
  it("allows zero sources (unknown discipline)", () => {
    expect(parseCandidates([{ ...cand, id: "c2", sources: [] }])[0].sources).toEqual([]);
  });
  it("rejects line range start > end", () => {
    expect(() => parseFacts([{ ...fact, startLine: 20, endLine: 10 }])).toThrow();
  });
});