#!/usr/bin/env tsx
/**
 * External extractor CLI (thin scanWithExtractor wrapper).
 *
 * Usage:
 *   tsx spike/scripts/extract-external.ts <repoRoot> --extractor <manifest.json> [--out <facts.json>] [--ext .py]
 *
 * Loads the extractor manifest JSON, scans repoRoot for source files
 * (--ext, default ".py" via the core default), runs the extractor, and
 * writes the facts file (default <repoRoot>/facts/facts.json). Prints the
 * scan result JSON. Relative manifest `args` resolve against the current
 * working directory. Exit 2 on missing args.
 */
import { readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { scanWithExtractor, type ExtractorManifestInput } from "../../packages/core/src/index.js";

const [repoRoot, ...rest] = process.argv.slice(2);
const extractorIdx = rest.indexOf("--extractor");
const extractorPath = extractorIdx >= 0 ? rest[extractorIdx + 1] : undefined;
const outIdx = rest.indexOf("--out");
const outPath = outIdx >= 0 ? rest[outIdx + 1] : undefined;
const extIdx = rest.indexOf("--ext");
const ext = extIdx >= 0 ? rest[extIdx + 1] : undefined;

if (!repoRoot || !extractorPath) {
  console.error(
    "usage: extract-external.ts <repoRoot> --extractor <manifest.json> [--out <facts.json>] [--ext .py]",
  );
  process.exit(2);
}

const manifest = JSON.parse(readFileSync(resolve(extractorPath), "utf-8")) as ExtractorManifestInput;
// spawnSync inherits this process's cwd, so pin relative args to absolute.
manifest.args = (manifest.args ?? []).map((a) => (isAbsolute(a) ? a : resolve(a)));

// Pin repoRoot to absolute: scanWithExtractor hands the extractor paths already
// joined with repoRoot, and a relative repoRoot would double them downstream.
const result = scanWithExtractor(resolve(repoRoot), manifest, {
  ...(outPath !== undefined ? { outPath } : {}),
  ...(ext !== undefined && ext !== ".py" ? { matches: (p: string) => p.endsWith(ext) } : {}),
});
console.log(JSON.stringify(result, null, 2));