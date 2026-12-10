import { describe, it, expect } from "vitest";
import { parseRegex } from "../regex/parse.js";
import { RegexError, type RegexNode } from "../regex/ast.js";

const b = (str: string): Uint8Array => Uint8Array.from(Buffer.from(str, "latin1"));

const GNU = { extended: false, posixBasic: false };
const ERE = { extended: true, posixBasic: false };
const POSIX_BRE = { extended: false, posixBasic: true };
const POSIX_ERE = { extended: true, posixBasic: true };

const ch = (byte: number): RegexNode => ({ kind: "char", byte });
const rep = (body: RegexNode, min: number, max: number | null): RegexNode => ({
  kind: "repeat",
  min,
  max,
  body,
});

describe("parseRegex basics", () => {
  it("empty pattern -> empty AST", () => {
    expect(parseRegex(b(""), GNU)).toEqual([]);
  });
  it("literal bytes", () => {
    expect(parseRegex(b("abc"), GNU)).toEqual([ch(0x61), ch(0x62), ch(0x63)]);
  });
  it("dot -> anyChar", () => {
    expect(parseRegex(b("."), GNU)).toEqual([{ kind: "anyChar" }]);
  });
});

describe("parseRegex leading repeat operators (probed)", () => {
  it("BRE leading * degrades to literal", () => {
    expect(parseRegex(b("*a"), GNU)).toEqual([ch(0x2a), ch(0x61)]);
  });
  it("BRE leading \\{2\\} degrades to literal { 2 }", () => {
    expect(parseRegex(b("\\{2\\}"), GNU)).toEqual([ch(0x7b), ch(0x32), ch(0x7d)]);
  });
  it("ERE leading * + ? { all error", () => {
    for (const p of ["*", "+", "?", "{"]) {
      expect(() => parseRegex(b(p), ERE)).toThrow("Invalid preceding regular expression");
    }
  });
});

describe("parseRegex anchors", () => {
  it("^ anchors only at sequence start (BRE); always in ERE", () => {
    expect(parseRegex(b("^a"), GNU)).toEqual([{ kind: "anchorStart" }, ch(0x61)]);
    expect(parseRegex(b("a^"), GNU)).toEqual([ch(0x61), ch(0x5e)]);
    // group boundary resets the sequence (BRE needs \( \))
    expect(parseRegex(b("\\(^a\\)"), GNU)).toEqual([{ kind: "group", sub: [{ kind: "anchorStart" }, ch(0x61)] }]);
    // ERE: RE_CONTEXT_INDEP_ANCHORS — ^ is always an anchor (probed: a^ no match)
    expect(parseRegex(b("a^"), ERE)).toEqual([ch(0x61), { kind: "anchorStart" }]);
    expect(parseRegex(b("(^a)"), ERE)).toEqual([{ kind: "group", sub: [{ kind: "anchorStart" }, ch(0x61)] }]);
  });
  it("$ always anchors in ERE (probed: a$b vs 'a$b' = no match)", () => {
    expect(parseRegex(b("a$"), ERE)).toEqual([ch(0x61), { kind: "anchorEnd" }]);
    expect(parseRegex(b("a$b"), ERE)).toEqual([ch(0x61), { kind: "anchorEnd" }, ch(0x62)]);
    expect(parseRegex(b("(a$)"), ERE)).toEqual([
      { kind: "group", sub: [ch(0x61), { kind: "anchorEnd" }] },
    ]);
    // BRE: mid-sequence $ is a literal (probed: a$b vs 'a$b' = match)
    expect(parseRegex(b("a$b"), GNU)).toEqual([ch(0x61), ch(0x24), ch(0x62)]);
  });
  it("$ anchors before \\) or \\| (BRE)", () => {
    expect(parseRegex(b("a$\\|b"), GNU)).toEqual([
      { kind: "alt", branches: [[ch(0x61), { kind: "anchorEnd" }], [ch(0x62)]] },
    ]);
    expect(parseRegex(b("\\(a$\\)"), GNU)).toEqual([
      { kind: "group", sub: [ch(0x61), { kind: "anchorEnd" }] },
    ]);
  });
  it("BRE ^* = anchor + literal * ; ERE operator-after-anchor errors", () => {
    expect(parseRegex(b("^*a"), GNU)).toEqual([
      { kind: "anchorStart" },
      ch(0x2a),
      ch(0x61),
    ]);
    expect(() => parseRegex(b("^*"), ERE)).toThrow("Invalid preceding regular expression");
    expect(() => parseRegex(b("^{2}"), ERE)).toThrow("Invalid preceding regular expression");
  });
});

