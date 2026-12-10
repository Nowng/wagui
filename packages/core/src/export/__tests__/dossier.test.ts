import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, afterEach } from "vitest";
import { specToMarkdown } from "../../store/markdown.js";
import { loadDossierData } from "../dossier.js";
import type { SpecNode } from "../../models/index.js";

const REQ: SpecNode = {
  id: "req.demo.timeout",
  type: "requirement",
  ears: "event",
  status: "confirmed",
  nature: "business",
  origin: "explicit",
  confidence: 0.9,
  title: "Session timeout is 30 minutes",
  sources: [
    { path: "src/auth.ts", startLine: 10, endLine: 20, digest: "sha256:aaa", certainty: "static" },
    { path: "src/session.ts", startLine: 1, endLine: 5, digest: "sha256:bbb", certainty: "static" },
  ],
  edges: [],
  review: [{ at: "2026-12-01", by: "agent", action: "create" }],
};

const IMPL: SpecNode = {
  id: "impl.demo.parser",
  type: "impl-note",
  ears: null,
  status: "under_review",
  nature: "technical",
  origin: "inferred",
  confidence: 0.8,
  title: "Parser splits on colons",
  sources: [{ path: "src/parse.ts", startLine: 3, endLine: 9, digest: "sha256:ccc", certainty: "static" }],
  edges: [{ type: "satisfies", to: "req.demo.timeout" }],
  review: [{ at: "2026-12-01", by: "agent", action: "create" }],
};

function makeStore(): string {
  const root = mkdtempSync(join(tmpdir(), "dossier-fixture-"));
  mkdirSync(join(root, "specs", "requirements"), { recursive: true });
  mkdirSync(join(root, "specs", "impl"), { recursive: true });
  mkdirSync(join(root, "specs", "_meta"), { recursive: true });
  mkdirSync(join(root, "specs", "_graph"), { recursive: true });
  writeFileSync(join(root, "specs", "requirements", "req.demo.timeout.md"), specToMarkdown({ node: REQ, body: "REQ BODY" }));
  writeFileSync(join(root, "specs", "impl", "impl.demo.parser.md"), specToMarkdown({ node: IMPL, body: "IMPL BODY" }));
  writeFileSync(join(root, "specs", "_meta", "events.jsonl"), '{"at":"2026-12-01","by":"agent","action":"create","id":"req.demo.timeout"}\n');
  writeFileSync(join(root, "specs", "_graph", "graph.json"), JSON.stringify({ generatedAt: "2026-12-01", nodes: [] }));
  return root;
}

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("loadDossierData", () => {
  it("loads items with bodies, sources, edges, and counts", () => {
    const root = makeStore();
    created.push(root);
    const data = loadDossierData(root);
    expect(data.target).toBe(root.split("/").pop());
    expect(data.storeRoot).toBe(root);
    expect(data.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}/);
    expect(data.items).toHaveLength(2);
    expect(data.items.map((i) => i.id)).toEqual(["impl.demo.parser", "req.demo.timeout"]);
    const req = data.items.find((i) => i.id === "req.demo.timeout")!;
    expect(req.body).toBe("REQ BODY");
    expect(req.sources).toHaveLength(2);
    expect(req.sources[1].digest).toBe("sha256:bbb");
    expect(req.relPath).toBe(join("specs", "requirements", "req.demo.timeout.md"));
    const impl = data.items.find((i) => i.id === "impl.demo.parser")!;
    expect(impl.edges).toEqual([{ type: "satisfies", to: "req.demo.timeout" }]);
    expect(data.counts.total).toBe(2);
    expect(data.counts.byStatus.confirmed).toBe(1);
    expect(data.counts.byStatus.under_review).toBe(1);
    expect(data.counts.byType.requirement).toBe(1);
    expect(data.counts.byType["impl-note"]).toBe(1);
  });

  it("excludes _meta and _graph directories from items", () => {
    const root = makeStore();
    created.push(root);
    const data = loadDossierData(root);
    for (const item of data.items) {
      expect(item.relPath).not.toContain("_meta");
      expect(item.relPath).not.toContain("_graph");
    }
  });

  it("throws a loud error when the root has no specs/ directory", () => {
    const root = mkdtempSync(join(tmpdir(), "dossier-bad-"));
    created.push(root);
    expect(() => loadDossierData(root)).toThrow(
      `invalid store root: ${root} (expected a directory containing specs/)`,
    );
  });
});