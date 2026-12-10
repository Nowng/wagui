/**
 * Byte buffer and line operations for wagui-sed, ported from the legacy C
 * targets (spike/targets/sed/sed/utils.c and execute.c).
 *
 * Two distinct structures exist in C and are kept distinct here:
 * - ByteBuf  = struct buffer (utils.c): type-agnostic byte storage.
 * - Line     = struct line (execute.c): active-offset + chomped-flag line
 *   storage. In byte mode (mb_cur_max == 1) the C mbstate field has no
 *   observable effect, so it is omitted; the MBRLEN resync loop in
 *   strAppend only runs when mb_cur_max > 1 && !is_utf8, which is also out
 *   of byte-mode scope.
 *
 * Growth policy: whenever C calls xpalloc the amortized policy is roughly
 * "grow to max(needed, 2 * old)". We mirror that with
 * newCap = max(needed, 2 * oldCap).
 */

export const EXIT_PANIC = 4;
export const INITIAL_BUFFER_SIZE = 50;
export const DFA_SLOP = 1;

/** sed.h enum replacement_types. */
export const REPL_ASIS = 0;
export const REPL_UPPERCASE = 1;
export const REPL_LOWERCASE = 2;
export const REPL_UPPERCASE_FIRST = 4;
export const REPL_LOWERCASE_FIRST = 8;
export const REPL_MODIFIERS = REPL_UPPERCASE_FIRST | REPL_LOWERCASE_FIRST;

/** struct buffer (utils.c). */
export class ByteBuf {
  bytes: Uint8Array;
  size: number;

  constructor(initial = 0) {
    // init_buffer: b = xpalloc(NULL, &allocated, 1, -1, 1) → at least 1 element.
    this.bytes = new Uint8Array(Math.max(initial, 1));
    this.size = 0;
  }
}

export function initBuffer(): ByteBuf {
  return new ByteBuf();
}

/** utils.get_buffer: return the base pointer (as a raw view). */
export function getBuffer(b: ByteBuf, start: number, end: number): Uint8Array {
  return b.bytes.slice(start, end);
}

/** utils.size_buffer: used length, independent of capacity. */
export function sizeBuffer(b: ByteBuf): number {
  return b.size;
}

/**
 * utils.add_buffer: append p, growing by the deficit. Returns the
 * copy-start offset (C returns the memcpy result, i.e. where the data
 * landed) so callers can continue writing in place.
 */
export function addBuffer(b: ByteBuf, p: Uint8Array): number {
  const avail = b.bytes.length - b.size;
  if (avail < p.length) {
    const needed = b.size + p.length;
    const next = new Uint8Array(Math.max(needed, 2 * b.bytes.length));
    next.set(b.bytes);
    b.bytes = next;
  }
  const result = b.size;
  b.bytes.set(p, result);
  b.size += p.length;
  return result;
}

/**
 * utils.add1_buffer: store one char cheaply, returning its position.
 * c === -1 (EOF) appends nothing and returns null (design utils.add1-buffer).
 */
export function add1Buffer(b: ByteBuf, c: number): number | null {
  if (c !== -1) {
    if (b.size === b.bytes.length) {
      const next = new Uint8Array(Math.max(b.size + 1, 2 * b.bytes.length));
      next.set(b.bytes);
      b.bytes = next;
    }
    const result = b.size;
    b.bytes[result] = c;
    b.size += 1;
    return result;
  }
  return null;
}

/** utils.free_buffer: NULL-safe. In TS the GC reclaims; kept as an API seam. */
export function freeBuffer(b: ByteBuf | null): void {
  if (b === null) return;
  b.bytes = new Uint8Array(0);
  b.size = 0;
}

/** struct line (execute.c). */
export interface Line {
  /** backing allocation; live bytes are text[active .. active+length) */
  text: Uint8Array;
  active: number;
  length: number;
  chomped: boolean;
}

export function createLine(state?: Line, initialSize = INITIAL_BUFFER_SIZE): Line {
  // line_init: chomped = true initially; mbstate copied or zeroed (byte-mode: no state).
  return {
    text: new Uint8Array(Math.max(initialSize, 1)),
    active: 0,
    length: 0,
    chomped: true,
  };
}

/**
 * execute.resize_line: guarantee capacity for len more live bytes.
 * Folds the inactive prefix when alloc < inactive >> 1 (the C memmove
 * branch); otherwise grows in place keeping the active offset.
 */
export function resizeLine(l: Line, len: number): void {
  const inactive = l.active;
  let alloc = l.text.length - l.active;
  if (alloc < inactive >> 1) {
    l.text.copyWithin(0, l.active, l.active + l.length);
    l.active = 0;
    alloc = l.text.length;
    if (len <= alloc - l.length) return;
  }
  const needed = l.active + l.length + len;
  if (l.text.length < needed) {
    const next = new Uint8Array(Math.max(needed, 2 * l.text.length));
    next.set(l.text);
    l.text = next;
  }
}

