import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { z } from "zod";
import { parseFacts, type FactNode } from "../models/index.js";
import { DEFAULT_EXCLUDES } from "./scan.js";

/** Declares an external extractor: a command that reads JSON on stdin and prints FactNode[] on stdout. */
export const ExtractorManifestSchema = z.object({
  name: z.string().min(1),
  languages: z.array(z.string().min(1)).min(1),
  command: z.string().min(1),
  args: z.array(z.string()).default([]),
  description: z.string().default(""),
});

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
export function runExtractor(
  manifest: ExtractorManifestInput,
  opts: { repoRoot: string; files: string[] },
): FactNode[] {
  const args = manifest.args ?? [];
  const result = spawnSync(manifest.command, args, {
    input: JSON.stringify({ repoRoot: opts.repoRoot, files: opts.files }),
    encoding: "utf-8",
  });
  if (result.error || result.status !== 0) {
    const detail = result.error?.message || result.stderr?.trim() || `exit ${result.status}`;
    throw new Error(`extractor ${manifest.name} failed: ${detail}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(result.stdout);
  } catch (error) {
    throw new Error(`extractor ${manifest.name} failed: unparseable stdout: ${(error as Error).message}`);
  }
  try {
    return parseFacts(parsed);
  } catch (error) {
    throw new Error(`extractor ${manifest.name} failed: invalid facts: ${(error as Error).message}`);
  }
}

/** Recursively collect POSIX-relative paths of files matching a predicate, skipping DEFAULT_EXCLUDES dirs. */
export function collectFiles(repoRoot: string, matches: (relPath: string) => boolean): string[] {
  const excludes = new Set(DEFAULT_EXCLUDES);
  const acc: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (excludes.has(entry.name)) continue;
        walk(join(dir, entry.name));
      } else if (entry.isFile()) {
        const rel = relative(repoRoot, join(dir, entry.name)).split("\\").join("/");
        if (matches(rel)) acc.push(rel);
      }
    }
  };
  walk(repoRoot);
  return acc.sort();
}

export type ScanWithExtractorResult = { fileCount: number; factCount: number; outPath: string };

/**
 * Run an external extractor over a collected file set and persist a
 * FactsFile (loadFacts-compatible). Files are passed to the extractor as
 * absolute paths; fact `file` fields are expected repo-root-relative.
 * Facts are sorted deterministically by (file, startLine, name).
 */
export function scanWithExtractor(
  repoRoot: string,
  manifest: ExtractorManifestInput,
  opts?: { outPath?: string; matches?: (relPath: string) => boolean },
): ScanWithExtractorResult {
  const matches = opts?.matches ?? ((relPath: string) => relPath.endsWith(".py"));
  const files = collectFiles(repoRoot, matches);
  const facts = runExtractor(manifest, { repoRoot, files: files.map((f) => join(repoRoot, f)) });
  const sorted = [...facts].sort((a, b) => {
    if (a.file !== b.file) return a.file < b.file ? -1 : 1;
    if (a.startLine !== b.startLine) return a.startLine - b.startLine;
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });
  const outPath = opts?.outPath ?? join(repoRoot, "facts", "facts.json");
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify({ generatedAt: new Date().toISOString(), fileCount: files.length, facts: sorted }, null, 2));
  return { fileCount: files.length, factCount: sorted.length, outPath };
}