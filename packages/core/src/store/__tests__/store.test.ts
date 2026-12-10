import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SpecNode } from "../../models/index.js";
import { computeDigest } from "../../verify/digest.js";
import { readEvents } from "../events.js";
import { SpecStore, SpecStoreError } from "../store.js";

const FIXTURE_SRC = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "store-src");

let storeRoot: string;
let sourceRoot: string;
let store: SpecStore;

beforeEach(() => {
  storeRoot = mkdtempSync(join(tmpdir(), "wagui-store-"));
  sourceRoot = mkdtempSync(join(tmpdir(), "wagui-src-"));
  cpSync(FIXTURE_SRC, sourceRoot, { recursive: true });
  store = SpecStore.open(storeRoot, { sourceRoot });
});
afterEach(() => {
  store.close();
  rmSync(storeRoot, { recursive: true, force: true });
  rmSync(sourceRoot, { recursive: true, force: true });
});

const NODE = (over: Partial<SpecNode>): SpecNode => ({
  id: "req.demo",
  type: "requirement",
  ears: null,
  status: "generated",
  nature: "technical",
  origin: "explicit",
  confidence: 0.5,
  title: "Demo requirement",
  sources: [],
  edges: [],
  review: [],
  ...over,
});

const goodSource = () => ({
  path: "target.c",
  startLine: 1,
  endLine: 2,
  digest: computeDigest(join(sourceRoot, "target.c"), 1, 2),
  certainty: "static" as const,
});

describe("SpecStore", () => {
  it("creates spec files and events on upsert", () => {
    const { created } = store.upsert(NODE({}));
    expect(created).toBe(true);
    expect(existsSync(join(store.root, "specs/requirements/req.demo.md"))).toBe(true);
    expect(readEvents(join(store.root, "specs/_meta/events.jsonl"))).toHaveLength(1);
    expect(store.get("req.demo")!.review[0].action).toBe("create");
  });

  it("re-upserting the same id updates without duplicating (idempotent rerun)", () => {
    store.upsert(NODE({}));
    const r = store.upsert(NODE({ title: "New title" }));
    expect(r.created).toBe(false);
    expect(store.get("req.demo")!.title).toBe("New title");
    expect(store.get("req.demo")!.review).toHaveLength(2);
  });

  it("rejects edges to unknown ids", () => {
    expect(() => store.upsert(NODE({ edges: [{ type: "satisfies", to: "req.ghost" }] }))).toThrow(SpecStoreError);
    expect(() => store.upsert(NODE({ edges: [{ type: "satisfies", to: "req.ghost" }] }))).toThrow(/unknown edge target/);
  });

  it("rejects confirmed without verified sources and accepts with them", () => {
    expect(() => store.upsert(NODE({ status: "confirmed", sources: [] }))).toThrow(
      /unverified_sources|no_sources|transition_rejected/i,
    );
    store.upsert(NODE({ status: "under_review", sources: [goodSource()] }));
    store.transition("req.demo", "confirmed");
    expect(store.get("req.demo")!.status).toBe("confirmed");
  });

  it("enforces the state machine on transition", () => {
    store.upsert(NODE({}));
    expect(() => store.transition("req.demo", "confirmed")).toThrow(SpecStoreError);
    store.transition("req.demo", "under_review");
    expect(store.get("req.demo")!.status).toBe("under_review");
  });

  it("requires successor edge + review for superseded", () => {
    store.upsert(NODE({ status: "under_review", sources: [goodSource()] }));
    store.transition("req.demo", "confirmed");
    store.upsert(NODE({ id: "req.repl", title: "Replacement" }));
    expect(() => store.transition("req.demo", "superseded", { note: "replaced" })).toThrow(SpecStoreError);
    store.link("req.demo", { type: "supersedes", to: "req.repl" });
    store.transition("req.demo", "superseded", { note: "replaced" });
    expect(store.get("req.demo")!.status).toBe("superseded");
  });

  it("query fallback: deleting index.db changes nothing observable", () => {
    store.upsert(NODE({ id: "req.a" }));
    store.upsert(NODE({ id: "req.b" }));
    store.upsert(NODE({ id: "req.c" }));
    const before = store.query({ status: ["generated"] }).map((n) => n.id);
    expect(before).toEqual(["req.a", "req.b", "req.c"]);
    expect(store.search("Demo").map((n) => n.id)).toEqual(["req.a", "req.b", "req.c"]);
    store.rebuildIndex();
    expect(store.query({ status: ["generated"] }).map((n) => n.id)).toEqual(before);
    rmSync(join(store.root, "specs/_meta/index.db"));
    expect(store.query({ status: ["generated"] }).map((n) => n.id)).toEqual(before);
    expect(store.search("Demo").map((n) => n.id)).toEqual(["req.a", "req.b", "req.c"]);
  });

  it("counts report unknown separately and never filter it", () => {
    store.upsert(NODE({ id: "req.k1" }));
    store.upsert(NODE({ id: "unknown.demo", status: "unknown", title: "no evidence yet" }));
    const c = store.counts();
    expect(c.total).toBe(2);
    expect(c.byStatus.unknown).toBe(1);
    expect(c.unknownCount).toBe(1);
    expect(Object.keys(c.byStatus)).toEqual(
      expect.arrayContaining(["generated", "under_review", "confirmed", "superseded", "deleted", "unknown"]),
    );
    expect(store.query({}).map((n) => n.id)).toContain("unknown.demo");
  });

  it("leaves no temp files behind after upserts", () => {
    store.upsert(NODE({ id: "req.t1" }));
    store.upsert(NODE({ id: "req.t2" }));
    store.upsert(NODE({ id: "req.t1", title: "Updated" }));
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
      );
    const files = walk(join(store.root, "specs"));
    expect(files.filter((f) => f.includes(".tmp-"))).toEqual([]);
    expect(readFileSync(join(store.root, "specs/requirements/req.t1.md"), "utf-8")).toContain("Updated");
  });
});