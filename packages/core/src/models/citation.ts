import { z } from "zod";

/**
 * A citation pointing at evidence in a source file.
 * `path` is a POSIX path relative to the repo root.
 * `startLine`/`endLine` are 1-based and inclusive.
 * `digest` is the content fingerprint of the cited range.
 */
export const CitationSchema = z
  .object({
    path: z.string(),
    startLine: z.number().int().positive(),
    endLine: z.number().int().positive(),
    digest: z.string(),
  })
  .refine((v) => v.startLine <= v.endLine, {
    message: "startLine must be <= endLine",
  });

export type Citation = z.infer<typeof CitationSchema>;