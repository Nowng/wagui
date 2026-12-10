/**
 * Mining backlog planner: turns the coverage gaps of a store into a
 * deterministic, file-grouped mining plan.
 *
 * The plan is the agent's work queue: each batch is at most `batchSize`
 * items, never mixes files, and the same (facts, nodes) input always
 * produces the identical plan — so a resumed run re-mines nothing that
 * was already decided.
 */
import type { FactNode, Source } from "../models/index.js";
import { computeCoverage, type DefinitionKind } from "./coverage.js";

export type MiningItem = { name: string; kind: DefinitionKind; startLine: number; endLine: number };
export type MiningBatch = { index: number; file: string; items: MiningItem[] };
export type MiningPlan = { batches: MiningBatch[]; totalGaps: number; batchSize: number };

export function planMining(
  facts: FactNode[],
  nodes: Array<{ id: string; sources: Source[] }>,
  opts?: { batchSize?: number },
): MiningPlan {
  const batchSize = opts?.batchSize ?? 40;
  const gaps = computeCoverage(facts, nodes).gaps;

  const byPath = new Map<string, typeof gaps>();
  for (const gap of gaps) {
    const list = byPath.get(gap.path) ?? [];
    list.push(gap);
    byPath.set(gap.path, list);
  }

  const batches: MiningBatch[] = [];
  let index = 0;
  for (const file of [...byPath.keys()].sort()) {
    const items = byPath
      .get(file)!
      .sort((a, b) => a.startLine - b.startLine)
      .map(({ name, kind, startLine, endLine }) => ({ name, kind, startLine, endLine }));
    for (let i = 0; i < items.length; i += batchSize) {
      batches.push({ index: index++, file, items: items.slice(i, i + batchSize) });
    }
  }

  return { batches, totalGaps: gaps.length, batchSize };
}