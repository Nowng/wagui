import { z } from "zod";
export declare const SpecTypeSchema: z.ZodEnum<["requirement", "design-decision", "impl-note", "test-case", "constraint"]>;
export declare const EarsSchema: z.ZodEnum<["ubiquitous", "event", "state", "unwanted", "optional"]>;
export declare const StatusSchema: z.ZodEnum<["generated", "under_review", "confirmed", "superseded", "deleted", "unknown"]>;
export declare const NatureSchema: z.ZodEnum<["business", "presentation", "technical"]>;
export declare const OriginSchema: z.ZodEnum<["explicit", "inferred"]>;
export declare const EdgeTypeSchema: z.ZodEnum<["satisfies", "tested_by", "supersedes", "derives_from", "related_to"]>;
export declare const ReviewActionSchema: z.ZodEnum<["create", "confirm", "reject", "edit", "note", "transition", "link"]>;
export declare const SourceSchema: z.ZodEffects<z.ZodObject<{
    path: z.ZodString;
    startLine: z.ZodNumber;
    endLine: z.ZodNumber;
    digest: z.ZodString;
    certainty: z.ZodDefault<z.ZodEnum<["static", "proved"]>>;
}, "strip", z.ZodTypeAny, {
    path: string;
    startLine: number;
    endLine: number;
    digest: string;
    certainty: "static" | "proved";
}, {
    path: string;
    startLine: number;
    endLine: number;
    digest: string;
    certainty?: "static" | "proved" | undefined;
}>, {
    path: string;
    startLine: number;
    endLine: number;
    digest: string;
    certainty: "static" | "proved";
}, {
    path: string;
    startLine: number;
    endLine: number;
    digest: string;
    certainty?: "static" | "proved" | undefined;
}>;
export declare const EdgeSchema: z.ZodObject<{
    type: z.ZodEnum<["satisfies", "tested_by", "supersedes", "derives_from", "related_to"]>;
    to: z.ZodString;
}, "strip", z.ZodTypeAny, {
    type: "satisfies" | "tested_by" | "supersedes" | "derives_from" | "related_to";
    to: string;
}, {
    type: "satisfies" | "tested_by" | "supersedes" | "derives_from" | "related_to";
    to: string;
}>;
export declare const ReviewEventSchema: z.ZodObject<{
    at: z.ZodString;
    by: z.ZodString;
    action: z.ZodEnum<["create", "confirm", "reject", "edit", "note", "transition", "link"]>;
    note: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    at: string;
    by: string;
    action: "create" | "confirm" | "reject" | "edit" | "note" | "transition" | "link";
    note?: string | undefined;
}, {
    at: string;
    by: string;
    action: "create" | "confirm" | "reject" | "edit" | "note" | "transition" | "link";
    note?: string | undefined;
}>;
export declare const SpecNodeSchema: z.ZodObject<{
    id: z.ZodString;
    type: z.ZodEnum<["requirement", "design-decision", "impl-note", "test-case", "constraint"]>;
    ears: z.ZodNullable<z.ZodEnum<["ubiquitous", "event", "state", "unwanted", "optional"]>>;
    status: z.ZodEnum<["generated", "under_review", "confirmed", "superseded", "deleted", "unknown"]>;
    nature: z.ZodEnum<["business", "presentation", "technical"]>;
    origin: z.ZodEnum<["explicit", "inferred"]>;
    confidence: z.ZodNumber;
    title: z.ZodString;
    sources: z.ZodDefault<z.ZodArray<z.ZodEffects<z.ZodObject<{
        path: z.ZodString;
        startLine: z.ZodNumber;
        endLine: z.ZodNumber;
        digest: z.ZodString;
        certainty: z.ZodDefault<z.ZodEnum<["static", "proved"]>>;
    }, "strip", z.ZodTypeAny, {
        path: string;
        startLine: number;
        endLine: number;
        digest: string;
        certainty: "static" | "proved";
    }, {
        path: string;
        startLine: number;
        endLine: number;
        digest: string;
        certainty?: "static" | "proved" | undefined;
    }>, {
        path: string;
        startLine: number;
        endLine: number;
        digest: string;
        certainty: "static" | "proved";
    }, {
        path: string;
        startLine: number;
        endLine: number;
        digest: string;
        certainty?: "static" | "proved" | undefined;
    }>, "many">>;
    edges: z.ZodDefault<z.ZodArray<z.ZodObject<{
        type: z.ZodEnum<["satisfies", "tested_by", "supersedes", "derives_from", "related_to"]>;
        to: z.ZodString;
    }, "strip", z.ZodTypeAny, {
        type: "satisfies" | "tested_by" | "supersedes" | "derives_from" | "related_to";
        to: string;
    }, {
        type: "satisfies" | "tested_by" | "supersedes" | "derives_from" | "related_to";
        to: string;
    }>, "many">>;
    review: z.ZodDefault<z.ZodArray<z.ZodObject<{
        at: z.ZodString;
        by: z.ZodString;
        action: z.ZodEnum<["create", "confirm", "reject", "edit", "note", "transition", "link"]>;
        note: z.ZodOptional<z.ZodString>;
    }, "strip", z.ZodTypeAny, {
        at: string;
        by: string;
        action: "create" | "confirm" | "reject" | "edit" | "note" | "transition" | "link";
        note?: string | undefined;
    }, {
        at: string;
        by: string;
        action: "create" | "confirm" | "reject" | "edit" | "note" | "transition" | "link";
        note?: string | undefined;
    }>, "many">>;
}, "strip", z.ZodTypeAny, {
    id: string;
    status: "unknown" | "generated" | "under_review" | "confirmed" | "superseded" | "deleted";
    type: "requirement" | "design-decision" | "impl-note" | "test-case" | "constraint";
    ears: "ubiquitous" | "event" | "state" | "unwanted" | "optional" | null;
    sources: {
        path: string;
        startLine: number;
        endLine: number;
        digest: string;
        certainty: "static" | "proved";
    }[];
    nature: "business" | "presentation" | "technical";
    origin: "explicit" | "inferred";
    confidence: number;
    title: string;
    edges: {
        type: "satisfies" | "tested_by" | "supersedes" | "derives_from" | "related_to";
        to: string;
    }[];
    review: {
        at: string;
        by: string;
        action: "create" | "confirm" | "reject" | "edit" | "note" | "transition" | "link";
        note?: string | undefined;
    }[];
}, {
    id: string;
    status: "unknown" | "generated" | "under_review" | "confirmed" | "superseded" | "deleted";
    type: "requirement" | "design-decision" | "impl-note" | "test-case" | "constraint";
    ears: "ubiquitous" | "event" | "state" | "unwanted" | "optional" | null;
    nature: "business" | "presentation" | "technical";
    origin: "explicit" | "inferred";
    confidence: number;
    title: string;
    sources?: {
        path: string;
        startLine: number;
        endLine: number;
        digest: string;
        certainty?: "static" | "proved" | undefined;
    }[] | undefined;
    edges?: {
        type: "satisfies" | "tested_by" | "supersedes" | "derives_from" | "related_to";
        to: string;
    }[] | undefined;
    review?: {
        at: string;
        by: string;
        action: "create" | "confirm" | "reject" | "edit" | "note" | "transition" | "link";
        note?: string | undefined;
    }[] | undefined;
}>;
export type SpecType = z.infer<typeof SpecTypeSchema>;
export type Ears = z.infer<typeof EarsSchema>;
export type Status = z.infer<typeof StatusSchema>;
export type Nature = z.infer<typeof NatureSchema>;
export type Origin = z.infer<typeof OriginSchema>;
export type EdgeType = z.infer<typeof EdgeTypeSchema>;
export type ReviewAction = z.infer<typeof ReviewActionSchema>;
export type Source = z.infer<typeof SourceSchema>;
export type Edge = z.infer<typeof EdgeSchema>;
export type ReviewEvent = z.infer<typeof ReviewEventSchema>;
export type SpecNode = z.infer<typeof SpecNodeSchema>;
/** Parse an untrusted spec node; error messages are prefixed for callers. */
export declare function parseSpecNode(json: unknown): SpecNode;
