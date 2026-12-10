import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { computeDigest } from "../digest.js";
import { allSourcesVerified, verifySpecNodeSources, verifyStoreSpecs, verifySpecSources } from "../sources.js";
import type { Source } from "../../models/index.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "wagui-src-"));
  writeFileSync(join(root, "target.c"), "line one\nline two\nline three\n");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const SRC = (over: Partial<Source>): Source => ({ path: "target.c", startLine: 1, endLine: 2, digest: computeDigest(join(root, "target.c"), 1, 2), certainty: "static", ...over });

describe("verifySpecSources", () => {
  it("passes a good source and fails mismatched ones", () => {
    expect(allSourcesVerified(verifySpecSources([SRC({})], root))).toBe(true);
    expect(allSourcesVerified(verifySpecSources([SRC({ digest: "sha256:wrong" })], root))).toBe(false);
    expect(allSourcesVerified(verifySpecSources([SRC({ path: "gone.c" })], root))).toBe(false);
    expect(allSourcesVerified(verifySpecSources([], root))).toBe(false);
  });
  it("verdicts mark empty-source nodes unverified", () => {
    const v = verifySpecNodeSources({ id: "req.a", sources: [] }, root);
    expect(v.status).toBe("unverified");
  });
  it("store-level pass rate counts every node", () => {
    const r = verifyStoreSpecs([
      { id: "a", sources: [SRC({})] },
      { id: "b", sources: [] },
    ], root);
    expect(r.passRate).toEqual({ passed: 1, total: 2, rate: 0.5 });
  });
});