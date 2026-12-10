import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { computeDigest } from "../digest.js";

const dir = mkdtempSync(join(tmpdir(), "wg-dig-"));
writeFileSync(join(dir, "a.c"), "int main(void)\n{ return 0; }\t\n"); // trailing tab must be trimEnd'ed
writeFileSync(join(dir, "crlf.c"), "int main(void)\r\n{ return 0; }\r\n");

describe("computeDigest", () => {
  it("is stable across CRLF vs LF for same content", () => {
    expect(computeDigest(join(dir, "a.c"), 1, 2)).toBe(computeDigest(join(dir, "crlf.c"), 1, 2));
  });
  it("is deterministic", () => {
    expect(computeDigest(join(dir, "a.c"), 1, 2)).toBe(computeDigest(join(dir, "a.c"), 1, 2));
  });
  it("starts with sha256: and is 71 chars", () => {
    expect(computeDigest(join(dir, "a.c"), 1, 2)).toMatch(/^sha256:[0-9a-f]{64}$/);
  });
  it("throws on out-of-range lines", () => {
    expect(() => computeDigest(join(dir, "a.c"), 1, 99)).toThrow();
  });
});