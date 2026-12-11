export type SampleOptions = {
    /** Explicit sample size; default 10% with a floor of 20. 0 disables sampling. */
    sample?: number;
    /** Seed for the deterministic shuffle; default "<unset>" (stable across days). */
    seed?: string;
};
export type FidelitySample = {
    ids: string[];
    seed: string;
    requested: number;
};
/**
 * Deterministic stratified sample for fidelity review.
 *
 * Groups nodes by module (full first-source path — per-file stratification so
 * every file is represented evenly), shuffles each group with a seeded PRNG,
 * then round-robins across groups so no module is over-represented. The same (nodes, seed) always yields the same ids, so a
 * review session can rerun the identical sample.
 */
export declare function sampleForReview(nodes: ReadonlyArray<{
    id: string;
    sources: Array<{
        path: string;
    }>;
}>, opts?: SampleOptions): FidelitySample;
