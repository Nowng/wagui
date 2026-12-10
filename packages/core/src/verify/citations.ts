import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type { Citation, SpecCandidate } from "../models/index.js";
import { computeDigest } from "./digest.js";

export type CitationCheck = {
  citation: Citation;
  ok: boolean;
  reason?: "missing_file" | "line_range" | "digest_mismatch";
};

export type CandidateVerdict = {
  candidateId: string;
  /** `unverified` = 0 resolvable sources. Such verdicts are kept in results, never dropped. */
  status: "verified" | "unverified";
  checks: CitationCheck[];
};

export function checkCitation(citation: Citation, repoRoot: string): CitationCheck {
  // Absolute paths are rejected as unresolvable rather than trusted.
  if (isAbsolute(citation.path)) {
    return { citation, ok: false, reason: "missing_file" };
  }
  const absPath = join(repoRoot, citation.path);
  if (!existsSync(absPath)) {
    return { citation, ok: false, reason: "missing_file" };
  }
  let actual: string;
  try {
    actual = computeDigest(absPath, citation.startLine, citation.endLine);
  } catch (err) {
    if (err instanceof RangeError) {
      return { citation, ok: false, reason: "line_range" };
    }
    throw err;
  }
  if (actual !== citation.digest) {
    return { citation, ok: false, reason: "digest_mismatch" };
  }
  return { citation, ok: true };
}

/**
 * Verify every candidate against the repository.
 *
 * Unknown discipline: a candidate with 0 resolvable sources gets status
 * `unverified` and is still returned — it is never silently dropped.
 */
export function verifyCandidates(candidates: SpecCandidate[], repoRoot: string): CandidateVerdict[] {
  return candidates.map((candidate) => {
    const checks = candidate.sources.map((citation) => checkCitation(citation, repoRoot));
    const resolved = checks.some((check) => check.ok);
    return {
      candidateId: candidate.id,
      status: resolved ? "verified" : "unverified",
      checks,
    };
  });
}

/** Passed = candidates with ≥1 ok source. `unverified` counts toward total, never toward passed. */
export function passRate(verdicts: CandidateVerdict[]): { passed: number; total: number; rate: number } {
  const passed = verdicts.filter((v) => v.status === "verified").length;
  const total = verdicts.length;
  return { passed, total, rate: total === 0 ? 0 : passed / total };
}