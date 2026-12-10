import path from "node:path";
import type { FactNode, Source } from "../models/index.js";

export type DefinitionKind = "function" | "macro" | "class";
const DEFINITION_KINDS: ReadonlySet<string> = new Set(["function", "macro", "class"]);

export type CoverageGap = {
  path: string;
  kind: DefinitionKind;
  name: string;
  startLine: number;
  endLine: number;
};

export type CoverageModule = { covered: number; total: number };

export type CoverageReport = {
  denominator: number;
  covered: number;
  gaps: CoverageGap[];
  byModule: Record<string, CoverageModule>;
};

export function computeCoverage(
  facts: FactNode[],
  nodes: Array<{ id: string; sources: Source[] }>,
  opts?: { module?: string; kind?: DefinitionKind },
): CoverageReport {
  const cited = new Set<string>();
  for (const node of nodes) {
    for (const s of node.sources) {
      cited.add(`${s.path}:${s.startLine}-${s.endLine}`);
    }
  }

  const denominatorFacts = facts.filter((f) => {
    if (!DEFINITION_KINDS.has(f.kind)) return false;
    if (opts?.kind && f.kind !== opts.kind) return false;
    if (opts?.module && path.basename(f.file) !== opts.module) return false;
    return true;
  });

  const gaps: CoverageGap[] = [];
  const byModule: Record<string, CoverageModule> = {};

  for (const f of denominatorFacts) {
    const mod = path.basename(f.file);
    const bucket = (byModule[mod] ??= { covered: 0, total: 0 });
    bucket.total++;
    const key = `${f.file}:${f.startLine}-${f.endLine}`;
    if (cited.has(key)) {
      bucket.covered++;
    } else {
      gaps.push({
        path: f.file,
        kind: f.kind as DefinitionKind,
        name: f.name,
        startLine: f.startLine,
        endLine: f.endLine,
      });
    }
  }

  return {
    denominator: denominatorFacts.length,
    covered: denominatorFacts.length - gaps.length,
    gaps,
    byModule,
  };
}