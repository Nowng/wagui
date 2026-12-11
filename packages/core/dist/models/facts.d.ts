import { z } from "zod";
/**
 * A mechanically extracted fact (symbol, macro, include, block).
 * `file` is a POSIX path relative to the repo root.
 * `startLine`/`endLine` are 1-based and inclusive.
 * `digest` is a content fingerprint produced by computeDigest().
 */
export declare const FactNodeSchema: z.ZodEffects<z.ZodObject<{
    id: z.ZodString;
    kind: z.ZodEnum<["function", "macro", "include", "block", "annotation", "class", "import"]>;
    name: z.ZodString;
    file: z.ZodString;
    startLine: z.ZodNumber;
    endLine: z.ZodNumber;
    digest: z.ZodString;
}, "strip", z.ZodTypeAny, {
    id: string;
    kind: "function" | "macro" | "include" | "block" | "annotation" | "class" | "import";
    name: string;
    file: string;
    startLine: number;
    endLine: number;
    digest: string;
}, {
    id: string;
    kind: "function" | "macro" | "include" | "block" | "annotation" | "class" | "import";
    name: string;
    file: string;
    startLine: number;
    endLine: number;
    digest: string;
}>, {
    id: string;
    kind: "function" | "macro" | "include" | "block" | "annotation" | "class" | "import";
    name: string;
    file: string;
    startLine: number;
    endLine: number;
    digest: string;
}, {
    id: string;
    kind: "function" | "macro" | "include" | "block" | "annotation" | "class" | "import";
    name: string;
    file: string;
    startLine: number;
    endLine: number;
    digest: string;
}>;
export type FactNode = z.infer<typeof FactNodeSchema>;
