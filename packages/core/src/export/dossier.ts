/**
 * Dossier data loading for the 3b export layer.
 *
 * Reads a spec store strictly read-only: every `specs/<type-dir>/*.md` file
 * (excluding `_meta`/`_graph` bookkeeping) is parsed with the store's own
 * `markdownToSpec` and surfaced as plain serializable data for the renderers.
 * No timestamps or paths beyond `generatedAt`/`storeRoot` leak into rendered
 * content, so output stays deterministic under `--generated-at`.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { StatusSchema, SpecTypeSchema } from "../models/index.js";
import type { Edge, Ears, Nature, Origin, Source, SpecType, Status } from "../models/index.js";
import { markdownToSpec } from "../store/markdown.js";

export interface DossierItem {
  id: string;
  type: SpecType;
  ears: Ears | null;
  status: Status;
  nature: Nature;
  origin: Origin;
  confidence: number;
  title: string;
  sources: Source[];
  edges: Edge[];
  body: string;
  relPath: string;
}

export interface GraphNode {
  id: string;
  type: string;
  status: string;
  edges: Edge[];
}

export interface DossierData {
  storeRoot: string;
  target: string;
  generatedAt: string;
  items: DossierItem[];
  counts: {
    total: number;
    byStatus: Record<Status, number>;
    byType: Record<SpecType, number>;
  };
  /** Optional; filled by the CLI from specs/_graph/graph.json — never by the loader itself. */
  graph?: { generatedAt: string; nodes: GraphNode[] };
}

const ZERO_STATUSES = StatusSchema.options.reduce(
  (acc, s) => ({ ...acc, [s]: 0 }),
  {} as Record<Status, number>,
);
const ZERO_TYPES = SpecTypeSchema.options.reduce(
  (acc, t) => ({ ...acc, [t]: 0 }),
  {} as Record<SpecType, number>,
);

/** Recursively collect `*.md` paths under `dir`, skipping `_`-prefixed bookkeeping dirs. */
function collectSpecFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const abs = join(dir, name);
    if (statSync(abs).isDirectory()) {
      if (name.startsWith("_")) continue; // _meta, _graph, future bookkeeping
      out.push(...collectSpecFiles(abs));
    } else if (name.endsWith(".md")) {
      out.push(abs);
    }
  }
  return out;
}

/** Load all spec items from a store root (a directory containing `specs/`). */
export function loadDossierData(storeRoot: string): DossierData {
  const root = resolve(storeRoot);
  const specsDir = join(root, "specs");
  if (!existsSync(specsDir) || !statSync(specsDir).isDirectory()) {
    throw new Error(`invalid store root: ${storeRoot} (expected a directory containing specs/)`);
  }
  const byStatus = { ...ZERO_STATUSES };
  const byType = { ...ZERO_TYPES };
  const items: DossierItem[] = [];
  for (const abs of collectSpecFiles(specsDir)) {
    const { node, body } = markdownToSpec(readFileSync(abs, "utf-8"));
    items.push({
      id: node.id,
      type: node.type,
      ears: node.ears,
      status: node.status,
      nature: node.nature,
      origin: node.origin,
      confidence: node.confidence,
      title: node.title,
      sources: node.sources,
      edges: node.edges,
      body,
      relPath: relative(root, abs),
    });
    byStatus[node.status] += 1;
    byType[node.type] += 1;
  }
  items.sort((a, b) => a.id.localeCompare(b.id));
  return {
    storeRoot: root,
    target: root.split("/").pop() ?? root,
    generatedAt: new Date().toISOString(),
    items,
    counts: { total: items.length, byStatus, byType },
  };
}

/** Module key = dirname of the primary (first) source path; no sources -> "uncited". */
function moduleOf(item: DossierItem): string {
  const primary = item.sources[0]?.path;
  if (!primary) return "uncited";
  const dir = primary.includes("/") ? primary.slice(0, primary.lastIndexOf("/")) : ".";
  return dir === "." ? "root" : dir;
}

function slugOf(module: string): string {
  return module.replace(/[./]/g, "-");
}

function citationLine(source: Source): string {
  return `- ${source.path}:${source.startLine}-${source.endLine} (${source.certainty}) ${source.digest}`;
}

