#!/usr/bin/env tsx
/**
 * Store citation gate.
 *
 * Usage:
 *   tsx spike/scripts/verify-store.ts <storeRoot> <repoRoot> [--ids <id1,id2,...>]
 *
 * Verifies every source citation of the selected nodes against the source
 * tree with checkCitation (packages/core/src/verify/citations.ts:19).
 * Nodes with zero sources are reported as `unverified` and never dropped
 * (unknown discipline).
 *
 * Output JSON: { checked, passed, unverified, failed: [...], rate }.
 * rate = passed / (passed + failed); `checked === 0` pins rate to 1 so an
 * empty selection passes trivially. Exit 1 when any citation failed.
 */
import { checkCitation, SpecStore } from "../../packages/core/src/index.js";

const [storeRoot, repoRoot, ...rest] = process.argv.slice(2);
const idsIdx = rest.indexOf("--ids");
const ids = idsIdx >= 0 ? rest[idsIdx + 1].split(",").filter(Boolean) : undefined;

if (!storeRoot || !repoRoot) {
  console.error("usage: verify-store.ts <storeRoot> <repoRoot> [--ids <id1,id2,...>]");
  process.exit(2);
}

const store = SpecStore.open(storeRoot);
let nodes = store.list().map((f) => f.node);
if (ids) {
  const wanted = new Set(ids);
  nodes = nodes.filter((n) => wanted.has(n.id));
}

let checked = 0;
let passed = 0;
let unverified = 0;
const failed: { id: string; path: string; startLine: number; endLine: number; reason?: string }[] = [];

for (const node of nodes) {
  if (node.sources.length === 0) {
    unverified += 1;
    continue;
  }
  for (const source of node.sources) {
    checked += 1;
    const result = checkCitation(source, repoRoot);
    if (result.ok) {
      passed += 1;
    } else {
      failed.push({
        id: node.id,
        path: source.path,
        startLine: source.startLine,
        endLine: source.endLine,
        reason: result.reason,
      });
    }
  }
}

const rate = checked === 0 ? 1 : passed / (passed + failed.length);
console.log(JSON.stringify({ checked, passed, unverified, failed, rate }, null, 2));
process.exit(failed.length > 0 ? 1 : 0);