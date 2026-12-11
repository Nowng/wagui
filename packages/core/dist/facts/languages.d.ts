import type { FactNode } from "../models/facts.js";
export type LanguageId = "c" | "cpp" | "javascript" | "typescript" | "python" | "go" | "java" | "rust" | "bash" | "php" | "ruby" | "verilog" | "perl";
export interface LanguageSpec {
    id: LanguageId;
    extensions: string[];
    grammarPackage: string;
    /** Tree-sitter query source, loaded from queries/<id>.scm. */
    query: string;
    /** Named export of the grammar package to use; undefined = the module itself. */
    grammarExport?: string;
}
export declare const LANGUAGE_REGISTRY: Record<LanguageId, LanguageSpec>;
/** Resolve a language by file name (extension match, case-insensitive). */
export declare function languagesForFile(fileName: string): LanguageSpec | undefined;
/** Grammar packages whose Node binding is ESM-with-top-level-await and cannot be `require`d. */
export declare const ESM_GRAMMAR_IDS: LanguageId[];
/**
 * Fill `grammarCache` for ESM-only grammars via dynamic import, so the sync
 * extraction path (`loadGrammar`/`extractFacts`) keeps working unchanged.
 * Fail-fast: a descriptive Error beats silently skipping files (Phase 5.5 lesson).
 */
export declare function preloadGrammars(ids?: LanguageId[]): Promise<void>;
/**
 * Extract verifiable facts from a source file using a language's tree-sitter
 * grammar and query. Same discipline as extract-c.ts: line ranges come from
 * the parse tree, digests are recomputed from the real file, ids are
 * `kind:name:startLine`.
 */
export declare function extractFacts(absPath: string, repoRoot: string, spec: LanguageSpec): FactNode[];