function renderItem(item: DossierItem, idToSlug: Map<string, string>): string {
  const lines: string[] = [];
  lines.push(`<a id="${item.id}"></a>`);
  lines.push(`### ${item.id} — ${item.title}`);
  lines.push("");
  lines.push(`- type: ${item.type}`);
  lines.push(`- ears: ${item.ears ?? "—"}`);
  lines.push(`- status: ${item.status}`);
  lines.push(`- nature: ${item.nature}`);
  lines.push(`- origin: ${item.origin}`);
  lines.push(`- confidence: ${item.confidence}`);
  lines.push(`- store path: ${item.relPath}`);
  if (item.sources.length > 0) {
    lines.push("- citations:");
    for (const source of item.sources) lines.push(citationLine(source));
  } else {
    lines.push("- citations: none (no source evidence)");
  }
  lines.push("");
  lines.push(item.body.trim());
  lines.push("");
  if (item.edges.length > 0) {
    lines.push("Edges:");
    for (const edge of item.edges) {
      const targetSlug = idToSlug.get(edge.to);
      const target = targetSlug ? `[${edge.to}](${targetSlug}.md#${edge.to})` : edge.to;
      lines.push(`- ${edge.type} → ${target}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

/** Render the markdown dossier: one index file plus per-module files. Deterministic for identical input. */
export function renderMarkdownDossier(
  data: DossierData,
  outDir: string,
): { index: string; modules: string[] } {
  const idToSlug = new Map<string, string>();
  const byModule = new Map<string, DossierItem[]>();
  for (const item of data.items) {
    const module = moduleOf(item);
    idToSlug.set(item.id, slugOf(module));
    const list = byModule.get(module) ?? [];
    list.push(item);
    byModule.set(module, list);
  }
  const moduleNames = [...byModule.keys()].sort();

  mkdirSync(join(outDir, "modules"), { recursive: true });
  const modules: string[] = [];
  for (const module of moduleNames) {
    const file = join(outDir, "modules", `${slugOf(module)}.md`);
    const items = (byModule.get(module) ?? []).slice().sort((a, b) => a.id.localeCompare(b.id));
    const parts = [`# Module ${module}`, ""];
    for (const item of items) parts.push(renderItem(item, idToSlug));
    writeFileSync(file, parts.join("\n"), "utf-8");
    modules.push(file);
  }

  const statusRows = Object.entries(data.counts.byStatus)
    .filter(([, n]) => n > 0)
    .map(([status, n]) => `| ${status} | ${n} |`)
    .join("\n");
  const indexLines = [
    `# Dossier — ${data.target}`,
    "",
    `- Store root: ${data.storeRoot}`,
    `- Generated: ${data.generatedAt}`,
    `- Items: ${data.counts.total}`,
    "",
    "| Status | Count |",
    "| --- | --- |",
    statusRows,
    "",
    "## Items",
    "",
  ];
  for (const item of data.items) {
    indexLines.push(`- [${item.id}](modules/${idToSlug.get(item.id)}.md#${item.id}) — ${item.title} (${item.status}/${item.type})`);
  }
  indexLines.push("");
  const index = join(outDir, "index.md");
  writeFileSync(index, indexLines.join("\n"), "utf-8");
  return { index, modules };
}

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function nodeColor(status: string): string {
  if (status === "confirmed") return "#2e7d32";
  if (status === "under_review") return "#f9a825";
  return "#9e9e9e";
}

function renderGraphSvg(graph: NonNullable<DossierData["graph"]>): string {
  const width = 640;
  const height = 480;
  const cx = width / 2;
  const cy = height / 2;
  const types = [...new Set(graph.nodes.map((n) => n.type))].sort();
  const positions = new Map<string, { x: number; y: number }>();
  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="spec graph">`,
  );
  types.forEach((type, ringIndex) => {
    const nodes = graph.nodes.filter((n) => n.type === type).slice().sort((a, b) => a.id.localeCompare(b.id));
    const radius = 80 + ringIndex * 70;
    nodes.forEach((node, i) => {
      const angle = (2 * Math.PI * i) / nodes.length - Math.PI / 2;
      const x = cx + radius * Math.cos(angle);
      const y = cy + radius * Math.sin(angle);
      positions.set(node.id, { x, y });
      parts.push(
        `<g><title>${esc(node.id)}</title><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="8" fill="${nodeColor(node.status)}"><title>${esc(node.id)} (${esc(node.type)}, ${esc(node.status)})</title></circle></g>`,
      );
    });
  });
  for (const node of graph.nodes.slice().sort((a, b) => a.id.localeCompare(b.id))) {
    for (const edge of node.edges.slice().sort((a, b) => a.to.localeCompare(b.to))) {
      const from = positions.get(node.id);
      const to = positions.get(edge.to);
      if (!from || !to) continue;
      parts.push(
        `<line x1="${from.x.toFixed(1)}" y1="${from.y.toFixed(1)}" x2="${to.x.toFixed(1)}" y2="${to.y.toFixed(1)}" stroke="#b0bec5" stroke-width="1" />`,
      );
    }
  }
  parts.push("</svg>");
  return parts.join("\n");
}

function renderCard(item: DossierItem, breaksIf: Set<string>): string {
  const parts: string[] = [];
  const breaksAttr = breaksIf.has(item.id) ? ' data-breaks-if="1"' : "";
  parts.push(`<div class="card" id="${esc(item.id)}" data-status="${esc(item.status)}" data-type="${esc(item.type)}"${breaksAttr}>`);
  parts.push(`<h3><a class="anchor" href="#${esc(item.id)}">${esc(item.id)}</a> — ${esc(item.title)}</h3>`);
  parts.push(
    `<p class="facts"><span class="badge" style="background:${nodeColor(item.status)}">${esc(item.status)}</span> type: ${esc(item.type)} · nature: ${esc(item.nature)} · origin: ${esc(item.origin)} · confidence: ${item.confidence}</p>`,
  );
  if (item.sources.length > 0) {
    parts.push('<ul class="citations">');
    for (const source of item.sources) {
      parts.push(`<li><code>${esc(source.path)}:${source.startLine}-${source.endLine}</code> (${esc(source.certainty)}) <code>${esc(source.digest)}</code></li>`);
    }
    parts.push("</ul>");
  } else {
    parts.push('<p class="citations">no source evidence</p>');
  }
  if (item.edges.length > 0) {
    const edgeText = item.edges
      .map((e) => `${esc(e.type)} → <a href="#${esc(e.to)}">${esc(e.to)}</a>`)
      .join(", ");
    parts.push(`<p class="edges">edges: ${edgeText}</p>`);
  }
  parts.push(`<pre>${esc(item.body.trim())}</pre>`);
  parts.push("</div>");
  return parts.join("\n");
}

/** Render a single self-contained HTML file: inline CSS/JS/SVG, embedded data, no external references. */
export function renderHtmlDossier(data: DossierData): string {
  const breaksIf = new Set<string>();
  for (const item of data.items) {
    for (const edge of item.edges) {
      if (edge.type === "tested_by" || edge.type === "satisfies") breaksIf.add(edge.to);
    }
  }
  const statusOptions = Object.keys(data.counts.byStatus)
    .filter((status) => data.counts.byStatus[status as Status] > 0)
    .sort()
    .map((status) => `<option value="${esc(status)}">${esc(status)}</option>`)
    .join("\n");
  const typeOptions = Object.keys(data.counts.byType)
    .filter((type) => data.counts.byType[type as SpecType] > 0)
    .sort()
    .map((type) => `<option value="${esc(type)}">${esc(type)}</option>`)
    .join("\n");
  const statusRows = Object.entries(data.counts.byStatus)
    .filter(([, n]) => n > 0)
    .map(([status, n]) => `<tr><td>${esc(status)}</td><td>${n}</td></tr>`)
    .join("\n");

  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  const parts: string[] = [];
  parts.push("<!doctype html>");
  parts.push('<html lang="en">');
  parts.push("<head>");
  parts.push('<meta charset="utf-8">');
  parts.push(`<title>Dossier — ${esc(data.target)}</title>`);
  parts.push("<style>");
  parts.push("body{font-family:system-ui,-apple-system,sans-serif;margin:2rem auto;max-width:60rem;color:#212121}");
  parts.push(".card{border:1px solid #cfd8dc;border-radius:6px;padding:0.75rem 1rem;margin:0.75rem 0}");
  parts.push(".badge{color:#fff;border-radius:4px;padding:0.1rem 0.4rem;font-size:0.8rem}");
  parts.push("pre{white-space:pre-wrap;background:#fafafa;padding:0.5rem;border-radius:4px}");
  parts.push(".controls{display:flex;gap:0.5rem;flex-wrap:wrap;margin:1rem 0}");
  parts.push("table{border-collapse:collapse}td,th{border:1px solid #cfd8dc;padding:0.25rem 0.5rem}");
  parts.push("</style>");
  parts.push("</head>");
  parts.push("<body>");
  parts.push(`<h1>Dossier — ${esc(data.target)}</h1>`);
  parts.push(`<p>store: <code>${esc(data.storeRoot)}</code> · generated: ${esc(data.generatedAt)} · items: ${data.counts.total}</p>`);
  parts.push('<div class="controls">');
  parts.push(`<select id="f-status"><option value="">status: all</option>${statusOptions}</select>`);
  parts.push(`<select id="f-type"><option value="">type: all</option>${typeOptions}</select>`);
  parts.push('<input id="f-search" type="search" placeholder="search text">');
  parts.push('<button id="p-impl">where implemented</button>');
  parts.push('<button id="p-constraints">what constrains</button>');
  parts.push('<button id="p-breaks">what breaks if Z</button>');
  parts.push('<button id="p-reset">reset</button>');
  parts.push("</div>");
  parts.push(`<p id="count">showing ${data.counts.total}</p>`);
  parts.push(`<table><tr><th>status</th><th>count</th></tr>${statusRows}</table>`);
  if (data.graph) parts.push(renderGraphSvg(data.graph));
  for (const item of data.items) parts.push(renderCard(item, breaksIf));
  parts.push(`<script type="application/json" id="dossier-data">${json}</script>`);
  parts.push("<script>");
  parts.push("(function(){");
  parts.push("var cards=[].slice.call(document.querySelectorAll('.card'));");
  parts.push("var fs=document.getElementById('f-status'),ft=document.getElementById('f-type'),fx=document.getElementById('f-search'),cnt=document.getElementById('count');");
  parts.push("function apply(mode){var shown=0;cards.forEach(function(c){var ok=true;");
  parts.push("if(mode==='impl'){ok=c.dataset.type==='impl-note';}");
  parts.push("else if(mode==='constraints'){ok=c.dataset.type==='constraint';}");
  parts.push("else if(mode==='breaks'){ok=c.dataset.breaksIf==='1';}");
  parts.push("if(ok&&fs.value){ok=c.dataset.status===fs.value;}");
  parts.push("if(ok&&ft.value){ok=c.dataset.type===ft.value;}");
  parts.push("if(ok&&fx.value){ok=c.textContent.toLowerCase().indexOf(fx.value.toLowerCase())>=0;}");
  parts.push("c.style.display=ok?'':'none';if(ok){shown++;}});");
  parts.push("cnt.textContent='showing '+shown;}");
  parts.push("['f-status','f-type','f-search'].forEach(function(id){document.getElementById(id).addEventListener('input',function(){apply('all');});});");
  parts.push("document.getElementById('p-impl').addEventListener('click',function(){apply('impl');});");
  parts.push("document.getElementById('p-constraints').addEventListener('click',function(){apply('constraints');});");
  parts.push("document.getElementById('p-breaks').addEventListener('click',function(){apply('breaks');});");
  parts.push("document.getElementById('p-reset').addEventListener('click',function(){fs.value='';ft.value='';fx.value='';apply('all');});");
  parts.push("})();");
  parts.push("</script>");
  parts.push("</body>");
  parts.push("</html>");
  return parts.join("\n");
}
export interface ExportDossierOptions {
  /** Destination directory; required (callers own their default paths). */
  outDir?: string;
  /** Which renderings to produce; default "both". */
  format?: "md" | "html" | "both";
  /** Injected timestamp for deterministic output; default new Date().toISOString(). */
  generatedAt?: string;
}

export interface ExportDossierResult {
  data: DossierData;
  /** Absolute paths written, in render order. */
  outputs: string[];
}

/**
 * Load a spec store and render the requested format(s) into outDir.
 * Shared by the CLI script and the wg_export_dossier MCP tool.
 * Fails loudly: missing outDir, invalid format, or a store root without
 * specs/ all throw — no silent empty dossier.
 */
export function exportDossier(storeRoot: string, opts: ExportDossierOptions = {}): ExportDossierResult {
  const format = opts.format ?? "both";
  if (format !== "md" && format !== "html" && format !== "both") {
    throw new Error(`invalid format: ${opts.format} (expected md, html, or both)`);
  }
  if (!opts.outDir) throw new Error("outDir is required");
  const data = loadDossierData(storeRoot);
  data.generatedAt = opts.generatedAt ?? new Date().toISOString();
  const graphPath = join(storeRoot, "specs", "_graph", "graph.json");
  if (existsSync(graphPath)) {
    try {
      data.graph = JSON.parse(readFileSync(graphPath, "utf-8"));
    } catch {
      throw new Error(`invalid specs/_graph/graph.json in ${storeRoot}: not valid JSON`);
    }
  }
  const outDir = resolve(opts.outDir);
  mkdirSync(outDir, { recursive: true });
  const outputs: string[] = [];
  if (format === "html" || format === "both") {
    const file = join(outDir, "index.html");
    writeFileSync(file, renderHtmlDossier(data), "utf-8");
    outputs.push(file);
  }
  if (format === "md" || format === "both") {
    const md = renderMarkdownDossier(data, join(outDir, "dossier"));
    outputs.push(md.index, ...md.modules);
  }
  return { data, outputs };
}
