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
import { type DefinitionKind } from "./coverage.js";
export type MiningItem = {
    name: string;
    kind: DefinitionKind;
    startLine: number;
    endLine: number;
};
export type MiningBatch = {
    index: number;
    file: string;
    items: MiningItem[];
};
export type MiningPlan = {
    batches: MiningBatch[];
    totalGaps: number;
    batchSize: number;
};
export declare function planMining(facts: FactNode[], nodes: Array<{
    id: string;
    sources: Source[];
}>, opts?: {
    batchSize?: number;
}): MiningPlan;
