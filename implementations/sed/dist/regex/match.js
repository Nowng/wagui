// POSIX leftmost-longest regex matcher + minimal s/// substitution (plan 4d Task 4).
//
// Semantics pinned by probes against GNU sed 4.10 / glibc regex(3) (no REG_NEWLINE):
// - leftmost-longest: at each start position, the LONGEST match wins; scan from
//   `from` returns the first position that yields any match (C re_search order).
// - alternation tries branches in order; the overall longest ending position wins
//   (ties: first-explored path — POSIX leaves ambiguous captures implementation-
//   defined; corpus differential will reveal any divergence from glibc).
// - capture group n = the LAST iteration that matched the group (probe: -r
//   's/(a|b)+/[\1]/' on "ab" -> "[b]").
// - `[.NAME.]` / `[=NAME=]` in the C locale behave as a bracket expression of the
//   NAME's individual bytes (probes: [.ab.] on "ab" -> "Qb", [=ab=] likewise).
// - backreference to an unset group never matches (probe: GNU sed 4.10).
// - `.` matches any byte including NUL/newline (no REG_NEWLINE).
//
// The matcher enumerates ALL completion paths (depth-first, deterministic order)
// and keeps the longest ending position — correctness-first. Nested unbounded
// repeats on very long lines can blow up (glibc DFA is linear); revisit with
// evidence if the T11 harness stumbles.
//
// substitute() is a faithful port of C do_subst (spike/targets/sed/sed/execute.c
// :1012-1140) with numb=1, hand-traced against the reference binary on the
// empty-match corpus probes ("baaaac" etc. — see plan Task 4 / ledger T4).
/** No-op: the AST is GC-managed; kept for API symmetry with C release_regex. */
export function releaseRegex(_nodes) {
    /* nothing to release */
}
// ---------------------------------------------------------------------------
// Group numbering: pre-order AST walk == parser order of '(' consumption.
// ---------------------------------------------------------------------------
const groupNumCache = new WeakMap();
function groupNumbers(nodes) {
    const cached = groupNumCache.get(nodes);
    if (cached)
        return cached;
    const map = new Map();
    let n = 0;
    const walk = (list) => {
        for (const node of list) {
            switch (node.kind) {
                case "group":
                    map.set(node, ++n);
                    walk(node.sub);
                    break;
                case "alt":
                    for (const branch of node.branches)
                        walk(branch);
                    break;
                case "repeat":
                    walk([node.body]);
                    break;
                default:
                    break;
            }
        }
    };
    walk(nodes);
    groupNumCache.set(nodes, map);
    return map;
}
// ---------------------------------------------------------------------------
// POSIX character classes (C locale, byte values 0-255).
// ---------------------------------------------------------------------------
function isAlpha(b) {
    return (b >= 65 && b <= 90) || (b >= 97 && b <= 122);
}
function isDigit(b) {
    return b >= 48 && b <= 57;
}
function isAlnum(b) {
    return isAlpha(b) || isDigit(b);
}
const POSIX_SETS = {
    alpha: isAlpha,
    alnum: isAlnum,
    ascii: (b) => b <= 127,
    blank: (b) => b === 32 || b === 9,
    cntrl: (b) => b < 32 || b === 127,
    digit: isDigit,
    graph: (b) => b > 32 && b < 127,
    lower: (b) => b >= 97 && b <= 122,
    print: (b) => b >= 32 && b <= 126,
    punct: (b) => (b >= 33 && b <= 47) ||
        (b >= 58 && b <= 64) ||
        (b >= 91 && b <= 96) ||
        (b >= 123 && b <= 126),
    space: (b) => b === 32 || (b >= 9 && b <= 13),
    upper: (b) => b >= 65 && b <= 90,
    word: (b) => isAlnum(b) || b === 95,
    xdigit: (b) => isDigit(b) || (b >= 65 && b <= 70) || (b >= 97 && b <= 102),
};
function isWordByte(b) {
    return (b !== undefined &&
        ((b >= 48 && b <= 57) ||
            (b >= 65 && b <= 90) ||
            (b >= 97 && b <= 122) ||
            b === 95));
}
function matchClass(negated, items, byte) {
    let inSet = false;
    for (const it of items) {
        switch (it.kind) {
            case "char":
                if (it.byte === byte)
                    inSet = true;
                break;
            case "range":
                if (byte >= it.from && byte <= it.to)
                    inSet = true;
                break;
            case "posixName": {
                const f = POSIX_SETS[it.name];
                if (f !== undefined && f(byte))
                    inSet = true;
                break;
            }
            case "collSymOrBrkt":
                // C-locale probe behavior: the name's individual bytes act as members.
                for (let i = 0; i < it.text.length; i++) {
                    if (it.text.charCodeAt(i) === byte)
                        inSet = true;
                }
                break;
        }
        if (inSet)
            break;
    }
    return negated ? !inSet : inSet;
}
// ---------------------------------------------------------------------------
// Enumeration core: matchFrom walks nodes[idx..] and calls cont once per
// completed path, with the live `caps` array reflecting the current path.
// Callers that record a match MUST snapshot (caps.slice()).
// ---------------------------------------------------------------------------
function matchFrom(nodes, idx, input, pos, caps, gnums, cont) {
    if (idx === nodes.length) {
        cont(pos);
        return;
    }
    const node = nodes[idx];
    switch (node.kind) {
        case "char":
            if (pos < input.length && input[pos] === node.byte) {
                matchFrom(nodes, idx + 1, input, pos + 1, caps, gnums, cont);
            }
            return;
        case "anyChar":
            if (pos < input.length) {
                matchFrom(nodes, idx + 1, input, pos + 1, caps, gnums, cont);
            }
            return;
        case "anchorStart":
            if (pos === 0) {
                matchFrom(nodes, idx + 1, input, pos, caps, gnums, cont);
            }
            return;
        case "anchorEnd":
            if (pos === input.length) {
                matchFrom(nodes, idx + 1, input, pos, caps, gnums, cont);
            }
            return;
        case "wordBoundary": {
            const prev = pos > 0 ? input[pos - 1] : -1;
            const cur = pos < input.length ? input[pos] : -1;
            const prevW = isWordByte(prev);
            const curW = isWordByte(cur);
            let ok = false;
            switch (node.which) {
                case "b":
                    ok = prevW !== curW;
                    break;
                case "B":
                    ok = prevW === curW;
                    break;
                case "start":
                    ok = !prevW && curW;
                    break;
                case "end":
                    ok = prevW && !curW;
                    break;
            }
            if (ok) {
                matchFrom(nodes, idx + 1, input, pos, caps, gnums, cont);
            }
            return;
        }
        case "wordChar":
            if (pos < input.length && isWordByte(input[pos]) !== node.negated) {
                matchFrom(nodes, idx + 1, input, pos + 1, caps, gnums, cont);
            }
            return;
        case "class":
            if (pos < input.length && matchClass(node.negated, node.items, input[pos])) {
                matchFrom(nodes, idx + 1, input, pos + 1, caps, gnums, cont);
            }
            return;
        case "backref": {
            const cap = caps[node.n - 1];
            if (cap !== null &&
                cap.start >= 0 &&
                pos + (cap.end - cap.start) <= input.length) {
                let eq = true;
                for (let i = 0; i < cap.end - cap.start; i++) {
                    if (input[cap.start + i] !== input[pos + i]) {
                        eq = false;
                        break;
                    }
                }
                if (eq) {
                    matchFrom(nodes, idx + 1, input, pos + (cap.end - cap.start), caps, gnums, cont);
                }
            }
            return;
        }
        case "group": {
            const num = gnums.get(node);
            /* istanbul ignore if -- numbering covers every group by construction */
            if (num === undefined)
                return;
            const saved = caps[num - 1];
            const gstart = pos;
            matchFrom(node.sub, 0, input, pos, caps, gnums, (subEnd) => {
                caps[num - 1] = { start: gstart, end: subEnd };
                matchFrom(nodes, idx + 1, input, subEnd, caps, gnums, cont);
                caps[num - 1] = saved;
            });
            return;
        }
        case "alt":
            for (const branch of node.branches) {
                matchFrom(branch, 0, input, pos, caps, gnums, (branchEnd) => {
                    matchFrom(nodes, idx + 1, input, branchEnd, caps, gnums, cont);
                });
            }
            return;
        case "repeat": {
            const { min, max, body } = node;
            const extend = (count, rpos) => {
                if (count >= min)
                    cont(rpos);
                if (max === null || count < max) {
                    matchFrom([body], 0, input, rpos, caps, gnums, (bodyEnd) => {
                        // Zero-width copies never extend the match (prevents infinite
                        // recursion; safe for POSIX longest because a zero-width copy
                        // cannot contribute to the ending position).
                        if (bodyEnd === rpos)
                            return;
                        extend(count + 1, bodyEnd);
                    });
                }
            };
            extend(0, pos);
            return;
        }
    }
}
// ---------------------------------------------------------------------------
// Public matchers.
// ---------------------------------------------------------------------------
/** Longest match starting exactly at `at`; null when no match (or at > length). */
export function matchAt(nodes, input, at) {
    if (at > input.length)
        return null;
    const gnums = groupNumbers(nodes);
    const caps = new Array(gnums.size).fill(null);
    let best = null;
    matchFrom(nodes, 0, input, at, caps, gnums, (endPos) => {
        // Strictly greater: ties keep the first-explored path's captures.
        if (best === null || endPos > best.end) {
            best = { start: at, end: endPos, captures: caps.slice() };
        }
    });
    return best;
}
/** Leftmost match at or after `from` (C re_search order); longest at that pos. */
export function searchRegex(nodes, input, from) {
    const start = from < 0 ? 0 : from;
    for (let pos = start; pos <= input.length; pos++) {
        const m = matchAt(nodes, input, pos);
        if (m !== null)
            return m;
    }
    return null;
}
// ---------------------------------------------------------------------------
// Substitution (T4 subset: no flags, no w-command, no e-command).
// ---------------------------------------------------------------------------
function pushBytes(out, src, from, to) {
    for (let i = from; i < to; i++)
        out.push(src[i]);
}
/**
 * Port of C append_replacement + setup_replacement (spike/targets/sed/sed/
 * execute.c:973-1009, compile.c:666-762) restricted to the T4 subset:
 * & -> whole match (subst_id 0), \0 -> whole match, \1-\9 -> capture n
 * (unset -> empty), \<other> -> literal <other> (covers \\ -> \, \& -> &),
 * trailing lone backslash -> literal backslash.
 * Divergences (T7 scope): case modifiers \u \l \U \L \E are treated as
 * literal letters, and normalize_text(TEXT_REPLACEMENT) is not applied here
 * (T5 feeds pre-normalized replacement bytes).
 */
