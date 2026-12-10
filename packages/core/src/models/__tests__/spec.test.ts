import { describe, expect, it } from "vitest";
import { parseSpecNode, SpecNodeSchema } from "../spec.js";

const VALID = {
  id: "rule.billing.prorata-activation",
  type: "requirement",
  ears: "event",
  status: "under_review",
  nature: "business",
  origin: "inferred",
  confidence: 0.8,
  title: "Prorata activates on billing event",
  sources: [{ path: "src/billing.ts", startLine: 10, endLine: 20, digest: "sha256:abc", certainty: "static" }],
  edges: [{ type: "satisfies", to: "req.billing" }],
  review: [{ at: "2026-12-06", by: "agent", action: "create", note: "mined from billing.ts" }],
};

describe("SpecNodeSchema", () => {
  it("parses a valid node and applies defaults", () => {
    const node = parseSpecNode(VALID);
    expect(node.id).toBe("rule.billing.prorata-activation");
    const minimal = parseSpecNode({ ...VALID, sources: undefined, edges: undefined, review: undefined });
    expect(minimal.sources).toEqual([]);
    expect(minimal.ears).toBe("event");
  });

  it("rejects bad enums, confidence out of range, and bad ids", () => {
    expect(() => parseSpecNode({ ...VALID, status: "shipped" })).toThrow();
    expect(() => parseSpecNode({ ...VALID, confidence: 1.5 })).toThrow();
    expect(() => parseSpecNode({ ...VALID, id: "Bad ID" })).toThrow();
  });

  it("rejects sources with startLine > endLine and applies the certainty default", () => {
    expect(() =>
      parseSpecNode({ ...VALID, sources: [{ path: "a.c", startLine: 9, endLine: 2, digest: "sha256:x" }] }),
    ).toThrow();
    const s = SpecNodeSchema.parse({ ...VALID, sources: [{ path: "a.c", startLine: 1, endLine: 1, digest: "sha256:x" }] });
    expect(s.sources[0].certainty).toBe("static");
  });
});