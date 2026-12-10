import { z } from "zod";

/**
 * A mechanically extracted fact (symbol, macro, include, block).
 * `file` is a POSIX path relative to the repo root.
 * `startLine`/`endLine` are 1-based and inclusive.
 * `digest` is a content fingerprint produced by computeDigest().
 */
export const FactNodeSchema = z
  .object({
    id: z.string(),
    kind: z.enum(["function", "macro", "include", "block", "annotation", "class", "import"]),
    name: z.string(),
    file: z.string(),
    startLine: z.number().int().positive(),
    endLine: z.number().int().positive(),
    digest: z.string(),
  })
  .refine((v) => v.startLine <= v.endLine, {
    message: "startLine must be <= endLine",
  });

export type FactNode = z.infer<typeof FactNodeSchema>;