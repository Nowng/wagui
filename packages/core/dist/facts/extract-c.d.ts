import type { FactNode } from "../models/index.js";
/**
 * Extract facts (functions, macros, includes, degraded blocks) from one C file.
 *
 * Design rule: digest verifiability beats semantic completeness. When a
 * `#if*` block cannot be parsed reliably (contains parse errors and no
 * usable functions), the whole block degrades to a single `block` node
 * instead of being dropped or mis-parsed.
 *
 * @param absPath  Absolute path to the .c file.
 * @param repoRoot Repo root; fact `file` fields are POSIX-relative to it.
 */
export declare function extractCFacts(absPath: string, repoRoot: string): FactNode[];
