// POSIX regex parser (BRE/ERE) for the sed script compiler (plan 4d Task 3).
// Byte-oriented; GNU sed 4.10 semantics verified probe-by-probe against the
// reference binary (see docs/superpowers/plans/2026-12-08-wagui-4d-sed-impl.md
// Task 3 and the probe log in the run notebook).
//
// Probe-verified rules encoded here:
// - BRE leading `*` / `\{` degrade to literal chars; ERE leading `*`+?{ error.
// - BRE `^*` = anchor + literal `*`; ERE operator-after-anchor errors.
// - Nested repeat (`a**`) valid in GNU mode; error iff (!extended && posixBasic).
// - `\0` is literal '0'; `\1`-`\9` are backrefs (n <= groupsOpened) else error.
// - Unknown escape `\c` -> literal 'c' (both modes).
// - ERE (RE_CONTEXT_INDEP_ANCHORS): ^ $ are ALWAYS anchors (probed: `a^`,
//   `a$b` never match). BRE: ^ anchors at sequence start only; $ at end /
//   before ) | \) \| (dfa.c requires left > 1 for the lookahead).
// - Class dash: literal iff first content position or next is ]/end; else range
//   from the preceding single-char item (end<start -> "Invalid range end").
// - Collating/equivalence/POSIX symbols require a nested `[`; unterminated ->
//   "Unmatched [ or [^" at the class start (choice, T4-diff).
// - Backslash inside a class is a literal '\' byte and does not escape `]`.
// - --posix (posixBasic): \b \B \< \> \w \W degrade to their literal chars.
import { RegexError } from "./ast.js";
const POSIX_CLASS_NAMES = new Set([
    "alpha", "alnum", "ascii", "blank", "cntrl", "digit",
    "graph", "lower", "print", "punct", "space", "upper",
    "word", "xdigit",
]);
// byte constants
const BS = 0x5c; // \
const NL = 0x0a; // \n
const STAR = 0x2a; // *
const PLUS = 0x2b; // +
const QUEST = 0x3f; // ?
const BRC_OPEN = 0x7b; // {
const BRC_CLOSE = 0x7d; // }
const LPAREN = 0x28; // (
const RPAREN = 0x29; // )
const PIPE = 0x7c; // |
const DOT = 0x2e; // .
const LBRACK = 0x5b; // [
const RBRACK = 0x5d; // ]
const CARET = 0x5e; // ^
const DOLLAR = 0x24; // $
const COLON = 0x3a; // :
const EQ = 0x3d; // =
const DASH = 0x2d; // -
const ZERO = 0x30; // 0
const NINE = 0x39; // 9
const LOWER_A = 0x61; // a
export function parseRegex(pattern, opts) {
    return new Parser(pattern, opts).parse();
}
class Parser {
    pat;
    opts;
    p = 0;
    groupsOpened = 0;
    constructor(pat, opts) {
        this.pat = pat;
        this.opts = opts;
    }
    parse() {
        const nodes = this.parseAlternation();
        if (this.atClose())
            throw new RegexError("Unmatched ) or \\)", this.p);
        if (this.p < this.pat.length)
            throw new RegexError("internal parser error", this.p);
        return nodes;
    }
    atEnd() {
        return this.p >= this.pat.length;
    }
    cur() {
        return this.pat[this.p];
    }
    /** next byte, or -1 at end */
    peek(off = 1) {
        const i = this.p + off;
        return i < this.pat.length ? this.pat[i] : -1;
    }
    atAltOp() {
        return this.opts.extended ? this.cur() === PIPE : this.cur() === BS && this.peek() === PIPE;
    }
    atClose() {
        return this.opts.extended ? this.cur() === RPAREN : this.cur() === BS && this.peek() === RPAREN;
    }
    atGroupOpen() {
        return this.opts.extended ? this.cur() === LPAREN : this.cur() === BS && this.peek() === LPAREN;
    }
    parseAlternation() {
        const first = this.parseSeq();
        if (!this.atAltOp())
            return first;
        const branches = [first];
        while (this.atAltOp()) {
            this.p += this.opts.extended ? 1 : 2;
            branches.push(this.parseSeq());
        }
        return [{ kind: "alt", branches }];
    }
    parseSeq() {
        const out = [];
        while (!this.atEnd() && !this.atAltOp() && !this.atClose()) {
            if (this.atGroupOpen()) {
                this.p += this.opts.extended ? 1 : 2;
                this.groupsOpened++;
                const sub = this.parseAlternation();
                if (!this.atClose())
                    throw new RegexError("Unmatched ( or \\(", this.p);
                this.p += this.opts.extended ? 1 : 2;
                out.push({ kind: "group", sub });
                this.parsePostfix(out);
                continue;
            }
            out.push(this.parseAtom(out));
            this.parsePostfix(out);
        }
        return out;
    }
    /** repeatOp for the node at this.p, or null. `skip` = bytes of the operator
     *  itself (interval syntax is consumed separately); `literalByte` is the
     *  degraded literal under BRE anchor rules. */
    repeatOp() {
        const c = this.cur();
        if (this.opts.extended) {
            if (c === STAR)
                return { kind: "star", skip: 1, literalByte: STAR };
            if (c === PLUS)
                return { kind: "plus", skip: 1, literalByte: PLUS };
            if (c === QUEST)
                return { kind: "question", skip: 1, literalByte: QUEST };
            if (c === BRC_OPEN)
                return { kind: "interval", skip: 1, literalByte: BRC_OPEN };
            return null;
        }
        if (c === STAR)
            return { kind: "star", skip: 1, literalByte: STAR };
        if (c === BS && this.peek() === BRC_OPEN)
            return { kind: "interval", skip: 2, literalByte: BRC_OPEN };
        return null;
    }
    /** Consume repetition operators following out[out.length-1] (GNU nesting). */
    parsePostfix(out) {
        for (;;) {
            const prev = out[out.length - 1];
            if (prev === undefined)
                return;
            const op = this.repeatOp();
            if (op === null)
                return;
            const anchorish = prev.kind === "anchorStart" || prev.kind === "anchorEnd";
            if (anchorish) {
                if (this.opts.extended)
                    throw new RegexError("Invalid preceding regular expression", this.p);
                // BRE: operator degrades to a literal char (e.g. `^*` = anchor + '*')
                out.push({ kind: "char", byte: op.literalByte });
                this.p += op.skip;
                continue;
            }
            if (this.opts.posixBasic && !this.opts.extended && prev.kind === "repeat") {
                throw new RegexError("Invalid preceding regular expression", this.p);
            }
            if (op.kind === "interval") {
                out[out.length - 1] = this.parseInterval(prev);
                continue;
            }
            const bounds = op.kind === "star" ? { min: 0, max: null } :
                op.kind === "plus" ? { min: 1, max: null } :
                    { min: 0, max: 1 };
            out[out.length - 1] = { kind: "repeat", ...bounds, body: prev };
            this.p += op.skip;
        }
    }
    /** this.p is at the interval opener. */
    parseInterval(body) {
        const openerPos = this.p;
        this.p += this.opts.extended ? 1 : 2; // { or \{
        let min;
        let max;
        let sawComma = false;
        min = this.readIntervalNum();
        if (this.cur() === 0x2c /* , */) {
            sawComma = true;
            this.p++;
            max = this.readIntervalNum();
        }
        else {
            max = min;
        }
        const closed = this.opts.extended
            ? this.cur() === BRC_CLOSE
            : this.cur() === BS && this.peek() === BRC_CLOSE;
        if (!closed)
            throw new RegexError("Unmatched \\{", openerPos);
        this.p += this.opts.extended ? 1 : 2;
        if ((min === undefined && !sawComma) || (max !== undefined && min !== undefined && max < min)) {
            throw new RegexError("Invalid content of \\{\\}", openerPos);
        }
        return { kind: "repeat", min: min ?? 0, max: max === undefined ? null : max, body };
    }
    readIntervalNum() {
        let n = 0;
        let digits = 0;
        while (this.p < this.pat.length && this.pat[this.p] >= ZERO && this.pat[this.p] <= NINE) {
            n = n * 10 + (this.pat[this.p] - ZERO);
            digits++;
            this.p++;
        }
        return digits > 0 ? n : undefined;
    }
    parseAtom(out) {
        const c = this.cur();
        const ext = this.opts.extended;
        // leading repeat operators (no quantifiable node before them)
        if (!ext) {
            if (c === STAR) {
                this.p++;
                return { kind: "char", byte: STAR };
            }
            if (c === BS && this.peek() === BRC_OPEN) {
                this.p += 2;
                return { kind: "char", byte: BRC_OPEN };
            }
        }
        else if (c === STAR || c === PLUS || c === QUEST || c === BRC_OPEN) {
            throw new RegexError("Invalid preceding regular expression", this.p);
        }
        if (c === DOT) {
            this.p++;
            return { kind: "anyChar" };
        }
        if (c === LBRACK)
            return this.parseClass();
        if (c === CARET) {
            this.p++;
            // ERE: RE_CONTEXT_INDEP_ANCHORS -> always an anchor (probed: a^ no match).
            // BRE: anchor iff at sequence start (dfa.c lasttok in {END,LPAREN,OR};
            // groups/branches parse with a fresh `out`, so out.length===0 matches).
            if (ext)
                return { kind: "anchorStart" };
            return out.length === 0 ? { kind: "anchorStart" } : { kind: "char", byte: CARET };
        }
        if (c === DOLLAR) {
            this.p++;
            // ERE: always an anchor (RE_CONTEXT_INDEP_ANCHORS; probed: a$b no match).
            if (ext)
                return { kind: "anchorEnd" };
            return this.atEndish() ? { kind: "anchorEnd" } : { kind: "char", byte: DOLLAR };
        }
        if (c === BS)
            return this.parseBackslash();
        this.p++;
        return { kind: "char", byte: c };
    }
    /** BRE only (ERE $ is always an anchor). Faithful to dfa.c parse_expr:
     *  anchor iff left==0, or left>1 and the next byte is ')' or '|' — bare or
     *  backslash-escaped (the C formula ptr[1 & (ptr[0]=='\\')] ignores the
     *  escape for the lookahead test). */
    atEndish() {
        const left = this.pat.length - this.p;
        if (left === 0)
            return true;
        if (left < 2)
            return false; // dfa.c lookahead branches require left > 1
        const n = this.cur();
        if (n === RPAREN || n === PIPE)
            return true;
        return n === BS && (this.peek() === RPAREN || this.peek() === PIPE);
    }
    /** this.p is at the backslash. */
    parseBackslash() {
        const start = this.p;
        this.p++; // consume backslash
        if (this.atEnd())
            throw new RegexError("Trailing backslash", start);
        const c = this.cur();
        const basic = !this.opts.extended;
        // backreferences: \1-\9 (n <= groupsOpened); \0 is literal '0' (probed)
        if (c >= ZERO + 1 && c <= NINE) {
            const n = c - ZERO;
            if (n > this.groupsOpened)
                throw new RegexError("Invalid back reference", start);
            this.p++;
            return { kind: "backref", n };
        }
        if (c === ZERO) {
            this.p++;
            return { kind: "char", byte: ZERO };
        }
        // word boundary / word char ops: GNU feature; literal under --posix (probed)
        if (!this.opts.posixBasic) {
            if (c === 0x62) {
                this.p++;
                return { kind: "wordBoundary", which: "b" };
            } // b
            if (c === 0x42) {
                this.p++;
                return { kind: "wordBoundary", which: "B" };
            } // B
            if (c === 0x3c) {
                this.p++;
                return { kind: "wordBoundary", which: "start" };
            } // <
            if (c === 0x3e) {
                this.p++;
                return { kind: "wordBoundary", which: "end" };
            } // >
            if (c === 0x77) {
                this.p++;
                return { kind: "wordChar", negated: false };
            } // w
            if (c === 0x57) {
                this.p++;
                return { kind: "wordChar", negated: true };
            } // W
        }
        else {
            // --posix: degrade to the literal char (b B < > w W)
            if (c === 0x62 || c === 0x42 || c === 0x3c || c === 0x3e || c === 0x77 || c === 0x57) {
                this.p++;
                return { kind: "char", byte: c };
            }
        }
        // backslash + literal newline (line continuation inside a script)
        if (c === NL) {
            this.p++;
            return { kind: "char", byte: NL };
        }
        // escaped punctuation / unknown escapes -> literal char (probed: \y -> y)
        this.p++;
        return { kind: "char", byte: c };
    }
    /** this.p is at the opening `[`. */
    parseClass() {
        const start = this.p;
        this.p++;
        let negated = false;
        if (this.cur() === CARET) {
            negated = true;
            this.p++;
        }
        const items = [];
        // byte of the last single-char item (range start candidate), else undefined
        let pending;
        for (;;) {
            if (this.atEnd())
                throw new RegexError("Unmatched [ or [^", start);
            const c = this.cur();
            // `]` closes the class once at least one item exists (else literal member)
            if (c === RBRACK && items.length > 0) {
                this.p++;
                break;
            }
            // nested symbol: [[:name:]] / [.name.] / [=name=]
            if (c === LBRACK) {
                const delim = this.peek();
                if (delim === COLON || delim === DOT || delim === EQ) {
                    items.push(this.parseClassSymbol(start));
                    pending = undefined;
                    continue;
                }
                // `[` not starting a symbol: literal member (glibc fallback)
                items.push({ kind: "char", byte: c });
                pending = c;
                this.p++;
                continue;
            }
            // dash: range operator or literal (H3 rule, probe-verified)
            if (c === DASH) {
                const next = this.peek();
                const firstPos = items.length === 0;
                if (firstPos || next === RBRACK || next === -1) {
                    items.push({ kind: "char", byte: c });
                    pending = c;
                    this.p++;
                    continue;
                }
                if (pending !== undefined) {
                    if (next < pending)
                        throw new RegexError("Invalid range end", this.p);
                    items[items.length - 1] = { kind: "range", from: pending, to: next };
                    pending = undefined;
                    this.p += 2; // consume dash + endpoint
                    continue;
                }
                throw new RegexError("Invalid range end", this.p);
            }
            // regular member byte (backslash is literal inside a class, probed)
            items.push({ kind: "char", byte: c });
            pending = c;
            this.p++;
        }
        return { kind: "class", negated, items };
    }
    /** this.p is at the inner `[` of a class symbol. */
    parseClassSymbol(classStart) {
        const symStart = this.p;
        const delim = this.peek();
        this.p += 2; // consume '[', delim
        if (delim === COLON) {
            // POSIX [[:name:]]
            let name = "";
            for (;;) {
                if (this.atEnd())
                    throw new RegexError("Unmatched [ or [^", classStart);
                const c = this.cur();
                if (c === COLON) {
                    this.p++;
                    if (this.cur() !== RBRACK)
                        throw new RegexError("Unmatched [ or [^", classStart);
                    this.p++;
                    break;
                }
                name += String.fromCharCode(c);
                this.p++;
            }
            if (!POSIX_CLASS_NAMES.has(name))
                throw new RegexError("Invalid character class name", symStart);
            return { kind: "posixName", name };
        }
        // collating / equivalence: [.name.] / [=name=]
        let name = "";
        for (;;) {
            if (this.atEnd())
                throw new RegexError("Unmatched [ or [^", classStart);
            const c = this.cur();
            if (c === delim && this.peek() === RBRACK) {
                this.p += 2;
                break;
            }
            name += String.fromCharCode(c);
            this.p++;
        }
        return { kind: "collSymOrBrkt", text: name };
    }
}
