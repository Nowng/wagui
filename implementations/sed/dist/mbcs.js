/**
 * Multibyte character support, ported from spike/targets/sed/sed/mbcs.c.
 *
 * Byte mode (C locale, mb_cur_max == 1) is the T2 scope: UTF-8 detection
 * from the environment plus the is_mb_char classification contract.
 */
const state = { isUtf8: false, mbCurMax: 1 };
/**
 * mbcs.initialize_mbcs: is_utf8 = locale charset is UTF-8; mb_cur_max =
 * MB_CUR_MAX (glibc: 1 for C/POSIX, 6 for UTF-8). The env is injectable
 * for deterministic tests.
 */
export function initializeMbcs(env = process.env) {
    const codeset = env.LC_ALL || env.LC_CTYPE || env.LANG || "";
    const isUtf8 = /UTF-?8/i.test(codeset);
    state.isUtf8 = isUtf8;
    state.mbCurMax = isUtf8 ? 6 : 1;
}
export function mbcsState() {
    return state;
}
const isUtf8Lead = (c) => c >= 0xc2 && c <= 0xf4;
const isUtf8Cont = (c) => c >= 0x80 && c <= 0xbf;
/**
 * mbcs.is_mb_char — stateless port of the plan contract (the C function is
 * stateful via mbrtowc; callers in byte mode never exercise the multibyte
 * path, so the stateless classification below matches observable behavior):
 * nonzero if byte i is part of a valid multibyte sequence (including an
 * incomplete but valid prefix at end of buffer), zero for valid single
 * bytes and invalid bytes. NUL returns true — code-faithful to the C TODO
 * case even though the spec's doc comment claims zero (documented
 * doc/code mismatch; spec body notes it).
 */
export function isMbChar(buf, i) {
    if (i < 0 || i >= buf.length)
        return false;
    const c = buf[i];
    if (c === 0)
        return true; // mbrtowc case 0: "TODO: test this" in C.
    if (!state.isUtf8) {
        // C locale: 0x01-0x7f are valid single bytes (no pending state),
        // 0x80-0xff are invalid single bytes. Both → false (stateless).
        return false;
    }
    if (c < 0x80)
        return false; // ASCII single byte.
    if (isUtf8Lead(c)) {
        return utf8Sequence(buf, i).contains(i);
    }
    if (isUtf8Cont(c)) {
        // Continuation byte: walk back to the first continuation byte of the
        // run, then the lead must sit immediately before it.
        let p = i;
        while (p > 0 && isUtf8Cont(buf[p - 1]))
            p--;
        if (p === 0 || !isUtf8Lead(buf[p - 1]))
            return false;
        return utf8Sequence(buf, p - 1).contains(i);
    }
    return false; // 0xf5-0xff: never a UTF-8 lead or continuation.
}
/**
 * Classify the UTF-8 sequence starting at `start`. The sequence is valid
 * when its continuation bytes are all present and either the sequence
 * completes before a non-continuation byte, or the buffer ends mid-sequence
 * with only valid prefix bytes seen (the mbrtowc -2 "incomplete yet valid"
 * case). Extra continuation bytes past the expected count are not part of
 * the sequence (the completed character ends first).
 */
function utf8Sequence(buf, start) {
    const lead = buf[start];
    const expected = expectedContinuations(lead);
    if (expected === -1)
        return { contains: () => false };
    let j = start + 1;
    while (j < buf.length && isUtf8Cont(buf[j]))
        j++;
    const cont = j - start - 1;
    if (j < buf.length && cont !== expected) {
        // A non-continuation byte interrupts the sequence before it completed.
        return { contains: () => false };
    }
    const validLen = Math.min(cont, expected) + 1;
    return { contains: (i) => i >= start && i < start + validLen };
}
function expectedContinuations(lead) {
    if (lead >= 0xc2 && lead <= 0xdf)
        return 1;
    if (lead >= 0xe0 && lead <= 0xef)
        return 2;
    if (lead >= 0xf0 && lead <= 0xf4)
        return 3;
    return -1;
}
