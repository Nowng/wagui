/**
 * match-differential.test.ts — T4 Step 6 (R1 hard gate, part 2).
 *
 * Diffs our substitute() against the GNU sed 4.10 reference binary
 * (implementations/sed/.reference/build/sed/sed).
 *
 * Part 1 (live reference): every regex mined from the spec store
 *   (extractVocabulary) × every STDIN_SAMPLE_POOL line, run as
 *   `s<delim><pattern><delim>[&]<delim>g` — the replacement wraps each match in
 *   `[` `]` and echoes the match text, so the output pins match extents
 *   (leftmost-longest), match count (g), and the zero-width skip rule.
 *   Plan's concrete form is `[$esc\&$esc]g`; we use the UNESCAPED `[&]`
 *   (whole match) because it is strictly more informative — the escaped
 *   `[\&]` variant emits a constant literal and hides match extents.
 *   Vocabulary here is small (3 regexes), so the "seeded subset, max
 *   ~200" becomes the exhaustive 3 × 10 = 30 grid.
 *
 * Part 2 (corpus replay): tests/corpus/regex-4d.jsonl (Step 5 artifact,
 *   seed 42, replacement "Y") carries RECORDED reference stdout/exitCode —
 *   replay it with zero spawns as extra ground truth.
 *
 * Oracle probes recorded (Step 1 pins, 2026-12-08) — kept as line comments
 * below because the probe scripts contain a block-comment terminator:
 */
//
//   printf 'baaaac' | ref 's/a*/[&]/g'  →  "[]b[aaaa]c[]"   (no trailing \n)
//   printf 'hello'  | ref 's/l/L/g'     →  "heLLo"          (missing trailing
//     newline is PRESERVED by GNU sed — inputs here carry no trailing \n, so
//     byte-for-byte comparison needs no newline stripping)
//   seq 2 | ref 'N;s/^/X/g'             →  never matches mid-buffer (^ is
//     buffer-start only under GNU sed default; pinned in match.test.ts).
//
/**
 * Skip rules (plan): entire suite skipped when the reference binary (or the
 * spec store, for part 1) is missing. A case whose reference run exits
 * non-zero is skipped for part 1 (nothing comparable); for part 2 a
 * non-zero recorded exit means our parser must reject the same pattern.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { extractVocabulary, STDIN_SAMPLE_POOL } from "@wagui/core";
import { parseRegex } from "../regex/parse.js";
import { substitute } from "../regex/match.js";

const here = dirname(fileURLToPath(import.meta.url));
// implementations/sed/src/__tests__ → repo root is four levels up.
const REPO = resolve(here, "..", "..", "..", "..");
const SPECS_DIR = resolve(REPO, "spike", "runs", "phase1", "sed", "specs");
const REFERENCE = resolve(here, "..", "..", ".reference", "build", "sed", "sed");
const CORPUS = resolve(here, "..", "..", "tests", "corpus", "regex-4d.jsonl");

const enc = (s: string): Uint8Array => new Uint8Array(Buffer.from(s, "utf8"));
const bytes = (u: Uint8Array): Buffer => Buffer.from(u.buffer, u.byteOffset, u.byteLength);

/** Script-level delimiter pick, mirroring charlib/generate.ts pickDelim:
 *  first of # @ % / absent from the pattern; fallback "/" with \/ escapes. */
function pickDelim(re: string): { delim: string; pattern: string } {
  for (const d of ["#", "@", "%", "/"]) {
    if (!re.includes(d)) return { delim: d, pattern: re };
  }
  return { delim: "/", pattern: re.replaceAll("/", "\\/") };
}

/** Parse a bare `s<delim>pat<delim>repl<delim>flags` script (corpus records
 *  contain only these). Backslash escapes are kept intact for parseRegex. */
