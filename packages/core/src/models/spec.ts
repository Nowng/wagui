import { z } from "zod";

export const SpecTypeSchema = z.enum([
  "requirement",
  "design-decision",
  "impl-note",
  "test-case",
  "constraint",
]);

export const EarsSchema = z.enum(["ubiquitous", "event", "state", "unwanted", "optional"]);

export const StatusSchema = z.enum([
  "generated",
  "under_review",
  "confirmed",
  "superseded",
  "deleted",
  "unknown",
]);

export const NatureSchema = z.enum(["business", "presentation", "technical"]);

export const OriginSchema = z.enum(["explicit", "inferred"]);

export const EdgeTypeSchema = z.enum([
  "satisfies",
  "tested_by",
  "supersedes",
  "derives_from",
  "related_to",
]);

export const ReviewActionSchema = z.enum([
  "create",
  "confirm",
  "reject",
  "edit",
  "note",
  "transition",
  "link",
]);

export const SourceSchema = z
  .object({
    path: z.string().min(1),
    startLine: z.number().int().positive(),
    endLine: z.number().int().positive(),
    digest: z.string().min(1),
    certainty: z.enum(["static", "proved"]).default("static"),
  })
  .refine((s) => s.startLine <= s.endLine, { message: "startLine must be <= endLine" });

export const EdgeSchema = z.object({
  type: EdgeTypeSchema,
  to: z.string().min(1),
});

export const ReviewEventSchema = z.object({
  at: z.string().min(1),
  by: z.string().min(1),
  action: ReviewActionSchema,
  note: z.string().optional(),
});

export const SpecNodeSchema = z.object({
  id: z
    .string()
    .regex(/^[a-z][a-z0-9-]*(\.[a-z0-9-]+)*$/, "lowercase dot-separated id, e.g. req.auth.session-timeout"),
  type: SpecTypeSchema,
  ears: EarsSchema.nullable(),
  status: StatusSchema,
  nature: NatureSchema,
  origin: OriginSchema,
  confidence: z.number().min(0).max(1),
  title: z.string().min(1),
  sources: z.array(SourceSchema).default([]),
  edges: z.array(EdgeSchema).default([]),
  review: z.array(ReviewEventSchema).default([]),
});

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
export function parseSpecNode(json: unknown): SpecNode {
  const result = SpecNodeSchema.safeParse(json);
  if (!result.success) {
    throw new Error(`invalid spec node: ${result.error.message}`);
  }
  return result.data;
}