export { FactNodeSchema, type FactNode } from "./facts.js";
export { CitationSchema, type Citation } from "./citation.js";
export { SpecCandidateSchema, type SpecCandidate } from "./candidate.js";
export * from "./spec.js";
import { type FactNode } from "./facts.js";
import { type SpecCandidate } from "./candidate.js";
/** Parse an untrusted array of facts; error messages include the array index. */
export declare function parseFacts(json: unknown): FactNode[];
/** Parse an untrusted array of spec candidates; error messages include the array index. */
export declare function parseCandidates(json: unknown): SpecCandidate[];
