/**
 * Spike extraction CLI — all registered v1 languages.
 *
 * Usage: tsx spike/scripts/extract.ts <sourceDir> <repoRoot> --out <facts.json> [--lang <id>]
 *
 * Dispatch per file:
 *   - `.c` files  -> extractCFacts (dedicated path: declarator naming,
 *                    macro/include captures; keeps curl behavior identical)
 *   - everything else -> generic extractFacts with the file's registry spec
 *                    (languagesForFile: cpp/js/ts/python/go/java)
 * --lang <id> restricts extraction to a single registered language.
 *
 * The aggregate is validated with parseFacts, written to --out, and
 * per-file timing (ms) + fact counts go to stderr.
 */
import { mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { extractCFacts } from "../../packages/core/src/facts/extract-c.js";
import {
  LANGUAGE_REGISTRY,
  languagesForFile,
  extractFacts,
} from "../../packages/core/src/facts/languages.js";
import type { FactNode } from "../../packages/core/src/models/index.js";
import { parseFacts } from "../../packages/core/src/models/index.js";

const [sourceDir, repoRoot, ...rest] = process.argv.slice(2);
const outFlagIndex = rest.indexOf("--out");
if (!sourceDir || !repoRoot || outFlagIndex === -1) {
  console.error(
    "usage: extract.ts <sourceDir> <repoRoot> --out <facts.json> [--lang <id>]"
  );
  process.exit(2);
}
const outPath = rest[outFlagIndex + 1];
if (!outPath) {
  console.error("missing value for --out");
  process.exit(2);
}
const langFlagIndex = rest.indexOf("--lang");
const langFilter = langFlagIndex === -1 ? undefined : rest[langFlagIndex + 1];
if (langFilter && !(langFilter in LANGUAGE_REGISTRY)) {
  console.error(
    `unknown language '${langFilter}'; registered: ${Object.keys(LANGUAGE_REGISTRY).join(", ")}`
  );
  process.exit(2);
}

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (entry === "node_modules" || entry === ".git") continue;
      out.push(...collectSourceFiles(full));
    } else if (languagesForFile(entry)) {
      out.push(full);
    }
  }
  return out.sort();
}

const files = collectSourceFiles(sourceDir).filter((f) => {
  if (!langFilter) return true;
  return languagesForFile(f)?.id === langFilter;
});

const allFacts: FactNode[] = [];
const timings: { file: string; ms: number; count: number }[] = [];

for (const file of files) {
  const t0 = performance.now();
  const spec = languagesForFile(file)!;
  // C keeps its dedicated, richer extractor; other languages use the
  // generic tree-sitter path.
  const facts =
    spec.id === "c" && extname(file) === ".c"
      ? extractCFacts(file, repoRoot)
      : extractFacts(file, repoRoot, spec);
  const ms = performance.now() - t0;
  timings.push({ file: relative(repoRoot, file), ms: Math.round(ms * 10) / 10, count: facts.length });
  allFacts.push(...facts);
  console.error(`${timings[timings.length - 1].file}: ${facts.length} facts in ${ms.toFixed(1)}ms`);
}

// Validate the aggregate shape before writing.
const validated = parseFacts(allFacts);
mkdirSync(join(outPath, ".."), { recursive: true });
writeFileSync(outPath, JSON.stringify(validated, null, 2) + "\n");
console.error(`wrote ${validated.length} facts to ${outPath}`);