describe("parseRegex repeat nesting", () => {
  it("a** nests in GNU BRE and GNU ERE", () => {
    const a = ch(0x61);
    expect(parseRegex(b("a**"), GNU)).toEqual([rep(rep(a, 0, null), 0, null)]);
    expect(parseRegex(b("a**"), ERE)).toEqual([rep(rep(a, 0, null), 0, null)]);
  });
  it("--posix BRE rejects nesting (bre-star-star pin)", () => {
    expect(() => parseRegex(b("a**"), POSIX_BRE)).toThrow("Invalid preceding regular expression");
  });
  it("--posix ERE allows nesting", () => {
    const a = ch(0x61);
    expect(parseRegex(b("a**"), POSIX_ERE)).toEqual([rep(rep(a, 0, null), 0, null)]);
  });
  it("a* a+ a? bounds", () => {
    const a = ch(0x61);
    expect(parseRegex(b("a*"), GNU)).toEqual([rep(a, 0, null)]);
    expect(parseRegex(b("a+"), ERE)).toEqual([rep(a, 1, null)]);
    expect(parseRegex(b("a?"), ERE)).toEqual([rep(a, 0, 1)]);
  });
});

describe("parseRegex intervals", () => {
  it("ERE {n} {n,} {,n} {,}", () => {
    const a = ch(0x61);
    expect(parseRegex(b("a{2}"), ERE)).toEqual([rep(a, 2, 2)]);
    expect(parseRegex(b("a{2,}"), ERE)).toEqual([rep(a, 2, null)]);
    expect(parseRegex(b("a{,2}"), ERE)).toEqual([rep(a, 0, 2)]);
    expect(parseRegex(b("a{,}"), ERE)).toEqual([rep(a, 0, null)]);
  });
  it("ERE {} {2,1} {2 {, error", () => {
    expect(() => parseRegex(b("a{}"), ERE)).toThrow("Invalid content of \\{\\}");
    expect(() => parseRegex(b("a{2,1}"), ERE)).toThrow("Invalid content of \\{\\}");
    expect(() => parseRegex(b("a{2"), ERE)).toThrow("Unmatched \\{");
    expect(() => parseRegex(b("a{,"), ERE)).toThrow("Unmatched \\{");
  });
  it("BRE \\{n\\} works; \\{ without \\} errors", () => {
    const a = ch(0x61);
    expect(parseRegex(b("a\\{2\\}"), GNU)).toEqual([rep(a, 2, 2)]);
    expect(() => parseRegex(b("a\\{2"), GNU)).toThrow("Unmatched \\{");
    expect(() => parseRegex(b("a\\{}"), GNU)).toThrow("Unmatched \\{");
  });
  it("bare { in BRE is a literal", () => {
    expect(parseRegex(b("a{2}"), GNU)).toEqual([ch(0x61), ch(0x7b), ch(0x32), ch(0x7d)]);
  });
  it("--posix BRE keeps \\{\\} intervals working (only warns)", () => {
    const a = ch(0x61);
    expect(parseRegex(b("a\\{2\\}"), POSIX_BRE)).toEqual([rep(a, 2, 2)]);
  });
});

