import { z } from "zod";
import { type FactNode } from "../models/index.js";
/** Declares an external extractor: a command that reads JSON on stdin and prints FactNode[] on stdout. */
export declare const ExtractorManifestSchema: z.ZodObject<{
    name: z.ZodString;
    languages: z.ZodArray<z.ZodString, "many">;
    command: z.ZodString;
    args: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    description: z.ZodDefault<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    name: string;
    languages: string[];
    command: string;
    args: string[];
    description: string;
}, {
    name: string;
    languages: string[];
    command: string;
    args?: string[] | undefined;
    description?: string | undefined;
}>;
export type ExtractorManifest = z.infer<typeof ExtractorManifestSchema>;
/** Input shape accepted by runExtractor: defaults filled in by the schema, optional here. */
export type ExtractorManifestInput = Omit<ExtractorManifest, "args" | "description"> & {
    args?: string[];
    description?: string;
};
/**
 * Run an external extractor. Input JSON `{ repoRoot, files }` goes to stdin;
 * stdout must be a FactNode[] array. Throws loudly on any failure.
 */
export declare function runExtractor(manifest: ExtractorManifestInput, opts: {
    repoRoot: string;
    files: string[];
}): FactNode[];
/** Recursively collect POSIX-relative paths of files matching a predicate, skipping DEFAULT_EXCLUDES dirs. */
export declare function collectFiles(repoRoot: string, matches: (relPath: string) => boolean): string[];
export type ScanWithExtractorResult = {
    fileCount: number;
    factCount: number;
    outPath: string;
};
/**
 * Run an external extractor over a collected file set and persist a
 * FactsFile (loadFacts-compatible). Files are passed to the extractor as
 * absolute paths; fact `file` fields are expected repo-root-relative.
 * Facts are sorted deterministically by (file, startLine, name).
 */
export declare function scanWithExtractor(repoRoot: string, manifest: ExtractorManifestInput, opts?: {
    outPath?: string;
    matches?: (relPath: string) => boolean;
}): ScanWithExtractorResult;
