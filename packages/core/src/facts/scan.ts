import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import type { FactNode } from "../models/index.js";
import { extractFacts, languagesForFile } from "./languages.js";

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

export type FactsFile = { generatedAt: string; fileCount: number; facts: FactNode[] };

type CacheEntry = { sha256: string; facts: FactNode[] };

export const DEFAULT_EXCLUDES = [".git", "node_modules", "dist", "build", "specs", "facts", ".wagui"];

function toPosix(path: string): string {
  return path.split("\\").join("/");
}

function collectFiles(dir: string, repoRoot: string, excludes: Set<string>, acc: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (excludes.has(entry.name)) continue;
      collectFiles(join(dir, entry.name), repoRoot, excludes, acc);
    } else if (entry.isFile()) {
      acc.push(relative(repoRoot, join(dir, entry.name)).split("\\").join("/"));
    }
  }
}

function sha256OfFile(absPath: string): string {
  return createHash("sha256").update(readFileSync(absPath)).digest("hex");
}

function loadCache(cachePath: string): Record<string, CacheEntry> {
  if (!existsSync(cachePath)) return {};
  try {
    const parsed = JSON.parse(readFileSync(cachePath, "utf-8")) as Record<string, CacheEntry>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Walk the repository, extract facts for every registered language, and
 * write the facts file. With `incremental: true`, unchanged files (full-file
 * SHA-256 match) reuse cached facts from `.scan-cache.json`.
 */
export function scanRepo(opts: ScanOptions): ScanResult {
  const { repoRoot, incremental = false, excludeDirs = [] } = opts;
  const outPath = opts.outPath ?? join(repoRoot, "facts", "facts.json");
  const excludes = new Set([...DEFAULT_EXCLUDES, ...excludeDirs]);
  const cachePath = join(dirname(outPath), ".scan-cache.json");
  const cache = loadCache(cachePath);
  const nextCache: Record<string, CacheEntry> = {};

  const relPaths: string[] = [];
  collectFiles(repoRoot, repoRoot, excludes, relPaths);
  relPaths.sort();

  const facts: FactNode[] = [];
  const byLanguage: Record<string, number> = {};
  const byKind: Record<string, number> = {};
  let fileCount = 0;
  let cached = 0;

  for (const rel of relPaths) {
    const spec = languagesForFile(rel);
    if (!spec) continue;
    fileCount += 1;
    const absPath = join(repoRoot, rel);
    let fileFacts: FactNode[];
    if (incremental) {
      const sha = sha256OfFile(absPath);
      const hit = cache[rel];
      if (hit && hit.sha256 === sha) {
        fileFacts = hit.facts;
        cached += 1;
      } else {
        fileFacts = extractFacts(absPath, repoRoot, spec);
      }
      nextCache[rel] = { sha256: sha256OfFile(absPath), facts: fileFacts };
    } else {
      fileFacts = extractFacts(absPath, repoRoot, spec);
    }
    for (const fact of fileFacts) {
      byLanguage[spec.id] = (byLanguage[spec.id] ?? 0) + 1;
      byKind[fact.kind] = (byKind[fact.kind] ?? 0) + 1;
    }
    facts.push(...fileFacts);
  }

  mkdirSync(dirname(outPath), { recursive: true });
  const payload: FactsFile = { generatedAt: new Date().toISOString(), fileCount, facts };
  writeFileSync(outPath, JSON.stringify(payload, null, 2));
  writeFileSync(cachePath, JSON.stringify(nextCache));

  return { fileCount, factCount: facts.length, byLanguage, byKind, cached, outPath };
}

/** Read a facts file; throws a clear message on missing or invalid content. */
export function loadFacts(outPath: string): FactsFile {
  if (!existsSync(outPath)) {
    throw new Error(`facts file not found: ${outPath}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(outPath, "utf-8"));
  } catch {
    throw new Error(`invalid facts file (not valid JSON): ${outPath}`);
  }
  const file = parsed as Partial<FactsFile>;
  if (!file || typeof file !== "object" || !Array.isArray(file.facts) || typeof file.fileCount !== "number") {
    throw new Error(`invalid facts file (missing generatedAt/fileCount/facts): ${outPath}`);
  }
  return file as FactsFile;
}