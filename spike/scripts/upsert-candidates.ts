#!/usr/bin/env tsx
/**
 * Batch writer: upsert EARS spec candidates into a wagui store.
 *
 * Usage:
 *   tsx spike/scripts/upsert-candidates.ts <storeRoot> <sourceRoot> <candidates.json> [--facts <facts.json>] [--limit N] [--dry-run]
 *
 * Each item in candidates.json must be a valid SpecNode (see parseSpecNode).
 * Items are upserted with by: "agent"; per-item result lines are printed and
 * a final JSON summary { created, updated, failed: [{ id, message }] } is
 * emitted. Exit 1 if any item failed (schema or store-level rejection).
 *
 * With --facts, sources that carry an empty digest are backfilled from the
 * facts file by exact (file, startLine, endLine) match; sources with no
 * matching fact fail the item (citations must cite real facts verbatim).
 */
import { readFileSync } from "node:fs";
import { SpecStore, parseSpecNode } from "../../packages/core/src/index.js";

type Fact = { file: string; startLine: number; endLine: number; digest: string };

const [storeRoot, sourceRoot, candidatesPath, ...rest] = process.argv.slice(2);
const limitIdx = rest.indexOf("--limit");
const limit = limitIdx >= 0 ? Number(rest[limitIdx + 1]) : undefined;
const factsIdx = rest.indexOf("--facts");
const factsPath = factsIdx >= 0 ? rest[factsIdx + 1] : undefined;
const dryRun = rest.includes("--dry-run");

if (!storeRoot || !sourceRoot || !candidatesPath) {
  console.error(
    "usage: upsert-candidates.ts <storeRoot> <sourceRoot> <candidates.json> [--facts <facts.json>] [--limit N] [--dry-run]",
  );
  process.exit(2);
}

const factsRaw: unknown = factsPath ? JSON.parse(readFileSync(factsPath, "utf8")) : [];
const facts: Fact[] = Array.isArray(factsRaw)
  ? (factsRaw as Fact[])
  : ((factsRaw as { facts?: Fact[] }).facts ?? []);
const factIndex = new Map<string, string>();
for (const fact of facts) {
  factIndex.set(`${fact.file}:${fact.startLine}-${fact.endLine}`, fact.digest);
}

/** Backfill empty source digests from facts; returns error message or null. */
function backfillDigests(node: { sources: Array<{ path: string; startLine: number; endLine: number; digest: string }> }): string | null {
  for (const source of node.sources) {
    if (source.digest !== "") continue;
    const digest = factIndex.get(`${source.path}:${source.startLine}-${source.endLine}`);
    if (!digest) return `no fact matches source ${source.path}:${source.startLine}-${source.endLine}`;
    source.digest = digest;
  }
  return null;
}

const items: unknown = JSON.parse(readFileSync(candidatesPath, "utf8"));
if (!Array.isArray(items)) {
  console.error("candidates.json must be an array of SpecNode objects");
  process.exit(2);
}
const selected = limit !== undefined ? items.slice(0, limit) : items;

const store = dryRun ? null : SpecStore.open(storeRoot, { sourceRoot });
const summary = {
  created: 0,
  updated: 0,
  failed: [] as Array<{ id: string; message: string }>,
};

for (const [index, item] of selected.entries()) {
  const id = typeof (item as { id?: unknown })?.id === "string" ? (item as { id: string }).id : `#${index}`;
  try {
    const { body, ...nodeData } = item as { body?: unknown } & Record<string, unknown>;
    const backfillError = factsPath
      ? backfillDigests(nodeData as { sources: Array<{ path: string; startLine: number; endLine: number; digest: string }> })
      : null;
    if (backfillError) throw new Error(backfillError);
    const node = parseSpecNode(nodeData);
    if (store) {
      const options = body === undefined ? { by: "agent" } : { by: "agent", body: String(body) };
      const { created } = store.upsert(node, options);
      if (created) summary.created += 1;
      else summary.updated += 1;
      console.log(`${id} ${created ? "created" : "updated"}`);
    } else {
      console.log(`${id} ok (dry-run)`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    summary.failed.push({ id, message });
    console.error(`${id} FAILED: ${message}`);
  }
}

store?.close();
console.log(JSON.stringify(summary));
if (summary.failed.length > 0) process.exit(1);