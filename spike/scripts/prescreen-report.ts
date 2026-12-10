#!/usr/bin/env tsx
/**
 * Pre-screen report CLI.
 *
 * Usage:
 *   tsx spike/scripts/prescreen-report.ts <storeRoot> [--status under_review] [--out <report.md>]
 *
 * Renders the review queue of the store as a markdown pre-screen report
 * (see packages/core/src/verify/prescreen.ts). `--status` filters nodes;
 * default `under_review`. Exit 2 on missing args.
 */
import { writeFileSync } from "node:fs";
import { SpecStore, renderPrescreenReport } from "../../packages/core/src/index.js";
import type { Status } from "../../packages/core/src/index.js";

const [storeRoot, ...rest] = process.argv.slice(2);
const statusIdx = rest.indexOf("--status");
const status = (statusIdx >= 0 ? rest[statusIdx + 1] : "under_review") as Status;
const outIdx = rest.indexOf("--out");
const outPath = outIdx >= 0 ? rest[outIdx + 1] : undefined;

if (!storeRoot) {
  console.error("usage: prescreen-report.ts <storeRoot> [--status under_review] [--out <report.md>]");
  process.exit(2);
}

const store = SpecStore.open(storeRoot);
const nodes = store.list().map((f) => f.node);
const report = renderPrescreenReport(nodes, { status });

if (outPath) {
  writeFileSync(outPath, report);
  console.log(`wrote ${outPath} (${nodes.filter((n) => n.status === status).length} items)`);
} else {
  process.stdout.write(report);
}