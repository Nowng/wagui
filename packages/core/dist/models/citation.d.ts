import { z } from "zod";
/**
 * A citation pointing at evidence in a source file.
 * `path` is a POSIX path relative to the repo root.
 * `startLine`/`endLine` are 1-based and inclusive.
 * `digest` is the content fingerprint of the cited range.
 */
export declare const CitationSchema: z.ZodEffects<z.ZodObject<{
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
}>;
export type Citation = z.infer<typeof CitationSchema>;
