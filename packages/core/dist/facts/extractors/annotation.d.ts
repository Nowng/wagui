import type { FactNode } from "../../models/index.js";
/**
 * Example extractor: turns `/* wagui: ... *\/` comment lines into annotation facts.
 * One fact per annotation, one line each.
 */
export declare function extractAnnotations(content: string, relPath: string, absPath: string): FactNode[];
/** Convenience: extract annotations for one file, deriving relPath from repoRoot. */
export declare function extractAnnotationsFile(repoRoot: string, absPath: string): FactNode[];
