import { describe, it, expect } from "vitest";
import { convertNumber, normalizeText } from "../regex/normalize.js";
import { RegexError } from "../regex/ast.js";

const b = (str: string): Uint8Array => Uint8Array.from(Buffer.from(str, "latin1"));
const s = (u: Uint8Array): string => Buffer.from(u).toString("latin1");

describe("convertNumber", () => {
  it("decimal with digit cap of 3 and 0xFF truncation", () => {
    expect(convertNumber(b("d51"), 10)).toEqual({ byte: 0x33, end: 3 }); // '3'
    expect(convertNumber(b("d999"), 10)).toEqual({ byte: 0xe7, end: 4 }); // 999 & 0xff
    // 4th digit not consumed (max<=255 cap: 1,10,100 then 1000>255)
    expect(convertNumber(b("d1234"), 10)).toEqual({ byte: 0x7b, end: 4 }); // 123 & 0xff
  });
  it("hex with digit cap of 2", () => {
    expect(convertNumber(b("x41"), 16)).toEqual({ byte: 0x41, end: 3 });
    // 'z' is not a hex digit: only '1' is consumed -> value 1, end points at 'z'
    expect(convertNumber(b("x1zz"), 16)).toEqual({ byte: 1, end: 2 });
  });
  it("octal with digit cap of 3", () => {
    expect(convertNumber(b("o101"), 8)).toEqual({ byte: 0x41, end: 4 });
    expect(convertNumber(b("o777"), 8)).toEqual({ byte: 0xff, end: 4 });
  });
  it("no digits -> the radix letter byte itself", () => {
    expect(convertNumber(b("d"), 10)).toEqual({ byte: 0x64, end: 1 });
    expect(convertNumber(b("x"), 16)).toEqual({ byte: 0x78, end: 1 });
  });
  it("non-digit stops the scan", () => {
    expect(convertNumber(b("d12a3"), 10)).toEqual({ byte: 0x0c, end: 3 }); // 12 & 0xff
  });
});

describe("normalizeText known escapes", () => {
  const cases: Array<[string, string]> = [
    ["\\a", "\x07"],
    ["\\f", "\x0c"],
    ["\\n", "\n"],
    ["\\r", "\r"],
    ["\\t", "\t"],
    ["\\v", "\x0b"],
    ["\\\n", "\n"], // backslash-newline
  ];
  for (const [input, expected] of cases) {
    it(`${JSON.stringify(input)} -> ${JSON.stringify(expected)}`, () => {
      expect(s(normalizeText(b(input), { mode: "regex" }))).toBe(expected);
    });
  }
  it("\\b is NOT folded (conflicts with RE \\b — commented out in C source)", () => {
    expect(s(normalizeText(b("\\b"), { mode: "regex" }))).toBe("\\b");
  });
});

describe("normalizeText numeric escapes", () => {
  it("\\d65 -> 'A'", () => {
    expect(s(normalizeText(b("\\d65"), { mode: "regex" }))).toBe("A");
  });
  it("\\x41 -> 'A', \\o101 -> 'A'", () => {
    expect(s(normalizeText(b("\\x41"), { mode: "regex" }))).toBe("A");
    expect(s(normalizeText(b("\\o101"), { mode: "regex" }))).toBe("A");
  });
  it("\\x with no digits -> literal 'x'", () => {
    expect(s(normalizeText(b("a\\x-z"), { mode: "regex" }))).toBe("ax-z");
  });

  it("\\xb -> 0x0b ('b' IS a hex digit)", () => {
    expect(s(normalizeText(b("a\\xb"), { mode: "regex" }))).toBe("a\x0b");
  });
});

describe("normalizeText unknown escapes", () => {
  it("regex mode keeps the backslash", () => {
    expect(s(normalizeText(b("\\y"), { mode: "regex" }))).toBe("\\y");
  });
  it("buffer mode drops the backslash", () => {
    expect(s(normalizeText(b("\\y"), { mode: "buffer" }))).toBe("y");
  });
  it("replacement mode keeps the backslash", () => {
    expect(s(normalizeText(b("\\y"), { mode: "replacement" }))).toBe("\\y");
  });
});

describe("normalizeText \\c", () => {
  it("\\cA and \\ca -> 0x01 (toupper XOR 0x40)", () => {
    expect(s(normalizeText(b("\\cA"), { mode: "regex" }))).toBe("\x01");
    expect(s(normalizeText(b("\\ca"), { mode: "regex" }))).toBe("\x01");
  });
  it("\\c\\\\ -> 0x1C", () => {
    expect(s(normalizeText(b("\\c\\\\"), { mode: "regex" }))).toBe("\x1c");
  });
  it("\\c\\a throws (recursive escaping after \\c not allowed)", () => {
    expect(() => normalizeText(b("\\c\\a"), { mode: "regex" })).toThrow(RegexError);
    expect(() => normalizeText(b("\\c\\a"), { mode: "regex" })).toThrow(
      "recursive escaping after \\c not allowed",
    );
  });
  it("trailing \\c passes the backslash up one level (regex mode)", () => {
    expect(s(normalizeText(b("a\\c"), { mode: "regex" }))).toBe("a\\");
  });
  it("trailing \\c drops entirely in buffer mode", () => {
    expect(s(normalizeText(b("a\\c"), { mode: "buffer" }))).toBe("a");
  });
});

describe("normalizeText replacement-mode escaping", () => {
  it("\\d38 ('&') gets an extra leading backslash", () => {
    expect(s(normalizeText(b("\\d38"), { mode: "replacement" }))).toBe("\\&");
  });
  it("\\d92 ('\\') gets an extra leading backslash", () => {
    expect(s(normalizeText(b("\\d92"), { mode: "replacement" }))).toBe("\\\\");
  });
  it("ordinary results are not escaped", () => {
    expect(s(normalizeText(b("\\d65"), { mode: "replacement" }))).toBe("A");
  });
  it("buffer mode does not add the escape backslash", () => {
    expect(s(normalizeText(b("\\d38"), { mode: "buffer" }))).toBe("&");
  });
});

describe("normalizeText bracket machine (regex mode, !posixlyExtended)", () => {
  it("GNU mode (default) folds escapes inside classes", () => {
    expect(s(normalizeText(b("[a\\d65b]"), { mode: "regex" }))).toBe("[aAb]");
  });
  it("posix mode suppresses escapes inside the class", () => {
    expect(s(normalizeText(b("[a\\d65b]"), { mode: "regex", posixlyExtended: false }))).toBe(
      "[a\\d65b]",
    );
  });
  it("posix mode re-enables escapes after the class closes", () => {
    expect(
      s(normalizeText(b("[a[.ch.]b]\\t"), { mode: "regex", posixlyExtended: false })),
    ).toBe("[a[.ch.]b]\t");
  });
  it("buffer/replacement modes never run the machine", () => {
    expect(s(normalizeText(b("[a\\d65b]"), { mode: "buffer" }))).toBe("[aAb]");
    expect(s(normalizeText(b("[a\\d65b]"), { mode: "replacement" }))).toBe("[aAb]");
  });
});

describe("normalizeText trailing backslash", () => {
  it("a lone trailing backslash copies verbatim", () => {
    expect(s(normalizeText(b("ab\\"), { mode: "regex" }))).toBe("ab\\");
    expect(s(normalizeText(b("ab\\"), { mode: "buffer" }))).toBe("ab\\");
  });
});