import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

/**
 * Content fingerprint of a line range in a file.
 *
 * Normalization: CRLF is treated as LF; every line has trailing whitespace
 * trimmed. This makes the digest stable across platforms and editors.
 *
 * @param absPath   Absolute path to the file.
 * @param startLine 1-based inclusive first line.
 * @param endLine   1-based inclusive last line.
 * @throws RangeError when the line range is outside the file.
 */
export function computeDigest(absPath: string, startLine: number, endLine: number): string {
  const text = readFileSync(absPath, "utf-8").replaceAll("\r\n", "\n");
  const lines = text.split("\n");
  if (!Number.isInteger(startLine) || !Number.isInteger(endLine)) {
    throw new RangeError(`startLine and endLine must be integers, got ${startLine}, ${endLine}`);
  }
  if (startLine < 1 || endLine < startLine || endLine > lines.length) {
    throw new RangeError(
      `line range ${startLine}-${endLine} out of bounds (file has ${lines.length} lines)`
    );
  }
  const body = lines
    .slice(startLine - 1, endLine)
    .map((line) => line.trimEnd())
    .join("\n");
  const hex = createHash("sha256").update(body, "utf-8").digest("hex");
  return `sha256:${hex}`;
}