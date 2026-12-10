#!/usr/bin/env tsx
/**
 * Mining backlog planner CLI.
 *
 * Usage:
 *   tsx spike/scripts/plan-mining.ts <storeRoot> [--facts <path>] [--batch-size N] [--out <plan.json>]
 *
 * Computes the coverage gaps of the store against the facts file and prints
 * a deterministic MiningPlan JSON (see packages/core/src/verify/backlog.ts).
 * Facts default to <storeRoot>/facts/facts.json. Exit 2 on missing args.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { SpecStore, loadFacts, planMining } from "../../packages/core/src/index.js";

const [storeRoot, ...rest] = process.argv.slice(2);
const factsIdx = rest.indexOf("--facts");
const factsPath = factsIdx >= 0 ? rest[factsIdx + 1] : undefined;
const batchSizeIdx = rest.indexOf("--batch-size");
const batchSize = batchSizeIdx >= 0 ? Number(rest[batchSizeIdx + 1]) : undefined;
const outIdx = rest.indexOf("--out");
const outPath = outIdx >= 0 ? rest[outIdx + 1] : undefined;

if (!storeRoot) {
  console.error(
    "usage: plan-mining.ts <storeRoot> [--facts <path>] [--batch-size N] [--out <plan.json>]",
  );
  process.exit(2);
}

const facts = loadFacts(factsPath ?? join(storeRoot, "facts", "facts.json"));
const store = SpecStore.open(storeRoot);
const nodes = store.list().map((f) => f.node);
const plan = planMining(facts.facts, nodes, batchSize !== undefined ? { batchSize } : undefined);

const json = JSON.stringify(plan, null, 2);
console.log(json);
if (outPath) writeFileSync(outPath, json + "\n");