import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, afterEach } from "vitest";
import { loadDossierData, renderHtmlDossier } from "../dossier.js";
import { specToMarkdown } from "../../store/markdown.js";
import type { DossierData, GraphNode } from "../dossier.js";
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
    title: "Session timeout is 30 minutes <script>alert(1)</script>",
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
];

const GRAPH: { generatedAt: string; nodes: GraphNode[] } = {
  generatedAt: "2026-12-07",
  nodes: [
    { id: "req.demo.timeout", type: "requirement", status: "confirmed", edges: [] },
    { id: "impl.demo.parser", type: "impl-note", status: "under_review", edges: [{ type: "satisfies", to: "req.demo.timeout" }] },
  ],
};

function makeData(): DossierData {
  const root = mkdtempSync(join(tmpdir(), "dossier-html-"));
  mkdirSync(join(root, "specs", "requirements"), { recursive: true });
  mkdirSync(join(root, "specs", "impl"), { recursive: true });
  for (const node of NODES) {
    const dir = node.type === "requirement" ? "requirements" : "impl";
    writeFileSync(join(root, "specs", dir, `${node.id}.md`), specToMarkdown({ node, body: `BODY OF ${node.id}` }));
  }
  const data = loadDossierData(root);
  data.graph = GRAPH;
  return data;
}

const tmpDirs: string[] = [];
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function embeddedJson(html: string): unknown {
  const m = /<script type="application\/json" id="dossier-data">([\s\S]*?)<\/script>/.exec(html);
  expect(m).toBeTruthy();
  return JSON.parse(m![1]);
}

describe("renderHtmlDossier", () => {
  it("is fully self-contained: no external src/href references", () => {
    const html = renderHtmlDossier(makeData());
    expect(html).not.toMatch(/src="http/);
    expect(html).not.toMatch(/href="http/);
    expect(html).toContain("<script>");
    expect(html).toContain("<style>");
  });

  it("renders every item as an anchor card and escapes injected HTML", () => {
    const data = makeData();
    const html = renderHtmlDossier(data);
    for (const item of data.items) {
      expect(html).toContain(`id="${item.id}"`);
    }
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("emits every citation digest verbatim", () => {
    const html = renderHtmlDossier(makeData());
    for (const digest of ["sha256:aaa", "sha256:bbb", "sha256:ccc"]) expect(html).toContain(digest);
    expect(html).toContain("lib/parse.ts:3-9");
  });

  it("renders the graph as inline SVG with node tooltips", () => {
    const html = renderHtmlDossier(makeData());
    expect(html).toContain("<svg");
    for (const node of GRAPH.nodes) {
      expect(html).toContain(`<title>${node.id}</title>`);
    }
  });

  it("embeds parseable dossier data", () => {
    const data = makeData();
    const parsed = embeddedJson(renderHtmlDossier(data)) as { items: unknown[]; target: string };
    expect(parsed.items).toHaveLength(2);
    expect(parsed.target).toBe(data.target);
  });

  it("is deterministic for identical input", () => {
    const data = makeData();
    expect(renderHtmlDossier(data)).toBe(renderHtmlDossier(data));
  });
});