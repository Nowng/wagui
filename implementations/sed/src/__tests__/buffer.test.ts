import { describe, expect, it } from "vitest";
import {
  type Line,
  ByteBuf,
  INITIAL_BUFFER_SIZE,
  REPL_ASIS,
  REPL_LOWERCASE,
  REPL_LOWERCASE_FIRST,
  REPL_UPPERCASE,
  REPL_UPPERCASE_FIRST,
  add1Buffer,
  addBuffer,
  createLine,
  freeBuffer,
  getBuffer,
  initBuffer,
  lineAppend,
  lineCopy,
  lineExchange,
  lineReset,
  panicMessage,
  resizeLine,
  sizeBuffer,
  strAppend,
  strAppendModified,
} from "../buffer.js";

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const live = (l: Line) => l.text.subarray(l.active, l.active + l.length);

describe("struct buffer (utils.init/get/add/size/free/add1-buffer)", () => {
  it("initBuffer starts empty with at least one element preallocated", () => {
    const b = initBuffer();
    expect(sizeBuffer(b)).toBe(0);
    expect(b.bytes.length).toBeGreaterThanOrEqual(1);
  });

  it("addBuffer appends and returns the copy-start offset (add_buffer returns memcpy result)", () => {
    const b = initBuffer();
    const off1 = addBuffer(b, ascii("hello"));
    expect(off1).toBe(0);
    const off2 = addBuffer(b, ascii(" world"));
    expect(off2).toBe(5);
    expect(sizeBuffer(b)).toBe(11);
  });

  it("addBuffer grows by the deficit and preserves prior content", () => {
    const b = initBuffer();
    for (let i = 0; i < 100; i++) addBuffer(b, ascii("x"));
    expect(sizeBuffer(b)).toBe(100);
    expect(getBuffer(b, 0, 100)).toEqual(new Uint8Array(100).fill(0x78));
  });

  it("getBuffer returns a copy, not a view", () => {
    const b = initBuffer();
    addBuffer(b, ascii("abc"));
    const g = getBuffer(b, 0, 3);
    g[0] = 0x7a;
    expect(b.bytes[0]).toBe(0x61);
  });

  it("sizeBuffer tracks used length independently of capacity", () => {
    const b = initBuffer();
    addBuffer(b, ascii("abc"));
    expect(sizeBuffer(b)).toBe(3);
    addBuffer(b, ascii("de"));
    expect(sizeBuffer(b)).toBe(5);
  });

  it("add1Buffer stores one char and returns its position; grows by one when full", () => {
    const b = initBuffer();
    const p1 = add1Buffer(b, 0x61);
    expect(p1).toBe(0);
    expect(sizeBuffer(b)).toBe(1);
    expect(add1Buffer(b, 0x62)).toBe(1);
    expect(sizeBuffer(b)).toBe(2);
    expect(getBuffer(b, 0, 2)).toEqual(ascii("ab"));
  });

  it("add1Buffer with EOF appends nothing and returns null (design utils.add1-buffer)", () => {
    const b = initBuffer();
    add1Buffer(b, 0x61);
    expect(add1Buffer(b, -1)).toBeNull();
    expect(sizeBuffer(b)).toBe(1);
  });

  it("freeBuffer is safe on null and on used buffers", () => {
    expect(() => freeBuffer(null)).not.toThrow();
    const b = initBuffer();
    addBuffer(b, ascii("x"));
    expect(() => freeBuffer(b)).not.toThrow();
  });
});

describe("struct line (execute.line-init/reset/copy/exchange/append)", () => {
  it("lineInit: length 0, chomped=true, INITIAL_BUFFER_SIZE capacity", () => {
    const l = createLine();
    expect(l.length).toBe(0);
    expect(l.chomped).toBe(true);
    expect(l.text.length - l.active).toBeGreaterThanOrEqual(INITIAL_BUFFER_SIZE);
  });

  it("lineReset empties the line and keeps its capacity", () => {
    const l = createLine();
    strAppend(l, ascii("hello"));
    lineReset(l);
    expect(l.length).toBe(0);
    expect(live(l).length).toBe(0);
  });

  it("lineCopy overwrites destination content and chomped flag", () => {
    const from = createLine();
    strAppend(from, ascii("src"));
    from.chomped = false;
    const to = createLine();
    strAppend(to, ascii("a much longer destination line"));
    lineCopy(from, to);
    expect(live(to)).toEqual(ascii("src"));
    expect(to.length).toBe(3);
    expect(to.chomped).toBe(false);
  });

  it("lineCopy folds a consumed (inactive) destination prefix", () => {
    const from = createLine();
    strAppend(from, ascii("xyz"));
    const to = createLine();
    strAppend(to, ascii("0123456789"));
    to.active = 5; // simulate consumed prefix
    to.length = 5; // live = "56789"
    lineCopy(from, to);
    expect(live(to)).toEqual(ascii("xyz"));
    expect(to.active).toBe(0);
  });

  it("lineExchange swaps content, chomped and capacity between two lines", () => {
    const a = createLine();
    strAppend(a, ascii("A"));
    a.chomped = true;
    const b = createLine();
    strAppend(b, ascii("BB"));
    b.chomped = false;
    lineExchange(a, b);
    expect(live(a)).toEqual(ascii("BB"));
    expect(a.chomped).toBe(false);
    expect(live(b)).toEqual(ascii("A"));
    expect(b.chomped).toBe(true);
  });

  it("lineAppend inserts one delimiter byte then source bytes; chomped follows source", () => {
    const dst = createLine();
    strAppend(dst, ascii("head"));
    const src = createLine();
    strAppend(src, ascii("tail"));
    src.chomped = false;
    lineAppend(dst, src, 0x0a);
    expect(live(dst)).toEqual(ascii("head\ntail"));
    expect(dst.chomped).toBe(false);
  });
});

