#!/usr/bin/env tsx
/**
 * Close-run verification: fidelity sample + event audit + final drift check.
 *
 * Usage:
 *   tsx spike/scripts/close-run.ts <storeRoot> <repoRoot> [--sample N] [--seed S] [--facts <path>] [--out <close.md>]
 *
 * Prints (or writes) a `## Closing verification — <date>` markdown section
 * mirroring spike/runs/review/cjson-session-1.md. Exit 0 only when the
 * fidelity rate is 1, drift is empty, and nothing is unverifiable.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  checkCitation,
  checkDrift,
  loadFacts,
  readEvents,
  sampleForReview,
  SpecStore,
} from "../../packages/core/src/index.js";

const [storeRoot, repoRoot, ...rest] = process.argv.slice(2);
function arg(name: string): string | undefined {
  const i = rest.indexOf(name);
  return i >= 0 ? rest[i + 1] : undefined;
}

if (!storeRoot || !repoRoot) {
  console.error(
    "usage: close-run.ts <storeRoot> <repoRoot> [--sample N] [--seed S] [--facts <path>] [--out <close.md>]",
  );
  process.exit(2);
}

const sample = arg("--sample") ? Number(arg("--sample")) : undefined;
const seed = arg("--seed");
const facts = loadFacts(arg("--facts") ?? join(storeRoot, "facts", "facts.json"));
const store = SpecStore.open(storeRoot);
const nodes = store.list().map((f) => f.node);

// 1. Fidelity sample.
const fidelitySample = sampleForReview(nodes, sample !== undefined ? { sample, seed } : seed ? { seed } : undefined);
let sampled = 0;
let verified = 0;
const failing: string[] = [];
for (const id of fidelitySample.ids) {
  const node = nodes.find((n) => n.id === id);
  if (!node) continue;
  for (const source of node.sources) {
    sampled += 1;
    const result = checkCitation(source, repoRoot);
    if (result.ok) verified += 1;
    else failing.push(`${id} ${source.path}:${source.startLine}-${source.endLine} ${result.reason ?? "?"}`);
  }
}
const fidelityRate = sampled === 0 ? 0 : verified / sampled;

// 2. Event audit.
const events = readEvents(join(storeRoot, "specs", "_meta", "events.jsonl"));
const transitions = new Map<string, number>();
for (const event of events) {
  if (event.action === "transition" && event.from && event.to) {
    const key = `${event.from} → ${event.to}`;
    transitions.set(key, (transitions.get(key) ?? 0) + 1);
  }
}
const counts = store.counts();
const stillUnderReview = counts.byStatus.under_review ?? 0;

// 3. Drift.
const drift = checkDrift(nodes, facts.facts, repoRoot);

const date = new Date().toISOString().slice(0, 10);
const ok = fidelityRate === 1 && drift.drift.length === 0 && drift.unverifiableIds.length === 0;
const lines: string[] = [];
lines.push(`## Closing verification — ${date}`);
lines.push("");
lines.push(
  `- Fidelity sample: ${fidelitySample.ids.length} items seeded \`${fidelitySample.seed}\` (sampleForReview), ${verified}/${sampled} citation-verified (rate ${fidelityRate.toFixed(2)}). Sample ids: ${fidelitySample.ids.join(", ")}.`,
);
const transitionSummary = [...transitions.entries()].map(([k, v]) => `${k}: ${v}`).join("; ") || "none";
lines.push(
  `- Event audit: ${events.length} total events; transitions: ${transitionSummary}. Still under_review: ${stillUnderReview}.`,
);
lines.push(
  `- Final drift check: ${ok ? "exit 0" : "exit 1"} — {clean: ${drift.clean}, unverifiable: ${drift.unverifiableIds.length}, driftCount: ${drift.drift.length}}.`,
);
if (failing.length > 0) {
  lines.push("");
  lines.push("Failing citations:");
  for (const f of failing) lines.push(`- ${f}`);
}
if (drift.unverifiableIds.length > 0) {
  lines.push("");
  lines.push(`Unverifiable ids: ${drift.unverifiableIds.join(", ")}`);
}

const report = lines.join("\n") + "\n";
const outPath = arg("--out");
if (outPath) {
  writeFileSync(outPath, report);
  console.log(`wrote ${outPath}`);
} else {
  process.stdout.write(report);
}

if (!ok) {
  console.error(
    `close failed: rate=${fidelityRate} drift=${drift.drift.length} unverifiable=${drift.unverifiableIds.length}`,
  );
}
process.exit(ok ? 0 : 1);