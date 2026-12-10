import { z } from "zod";

export { FactNodeSchema, type FactNode } from "./facts.js";
export { CitationSchema, type Citation } from "./citation.js";
export { SpecCandidateSchema, type SpecCandidate } from "./candidate.js";
export * from "./spec.js";

import { FactNodeSchema, type FactNode } from "./facts.js";
import { SpecCandidateSchema, type SpecCandidate } from "./candidate.js";

/** Parse an untrusted array of facts; error messages include the array index. */
export function parseFacts(json: unknown): FactNode[] {
  const result = z.array(FactNodeSchema).safeParse(json);
  if (!result.success) {
    throw new Error(result.error.issues.map((i) => `[${i.path.join(".")}] ${i.message}`).join("; "));
  }
  return result.data;
}

/** Parse an untrusted array of spec candidates; error messages include the array index. */
export function parseCandidates(json: unknown): SpecCandidate[] {
  const result = z.array(SpecCandidateSchema).safeParse(json);
  if (!result.success) {
    throw new Error(result.error.issues.map((i) => `[${i.path.join(".")}] ${i.message}`).join("; "));
  }
  return result.data;
}