function parseScript(script: string): { pattern: string; repl: string; flags: string } {
  if (script[0] !== "s") throw new Error(`corpus script is not s///: ${script}`);
  const d = script[1];
  const parts: string[] = [];
  let cur = "";
  for (let i = 2; i < script.length; i++) {
    const ch = script[i];
    if (ch === "\\" && i + 1 < script.length) {
      cur += ch + script[i + 1];
      i++;
      continue;
    }
    if (ch === d) {
      parts.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  parts.push(cur); // flags tail
  const [pattern, repl, flags = ""] = parts;
  return { pattern, repl, flags };
}

const HAS_REF = existsSync(REFERENCE);
const HAS_SPECS = existsSync(SPECS_DIR);
const HAS_CORPUS = existsSync(CORPUS);

describe.skipIf(!HAS_REF || !HAS_SPECS)(
  "differential vs GNU sed reference: s<PAT>[&]g over vocab × pool",
  () => {
    it("every case matches the reference byte-for-byte (and changed agrees)", () => {
      const vocab = extractVocabulary(SPECS_DIR);
      const grid: { re: string; line: string; script: string }[] = [];
      for (const re of vocab.regexes) {
        const { delim, pattern } = pickDelim(re);
        for (const line of STDIN_SAMPLE_POOL) {
          grid.push({ re, line, script: `s${delim}${pattern}${delim}[&]${delim}g` });
        }
      }
      expect(grid.length).toBe(vocab.regexes.length * STDIN_SAMPLE_POOL.length);

      const divergences: string[] = [];
      let ran = 0;
      let refRejected = 0;
      for (const c of grid) {
        const input = Buffer.from(c.line, "utf8");
        const ref = spawnSync(REFERENCE, [c.script], { input, timeout: 10_000 });
        if (ref.status !== 0) {
          // Reference rejects the script (nothing comparable); a mined
          // vocabulary regex should never get here — count it, don't fail.
          refRejected++;
          continue;
        }
        ran++;
        let actual: Uint8Array;
        let changed: boolean;
        try {
          if (input.length === 0) {
            // GNU sed: an empty stream is ZERO lines → no output, no
            // substitutions (the reference confirms: exit 0, stdout "").
            // substitute() models ONE line — line splitting belongs to the
            // T6 executor — so the harness models the empty-stream case.
            actual = new Uint8Array(0);
            changed = false;
          } else {
            const nodes = parseRegex(enc(c.re), { extended: false });
            const r = substitute(nodes, enc("[&]"), input, { global: true });
            actual = r.out;
            changed = r.changed;
          }
        } catch (e) {
          divergences.push(
            `script=${JSON.stringify(c.script)} line=${JSON.stringify(c.line)}: ` +
              `reference OK but we threw: ${e instanceof Error ? e.message : String(e)}`,
          );
          continue;
        }
        const ok = bytes(actual).equals(ref.stdout);
        // With replacement "[&]" every match appends ≥2 bytes, so
        // "output differs from input" ⟺ "at least one substitution" ⟺ changed.
        const changedOk = changed === !ref.stdout.equals(input);
        if (!ok || !changedOk) {
          divergences.push(
            `script=${JSON.stringify(c.script)} line=${JSON.stringify(c.line)}: ` +
              `expected=${JSON.stringify(ref.stdout.toString("utf8"))} ` +
              `actual=${JSON.stringify(bytes(actual).toString("utf8"))}` +
              (changedOk ? "" : ` (changed=${changed}, ref output ${ref.stdout.equals(input) ? "unchanged" : "changed"})`),
          );
        }
      }
      // Sanity: the grid must actually have exercised the reference.
      expect(ran, "no cases ran against the reference").toBeGreaterThan(0);
      expect(
        divergences.slice(0, 20),
        `${divergences.length} divergence(s); refRejected=${refRejected}`,
      ).toEqual([]);
    });
  },
);

describe.skipIf(!HAS_REF || !HAS_CORPUS)("differential: replay tests/corpus/regex-4d.jsonl", () => {
  it("every recorded case reproduces the recorded reference output byte-for-byte", () => {
    const records = readFileSync(CORPUS, "utf8")
      .split("\n")
      .filter((l) => l.trim().length > 0)
      .map((l) => JSON.parse(l) as { id?: string; argv: string[]; stdin: string; exitCode: number; stdout: string });
    expect(records.length).toBeGreaterThan(0);

    const divergences: string[] = [];
    for (const rec of records) {
      const script = rec.argv[0];
      let pattern = "";
      try {
        ({ pattern } = parseScript(script));
      } catch (e) {
        divergences.push(`record ${rec.id?.slice(0, 8) ?? "?"}: ${e instanceof Error ? e.message : String(e)}`);
        continue;
      }
      const input = Buffer.from(rec.stdin, "base64");
      if (rec.exitCode !== 0) {
        // Reference rejected the pattern → our parser must reject it too.
        let threw = false;
        try {
          parseRegex(enc(pattern), { extended: false });
        } catch {
          threw = true;
        }
        if (!threw) {
          divergences.push(
            `record ${rec.id?.slice(0, 8)}: reference exited ${rec.exitCode} on ${JSON.stringify(pattern)} but we parsed it`,
          );
        }
        continue;
      }
      let out: Uint8Array;
      try {
        if (input.length === 0) {
          // Empty stream = zero lines (see Part 1); recorded stdout is "".
          out = new Uint8Array(0);
        } else {
          const nodes = parseRegex(enc(pattern), { extended: false });
          const { repl, flags } = parseScript(script);
          out = substitute(nodes, enc(repl), input, { global: flags.includes("g") }).out;
        }
      } catch (e) {
        divergences.push(
          `record ${rec.id?.slice(0, 8)}: script=${JSON.stringify(script)}: reference OK but we threw: ` +
            (e instanceof Error ? e.message : String(e)),
        );
        continue;
      }
      const expected = Buffer.from(rec.stdout, "base64");
      if (!bytes(out).equals(expected)) {
        divergences.push(
          `record ${rec.id?.slice(0, 8)}: script=${JSON.stringify(script)} stdin=${JSON.stringify(
            input.toString("utf8"),
          )}: expected=${JSON.stringify(expected.toString("utf8"))} actual=${JSON.stringify(
            bytes(out).toString("utf8"),
          )}`,
        );
      }
    }
    expect(divergences.slice(0, 20), `${divergences.length} divergence(s)`).toEqual([]);
  });
});