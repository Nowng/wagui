import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

import {
  buildCorpus,
  extractVocabulary,
  generateCases,
  makeRecordId,
  STDIN_SAMPLE_POOL,
} from "../index.js";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "specs");

describe("extractVocabulary", () => {
  test("pulls s/// fragments (any delimiter) from nested markdown, filters lookalikes, sorts+dedupes", () => {
    const vocab = extractVocabulary(FIXTURES);
    // fake-a.md: s/x/y/g (backticked), s/xxx//, s#a#b#; "#include <sys/types.h>" must NOT leak "types.h".
    // impl/fake-b.md: s/()([a-z])/\u\1\2
    expect(vocab.regexes).toEqual(["()([a-z])", "a", "x", "xxx"]);
    expect(vocab.flags).toEqual(["g"]);
  });

  test("is deterministic across calls", () => {
    expect(extractVocabulary(FIXTURES)).toEqual(extractVocabulary(FIXTURES));
  });

  test("missing dir throws loudly", () => {
    expect(() => extractVocabulary(join(FIXTURES, "nope"))).toThrow();
  });
});

describe("generateCases", () => {
  const vocab = { regexes: ["a", "b.c", "d", "e^f"], flags: ["g", "p"] };

  test("same seed + max + vocab → deep-equal (determinism review focus)", () => {
    expect(generateCases(vocab, { seed: 7, max: 20 })).toEqual(
      generateCases(vocab, { seed: 7, max: 20 }),
    );
  });

  test("different seed → different order", () => {
    expect(generateCases(vocab, { seed: 1, max: 20 })).not.toEqual(
      generateCases(vocab, { seed: 2, max: 20 }),
    );
  });

  test("length ≤ max; max 0 → []; empty vocab → []", () => {
    for (const max of [1, 5, 13]) {
      expect(generateCases(vocab, { seed: 3, max }).length).toBeLessThanOrEqual(max);
    }
    expect(generateCases(vocab, { seed: 3, max: 0 })).toEqual([]);
    expect(generateCases({ regexes: [], flags: [] }, { seed: 3, max: 10 })).toEqual([]);
  });

  test("each case: argv = [script] starting with s; stdin drawn from the constant pool", () => {
    const cases = generateCases(vocab, { seed: 11, max: 50 });
    expect(cases.length).toBe(50);
    for (const c of cases) {
      expect(c.argv.length).toBe(1);
      expect(c.argv[0].startsWith("s")).toBe(true);
      expect(STDIN_SAMPLE_POOL).toContain(c.stdin);
    }
  });

  test("sample pool: ≥8 entries incl. empty line and a regex-metachar line", () => {
    expect(STDIN_SAMPLE_POOL.length).toBeGreaterThanOrEqual(8);
    expect(STDIN_SAMPLE_POOL).toContain("");
    expect(STDIN_SAMPLE_POOL.some((l) => /[.*+?^${}()|[\]\\]/.test(l))).toBe(true);
  });
});

describe("buildCorpus record contract", () => {
  test("stdin stored base64-encoded (CharRecord contract); id computed over base64 stdin", async () => {
    // Fake binary that ignores argv and echoes stdin bytes verbatim.
    const dir = mkdtempSync(join(tmpdir(), "wagui-gen-"));
    const fake = join(dir, "echo-stdin");
    writeFileSync(fake, "#!/bin/sh\ncat\n");
    chmodSync(fake, 0o755);

    const recs = await buildCorpus(FIXTURES, { seed: 5, max: 12 }, fake);
    expect(recs.length).toBe(12);
    for (const rec of recs) {
      const raw = Buffer.from(rec.stdin, "base64").toString("utf8");
      expect(STDIN_SAMPLE_POOL).toContain(raw);
      // The fake echoes exactly the bytes it received -> recorded stdout must
      // equal the recorded stdin, both base64 (CharRecord contract: byte-ish
      // fields are base64; replayOne decodes rec.stdin with Buffer.from(_, "base64")).
      expect(rec.stdout).toBe(rec.stdin);
      expect(rec.id).toBe(makeRecordId(rec.argv, rec.stdin, []));
      expect(rec.source).toBe("generated");
      expect(rec.files).toEqual([]);
    }
  });
});