function appendReplacement(out, repl, input, m) {
    let i = 0;
    while (i < repl.length) {
        const c = repl[i];
        if (c === 0x26 /* & */ && i + 1 < repl.length) {
            pushBytes(out, input, m.start, m.end);
            i++;
        }
        else if (c === 0x5c /* \ */ && i + 1 < repl.length) {
            const nx = repl[i + 1];
            if (nx >= 0x30 /* 0 */ && nx <= 0x39 /* 9 */) {
                const n = nx - 0x30;
                if (n === 0) {
                    pushBytes(out, input, m.start, m.end);
                }
                else {
                    const cap = m.captures[n - 1];
                    if (cap !== null)
                        pushBytes(out, input, cap.start, cap.end);
                    // unset group -> empty (probe: GNU sed 4.10, no error)
                }
                i += 2;
            }
            else {
                out.push(nx);
                i += 2;
            }
        }
        else {
            out.push(c);
            i++;
        }
    }
}
export function substitute(nodes, repl, input, opts) {
    const out = [];
    let start = 0;
    let lastEnd = 0;
    let count = 0;
    let again = true;
    let replaced = false;
    // C finds the first match BEFORE the loop; no match -> line untouched.
    // The C pre-loop optimization for empty replacements (execute.c:1035-1063)
    // is intentionally skipped: without p/w/e flags it is behaviorally
    // identical for (out, changed) — re-verify when T7 adds the p flag.
    let m = searchRegex(nodes, input, start);
    if (m === null) {
        return { out: input.slice(), changed: false };
    }
    do {
        const offset = m.start;
        let matched = m.end - m.start;
        if (start < offset) {
            pushBytes(out, input, start, offset);
            start = offset;
        }
        if ((matched > 0 || count === 0 || offset > lastEnd) && ++count >= 1) {
            replaced = true;
            appendReplacement(out, repl, input, m);
            again = opts.global;
        }
        else {
            if (matched === 0) {
                if (start < input.length) {
                    matched = 1;
                }
                else {
                    break;
                }
            }
            pushBytes(out, input, offset, offset + matched);
        }
        start = offset + matched;
        lastEnd = m.end;
    } while (again &&
        start <= input.length &&
        (m = searchRegex(nodes, input, start)) !== null);
    if (start < input.length) {
        pushBytes(out, input, start, input.length);
    }
    if (!replaced) {
        // Unreachable with numb=1 once a match exists (first iteration always
        // replaces); kept for faithfulness to the C `replaced` flag.
        return { out: input.slice(), changed: false };
    }
    return { out: Uint8Array.from(out), changed: true };
}
