/**
 * Spike verification CLI.
 *
 * Usage:
 *   tsx spike/scripts/verify.ts <candidates.json> <repoRoot> [--backfill-digest <facts.json>]
 *
 * Backfill mode: for each candidate source, find the FactNode with the same
 * path and maximum line-range overlap, and copy its digest into the source.
 * The host model must never invent digests — the tool backfills them from
 * extractor ground truth. Sources that match no fact keep an empty digest
 * and fail verification (digest_mismatch).
 *
 * Prints a JSON summary { passRate, failed } and exits nonzero when
 * rate < 0.9 (the mechanical go/no-go criterion).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { FactNode } from "../../packages/core/src/models/index.js";
import { parseCandidates } from "../../packages/core/src/models/index.js";
import { verifyCandidates, passRate } from "../../packages/core/src/verify/citations.js";

const args = process.argv.slice(2);
const positional = args.filter((a) => !a.startsWith("--"));
const backfillIdx = args.indexOf("--backfill-digest");

const [candidatesPath, repoRoot] = positional;
if (!candidatesPath || !repoRoot) {
  console.error("usage: verify.ts <candidates.json> <repoRoot> [--backfill-digest <facts.json>]");
  process.exit(2);
}
const factsPath = backfillIdx === -1 ? null : args[backfillIdx + 1];
if (backfillIdx !== -1 && !factsPath) {
  console.error("missing value for --backfill-digest");
  process.exit(2);
}

const candidates = parseCandidates(JSON.parse(readFileSync(candidatesPath, "utf-8")));

if (factsPath) {
  const facts: FactNode[] = JSON.parse(readFileSync(factsPath, "utf-8"));
  for (const candidate of candidates) {
    for (const source of candidate.sources) {
      let best: FactNode | null = null;
      let bestOverlap = 0;
      for (const fact of facts) {
        if (fact.file !== source.path) continue;
        const overlap =
          Math.min(fact.endLine, source.endLine) - Math.max(fact.startLine, source.startLine) + 1;
        if (overlap > bestOverlap) {
          bestOverlap = overlap;
          best = fact;
        }
      }
      if (best) source.digest = best.digest;
    }
  }
}

const verdicts = verifyCandidates(candidates, repoRoot);
const rate = passRate(verdicts);
const failed = verdicts
  .filter((v) => v.status !== "verified")
  .map((v) => ({
    candidateId: v.candidateId,
    status: v.status,
    reasons: v.checks.filter((c) => !c.ok).map((c) => c.reason ?? "unknown"),
  }));

console.log(JSON.stringify({ passRate: rate, failed }, null, 2));
process.exit(rate.rate < 0.9 ? 1 : 0);