/** execute.line_reset: empty the line, keep its capacity. chomped untouched. */
export function lineReset(l: Line, state?: Line): void {
  if (l.text.length - l.active === 0) {
    const fresh = createLine(state, INITIAL_BUFFER_SIZE);
    l.text = fresh.text;
    l.active = fresh.active;
    l.length = 0;
  } else {
    l.length = 0;
  }
}

/** execute.line_copy: overwrite destination content and chomped flag (g/h). */
export function lineCopy(from: Line, to: Line, state?: Line): void {
  if (to.text.length - to.active < from.length) {
    // new block: no old content copied (C frees text and xallocs fresh)
    to.text = new Uint8Array(Math.max(from.length, 1));
  } else {
    // fold the inactive prefix first
    to.text.copyWithin(0, to.active, to.active + to.length);
  }
  to.active = 0;
  to.length = from.length;
  to.chomped = from.chomped;
  to.text.set(from.text.subarray(from.active, from.active + from.length), 0);
}

/** execute.line_append: one delimiter byte then source live bytes (G/H). */
export function lineAppend(dst: Line, src: Line, delim: number, state?: Line): void {
  strAppend(dst, Uint8Array.of(delim));
  strAppend(dst, src.text.subarray(src.active, src.active + src.length));
  dst.chomped = src.chomped;
}

/** execute.line_exchange: swap the whole struct line (x command). */
export function lineExchange(a: Line, b: Line, state?: Line): void {
  const tmp: Line = { text: a.text, active: a.active, length: a.length, chomped: a.chomped };
  a.text = b.text;
  a.active = b.active;
  a.length = b.length;
  a.chomped = b.chomped;
  b.text = tmp.text;
  b.active = tmp.active;
  b.length = tmp.length;
  b.chomped = tmp.chomped;
}

/**
 * execute.str_append: append bytes at active+length. The C MBRLEN resync
 * loop only runs for multibyte non-UTF-8 locales (mb_cur_max > 1 &&
 * !is_utf8); byte mode skips it entirely.
 */
export function strAppend(to: Line, string: Uint8Array): void {
  if (to.text.length - to.active - to.length < string.length) {
    resizeLine(to, string.length);
  }
  const newLength = to.length + string.length;
  to.text.set(string, to.active + to.length);
  to.length = newLength;
}

const isUpper = (c: number) => c >= 0x41 && c <= 0x5a;
const isLower = (c: number) => c >= 0x61 && c <= 0x7a;
const toUpper = (c: number) => (isLower(c) ? c - 32 : c);
const toLower = (c: number) => (isUpper(c) ? c + 32 : c);

/**
 * execute.str_append_modified: append `string` with case conversion per
 * `type` (sed.h enum replacement_types, ONE param — the C signature).
 * Byte-mode port:
 * - type === REPL_ASIS degrades to strAppend.
 * - NUL byte (mbrtowc case 0) → copy the rest raw, return.
 * - bytes >= 0x80 are invalid single bytes (mbrtowc case -1) → clear the
 *   one-shot bits; if type became ASIS copy the rest raw and return,
 *   else copy the byte raw and continue.
 * - ASCII: one-shot FIRST bits convert the first char only (then clear);
 *   remaining sticky REPL_UPPERCASE / REPL_LOWERCASE govern the rest.
 */
export function strAppendModified(to: Line, string: Uint8Array, type: number): void {
  if (type === REPL_ASIS) {
    strAppend(to, string);
    return;
  }
  if (to.text.length - to.active - to.length < string.length) {
    resizeLine(to, string.length);
  }
  for (let i = 0; i < string.length; i++) {
    const c = string[i];
    if (c === 0) {
      // NUL: copy the rest raw and return (C str_append rest).
      strAppend(to, string.subarray(i));
      return;
    }
    if (c >= 0x80) {
      // Invalid single byte in byte mode.
      type &= ~(REPL_UPPERCASE_FIRST | REPL_LOWERCASE_FIRST);
      if (type === REPL_ASIS) {
        strAppend(to, string.subarray(i));
        return;
      }
      strAppend(to, string.subarray(i, i + 1));
      continue;
    }
    let wc = c;
    if (type & (REPL_UPPERCASE_FIRST | REPL_LOWERCASE_FIRST)) {
      wc = type & REPL_UPPERCASE_FIRST ? toUpper(c) : toLower(c);
      type &= ~(REPL_UPPERCASE_FIRST | REPL_LOWERCASE_FIRST);
      if (type === REPL_ASIS) {
        strAppend(to, Uint8Array.of(wc));
        strAppend(to, string.subarray(i + 1));
        return;
      }
      // Combined type: fall through to sticky handling below.
    } else if (type & REPL_UPPERCASE) {
      wc = toUpper(c);
    } else {
      wc = toLower(c);
    }
    strAppend(to, Uint8Array.of(wc));
  }
}

/**
 * utils.panic message formatting (pure, testable). panic() itself writes
 * to stderr and exits EXIT_PANIC.
 */
export function panicMessage(program: string, msg: string): string {
  return `${program}: ${msg}\n`;
}

/** utils.panic: write "program: msg" to stderr and exit(EXIT_PANIC). */
export function panic(programName: string, msg: string): never {
  process.stderr.write(panicMessage(programName, msg));
  process.exit(EXIT_PANIC);
}