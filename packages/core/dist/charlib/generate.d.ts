import { type CharRecord } from "./index.js";
export type GenOptions = {
    seed: number;
    max: number;
};
/**
 * Constant stdin sample pool (≥8 lines incl. the empty line and lines with
 * regex metacharacters). Never read from the environment — determinism.
 */
export declare const STDIN_SAMPLE_POOL: readonly string[];
/**
 * Extract sed regexes + flag characters from all markdown specs under
 * specsDir (recursive). Deduped and lexicographically sorted so the output
 * is stable regardless of filesystem iteration order.
 */
export declare function extractVocabulary(specsDir: string): {
    regexes: string[];
    flags: string[];
};
/**
 * Bounded seeded case generation: shuffle-sample the (regex × flag-choice)
 * pool, cycle when max exceeds pool size, pair with a seeded stdin pick
 * from the constant pool. Script shape: s<delim><regex><delim>Y<delim><flag>
 * (constant replacement "Y" — the oracle records behavior, not intent).
 */
export declare function generateCases(vocab: {
    regexes: string[];
    flags: string[];
}, opts: GenOptions): {
    argv: string[];
    stdin: string;
}[];
/**
 * Build the corpus: extract vocabulary from specsDir, generate cases, run
 * each against the reference binary sequentially (deterministic order), and
 * assemble CharRecords. Throws if the binary cannot be spawned.
 */
export declare function buildCorpus(specsDir: string, opts: GenOptions, binary: string): Promise<CharRecord[]>;
