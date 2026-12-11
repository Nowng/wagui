import type { FactNode, Source } from "../models/index.js";
export type DefinitionKind = "function" | "macro" | "class";
export type CoverageGap = {
    path: string;
    kind: DefinitionKind;
    name: string;
    startLine: number;
    endLine: number;
};
export type CoverageModule = {
    covered: number;
    total: number;
};
export type CoverageReport = {
    denominator: number;
    covered: number;
    gaps: CoverageGap[];
    byModule: Record<string, CoverageModule>;
};
export declare function computeCoverage(facts: FactNode[], nodes: Array<{
    id: string;
    sources: Source[];
}>, opts?: {
    module?: string;
    kind?: DefinitionKind;
}): CoverageReport;
