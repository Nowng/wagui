import type { FactNode } from "../models/index.js";
export type ScanOptions = {
    repoRoot: string;
    outPath?: string;
    incremental?: boolean;
    excludeDirs?: string[];
};
export type ScanResult = {
    fileCount: number;
    factCount: number;
    byLanguage: Record<string, number>;
    byKind: Record<string, number>;
    cached: number;
    outPath: string;
};
export type FactsFile = {
    generatedAt: string;
    fileCount: number;
    facts: FactNode[];
};
export declare const DEFAULT_EXCLUDES: string[];
/**
 * Walk the repository, extract facts for every registered language, and
 * write the facts file. With `incremental: true`, unchanged files (full-file
 * SHA-256 match) reuse cached facts from `.scan-cache.json`.
 */
export declare function scanRepo(opts: ScanOptions): ScanResult;
/** Read a facts file; throws a clear message on missing or invalid content. */
export declare function loadFacts(outPath: string): FactsFile;
