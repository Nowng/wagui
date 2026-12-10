// T4 matcher tests — every expectation pinned against GNU sed 4.10
// (.reference/build/sed/sed) or the C source (spike/targets/sed/sed/).
// Probe log (m08505/m08509/m08518/m08525/m08528/m08531 in session):
//   -r 's/a|ab/[&]/g' on "ab"      → [ab]   (POSIX leftmost-LONGEST, not JS leftmost-first)
//   's/a*/x/g' on "baaaac"         → xbxcx   (empty-match skip: offset>last_end || count==0)
//   's/a*/x/g' on "baaaa"          → xbx     (trailing empty at end NOT replaced)
//   's/a*/x/g' on "bab"            → xbx b x = "xbxbx"
//   's/./X/g' on "a\nb"            → X\nX    (dot matches \n; no REG_NEWLINE by default)
//   'N;s/^/X/g' on "1\n2"          → X1\n2   (^ only at buffer start without REG_NEWLINE)
//   's/\(a\)\1/Y/' on "aa"         → Y ; on "ab" → ab (no match)
//   's/\(a\)\?x\|x/\1Q/' on "x"    → Q   (unset capture in repl → empty string, no error)
//   -r 's/(a)|b/\1Q/' on "b"       → Q   (same in ERE)
//   's/a*/x/' (non-g) on "baaaac"  → xbaaaac (empty match at 0 replaced, rest copied from start=0)
//   printf '\n' | 's/a*/x/g'       → x     (empty line + a* → x)
// C loop: execute.c do_subst (execute.c:1012-1130) — traced by hand, matches all probes.

import { describe, it, expect } from "vitest";
import { parseRegex } from "../regex/parse.js";
import {
  matchAt,
  searchRegex,
  substitute,
  releaseRegex,
  type Match,
} from "../regex/match.js";

const b = (str: string): Uint8Array => Uint8Array.from(Buffer.from(str, "latin1"));
const s = (u: Uint8Array): string => Buffer.from(u).toString("latin1");

const GNU = { extended: false, posixBasic: false };
const ERE = { extended: true, posixBasic: false };

const pat = (p: string, opts: typeof GNU = GNU) => parseRegex(b(p), opts);

