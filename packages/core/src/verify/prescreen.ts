/**
 * Pre-screen report renderer.
 *
 * Reproduces the structure of the hand-made review reports (e.g.
 * spike/runs/review/cjson-prescreen-2026-12-06.md) programmatically, so the
 * owner reviews a machine-generated queue instead of a re-typed one.
 *
 * Unknown discipline: nodes with `sources: []` are rendered as
 * "(no sources — unknown)" and never omitted. Checkboxes stay `- [ ]`;
 * ticking is the owner's act, applied by the agent only after an explicit
 * decision.
 */
import { basename } from "node:path";
import type { SpecNode, Status } from "../models/spec.js";

export type PrescreenReportOptions = {
  /** Keep only nodes with this status. Default: render all given nodes as-is. */
  status?: Status;
};

function moduleOf(node: SpecNode): string {
  const first = node.sources[0];
  return first ? basename(first.path) : ".";
}

function evidenceLine(node: SpecNode): string {
  if (node.sources.length === 0) {
    return "  - evidence: (no sources — unknown)";
  }
  const spans = node.sources.map((s) => `${s.path}:${s.startLine}-${s.endLine}`).join(", ");
  return `  - evidence: ${spans} (confidence ${node.confidence})`;
}

export function renderPrescreenReport(nodes: SpecNode[], opts?: PrescreenReportOptions): string {
  const filtered = opts?.status ? nodes.filter((n) => n.status === opts.status) : nodes;
  const byModule = new Map<string, SpecNode[]>();
  for (const node of filtered) {
    const mod = moduleOf(node);
    const list = byModule.get(mod);
    if (list) list.push(node);
    else byModule.set(mod, [node]);
  }
  const moduleNames = [...byModule.keys()].sort();

  const lines: string[] = [];
  lines.push("# Pre-screen report (wg-spec review queue)");
  lines.push("");
  lines.push(`- Items: ${filtered.length} (${filtered.filter((n) => n.status === "under_review").length} under_review)`);
  lines.push(`- Date: ${new Date().toISOString().slice(0, 10)}`);
  lines.push("");
  lines.push("## Summary");
  lines.push("");
  lines.push("| module | items |");
  lines.push("|---|---|");
  for (const mod of moduleNames) {
    lines.push(`| ${mod} | ${byModule.get(mod)!.length} |`);
  }
  lines.push("");
  for (const mod of moduleNames) {
    const items = [...byModule.get(mod)!].sort((a, b) => a.id.localeCompare(b.id));
    lines.push(`## ${mod} (${items.length} items)`);
    lines.push("");
    for (const node of items) {
      lines.push(`- [ ] \`${node.id}\` — ${node.title}`);
      lines.push(evidenceLine(node));
      lines.push("");
    }
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n") + "\n";
}