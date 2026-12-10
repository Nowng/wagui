import type { Source } from "../models/index.js";
import { checkCitation, type CitationCheck } from "./citations.js";

export type SpecSourceVerdict = {
  specId: string;
  /** `unverified` = 0 resolvable sources. Such verdicts are kept, never dropped. */
  status: "verified" | "unverified";
  checks: CitationCheck[];
};

export type SpecPassRate = { passed: number; total: number; rate: number };

/** Verify every source of a spec node against the repository. */
export function verifySpecSources(sources: Source[], repoRoot: string): CitationCheck[] {
  return sources.map((source) => checkCitation(source, repoRoot));
}

/** True only when at least one source exists and all of them verify. */
export function allSourcesVerified(checks: CitationCheck[]): boolean {
  return checks.length > 0 && checks.every((c) => c.ok);
}

export function verifySpecNodeSources(
  node: { id: string; sources: Source[] },
  repoRoot: string,
): SpecSourceVerdict {
  const checks = verifySpecSources(node.sources, repoRoot);
  return { specId: node.id, status: allSourcesVerified(checks) ? "verified" : "unverified", checks };
}

/**
 * Store-level pass rate. Every node counts; nodes with no sources count as
 * unverified (unknown discipline — they are never silently excluded).
 */
export function verifyStoreSpecs(
  nodes: Array<{ id: string; sources: Source[] }>,
  repoRoot: string,
): { verdicts: SpecSourceVerdict[]; passRate: SpecPassRate } {
  const verdicts = nodes.map((node) => verifySpecNodeSources(node, repoRoot));
  const total = verdicts.length;
  const passed = verdicts.filter((v) => v.status === "verified").length;
  const rate = total === 0 ? 0 : Math.round((passed / total) * 10000) / 10000;
  return { verdicts, passRate: { passed, total, rate } };
}