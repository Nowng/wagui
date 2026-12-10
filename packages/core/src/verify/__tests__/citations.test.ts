import { describe, it, expect } from "vitest";
import { join } from "node:path";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { computeDigest } from "../digest.js";
import { verifyCandidates, passRate } from "../citations.js";
import type { SpecCandidate } from "../../models/index.js";

const repoRoot = join(import.meta.dirname, "fixtures", "repo");

function candidate(id: string, sources: SpecCandidate["sources"]): SpecCandidate {
  return { id, type: "requirement", ears: "ubiquitous", statement: `statement ${id}`, sources };
}

function digestOf(relPath: string, start: number, end: number): string {
  return computeDigest(join(repoRoot, relPath), start, end);
}

describe("verifyCandidates", () => {
  it("① valid citation → verified", () => {
    const v = verifyCandidates(
      [candidate("c1", [{ path: "real.c", startLine: 1, endLine: 2, digest: digestOf("real.c", 1, 2) }])],
      repoRoot
    );
    expect(v[0].status).toBe("verified");
    expect(v[0].checks[0].ok).toBe(true);
  });

  it("② missing file → missing_file", () => {
    const v = verifyCandidates(
      [candidate("c1", [{ path: "ghost.c", startLine: 1, endLine: 1, digest: digestOf("real.c", 1, 1) }])],
      repoRoot
    );
    expect(v[0].status).toBe("unverified");
    expect(v[0].checks[0]).toMatchObject({ ok: false, reason: "missing_file" });
  });

  it("③ out-of-range lines → line_range", () => {
    const v = verifyCandidates(
      [candidate("c1", [{ path: "real.c", startLine: 1, endLine: 99, digest: "sha256:x" }])],
      repoRoot
    );
    expect(v[0].status).toBe("unverified");
    expect(v[0].checks[0]).toMatchObject({ ok: false, reason: "line_range" });
  });

  it("④ edited source line → digest_mismatch", () => {
    const v = verifyCandidates(
      [candidate("c1", [{ path: "real.c", startLine: 1, endLine: 2, digest: digestOf("real.c", 1, 2) }])],
      repoRoot
    );
    expect(v[0].status).toBe("verified");

    // Simulate drift: same path/lines, but line 1 content changed.
    const drifted = mkdtempSync(join(tmpdir(), "wg-drift-"));
    writeFileSync(join(drifted, "real.c"), "int other(void)\n{\n    return 0;\n}\n");
    const v2 = verifyCandidates(
      [candidate("c1", [{ path: "real.c", startLine: 1, endLine: 2, digest: digestOf("real.c", 1, 2) }])],
      drifted
    );
    expect(v2[0].checks[0]).toMatchObject({ ok: false, reason: "digest_mismatch" });
  });

  it("⑤ sources: [] → unverified but kept in results", () => {
    const v = verifyCandidates([candidate("c1", [])], repoRoot);
    expect(v).toHaveLength(1);
    expect(v[0].status).toBe("unverified");
  });

  it("⑥ passRate math: passed 1 / total 3", () => {
    const verdicts = verifyCandidates(
      [
        candidate("ok", [{ path: "real.c", startLine: 1, endLine: 2, digest: digestOf("real.c", 1, 2) }]),
        candidate("empty", []),
        candidate("bad", [{ path: "ghost.c", startLine: 1, endLine: 1, digest: "sha256:x" }]),
      ],
      repoRoot
    );
    expect(passRate(verdicts)).toEqual({ passed: 1, total: 3, rate: 1 / 3 });
  });
});