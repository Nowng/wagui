import { z } from "zod";
/**
 * A requirement-shaped spec item extracted by the host model.
 * `ears` names the EARS pattern the statement follows.
 * `sources` may be empty: a candidate without resolvable evidence is
 * reported as unverified, never silently dropped (unknown discipline).
 */
export declare const SpecCandidateSchema: z.ZodObject<{
    id: z.ZodString;
    type: z.ZodLiteral<"requirement">;
    ears: z.ZodString;
    statement: z.ZodString;
    sources: z.ZodArray<z.ZodEffects<z.ZodObject<{
        path: z.ZodString;
        startLine: z.ZodNumber;
        endLine: z.ZodNumber;
        digest: z.ZodString;
    }, "strip", z.ZodTypeAny, {
        path: string;
        startLine: number;
        endLine: number;
        digest: string;
    }, {
        path: string;
        startLine: number;
        endLine: number;
        digest: string;
    }>, {
        path: string;
        startLine: number;
        endLine: number;
        digest: string;
    }, {
        path: string;
        startLine: number;
        endLine: number;
        digest: string;
    }>, "many">;
}, "strip", z.ZodTypeAny, {
    id: string;
    type: "requirement";
    ears: string;
    statement: string;
    sources: {
        path: string;
        startLine: number;
        endLine: number;
        digest: string;
    }[];
}, {
    id: string;
    type: "requirement";
    ears: string;
    statement: string;
    sources: {
        path: string;
        startLine: number;
        endLine: number;
        digest: string;
    }[];
}>;
export type SpecCandidate = z.infer<typeof SpecCandidateSchema>;
