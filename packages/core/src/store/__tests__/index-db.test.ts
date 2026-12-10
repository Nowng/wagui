import { mkdtempSync, rmSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SpecIndex } from "../index-db.js";
import type { SpecNode } from "../../models/index.js";

let dir: string;
let dbPath: string;
let index: SpecIndex;

const NODE = (id: string, title: string, over: Partial<SpecNode> = {}): SpecNode => ({
  id,
  type: "requirement",
  ears: null,
  status: "generated",
  nature: "business",
  origin: "inferred",
  confidence: 0.5,
  title,
  sources: [{ path: "a.c", startLine: 1, endLine: 2, digest: "sha256:x", certainty: "static" }],
  edges: [],
  review: [],
  ...over,
});

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "wagui-index-"));
  dbPath = join(dir, "index.db");
  index = SpecIndex.open(dbPath);
});
afterEach(() => {
  index.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("SpecIndex", () => {
  it("rebuilds from files and answers filters", () => {
    index.rebuild([
      { path: "specs/requirements/a.md", file: { node: NODE("req.a", "Session timeout"), body: "" } },
      { path: "specs/requirements/b.md", file: { node: NODE("req.b", "Billing prorata", { status: "under_review" }), body: "" } },
      { path: "specs/requirements/c.md", file: { node: NODE("unknown.c", "No evidence", { status: "unknown", sources: [] }), body: "" } },
    ]);
    expect(index.idsByFilter({ status: ["under_review"] })).toEqual(["req.b"]);
    expect(index.idsByFilter({ status: ["generated", "unknown"] }).sort()).toEqual(["req.a", "unknown.c"]);
    expect(index.idsByFilter({ missingEvidence: true })).toEqual(["unknown.c"]);
  });

  it("searches via FTS", () => {
    index.rebuild([
      { path: "a.md", file: { node: NODE("req.a", "Session timeout policy"), body: "Sessions expire." } },
      { path: "b.md", file: { node: NODE("req.b", "Billing prorata"), body: "Prorated invoices." } },
    ]);
    expect(index.searchIds("timeout")).toEqual(["req.a"]);
    expect(index.searchIds("prorated")).toEqual(["req.b"]);
  });

  it("deleting the db file loses nothing: reopen and rebuild recovers all", () => {
    index.rebuild([
      { path: "a.md", file: { node: NODE("req.a", "Alpha"), body: "" } },
      { path: "b.md", file: { node: NODE("req.b", "Beta"), body: "" } },
    ]);
    index.close();
    unlinkSync(dbPath);
    const fresh = SpecIndex.open(dbPath);
    expect(fresh.idsByFilter({})).toEqual([]);
    fresh.rebuild([
      { path: "a.md", file: { node: NODE("req.a", "Alpha"), body: "" } },
      { path: "b.md", file: { node: NODE("req.b", "Beta"), body: "" } },
    ]);
    expect(fresh.idsByFilter({}).sort()).toEqual(["req.a", "req.b"]);
    fresh.close();
  });

  it("upsert and remove keep rows consistent", () => {
    index.rebuild([{ path: "a.md", file: { node: NODE("req.a", "Alpha"), body: "" } }]);
    index.upsert(NODE("req.a", "Alpha v2", { status: "under_review" }), "a.md");
    expect(index.idsByFilter({ status: ["under_review"] })).toEqual(["req.a"]);
    index.remove("req.a");
    expect(index.idsByFilter({})).toEqual([]);
  });
});