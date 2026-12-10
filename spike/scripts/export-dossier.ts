#!/usr/bin/env tsx
/**
 * export-dossier.ts — render a spec store into a portable dossier.
 *
 * Usage:
 *   tsx spike/scripts/export-dossier.ts <storeRoot> [--out <dir>] [--format md|html|both] [--generated-at <ISO>]
 *
 * Defaults: --out = <repoRoot>/spike/runs/dossier/<basename(storeRoot)>; --format = both.
 * --format both writes:
 *   <out>/index.html
 *   <out>/dossier/index.md
 *   <out>/dossier/modules/*.md
 *   <out>/README.md   (regeneration command + store sha — anti-dossier-rot)
 *
 * Optional: if <storeRoot>/specs/_graph/graph.json exists it is embedded as the
 * HTML dossier's inline SVG graph; otherwise the graph section is skipped. A
 * malformed graph.json is a loud failure (exit 2), never a silent skip.
 * Exit 2 on missing/invalid args or an invalid store root (loud message).
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { exportDossier } from "../../packages/core/src/index.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const [storeArg, ...rest] = process.argv.slice(2);
function arg(name: string): string | undefined {
  const i = rest.indexOf(name);
  return i >= 0 ? rest[i + 1] : undefined;
}

const usage =
  "usage: export-dossier.ts <storeRoot> [--out <dir>] [--format md|html|both] [--generated-at <ISO>]";
if (!storeArg) {
  console.error(usage);
  process.exit(2);
}
const format = arg("--format") ?? "both";
if (!["md", "html", "both"].includes(format)) {
  console.error(usage);
  process.exit(2);
}

const storeRoot = resolve(storeArg);
const target = basename(storeRoot);
const outDir = resolve(arg("--out") ?? join(repoRoot, "spike", "runs", "dossier", target));

let result;
try {
  result = exportDossier(storeRoot, {
    outDir,
    format,
    ...(arg("--generated-at") !== undefined ? { generatedAt: arg("--generated-at") } : {}),
  });
} catch (err) {
  console.error((err as Error).message);
  process.exit(2);
}
const { data } = result;
const outputs = [...result.outputs];

let storeSha = "unknown";
try {
  storeSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf-8" }).trim();
} catch {
  /* keep "unknown" */
}
const regenCmd = `npx tsx spike/scripts/export-dossier.ts ${relative(repoRoot, storeRoot) || "."} --format ${format} --generated-at ${data.generatedAt}`;
const readme = join(outDir, "README.md");
writeFileSync(
  readme,
  `# Dossier — ${target}\n\nRegenerate with:\n\n    ${regenCmd}\n\n- Store HEAD: ${storeSha}\n- Generated: ${data.generatedAt}\n- Items: ${data.counts.total}\n`,
  "utf-8",
);
outputs.push(readme);

const statusCounts = Object.entries(data.counts.byStatus)
  .filter(([, n]) => n > 0)
  .sort()
  .map(([status, n]) => `${status}=${n}`)
  .join(" ");
console.log(`${data.counts.total} items (${statusCounts})`);
for (const out of outputs) console.log(out);