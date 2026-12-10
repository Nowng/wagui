import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, afterEach } from "vitest";
import { loadDossierData, renderMarkdownDossier } from "../dossier.js";
import { specToMarkdown } from "../../store/markdown.js";
import type { SpecNode } from "../../models/index.js";

const NODES: SpecNode[] = [
  {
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
    review: [],
  },
  {
    id: "impl.demo.parser",
    type: "impl-note",
    ears: null,
    status: "under_review",
    nature: "technical",
    origin: "inferred",
    confidence: 0.8,
    title: "Parser splits on colons",
    sources: [{ path: "lib/parse.ts", startLine: 3, endLine: 9, digest: "sha256:ccc", certainty: "static" }],
    edges: [{ type: "satisfies", to: "req.demo.timeout" }],
    review: [],
  },
  {
    id: "constraint.demo.unknown",
    type: "constraint",
    ears: null,
    status: "unknown",
    nature: "technical",
    origin: "inferred",
    confidence: 0.5,
    title: "No source evidence yet",
    sources: [],
    edges: [],
    review: [],
  },
];

function makeStore(): { root: string; outDir: string } {
  const root = mkdtempSync(join(tmpdir(), "dossier-md-"));
  mkdirSync(join(root, "specs", "requirements"), { recursive: true });
  mkdirSync(join(root, "specs", "impl"), { recursive: true });
  for (const node of NODES) {
    const dir = node.type === "requirement" || node.type === "constraint" ? "requirements" : "impl";
    writeFileSync(join(root, "specs", dir, `${node.id}.md`), specToMarkdown({ node, body: `BODY OF ${node.id}` }));
  }
  return { root, outDir: join(root, "out") };
}

const tmpDirs: string[] = [];
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("renderMarkdownDossier", () => {
  it("writes an index with resolvable links for every item", () => {
    const { root, outDir } = makeStore();
    tmpDirs.push(root);
    const data = loadDossierData(root);
    const result = renderMarkdownDossier(data, outDir);
    expect(result.index).toBe(join(outDir, "index.md"));
    expect(result.modules).toHaveLength(3); // src, lib, uncited
    const indexText = readFileSync(result.index, "utf-8");
    for (const item of data.items) {
      const link = new RegExp(`\\]\\(modules/[^)]*#${item.id.replace(".", "\\.")}\\)`);
      expect(indexText).toMatch(link);
    }
    for (const mod of result.modules) expect(existsSync(mod)).toBe(true);
  });

  it("never emits a citation digest that is not in the store (round trip)", () => {
    const { root, outDir } = makeStore();
    tmpDirs.push(root);
    const data = loadDossierData(root);
    const result = renderMarkdownDossier(data, outDir);
    const storeDigests = new Set(data.items.flatMap((i) => i.sources.map((s) => s.digest)));
    const all = [readFileSync(result.index, "utf-8"), ...result.modules.map((m) => readFileSync(m, "utf-8"))].join("\n");
    const emitted = all.match(/sha256:[0-9a-f]+/g) ?? [];
    expect(emitted.length).toBeGreaterThan(0);
    for (const digest of emitted) expect(storeDigests.has(digest)).toBe(true);
  });

  it("groups by primary-source module, puts no-source items in uncited, and renders citations verbatim", () => {
    const { root, outDir } = makeStore();
    tmpDirs.push(root);
    const data = loadDossierData(root);
    const result = renderMarkdownDossier(data, outDir);
    const slugs = result.modules.map((m) => m.split("/").pop());
    expect(slugs).toEqual(["lib.md", "src.md", "uncited.md"]);
    const libText = readFileSync(join(outDir, "modules", "lib.md"), "utf-8");
    expect(libText).toContain("BODY OF impl.demo.parser");
    expect(libText).toContain("lib/parse.ts:3-9");
    expect(libText).toContain("sha256:ccc");
    expect(libText).toContain("satisfies");
    const uncitedText = readFileSync(join(outDir, "modules", "uncited.md"), "utf-8");
    expect(uncitedText).toContain("constraint.demo.unknown");
  });

  it("is deterministic for identical input data", () => {
    const { root, outDir } = makeStore();
    tmpDirs.push(root);
    const data = loadDossierData(root);
    const a = renderMarkdownDossier(data, join(outDir, "a"));
    const b = renderMarkdownDossier(data, join(outDir, "b"));
    expect(readFileSync(a.index, "utf-8")).toBe(readFileSync(b.index, "utf-8"));
    for (let i = 0; i < a.modules.length; i++) {
      expect(readFileSync(a.modules[i], "utf-8")).toBe(readFileSync(b.modules[i], "utf-8"));
    }
  });
});