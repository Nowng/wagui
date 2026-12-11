import { z } from "zod";
export { FactNodeSchema } from "./facts.js";
export { CitationSchema } from "./citation.js";
export { SpecCandidateSchema } from "./candidate.js";
export * from "./spec.js";
import { FactNodeSchema } from "./facts.js";
import { SpecCandidateSchema } from "./candidate.js";
/** Parse an untrusted array of facts; error messages include the array index. */
export function parseFacts(json) {
    const result = z.array(FactNodeSchema).safeParse(json);
    if (!result.success) {
        throw new Error(result.error.issues.map((i) => `[${i.path.join(".")}] ${i.message}`).join("; "));
    }
    return result.data;
}
/** Parse an untrusted array of spec candidates; error messages include the array index. */
export function parseCandidates(json) {
    const result = z.array(SpecCandidateSchema).safeParse(json);
    if (!result.success) {
        throw new Error(result.error.issues.map((i) => `[${i.path.join(".")}] ${i.message}`).join("; "));
    }
    return result.data;
}
