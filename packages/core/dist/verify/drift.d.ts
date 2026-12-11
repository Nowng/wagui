import type { FactNode, Source } from "../models/index.js";
export type DriftItem = {
    specId: string;
    path: string;
    kind: "changed" | "moved" | "missing";
    oldRange: [number, number];
    newRange?: [number, number];
    oldDigest?: string;
    newDigest?: string;
};
export type DriftReport = {
    clean: number;
    unverifiableIds: string[];
    drift: DriftItem[];
};
export declare function checkDrift(nodes: Array<{
    id: string;
    sources: Source[];
}>, facts: FactNode[], repoRoot: string): DriftReport;
