// normalize_text (sed/compile.c:1306-1428) + convert_number (sed/compile.c:243-283).
// Byte-oriented faithful port for LC_ALL=C (MBRLEN==1 for every byte; the C
// multibyte branch is dead code here — documented deviation).
// Plan: docs/superpowers/plans/2026-12-08-wagui-4d-sed-impl.md Task 3.
import { RegexError } from "./ast.js";
/** convert_number: s[0] is the radix letter ('d'/'x'/'o'); digits follow.
 *  Mirrors C `char *result` semantics: value truncates to 0xFF; with no
 *  digits the result is the radix letter byte itself.
 *  Returns {byte, end} where end = index of first unconsumed byte (>=1). */
export function convertNumber(s, base) {
    let n = 0;
    let max = 1;
    let p = 1;
    for (; p < s.length && max <= 255; ++p, max *= base) {
        const d = digitVal(s[p]);
        if (d < 0 || base <= d)
            break;
        n = n * base + d;
    }
    const byte = p === 1 ? s[0] : n & 0xff;
    return { byte, end: p };
}
function digitVal(c) {
    if (c >= 0x30 && c <= 0x39)
        return c - 0x30;
    if (c >= 0x61 && c <= 0x66)
        return c - 0x61 + 10;
    if (c >= 0x41 && c <= 0x46)
        return c - 0x41 + 10;
    return -1;
}
function asciiUpper(b) {
    return b >= 0x61 && b <= 0x7a ? b - 0x20 : b;
}
/** normalize_text.
 *  mode "buffer"    = TEXT_BUFFER (script text; unknown escapes drop the backslash)
 *  mode "replacement" = TEXT_REPLACEMENT (& and \ results from \d\x\o get an extra backslash)
 *  mode "regex"     = TEXT_REGEX (bracket machine active iff posixlyExtended===false)
 *  posixlyExtended defaults to true (GNU mode). */
export function normalizeText(src, opts) {
    const mode = opts.mode;
    const machine = mode === "regex" && opts.posixlyExtended === false;
    const out = [];
    const n = src.length;
    let p = 0;
    let bracketState = 0;
    while (p < n) {
        const c = src[p];
        if (c === 0x5c /* \ */ && p + 1 < n && bracketState === 0) {
            p++; // consume backslash; examine escapee
            const e = src[p];
            switch (e) {
                case 0x61: // a
                    out.push(0x07);
                    p++;
                    continue;
                case 0x66: // f
                    out.push(0x0c);
                    p++;
                    continue;
                case 0x0a: // <newline>
                case 0x6e: // n
                    out.push(0x0a);
                    p++;
                    continue;
                case 0x72: // r
                    out.push(0x0d);
                    p++;
                    continue;
                case 0x74: // t
                    out.push(0x09);
                    p++;
                    continue;
                case 0x76: // v
                    out.push(0x0b);
                    p++;
                    continue;
                case 0x64: // d -> decimal
                case 0x78: // x -> hex
                case 0x6f: {
                    // o -> octal
                    const base = e === 0x64 ? 10 : e === 0x78 ? 16 : 8;
                    const { byte, end } = convertNumber(src.subarray(p), base);
                    if (mode === "replacement" && (byte === 0x26 /* & */ || byte === 0x5c /* \ */)) {
                        out.push(0x5c);
                    }
                    out.push(byte);
                    p += end;
                    continue;
                }
                case 0x63: {
                    // c
                    p++; // point at the character after \c
                    if (p < n) {
                        out.push(asciiUpper(src[p]) ^ 0x40);
                        if (src[p] === 0x5c) {
                            p++;
                            if (p >= n || src[p] !== 0x5c) {
                                throw new RegexError("recursive escaping after \\c not allowed", p);
                            }
                        }
                        p++;
                    }
                    else {
                        // trailing \c: 'c' is dropped; backslash passes up one level
                        if (mode !== "buffer")
                            out.push(0x5c);
                    }
                    continue;
                }
                default:
                    // unknown escape: pass backslash up one level (except TEXT_BUFFER), copy escapee
                    if (mode !== "buffer")
                        out.push(0x5c);
                    out.push(e);
                    p++;
                    continue;
            }
        }
        // bracket-subexpression machine (TEXT_REGEX, active only when !POSIXLY_EXTENDED)
        if (machine) {
            switch (c) {
                case 0x5b: // [
                    if (bracketState === 0)
                        bracketState = -1;
                    break;
                case 0x3a: // :
                case 0x2e: // .
                case 0x3d: // =
                    if (bracketState === -1 && out.length > 0 && out[out.length - 1] === 0x5b) {
                        bracketState = c;
                    }
                    break;
                case 0x5d: // ]
                    if (bracketState !== 0 && bracketState !== -1) {
                        const q1 = out.length >= 1 ? out[out.length - 1] : undefined;
                        const q2 = out.length >= 2 ? out[out.length - 2] : undefined;
                        if (q2 !== bracketState && q1 === bracketState)
                            bracketState = -1;
                    }
                    else if (bracketState === -1) {
                        bracketState = 0;
                    }
                    break;
            }
        }
        out.push(c);
        p++;
    }
    return Uint8Array.from(out);
}