describe("resizeLine (execute.resize-line)", () => {
  it("grows capacity for len more bytes, preserving live content", () => {
    const l = createLine();
    strAppend(l, ascii("abc"));
    resizeLine(l, 1000);
    expect(l.text.length - l.active).toBeGreaterThanOrEqual(l.length + 1000);
    expect(live(l)).toEqual(ascii("abc"));
  });

  it("folds the inactive prefix when alloc is below half of it", () => {
    const l = createLine();
    strAppend(l, new Uint8Array(100).fill(0x61));
    // capacity is now 100 (max(needed, 2*old)); active=80 → alloc=20 < 80>>1=40
    expect(l.text.length).toBe(100);
    l.active = 80;
    l.length = 10; // live = last 10 bytes
    resizeLine(l, 5);
    expect(l.active).toBe(0);
    expect(l.length).toBe(10);
    expect(live(l)).toEqual(new Uint8Array(10).fill(0x61));
    expect(l.text.length).toBeGreaterThanOrEqual(10 + 5);
  });
});

describe("strAppend (execute.str-append)", () => {
  it("appends bytes at active+length and updates length", () => {
    const l = createLine();
    strAppend(l, ascii("hello"));
    expect(l.length).toBe(5);
    expect(live(l)).toEqual(ascii("hello"));
    strAppend(l, ascii(" world"));
    expect(l.length).toBe(11);
    expect(live(l)).toEqual(ascii("hello world"));
  });

  it("grows past the initial 50-byte capacity", () => {
    const l = createLine();
    const big = new Uint8Array(500).fill(0x61);
    strAppend(l, big);
    expect(l.length).toBe(500);
    expect(live(l)).toEqual(big);
  });

  it("appending zero bytes is a no-op", () => {
    const l = createLine();
    strAppend(l, ascii("ab"));
    strAppend(l, new Uint8Array(0));
    expect(l.length).toBe(2);
  });
});

describe("strAppendModified (execute.str-append-modified)", () => {
  const mod = (s: string | Uint8Array, type: number) => {
    const l = createLine();
    strAppendModified(l, typeof s === "string" ? ascii(s) : s, type);
    return Buffer.from(live(l)).toString("latin1");
  };

  it("REPL_ASIS degrades to plain str_append", () => {
    expect(mod("hI", REPL_ASIS)).toBe("hI");
  });

  it("sticky U uppercases every character", () => {
    expect(mod("hElLo", REPL_UPPERCASE)).toBe("HELLO");
  });

  it("sticky L lowercases every character", () => {
    expect(mod("hElLo", REPL_LOWERCASE)).toBe("hello");
  });

  it("one-shot u uppercases only the first character, rest stays raw", () => {
    const l = createLine();
    strAppendModified(l, ascii("hElLo"), REPL_UPPERCASE_FIRST);
    // 'h' → 'H', rest "ElLo" copied raw (C: type becomes ASIS after the one-shot)
    expect(Buffer.from(live(l)).toString("latin1")).toBe("HElLo");
  });

  it("one-shot l lowercases only the first character", () => {
    const l = createLine();
    strAppendModified(l, ascii("HeLLo"), REPL_LOWERCASE_FIRST);
    expect(Buffer.from(live(l)).toString("latin1")).toBe("heLLo");
  });

  it("combined types: FIRST bit consumes itself, remaining sticky bit governs the rest", () => {
    // REPL_UPPERCASE_FIRST | REPL_UPPERCASE (5): first char upper via one-shot, rest upper via sticky
    const l = createLine();
    strAppendModified(l, ascii("aBc"), REPL_UPPERCASE_FIRST | REPL_UPPERCASE);
    expect(Buffer.from(live(l)).toString("latin1")).toBe("ABC");
    // REPL_LOWERCASE_FIRST | REPL_UPPERCASE (9): first char lower via one-shot, rest upper via sticky
    const l2 = createLine();
    strAppendModified(l2, ascii("aBc"), REPL_LOWERCASE_FIRST | REPL_UPPERCASE);
    expect(Buffer.from(live(l2)).toString("latin1")).toBe("aBC");
  });

  it("invalid high bytes copy raw while conversion continues", () => {
    // C: invalid byte clears only the FIRST bits; sticky UPPERCASE stays on,
    // so 'b' after the invalid 0x80 still converts to 'B'.
    const l = createLine();
    strAppendModified(l, Uint8Array.from([0x61, 0x80, 0x62]), REPL_UPPERCASE);
    expect(Array.from(live(l))).toEqual([0x41, 0x80, 0x42]);
  });

  it("NUL byte copies the rest raw (mbrtowc case 0)", () => {
    const l = createLine();
    strAppendModified(l, Uint8Array.from([0x61, 0x00, 0x62]), REPL_UPPERCASE);
    expect(Array.from(live(l))).toEqual([0x41, 0x00, 0x62]);
  });
});