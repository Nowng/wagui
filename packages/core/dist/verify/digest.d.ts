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
export declare function computeDigest(absPath: string, startLine: number, endLine: number): string;
