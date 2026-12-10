import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import type { FactNode } from "../../models/index.js";
import { computeDigest } from "../../verify/digest.js";

const ANNOTATION_RE = /\/\*\s*wagui:\s*(.+?)\s*\*\//;

/**
 * Example extractor: turns `/* wagui: ... *\/` comment lines into annotation facts.
 * One fact per annotation, one line each.
 */
export function extractAnnotations(content: string, relPath: string, absPath: string): FactNode[] {
  const facts: FactNode[] = [];
  const lines = content.split("\n");
  lines.forEach((line, index) => {
    const match = ANNOTATION_RE.exec(line);
    if (!match) return;
    const lineNo = index + 1;
    const text = match[1];
    const hash = createHash("sha256").update(`${text}${relPath}${lineNo}`).digest("hex").slice(0, 12);
    facts.push({
      id: `annotation:${hash}:${lineNo}`,
      kind: "annotation",
      name: text,
      file: relPath,
      startLine: lineNo,
      endLine: lineNo,
      digest: computeDigest(absPath, lineNo, lineNo),
    });
  });
  return facts;
}

/** Convenience: extract annotations for one file, deriving relPath from repoRoot. */
export function extractAnnotationsFile(repoRoot: string, absPath: string): FactNode[] {
  return extractAnnotations(readFileSync(absPath, "utf-8"), relative(repoRoot, absPath), absPath);
}