describe("parseRegex escapes", () => {
  it("\\0 is literal '0' (probed)", () => {
    expect(parseRegex(b("\\0"), GNU)).toEqual([ch(0x30)]);
    expect(parseRegex(b("\\0"), ERE)).toEqual([ch(0x30)]);
  });
  it("\\1-\\9 are backrefs gated on groupsOpened", () => {
    expect(() => parseRegex(b("\\1"), GNU)).toThrow("Invalid back reference");
    expect(parseRegex(b("\\(a\\)\\1"), GNU)).toEqual([
      { kind: "group", sub: [ch(0x61)] },
      { kind: "backref", n: 1 },
    ]);
    expect(() => parseRegex(b("\\(a\\)\\2"), GNU)).toThrow("Invalid back reference");
    // \11 = backref 1 + literal '1'
    expect(parseRegex(b("\\(a\\)\\11"), GNU)).toEqual([
      { kind: "group", sub: [ch(0x61)] },
      { kind: "backref", n: 1 },
      ch(0x31),
    ]);
  });
  it("unknown escape -> literal char (probed: \\y -> y)", () => {
    expect(parseRegex(b("\\y"), GNU)).toEqual([ch(0x79)]);
    expect(parseRegex(b("\\y"), ERE)).toEqual([ch(0x79)]);
  });
  it("\\b \\B \\< \\> \\w \\W are word ops in GNU mode", () => {
    expect(parseRegex(b("\\b"), GNU)).toEqual([{ kind: "wordBoundary", which: "b" }]);
    expect(parseRegex(b("\\B"), GNU)).toEqual([{ kind: "wordBoundary", which: "B" }]);
    expect(parseRegex(b("\\<"), GNU)).toEqual([{ kind: "wordBoundary", which: "start" }]);
    expect(parseRegex(b("\\>"), GNU)).toEqual([{ kind: "wordBoundary", which: "end" }]);
    expect(parseRegex(b("\\w"), GNU)).toEqual([{ kind: "wordChar", negated: false }]);
    expect(parseRegex(b("\\W"), GNU)).toEqual([{ kind: "wordChar", negated: true }]);
  });
  it("--posix degrades word ops to literal chars (probed)", () => {
    expect(parseRegex(b("\\b"), POSIX_BRE)).toEqual([ch(0x62)]);
    expect(parseRegex(b("\\w"), POSIX_ERE)).toEqual([ch(0x77)]);
  });
  it("trailing lone backslash throws (defensive)", () => {
    expect(() => parseRegex(b("a\\"), GNU)).toThrow("Trailing backslash");
  });
});

describe("parseRegex groups and alternation", () => {
  it("ERE (a|b)", () => {
    expect(parseRegex(b("(a|b)"), ERE)).toEqual([
      { kind: "group", sub: [{ kind: "alt", branches: [[ch(0x61)], [ch(0x62)]] }] },
    ]);
  });
  it("BRE \\(a\\|b\\)", () => {
    expect(parseRegex(b("\\(a\\|b\\)"), GNU)).toEqual([
      { kind: "group", sub: [{ kind: "alt", branches: [[ch(0x61)], [ch(0x62)]] }] },
    ]);
  });
  it("unmatched parens", () => {
    expect(() => parseRegex(b("(a"), ERE)).toThrow("Unmatched ( or \\(");
    expect(() => parseRegex(b("\\(*a"), GNU)).toThrow("Unmatched ( or \\(");
    expect(() => parseRegex(b("a)"), ERE)).toThrow("Unmatched ) or \\)");
  });
  it("bare ( ) | are literals in BRE", () => {
    expect(parseRegex(b("(a|b)"), GNU)).toEqual([
      ch(0x28), ch(0x61), ch(0x7c), ch(0x62), ch(0x29),
    ]);
  });
});

