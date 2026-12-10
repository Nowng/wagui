import { z } from "zod";
import { CitationSchema } from "./citation.js";

/**
 * A requirement-shaped spec item extracted by the host model.
 * `ears` names the EARS pattern the statement follows.
 * `sources` may be empty: a candidate without resolvable evidence is
 * reported as unverified, never silently dropped (unknown discipline).
 */
export const SpecCandidateSchema = z.object({
  id: z.string(),
  type: z.literal("requirement"),
  ears: z.string(),
  statement: z.string(),
  sources: z.array(CitationSchema),
});

export type SpecCandidate = z.infer<typeof SpecCandidateSchema>;