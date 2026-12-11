import type { Source } from "../models/index.js";
import { type CitationCheck } from "./citations.js";
export type SpecSourceVerdict = {
    specId: string;
    /** `unverified` = 0 resolvable sources. Such verdicts are kept, never dropped. */
    status: "verified" | "unverified";
    checks: CitationCheck[];
};
export type SpecPassRate = {
    passed: number;
    total: number;
    rate: number;
};
/** Verify every source of a spec node against the repository. */
export declare function verifySpecSources(sources: Source[], repoRoot: string): CitationCheck[];
/** True only when at least one source exists and all of them verify. */
export declare function allSourcesVerified(checks: CitationCheck[]): boolean;
export declare function verifySpecNodeSources(node: {
    id: string;
    sources: Source[];
}, repoRoot: string): SpecSourceVerdict;
/**
 * Store-level pass rate. Every node counts; nodes with no sources count as
 * unverified (unknown discipline — they are never silently excluded).
 */
export declare function verifyStoreSpecs(nodes: Array<{
    id: string;
    sources: Source[];
}>, repoRoot: string): {
    verdicts: SpecSourceVerdict[];
    passRate: SpecPassRate;
};