describe("parseRegex character classes", () => {
  it("[abc] and [^abc]", () => {
    expect(parseRegex(b("[abc]"), GNU)).toEqual([
      { kind: "class", negated: false, items: [ch(0x61), ch(0x62), ch(0x63)] },
    ]);
    expect(parseRegex(b("[^abc]"), GNU)).toEqual([
      { kind: "class", negated: true, items: [ch(0x61), ch(0x62), ch(0x63)] },
    ]);
  });
  it("] as first member is literal; []a] = {] a}", () => {
    expect(parseRegex(b("[]a]"), GNU)).toEqual([
      { kind: "class", negated: false, items: [ch(0x5d), ch(0x61)] },
    ]);
  });
  it("dash rules (H3, probe-verified)", () => {
    // leading dash literal: [-a] = {- a}
    expect(parseRegex(b("[-a]"), GNU)).toEqual([
      { kind: "class", negated: false, items: [ch(0x2d), ch(0x61)] },
    ]);
    // trailing dash literal: [a-]
    expect(parseRegex(b("[a-]"), GNU)).toEqual([
      { kind: "class", negated: false, items: [ch(0x61), ch(0x2d)] },
    ]);
    // range: [a-c]
    expect(parseRegex(b("[a-c]"), GNU)).toEqual([
      { kind: "class", negated: false, items: [{ kind: "range", from: 0x61, to: 0x63 }] },
    ]);
    // [.-0] = range '.'-0 (probed: matches . / 0, not -)
    expect(parseRegex(b("[.-0]"), GNU)).toEqual([
      { kind: "class", negated: false, items: [{ kind: "range", from: 0x2e, to: 0x30 }] },
    ]);
    // [--0] = range '-'-0 only: the range consumes the leading literal dash
    // (dfa.c: left operand consumed into the range; probed [a-a] matches 'a' only)
    expect(parseRegex(b("[--0]"), GNU)).toEqual([
      {
        kind: "class",
        negated: false,
        items: [{ kind: "range", from: 0x2d, to: 0x30 }],
      },
    ]);
  });
  it("Invalid range end cases (probed)", () => {
    for (const p of ["[a-.]", "[z-a]", "[a-c-x]", "[a--z]", "[a-b-c]", "[x-y-z]", "[[:digit:]-x]"]) {
      expect(() => parseRegex(b(p), GNU)).toThrow("Invalid range end");
    }
  });
  it("backslash inside a class is literal and does not escape ]", () => {
    // [a\]] = class {a, \} followed by literal ']' (probed: input "]" matches neither)
    expect(parseRegex(b("[a\\]]"), GNU)).toEqual([
      { kind: "class", negated: false, items: [ch(0x61), ch(0x5c)] },
      ch(0x5d),
    ]);
  });
  it("POSIX [[:digit:]] and invalid names", () => {
    expect(parseRegex(b("[[:digit:]]"), GNU)).toEqual([
      { kind: "class", negated: false, items: [{ kind: "posixName", name: "digit" }] },
    ]);
    expect(() => parseRegex(b("[[:bogus:]]"), GNU)).toThrow("Invalid character class name");
  });
  it("collating/equivalence symbols need a nested [ (probed)", () => {
    expect(parseRegex(b("[a[.b.]c]"), GNU)).toEqual([
      {
        kind: "class",
        negated: false,
        items: [ch(0x61), { kind: "collSymOrBrkt", text: "b" }, ch(0x63)],
      },
    ]);
    expect(parseRegex(b("[a[=b=]c]"), GNU)).toEqual([
      {
        kind: "class",
        negated: false,
        items: [ch(0x61), { kind: "collSymOrBrkt", text: "b" }, ch(0x63)],
      },
    ]);
    // top-level [.a] is just literal members . and a
    expect(parseRegex(b("[.a]"), GNU)).toEqual([
      { kind: "class", negated: false, items: [ch(0x2e), ch(0x61)] },
    ]);
  });
  it("unterminated class or symbol throws at the class start", () => {
    expect(() => parseRegex(b("[a"), GNU)).toThrow("Unmatched [ or [^");
    expect(() => parseRegex(b("[a[.b]"), GNU)).toThrow("Unmatched [ or [^");
  });
});

describe("parseRegex error positions", () => {
  it("RegexError carries charPos", () => {
    try {
      parseRegex(b("a)"), ERE);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(RegexError);
      expect((e as RegexError).charPos).toBe(1);
    }
  });
});