describe("matchAt — leftmost-longest from an exact position", () => {
  it("matches a literal char at its position, null elsewhere", () => {
    const nodes = pat("b");
    expect(matchAt(nodes, b("ab"), 0)).toBeNull();
    expect(matchAt(nodes, b("ab"), 1)).toEqual({ start: 1, end: 2, captures: [] });
    expect(matchAt(nodes, b("ab"), 2)).toBeNull();
  });

  it("`.` matches any byte including newline (no REG_NEWLINE by default)", () => {
    const nodes = pat(".");
    expect(matchAt(nodes, b("a\nb"), 0)).toEqual({ start: 0, end: 1, captures: [] });
    // position 1 is the newline itself:
    expect(matchAt(nodes, b("a\nb"), 1)).toEqual({ start: 1, end: 2, captures: [] });
  });

  it("ERE ^ anchors only at buffer start", () => {
    const nodes = pat("^a", ERE);
    expect(matchAt(nodes, b("ba"), 0)).toBeNull();
    expect(matchAt(nodes, b("ab"), 0)).toEqual({ start: 0, end: 1, captures: [] });
    expect(matchAt(nodes, b("ab"), 1)).toBeNull();
  });

  it("ERE $ anchors only at buffer end", () => {
    const nodes = pat("a$", ERE);
    expect(matchAt(nodes, b("ab"), 0)).toBeNull();
    expect(matchAt(nodes, b("ba"), 1)).toEqual({ start: 1, end: 2, captures: [] });
  });

  it("^$ matches only the empty line", () => {
    const nodes = pat("^$", ERE);
    expect(matchAt(nodes, b(""), 0)).toEqual({ start: 0, end: 0, captures: [] });
    expect(matchAt(nodes, b("a"), 0)).toBeNull();
  });

  it("character classes and ranges", () => {
    expect(matchAt(pat("[0-9]"), b("a1b2"), 0)).toBeNull();
    expect(matchAt(pat("[0-9]"), b("a1b2"), 1)).toEqual({ start: 1, end: 2, captures: [] });
    expect(matchAt(pat("[^0-9]"), b("a1"), 0)).toEqual({ start: 0, end: 1, captures: [] });
    expect(matchAt(pat("[[:digit:]]"), b("a1b"), 0)).toBeNull();
    expect(matchAt(pat("[[:digit:]]"), b("a1b"), 1)).toEqual({ start: 1, end: 2, captures: [] });
  });

  it("word boundary constructs (GNU extensions, ERE)", () => {
    expect(matchAt(pat("\\bfoo\\b", ERE), b("foo bar"), 0)).toEqual({ start: 0, end: 3, captures: [] });
    expect(matchAt(pat("\\bfoo", ERE), b("afoo"), 0)).toBeNull();
    expect(matchAt(pat("\\w", ERE), b("_a"), 0)).toEqual({ start: 0, end: 1, captures: [] });
    expect(matchAt(pat("\\W", ERE), b("a-b"), 0)).toBeNull();
    expect(matchAt(pat("\\W", ERE), b("a-b"), 1)).toEqual({ start: 1, end: 2, captures: [] });
  });

  it("backreference must equal an earlier capture (BRE and ERE)", () => {
    // \1 is a backreference, NOT a group: exactly one capture (group 1).
    expect(matchAt(pat("\\(a\\)\\1"), b("aa"), 0)).toEqual({
      start: 0,
      end: 2,
      captures: [{ start: 0, end: 1 }],
    });
    expect(matchAt(pat("\\(a\\)\\1"), b("ab"), 0)).toBeNull();
    expect(matchAt(pat("(a)\\1", ERE), b("aa"), 0)).toEqual({
      start: 0,
      end: 2,
      captures: [{ start: 0, end: 1 }],
    });
  });

  it("repeats are greedy-longest (POSIX leftmost-longest)", () => {
    expect(matchAt(pat("a*"), b("baaaa"), 1)).toEqual({ start: 1, end: 5, captures: [] });
    expect(matchAt(pat("a+", ERE), b("baaa"), 1)).toEqual({ start: 1, end: 4, captures: [] });
    expect(matchAt(pat("a{2,3}", ERE), b("aaaaa"), 0)).toEqual({ start: 0, end: 3, captures: [] });
  });

  it("alternation picks the LONGEST branch, not the first (POSIX ≠ JS)", () => {
    // JS RegExp would give {0,1} for /a|ab/ on "ab" — POSIX gives {0,2}.
    expect(matchAt(pat("a|ab", ERE), b("ab"), 0)).toEqual({ start: 0, end: 2, captures: [] });
    expect(matchAt(pat("ab|a", ERE), b("ab"), 0)).toEqual({ start: 0, end: 2, captures: [] });
    expect(matchAt(pat("a\\|ab"), b("ab"), 0)).toEqual({ start: 0, end: 2, captures: [] });
  });

  it("capture numbering: groups in order of opening paren", () => {
    expect(matchAt(pat("(h)(e)", ERE), b("hello"), 0)).toEqual({
      start: 0,
      end: 2,
      captures: [
        { start: 0, end: 1 },
        { start: 1, end: 2 },
      ],
    });
  });

  it("a group that does not participate reports null in captures", () => {
    // "(a)|(b)" on "a": first branch wins, group 2 unset.
    expect(matchAt(pat("(a)|(b)", ERE), b("a"), 0)).toEqual({
      start: 0,
      end: 1,
      captures: [{ start: 0, end: 1 }, null],
    });
  });

  it("BRE capture group matches its subexpression", () => {
    expect(matchAt(pat("\\(ab\\)"), b("xab"), 1)).toEqual({
      start: 1,
      end: 3,
      captures: [{ start: 1, end: 3 }],
    });
  });
});

describe("searchRegex — leftmost match at or after `from`", () => {
  it("scans forward for the first starting position that matches", () => {
    const nodes = pat("a");
    expect(searchRegex(nodes, b("ba"), 0)).toEqual({ start: 1, end: 2, captures: [] });
    expect(searchRegex(nodes, b("ba"), 2)).toBeNull();
    expect(searchRegex(pat("z"), b("abc"), 0)).toBeNull();
  });

  it("returns a zero-width match at `from` when the pattern can match empty", () => {
    expect(searchRegex(pat("a*"), b("baaaac"), 0)).toEqual({ start: 0, end: 0, captures: [] });
    // "baaaac": four a's at 1..4 -> longest [1,5)
    expect(searchRegex(pat("a*"), b("baaaac"), 1)).toEqual({ start: 1, end: 5, captures: [] });
  });

  it("^ can never match after position 0 (no REG_NEWLINE)", () => {
    expect(searchRegex(pat("^a", ERE), b("ba"), 1)).toBeNull();
    expect(searchRegex(pat("^a", ERE), b("ba"), 0)).toBeNull();
  });

  it("$ matches zero-width at buffer end when reached", () => {
    expect(searchRegex(pat("a$", ERE), b("ba"), 0)).toEqual({ start: 1, end: 2, captures: [] });
  });
});

