import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { z } from "zod";
import { parseFacts } from "../models/index.js";
import { DEFAULT_EXCLUDES } from "./scan.js";
/** Declares an external extractor: a command that reads JSON on stdin and prints FactNode[] on stdout. */
export const ExtractorManifestSchema = z.object({
    name: z.string().min(1),
    languages: z.array(z.string().min(1)).min(1),
    command: z.string().min(1),
    args: z.array(z.string()).default([]),
    description: z.string().default(""),
});
/**
 * Run an external extractor. Input JSON `{ repoRoot, files }` goes to stdin;
 * stdout must be a FactNode[] array. Throws loudly on any failure.
 */
export function runExtractor(manifest, opts) {
    const args = manifest.args ?? [];
    const result = spawnSync(manifest.command, args, {
        input: JSON.stringify({ repoRoot: opts.repoRoot, files: opts.files }),
        encoding: "utf-8",
    });
    if (result.error || result.status !== 0) {
        const detail = result.error?.message || result.stderr?.trim() || `exit ${result.status}`;
        throw new Error(`extractor ${manifest.name} failed: ${detail}`);
    }
    let parsed;
    try {
        parsed = JSON.parse(result.stdout);
    }
    catch (error) {
        throw new Error(`extractor ${manifest.name} failed: unparseable stdout: ${error.message}`);
    }
    try {
        return parseFacts(parsed);
    }
    catch (error) {
        throw new Error(`extractor ${manifest.name} failed: invalid facts: ${error.message}`);
    }
}
/** Recursively collect POSIX-relative paths of files matching a predicate, skipping DEFAULT_EXCLUDES dirs. */
export function collectFiles(repoRoot, matches) {
    const excludes = new Set(DEFAULT_EXCLUDES);
    const acc = [];
    const walk = (dir) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            if (entry.isDirectory()) {
                if (excludes.has(entry.name))
                    continue;
                walk(join(dir, entry.name));
            }
            else if (entry.isFile()) {
                const rel = relative(repoRoot, join(dir, entry.name)).split("\\").join("/");
                if (matches(rel))
                    acc.push(rel);
            }
        }
    };
    walk(repoRoot);
    return acc.sort();
}
/**
 * Run an external extractor over a collected file set and persist a
 * FactsFile (loadFacts-compatible). Files are passed to the extractor as
 * absolute paths; fact `file` fields are expected repo-root-relative.
 * Facts are sorted deterministically by (file, startLine, name).
 */
export function scanWithExtractor(repoRoot, manifest, opts) {
    const matches = opts?.matches ?? ((relPath) => relPath.endsWith(".py"));
    const files = collectFiles(repoRoot, matches);
    const facts = runExtractor(manifest, { repoRoot, files: files.map((f) => join(repoRoot, f)) });
    const sorted = [...facts].sort((a, b) => {
        if (a.file !== b.file)
            return a.file < b.file ? -1 : 1;
        if (a.startLine !== b.startLine)
            return a.startLine - b.startLine;
        return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
    });
    const outPath = opts?.outPath ?? join(repoRoot, "facts", "facts.json");
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, JSON.stringify({ generatedAt: new Date().toISOString(), fileCount: files.length, facts: sorted }, null, 2));
    return { fileCount: files.length, factCount: sorted.length, outPath };
}
