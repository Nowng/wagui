import type { Citation, SpecCandidate } from "../models/index.js";
export type CitationCheck = {
    citation: Citation;
    ok: boolean;
    reason?: "missing_file" | "line_range" | "digest_mismatch";
};
export type CandidateVerdict = {
    candidateId: string;
    /** `unverified` = 0 resolvable sources. Such verdicts are kept in results, never dropped. */
    status: "verified" | "unverified";
    checks: CitationCheck[];
};
export declare function checkCitation(citation: Citation, repoRoot: string): CitationCheck;
/**
 * Verify every candidate against the repository.
 *
 * Unknown discipline: a candidate with 0 resolvable sources gets status
 * `unverified` and is still returned — it is never silently dropped.
 */
export declare function verifyCandidates(candidates: SpecCandidate[], repoRoot: string): CandidateVerdict[];
/** Passed = candidates with ≥1 ok source. `unverified` counts toward total, never toward passed. */
export declare function passRate(verdicts: CandidateVerdict[]): {
    passed: number;
    total: number;
    rate: number;
};
