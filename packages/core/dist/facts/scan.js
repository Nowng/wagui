import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { extractFacts, languagesForFile } from "./languages.js";
export const DEFAULT_EXCLUDES = [".git", "node_modules", "dist", "build", "specs", "facts", ".wagui"];
function toPosix(path) {
    return path.split("\\").join("/");
}
function collectFiles(dir, repoRoot, excludes, acc) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
            if (excludes.has(entry.name))
                continue;
            collectFiles(join(dir, entry.name), repoRoot, excludes, acc);
        }
        else if (entry.isFile()) {
            acc.push(relative(repoRoot, join(dir, entry.name)).split("\\").join("/"));
        }
    }
}
function sha256OfFile(absPath) {
    return createHash("sha256").update(readFileSync(absPath)).digest("hex");
}
function loadCache(cachePath) {
    if (!existsSync(cachePath))
        return {};
    try {
        const parsed = JSON.parse(readFileSync(cachePath, "utf-8"));
        return parsed && typeof parsed === "object" ? parsed : {};
    }
    catch {
        return {};
    }
}
/**
 * Walk the repository, extract facts for every registered language, and
 * write the facts file. With `incremental: true`, unchanged files (full-file
 * SHA-256 match) reuse cached facts from `.scan-cache.json`.
 */
export function scanRepo(opts) {
    const { repoRoot, incremental = false, excludeDirs = [] } = opts;
    const outPath = opts.outPath ?? join(repoRoot, "facts", "facts.json");
    const excludes = new Set([...DEFAULT_EXCLUDES, ...excludeDirs]);
    const cachePath = join(dirname(outPath), ".scan-cache.json");
    const cache = loadCache(cachePath);
    const nextCache = {};
    const relPaths = [];
    collectFiles(repoRoot, repoRoot, excludes, relPaths);
    relPaths.sort();
    const facts = [];
    const byLanguage = {};
    const byKind = {};
    let fileCount = 0;
    let cached = 0;
    for (const rel of relPaths) {
        const spec = languagesForFile(rel);
        if (!spec)
            continue;
        fileCount += 1;
        const absPath = join(repoRoot, rel);
        let fileFacts;
        if (incremental) {
            const sha = sha256OfFile(absPath);
            const hit = cache[rel];
            if (hit && hit.sha256 === sha) {
                fileFacts = hit.facts;
                cached += 1;
            }
            else {
                fileFacts = extractFacts(absPath, repoRoot, spec);
            }
            nextCache[rel] = { sha256: sha256OfFile(absPath), facts: fileFacts };
        }
        else {
            fileFacts = extractFacts(absPath, repoRoot, spec);
        }
        for (const fact of fileFacts) {
            byLanguage[spec.id] = (byLanguage[spec.id] ?? 0) + 1;
            byKind[fact.kind] = (byKind[fact.kind] ?? 0) + 1;
        }
        facts.push(...fileFacts);
    }
    mkdirSync(dirname(outPath), { recursive: true });
    const payload = { generatedAt: new Date().toISOString(), fileCount, facts };
    writeFileSync(outPath, JSON.stringify(payload, null, 2));
    writeFileSync(cachePath, JSON.stringify(nextCache));
    return { fileCount, factCount: facts.length, byLanguage, byKind, cached, outPath };
}
/** Read a facts file; throws a clear message on missing or invalid content. */
export function loadFacts(outPath) {
    if (!existsSync(outPath)) {
        throw new Error(`facts file not found: ${outPath}`);
    }
    let parsed;
    try {
        parsed = JSON.parse(readFileSync(outPath, "utf-8"));
    }
    catch {
        throw new Error(`invalid facts file (not valid JSON): ${outPath}`);
    }
    const file = parsed;
    if (!file || typeof file !== "object" || !Array.isArray(file.facts) || typeof file.fileCount !== "number") {
        throw new Error(`invalid facts file (missing generatedAt/fileCount/facts): ${outPath}`);
    }
    return file;
}