describe("substitute — minimal replacement semantics (T4 subset)", () => {
  // T4 subset pinned by setup_replacement (compile.c:666): & = whole match,
  // \0 = whole match, \1..\9 = capture (unset → empty), \X = literal X
  // (backslash dropped), everything else literal. Case modifiers (\u\l\U\L\E)
  // are T7 territory. C numb defaults to 1 → every eligible match is replaced.

  it("& expands to the whole match (global)", () => {
    const r = substitute(pat("b"), b("[&]"), b("abc"), { global: true });
    expect(s(r.out)).toBe("a[b]c");
    expect(r.changed).toBe(true);
  });

  it("non-global stops after the first replacement", () => {
    const r = substitute(pat("b"), b("X"), b("aba"), { global: false });
    expect(s(r.out)).toBe("aXa");
    expect(r.changed).toBe(true);
  });

  it("\\1..\\9 expand to captures", () => {
    // probe: -r 's/(h)(e)/\2\1/' on "hello" → "ehllo"
    const r = substitute(pat("(h)(e)", ERE), b("\\2\\1"), b("hello"), { global: false });
    expect(s(r.out)).toBe("ehllo");
    expect(r.changed).toBe(true);
  });

  it("\\0 expands to the whole match", () => {
    const r = substitute(pat("(b)", ERE), b("[\\0]"), b("abc"), { global: false });
    expect(s(r.out)).toBe("a[b]c");
  });

  it("unset capture expands to empty string (GNU sed 4.10, no error)", () => {
    // probe: 's/\(a\)\?x\|x/\1Q/' on "x" → "Q"
    const r = substitute(pat("\\(a\\)\\?x\\|x"), b("\\1Q"), b("x"), { global: false });
    expect(s(r.out)).toBe("Q");
  });

  it("\\X (non-digit) is literal X, backslash dropped; \\\\ is a literal backslash", () => {
    expect(s(substitute(pat("x"), b("\\y"), b("x"), { global: false }).out)).toBe("y");
    expect(s(substitute(pat("x"), b("\\\\"), b("x"), { global: false }).out)).toBe("\\");
  });

  it("no match → input unchanged, changed=false", () => {
    const r = substitute(pat("z"), b("y"), b("abc"), { global: true });
    expect(s(r.out)).toBe("abc");
    expect(r.changed).toBe(false);
  });

  it("empty-match loop: baaaac→xbxcx, baaaa→xbx, bab→xbxbx (global)", () => {
    const nodes = pat("a*");
    expect(s(substitute(nodes, b("x"), b("baaaac"), { global: true }).out)).toBe("xbxcx");
    expect(s(substitute(nodes, b("x"), b("baaaa"), { global: true }).out)).toBe("xbx");
    expect(s(substitute(nodes, b("x"), b("bab"), { global: true }).out)).toBe("xbxbx");
  });

  it("non-global empty match at 0: replaced, then the WHOLE line is copied after it", () => {
    // probe: 's/a*/x/' on "baaaac" → "xbaaaac" (start stays 0, right-copy from start)
    const r = substitute(pat("a*"), b("x"), b("baaaac"), { global: false });
    expect(s(r.out)).toBe("xbaaaac");
    expect(r.changed).toBe(true);
  });

  it("empty line with a zero-width-capable pattern → one replacement", () => {
    // probe: printf '\n' | sed 's/a*/x/g' → "x\n"
    const r = substitute(pat("a*"), b("x"), b(""), { global: true });
    expect(s(r.out)).toBe("x");
    expect(r.changed).toBe(true);
  });

  it("empty line with a pattern that cannot match empty → unchanged", () => {
    const r = substitute(pat("a"), b("x"), b(""), { global: true });
    expect(s(r.out)).toBe("");
    expect(r.changed).toBe(false);
  });

  it("literal bytes pass through untouched around the match", () => {
    const r = substitute(pat("[0-9]"), b("#"), b("a1b2c3"), { global: true });
    expect(s(r.out)).toBe("a#b#c#");
  });
});

describe("releaseRegex", () => {
  it("is a no-op that never throws (spec: regexp.release-regex)", () => {
    const nodes = pat("(a)+", ERE);
    expect(() => releaseRegex(nodes)).not.toThrow();
    // still usable afterwards (no-op semantics); capture = LAST iteration
    // (probe m08567: -r 's/(a|b)+/[\1]/' on "ab" -> "[b]")
    expect(matchAt(nodes, b("aa"), 0)).toEqual({
      start: 0,
      end: 2,
      captures: [{ start: 1, end: 2 }],
    });
  });
});