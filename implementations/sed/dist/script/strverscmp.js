// Version-string comparison, ported from the glibc FSM bundled with GNU sed 4.10
// (spike/targets/sed/lib/strverscmp.c). Used by the `v` command to compare a
// requested version against PACKAGE_VERSION (sed/compile.c, `case 'v'`).
//
// Byte-faithful: C strings are null-terminated and reading past the end yields
// 0, so `byteAt` returns 0 for out-of-range indices. (Passing raw buffers
// without that treatment breaks the equal-string case — `undefined` arithmetic
// produces NaN — so the past-end-is-zero rule is load-bearing, verified against
// the reference pins: 5.0>4.10, 4.10==4.10, 4.1<4.10, abc>4.10, 4.10.1>4.10.)
// states: S_N normal, S_I integral part, S_F fractional part, S_Z leading zeroes.
const S_N = 0x0;
const S_I = 0x3;
const S_F = 0x6;
const S_Z = 0x9;
// result_type: CMP return diff; LEN compare using length/diff; else a constant.
const CMP = 2;
const LEN = 3;
// Symbol class: 0 = non-digit (x), 1 = digit non-zero (d), 2 = '0'.
// (c === '0') + isdigit(c): '0' → 2, other digit → 1, else 0.
function digitClass(c) {
    return (c === 0x30 ? 1 : 0) + (isDigit(c) ? 1 : 0);
}
function isDigit(c) {
    return c >= 0x30 && c <= 0x39;
}
// Transition table, indexed [state + digitClass(nextChar)] over the 12 flat
// entries laid out row-major (S_N,S_I,S_F,S_Z × x,d,0).
const NEXT_STATE = [
    /* S_N */ S_N, S_I, S_Z,
    /* S_I */ S_N, S_I, S_I,
    /* S_F */ S_N, S_F, S_F,
    /* S_Z */ S_N, S_F, S_Z,
];
// Result table, indexed [state * 3 + digitClass(c2)] over the 36 entries
// (4 rows × 9 columns: c1-class × c2-class).
const RESULT_TYPE = [
    /* state   x/x  x/d  x/0  d/x  d/d  d/0  0/x  0/d  0/0 */
    /* S_N */ CMP, CMP, CMP, CMP, LEN, CMP, CMP, CMP, CMP,
    /* S_I */ CMP, -1, -1, +1, LEN, LEN, +1, LEN, LEN,
    /* S_F */ CMP, CMP, CMP, CMP, CMP, CMP, CMP, CMP, CMP,
    /* S_Z */ CMP, +1, +1, -1, CMP, CMP, -1, CMP, CMP,
];
/** Read byte i of a C-string-like buffer, returning 0 past the end (the null
 *  terminator and everything after it). */
function byteAt(a, i) {
    return i < a.length ? a[i] : 0;
}
/** Compare two version strings numerically-per-digit-run, like glibc strverscmp.
 *  Returns <0, 0, or >0. `a` is the left operand, `b` the right. */
export function strverscmp(a, b) {
    let p1 = 0;
    let p2 = 0;
    let c1 = byteAt(a, p1++);
    let c2 = byteAt(b, p2++);
    let state = S_N + digitClass(c1);
    let diff;
    while ((diff = c1 - c2) === 0) {
        if (c1 === 0)
            return diff;
        state = NEXT_STATE[state];
        c1 = byteAt(a, p1++);
        c2 = byteAt(b, p2++);
        state += digitClass(c1);
    }
    state = RESULT_TYPE[state * 3 + digitClass(c2)];
    switch (state) {
        case CMP:
            return diff;
        case LEN: {
            while (isDigit(byteAt(a, p1++))) {
                if (!isDigit(byteAt(b, p2++)))
                    return 1;
            }
            return isDigit(byteAt(b, p2)) ? -1 : diff;
        }
        default:
            return state;
    }
}
/** Compare two ASCII version strings encoded as UTF-8/bytes. Convenience wrapper
 *  that encodes the operands (used for the `v` command against PACKAGE_VERSION). */
export function strverscmpStr(a, b) {
    const enc = new TextEncoder();
    return strverscmp(enc.encode(a), enc.encode(b));
}
