/**
 * Task 5 — Script compiler: port of GNU sed 4.10 `sed/compile.c`.
 *
 * Faithful to the C: separate a1/a2 addresses (NO "range" node — a range is
 * a2 !== null), the exact command-case switch, the deferred a/i/c text-buffer
 * machinery, the substitution replacement linked list, label/jump/block
 * resolution, and the `char N` error offsets (prog.cur - prog.base in -e mode).
 *
 * Error surface: a `CompileError` carries `message` + `charPos` (+ optional
 * fileName/line/exprCount context); the CLI layer (T9) assembles the final
 * `sed: -e expression #N, char M: <msg>` / `sed: file NAME line L: <msg>`
 * surface. Internal invariant violations throw `PanicError` (C `panic` →
 * EXIT_FAILURE); those must never fire in correct usage.
 *
 * Byte port: the `y` multibyte trans-pairs path and the `\c` atomic-escape
 * path are dead (mb_cur_max == 1); implemented as single-byte translate only.
 *
 * AST types live in ./ast.js and are NOT redefined here. The C `struct
 * replacement` is a linked list (Replacement { prefix, substId, type, next });
 * REPL_* are bitmask flags (not a "kind" enum). `Subst.print` is a 0/1/2 bit.
 */
import { normalizeText } from "../regex/normalize.js";
import { parseRegex } from "../regex/parse.js";
import { RegexError } from "../regex/ast.js";
import { strverscmpStr } from "./strverscmp.js";
import { CompileError, PanicError, } from "./ast.js";
// ── Constants (GNU sed 4.10) ───────────────────────────────────────────────
const PACKAGE_VERSION = "4.10";
const YMAP_LENGTH = 256;
// Byte codes used throughout the C source.
const EOF = -1;
const NL = 0x0a; // '\n'
const SEMI = 0x3b; // ';'
const SPACE = 0x20; // ' '
const TAB = 0x09; // '\t'
const BANG = 0x21; // '!'
const DOLLAR = 0x24; // '$'
const PLUS = 0x2b; // '+'
const TILDE = 0x7e; // '~'
const COMMA = 0x2c; // ','
const BACKSLASH = 0x5c; // '\'
const SLASH = 0x2f; // '/'
const AMP = 0x26; // '&'
const LBRACE = 0x7b; // '{'
const RBRACE = 0x7d; // '}'
const LBRACKET = 0x5b; // '['
const RBRACKET = 0x5d; // ']'
const SHARP = 0x23; // '#'
const COLON = 0x3a; // ':'
// Internal regex-flag bits (only used to set CompiledRegex.icase/newline and
// the empty-regex modifier check; parseRegex does not consume them).
const REG_ICASE = 1;
const REG_NEWLINE = 2;
// REPL_* bitmask flags (GNU sed: regex.c REPL_*). The C `struct replacement`
// `type` field is a bitmask; `asIs` is 0 (no flag).
const REPL_ASIAS = 0;
const REPL_LOWERCASE = 1 << 0;
const REPL_UPPERCASE = 1 << 1;
const REPL_LOWERCASEFIRST = 1 << 2;
const REPL_UPPERCASEFIRST = 1 << 3;
// POSIXLY_BASIC restriction set (compile.c:970-974): e F v z Q T R W.
const POSIX_BASIC_FORBIDDEN = "eFvzQTRW";
// special_files (compile.c:81) — returned unchained, never closed.
const SPECIAL_FILES = ["/dev/stdin", "/dev/stdout", "/dev/stderr"];
const ISBLANK = (c) => c === SPACE || c === TAB;
const ISSPACE = (c) => c === SPACE || c === TAB || c === NL || c === 0x0b || c === 0x0c || c === 0x0d;
const ISDIGIT = (c) => c >= 0x30 && c <= 0x39;
/** Zeroed command slot (C `memset(cmd, 0, sizeof *cmd)` + cmd='\0'). */
function emptyCmd() {
    return {
        a1: null,
        a2: null,
        bang: false,
        cmd: "\0",
        x: { kind: "none" },
    };
}
/**
 * Script compiler — mirrors the C `struct prog_info` + the compile_program
 * loop. One instance compiles a whole script (possibly via multiple -e
 * scripts / -f files accumulated into one program vector).
 */
export class ScriptCompiler {
    // ── Program vector (the compiled command list) ──────────────────────────
    cmds = [];
    // ── Label/jump/block stacks (C sed_label*) ───────────────────────────────
    labels = [];
    jumps = [];
    blocks = [];
    // ── Open-file lists (C output*) — recorded, opened by the executor ───────
    fileRead = [];
    fileWrite = [];
    // ── Global flags ─────────────────────────────────────────────────────────
    noDefaultOutput = false;
    firstScript = true;
    // ── Deferred a/i/c text (C pending_text / old_text_buf) ──────────────────
    pendingText = null;
    oldTextBuf = null;
    // ── Input cursor (C struct prog_info prog) ───────────────────────────────
    base = new Uint8Array(0);
    cur = 0;
    end = 0;
    fileMode = false;
    fileName = null;
    // ── Config ───────────────────────────────────────────────────────────────
    programName;
    sandbox;
    extended;
    posixBasic;
    exprCount = 0;
    line = 1;
    constructor(opts = {}) {
        this.programName = opts.programName ?? "sed";
        this.sandbox = opts.sandbox ?? false;
        this.extended = opts.extended ?? false;
        this.posixBasic = opts.posix ?? false;
    }
    // ── Public API ───────────────────────────────────────────────────────────
    /** Compile one -e script (C: compile_program called per script). */
    addScript(text) {
        const bytes = new TextEncoder().encode(text);
        this.exprCount++;
        this.compileProgram(bytes, false, null);
        // C: prog.base = NULL; prog.cur = NULL; prog.end = NULL (compile_string:1449-1451)
        this.base = new Uint8Array(0);
        this.cur = 0;
        this.end = 0;
        this.firstScript = false;
    }
    /** Compile one -f script file. `name` is used for error context. */
    addFile(text, name) {
        const bytes = new TextEncoder().encode(text);
        this.exprCount++;
        this.compileProgram(bytes, true, name);
        // C: prog.base = NULL; prog.cur = NULL; prog.end = NULL
        this.base = new Uint8Array(0);
        this.cur = 0;
        this.end = 0;
        this.firstScript = false;
    }
    /** Finalize: resolve labels/jumps/blocks, check for pending text. */
    finish() {
        this.checkFinalProgram();
        return {
            cmds: this.cmds,
            fileRead: this.fileRead,
            fileWrite: this.fileWrite,
            noDefaultOutput: this.noDefaultOutput,
        };
    }
    // ── Input primitives (C inchar/savchar/in_nonblank/in_integer) ───────────
    /** inchar(): advance and return the next byte, or EOF past `end`. Tracks
     *  the script line counter on '\n' (C cur_input.line). */
    inchar() {
        if (this.cur < this.end) {
            const ch = this.base[this.cur++];
            if (ch === NL)
                this.line++;
            return ch;
        }
        return EOF;
    }
    /** savchar(): push back one byte (C savchar). Panics on inconsistency. */
    savchar(ch) {
        if (ch === EOF)
            return;
        if (ch === NL && this.line > 0)
            this.line--;
        if (this.cur > 0) {
            this.cur--;
            if (this.base[this.cur] !== ch) {
                throw new PanicError(`Called savchar with unexpected pushback (${ch.toString(16)})`);
            }
        }
        // file-mode ungetc path is not reachable in the byte/TS port.
    }
    /** in_nonblank(): consume and return the next non-blank (space/tab) byte. */
    inNonblank() {
        let ch;
        do {
            ch = this.inchar();
        } while (ISBLANK(ch));
        return ch;
    }
    /** charPos = prog.cur - prog.base (the -e-mode error offset). */
    charPos() {
        return this.cur;
    }
    /** read_end_of_cmd(): validate nothing follows a complete command. */
    readEndOfCmd() {
        const ch = this.inNonblank();
        if (ch === RBRACKET || ch === SHARP || ch === RBRACE) {
            this.savchar(ch);
        }
        else if (ch !== EOF && ch !== NL && ch !== SEMI) {
            this.badProg("extra characters after command");
        }
    }
    /** in_integer(ch): read a run of digits starting at (already-consumed) ch. */
    inInteger(ch) {
        let num = 0;
        while (ISDIGIT(ch)) {
            // C: ckd_mul/add overflow → INTMAX_MAX. JS numbers are safe here.
            num = num * 10 + (ch - 0x30);
            if (num > Number.MAX_SAFE_INTEGER)
                num = Number.MAX_SAFE_INTEGER;
            ch = this.inchar();
        }
        this.savchar(ch);
        return num;
    }
    /** add_then_next(b, ch): append ch to buffer, return next input byte. */
    addThenNext(b, ch) {
        b.push(ch);
        return this.inchar();
    }
    // ── Error helpers (C bad_prog / bad_prog_notranslate) ────────────────────
    badProg(message) {
        throw new CompileError(message, this.charPos(), {
            fileName: this.fileName,
            line: this.line,
            exprCount: this.exprCount,
        });
    }
    badProgNotranslate(message) {
        return this.badProg(message);
    }
    // ── compile_regex (C regexp.c:136) + compile_regex_1 ─────────────────────
    /** compile_regex(b, flags, needed_sub): build a CompiledRegex from a
     *  normalized pattern byte buffer. `needed_sub` is the 1-based backref the
     *  RHS requires (max_id+1); 0 means "no requirement". */
    compileRegex(b, flags, neededSub) {
        if (b.length === 0) {
            if (flags > 0) {
                this.badProg("cannot specify modifiers on empty regexp");
            }
            return null;
        }
        const pattern = normalizeText(new Uint8Array(b), {
            mode: "regex",
            posixlyExtended: !this.posixBasic,
        });
        let nodes;
        try {
            const opts = {
                extended: this.extended,
                posixBasic: this.posixBasic,
            };
            nodes = parseRegex(pattern, opts);
        }
        catch (e) {
            if (e instanceof RegexError) {
                this.badProgNotranslate(e.message);
            }
            throw e;
        }
        const reNsub = countGroups(nodes);
        if (neededSub > 0 &&
            reNsub < neededSub - 1 &&
            !this.posixBasic // posixicity == POSIXLY_EXTENDED
        ) {
            this.badProgNotranslate(`invalid reference \\${neededSub - 1} on 's' command's RHS`);
        }
        // begline/endline: a single-byte '^' / '$' pattern.
        let begline = false;
        let endline = false;
        if (pattern.length === 1) {
            if (pattern[0] === 0x5e)
                begline = true; // '^'
            if (pattern[0] === 0x24)
                endline = true; // '$'
        }
        return {
            nodes,
            pattern,
            icase: (flags & REG_ICASE) !== 0,
            newline: (flags & REG_NEWLINE) !== 0,
            begline,
            endline,
        };
    }
    // ── setup_replacement (C compile.c:665) ───────────────────────────────────
    /** setup_replacement(sub, text, length): parse a normalized replacement
     *  buffer into the C `struct replacement` linked list, mutating `base` in
     *  place (the C `p[-1] = *p` materialization of unknown escapes / posix
     *  non-digits). Returns the head of the list. `sub` is mutated for maxId. */
    setupReplacement(sub, text) {
        const base = new Uint8Array(text); // copy; C MEMDUPs then mutates
        let maxId = 0;
        let head = null;
        let tail = null;
        const textEnd = base.length;
        let p = 0;
        // C: `struct replacement *root = tail = new_replacement(...)`. The first
        // node is allocated up front with an empty prefix; subsequent nodes are
        // appended. We model lazily: only allocate a node when we emit a subst or
        // a case-control, and accumulate literals into the current node's prefix.
        let curType = REPL_ASIAS;
        const appendNode = (substId, type) => {
            const node = {
                prefix: new Uint8Array(0),
                substId,
                type,
                next: null,
            };
            if (tail) {
                tail.next = node;
            }
            else {
                head = node;
            }
            tail = node;
            return node;
        };
        // Append `ch` (a literal byte) to the current node's prefix, allocating a
        // node if none is open. C always has an open node (the root).
        const appendLiteral = (byte) => {
            if (!tail) {
                appendNode(-1, curType);
            }
            const nb = new Uint8Array(tail.prefix.length + 1);
            nb.set(tail.prefix);
            nb[tail.prefix.length] = byte;
            tail.prefix = nb;
        };
        while (p < textEnd) {
            const c = base[p];
            if (c === BACKSLASH) {
                p++; // skip backslash
                if (p === textEnd) {
                    // trailing backslash: materialize as a literal '\'
                    appendLiteral(BACKSLASH);
                    break;
                }
                const e = base[p];
                if (this.posixBasic && !ISDIGIT(e)) {
                    // p[-1] = *p → materialize the escapee as a literal char
                    base[p - 1] = e;
                    appendLiteral(e);
                    p++;
                    continue;
                }
                switch (e) {
                    case 0x30:
                    case 0x31:
                    case 0x32:
                    case 0x33:
                    case 0x34:
                    case 0x35:
                    case 0x36:
                    case 0x37:
                    case 0x38:
                    case 0x39: {
                        // '0'-'9'
                        const id = e - 0x30;
                        appendNode(id, curType);
                        if (maxId < id)
                            maxId = id;
                        curType = REPL_ASIAS;
                        break;
                    }
                    case 0x4c: // 'L'
                        curType = REPL_LOWERCASE;
                        break;
                    case 0x55: // 'U'
                        curType = REPL_UPPERCASE;
                        break;
                    case 0x45: // 'E'
                        curType = REPL_ASIAS;
                        break;
                    case 0x6c: // 'l'
                        curType = REPL_LOWERCASEFIRST;
                        break;
                    case 0x75: // 'u'
                        curType = REPL_UPPERCASEFIRST;
                        break;
                    default: {
                        // p[-1] = *p → materialize as literal
                        base[p - 1] = e;
                        appendLiteral(e);
                        break;
                    }
                }
                p++;
                continue;
            }
            else if (c === AMP) {
                // '&' → subst_id 0 node
                appendNode(0, curType);
                curType = REPL_ASIAS;
                p++;
                continue;
            }
            appendLiteral(c);
            p++;
        }
        sub.maxId = maxId;
        return head;
    }
    // ── read_text (C compile.c:768) ───────────────────────────────────────────
    /** read_text(buf, leadin_ch): accumulate a/i/c text into pending_text; when
     *  buf is provided it becomes the owner (old_text_buf); when null, flush
     *  pending into the existing owner. */
    readText(buf, leadinCh) {
        if (buf) {
            this.pendingText = [];
            buf.text = null;
            buf.textLength = 0;
            this.oldTextBuf = buf;
        }
        if (leadinCh === EOF)
            return;
        if (leadinCh !== NL)
            this.pendingText.push(leadinCh);
        let ch = this.inchar();
        while (ch !== EOF && ch !== NL) {
            if (ch === BACKSLASH) {
                ch = this.inchar();
                if (ch !== EOF)
                    this.pendingText.push(BACKSLASH);
            }
            if (ch === EOF) {
                this.pendingText.push(NL);
                return;
            }
            ch = this.addThenNext(this.pendingText, ch);
        }
        this.pendingText.push(NL);
        if (!buf)
            buf = this.oldTextBuf;
        if (buf) {
            const raw = new Uint8Array(this.pendingText);
            const normalized = normalizeText(raw, { mode: "buffer" });
            buf.textLength = normalized.length;
            buf.text = normalized;
        }
        this.pendingText = null;
    }
    // ── read_label (C compile.c:595) ──────────────────────────────────────────
    /** read_label(): read a label token (stops at blank/;/]/#/newline/EOF).
     *  C appends a '\0' then xstrdup's (the \0 is excluded from the result);
     *  we return the raw token bytes without the sentinel. */
    readLabel() {
        const b = [];
        let ch = this.inNonblank();
        while (ch !== EOF &&
            ch !== NL &&
            !ISBLANK(ch) &&
            ch !== SEMI &&
            ch !== RBRACKET &&
            ch !== SHARP) {
            ch = this.addThenNext(b, ch);
        }
        this.savchar(ch);
        return new TextDecoder().decode(new Uint8Array(b));
    }
    // ── setup_label / release_label (C compile.c:620) ────────────────────────
    setupLabel(list, index, name) {
        const ret = {
            vIndex: index,
            name: name ?? "",
            err: {
                name: this.fileName,
                line: this.line,
                exprCount: this.exprCount,
            },
            next: null,
        };
        list.push(ret);
        return ret;
    }
    releaseLabel(list) {
        // C: return head->next (pop the head). Our stacks are arrays where push
        // appends; the "head" is the last pushed. releaseLabel pops the last.
        return list.pop() ?? null;
    }
    // ── read_filename / get_openfile (C compile.c:284 / 311) ─────────────────
    readFilename() {
        if (this.sandbox) {
            this.badProg("e/r/w commands disabled in sandbox mode");
        }
        const b = [];
        let ch = this.inNonblank();
        while (ch !== EOF && ch !== NL) {
            ch = this.addThenNext(b, ch);
        }
        return b;
    }
    /** get_openfile(&file_ptrs, mode, fail): record a FileInfo. Actual fs.open
     *  is deferred to the executor (T6+); we record name + special flag. */
    getOpenFile(list, _mode, _fail) {
        const b = this.readFilename();
        const name = new TextDecoder().decode(new Uint8Array(b));
        if (name.length === 0) {
            this.badProg("missing filename in r/R/w/W commands");
        }
        // special_files: /dev/std* are returned unchained (never in the list).
        const special = SPECIAL_FILES.includes(name);
        const info = {
            name,
            fd: null, // executor opens
            special,
            missingNewline: false,
        };
        if (!special) {
            // de-dupe by name (C: walk the list, reuse if present)
            for (const p of list) {
                if (p.name === name)
                    return p;
            }
            list.push(info);
        }
        return info;
    }
    // ── next_cmd_entry (C compile.c) ──────────────────────────────────────────
    /** next_cmd_entry(): create a zeroed command slot and return it. Does NOT
     *  commit (the caller commits by leaving it in `cmds`; '#'/'v' pop it). */
    nextCmdEntry() {
        const cmd = emptyCmd();
        this.cmds.push(cmd);
        return cmd;
    }
    // ── compile_address (C compile.c:824) ─────────────────────────────────────
    /** compile_address(addr, ch): parse an address starting at (already
     *  consumed) ch. Returns {addr, ok:false} if ch doesn't start an address.
     *  On ok, `*addr` is set and prog.cur points AT the following command char
     *  (via savchar) for regex/num cases — mirroring C exactly. */
    compileAddress(ch) {
        let addr = { kind: "null" };
        if (ch === SLASH || ch === BACKSLASH) {
            let flags = 0;
            if (ch === BACKSLASH)
                ch = this.inchar();
            const b = this.matchSlash(ch, true, false);
            if (!b)
                this.badProg("unterminated address regex");
            // C: for(;;){ ch=in_nonblank(); if(POSIXLY_BASIC) goto posix;
            //    switch(ch){ 'I':flags|=ICASE; 'M':flags|=NEWLINE; default: posix:
            //    savchar(ch); ... return }}
            // `goto posix` (only under POSIXLY_BASIC) jumps to the default-case body.
            for (;;) {
                ch = this.inNonblank();
                if (this.posixBasic) {
                    // goto posix → default case body
                    this.savchar(ch);
                    addr = { kind: "regex", regex: this.compileRegex(b, flags, 0) };
                    return { addr, ok: true };
                }
                if (ch === 0x49) {
                    // 'I'
                    flags |= REG_ICASE;
                }
                else if (ch === 0x4d) {
                    // 'M'
                    flags |= REG_NEWLINE;
                }
                else {
                    // default: posix: label
                    this.savchar(ch);
                    addr = { kind: "regex", regex: this.compileRegex(b, flags, 0) };
                    return { addr, ok: true };
                }
                // 'I'/'M' accumulate flags and loop (no savchar until default).
            }
        }
        else if (ISDIGIT(ch)) {
            const addrNumber = this.inInteger(ch);
            let ch2 = this.inNonblank();
            let addrStep = 0;
            if (ch2 !== TILDE || this.posixBasic) {
                this.savchar(ch2);
                addr = { kind: "num", number: addrNumber };
            }
            else {
                addrStep = this.inInteger(this.inNonblank());
                if (addrStep > 0) {
                    addr = { kind: "numMod", number: addrNumber, step: addrStep };
                }
                else {
                    addr = { kind: "num", number: addrNumber };
                }
            }
            return { addr, ok: true };
        }
        else if ((ch === PLUS || ch === TILDE) && !this.posixBasic) {
            const addrStep = this.inInteger(this.inNonblank());
            if (addrStep === 0) {
                addr = { kind: "null" };
            }
            else if (ch === PLUS) {
                addr = { kind: "step", number: 0, step: addrStep };
            }
            else {
                addr = { kind: "stepMod", number: 0, step: addrStep };
            }
            return { addr, ok: true };
        }
        else if (ch === DOLLAR) {
            addr = { kind: "last" };
            return { addr, ok: true };
        }
        return { addr, ok: false };
    }
    // ── match_slash (C compile.c:449) ─────────────────────────────────────────
    /** match_slash(slash, regex, s_command): read up to the next unescaped
     *  `slash`, returning the byte buffer (without the delimiter). Handles `\\`
     *  escaping and `[...]` char classes in regex mode. Returns null on
     *  unterminated (newline/EOF). */
    matchSlash(slash, regex, sCommand) {
        const b = [];
        let ch;
        while ((ch = this.inchar()) !== EOF && ch !== NL) {
            if (ch === slash) {
                return b;
            }
            else if (ch === BACKSLASH) {
                ch = this.inchar();
                if (ch === EOF)
                    break;
                if (ch !== NL && (ch !== slash || (!regex && ch === AMP))) {
                    b.push(BACKSLASH); // preserve the backslash
                }
                // (the \c atomic-escape path is dead in byte mode — skipped)
                if (sCommand &&
                    !this.extended &&
                    ch !== AMP &&
                    ch !== BACKSLASH &&
                    !ISDIGIT(ch) &&
                    ch !== NL &&
                    ch !== slash) {
                    // C emits a portability warning to stderr; we ignore (no error).
                }
            }
            else if (ch === LBRACKET && regex) {
                b.push(LBRACKET);
                ch = this.snarfCharClass(b);
                if (ch !== RBRACKET)
                    break;
            }
            b.push(ch);
        }
        if (ch === NL)
            this.savchar(ch);
        return null;
    }
    // ── snarf_char_class (C compile.c:372) ────────────────────────────────────
    /** snarf_char_class(b, cur_stat): read a [...] class (the '[' already
     *  consumed) into b. Returns the byte that terminated the class. */
    snarfCharClass(b) {
        let ch = this.inchar();
        if (ch === 0x5e)
            ch = this.addThenNext(b, ch); // '^'
        if (ch === RBRACKET)
            ch = this.addThenNext(b, ch);
        let state = 0;
        let delim = 0;
        for (;;) {
            ch = this.addThenNext(b, ch);
            switch (ch) {
                case EOF:
                case NL:
                    return ch;
                case 0x2e:
                case 0x3a:
                case 0x3d: // '.' ':' '='
                    if (state === 1) {
                        delim = ch;
                        state = 2;
                    }
                    else if (state === 2 && ch === delim) {
                        state = 3;
                    }
                    else {
                        break;
                    }
                    continue;
                case LBRACKET:
                    if (state === 0)
                        state = 1;
                    continue;
                case RBRACKET:
                    if (state === 0 || state === 1)
                        return ch;
                    else if (state === 3)
                        state = 0;
                    break;
                default:
                    break;
            }
            state &= ~1;
        }
    }
    // ── mark_subst_opts (C compile.c:514) ─────────────────────────────────────
    /** mark_subst_opts(cmd): read the flags after `s/x/y/`. Returns the regex
     *  flags (REG_ICASE/REG_NEWLINE). Mutates `sub`. */
    markSubstOpts(sub) {
        let global = false;
        let print = 0;
        let evalCmd = false;
        let numb = 0;
        let outf = null;
        let flags = 0;
        const finish = () => {
            sub.print = print;
            sub.global = global;
            sub.eval = evalCmd;
            sub.outf = outf;
            return flags;
        };
        for (;;) {
            const ch = this.inNonblank();
            switch (ch) {
                case 0x69: // 'i'
                case 0x49: // 'I'
                    if (this.posixBasic)
                        this.badProg("unknown option to 's'");
                    flags |= REG_ICASE;
                    continue;
                case 0x6d: // 'm'
                case 0x4d: // 'M'
                    if (this.posixBasic)
                        this.badProg("unknown option to 's'");
                    flags |= REG_NEWLINE;
                    continue;
                case 0x65: // 'e'
                    if (this.posixBasic)
                        this.badProg("unknown option to 's'");
                    evalCmd = true;
                    print = 1; // 'e' implies print
                    continue;
                case 0x70: // 'p'
                    if (print)
                        this.badProg("multiple 'p' options to 's' command");
                    print = 1;
                    continue;
                case 0x67: // 'g'
                    if (global)
                        this.badProg("multiple 'g' options to 's' command");
                    global = true;
                    continue;
                case 0x77: // 'w'
                    outf = this.getOpenFile(this.fileWrite, "w", true);
                    return finish();
                default:
                    if (ISDIGIT(ch)) {
                        if (numb)
                            this.badProg("multiple number options to 's' command");
                        numb = this.inInteger(ch);
                        if (!numb)
                            this.badProg("number option to 's' command may not be zero");
                        continue;
                    }
                    if (ch === RBRACKET || ch === SHARP) {
                        this.savchar(ch);
                    }
                    // fallthrough to terminators (EOF / NL / SEMI)
                    return finish();
                case EOF:
                case NL:
                case SEMI:
                    return finish();
                case 0x0d: // '\r'
                    if (this.inchar() === NL) {
                        return finish();
                    }
                    continue;
            }
        }
    }
    // ── compile_program (C compile.c:907) ─────────────────────────────────────
    /** compileProgram(bytes, fileMode, name): run the main compile loop over one
     *  script's bytes, appending commands to this.cmds. */
    compileProgram(bytes, fileMode, name) {
        // C: if(pending_text) read_text(NULL, '\n') — flush carried text.
        if (this.pendingText)
            this.readText(null, NL);
        this.base = bytes;
        this.cur = 0;
        this.end = bytes.length;
        this.fileMode = fileMode;
        this.fileName = name;
        this.line = 1;
        for (;;) {
            let a1 = null;
            let a2 = null;
            // skip ';' and whitespace
            let ch;
            while ((ch = this.inchar()) === SEMI || ISSPACE(ch))
                ;
            if (ch === EOF)
                break;
            const curCmd = this.nextCmdEntry();
            // ── address ──────────────────────────────────────────────────────────
            const addrRes = this.compileAddress(ch);
            if (addrRes.ok) {
                a1 = addrRes.addr;
                if (a1.kind === "step" || a1.kind === "stepMod") {
                    this.badProg("invalid usage of +N or ~N as first address");
                }
                curCmd.a1 = a1;
                ch = this.inNonblank();
                if (ch === COMMA) {
                    const a2res = this.compileAddress(this.inNonblank());
                    if (!a2res.ok)
                        this.badProg("unexpected ','");
                    a2 = a2res.addr;
                    curCmd.a2 = a2;
                    ch = this.inNonblank();
                }
                // invalid usage of line address 0
                if (a1.kind === "num" &&
                    a1.number === 0 &&
                    ((!a2 && ch !== 0x72) || (a2 && a2.kind !== "regex") || this.posixBasic)) {
                    this.badProg("invalid usage of line address 0");
                }
            }
            // ── bang ─────────────────────────────────────────────────────────────
            if (ch === BANG) {
                curCmd.bang = true;
                ch = this.inNonblank();
                if (ch === BANG)
                    this.badProg("multiple '!'s");
            }
            curCmd.cmd = String.fromCharCode(ch);
            // ── POSIXLY_BASIC early rejections (compile.c:969-977) ─────────────
            // C: switch(ch){ case 'e','F','v','z','Q','T','R','W': bad_prog(...);
            //    FALLTHROUGH; case 'a','i','l','=','r': if(a2) bad_prog(...); }
            if (this.posixBasic) {
                const c = String.fromCharCode(ch);
                if (POSIX_BASIC_FORBIDDEN.includes(c)) {
                    this.badProg(`unknown command: '${c}'`);
                }
                if ("ail=r".includes(c) && a2) {
                    this.badProg("command only uses one address");
                }
            }
            // ── command switch ───────────────────────────────────────────────────
            switch (ch) {
                case SHARP: {
                    // '#'
                    if (a1)
                        this.badProg("comments don't accept any addresses");
                    ch = this.inchar();
                    if (ch === 0x6e && // 'n'
                        this.firstScript &&
                        this.line < 2 &&
                        ((this.base.length > 0 && this.cur === 2) ||
                            (this.fileMode && this.cur === 2))) {
                        this.noDefaultOutput = true;
                    }
                    while (ch !== EOF && ch !== NL)
                        ch = this.inchar();
                    this.cmds.pop(); // discard the comment slot (C: skip ++v_length)
                    continue;
                }
                case 0x76: {
                    // 'v'
                    const version = this.readLabel();
                    const compared = version.length === 0 ? "4.0" : version;
                    if (strverscmpStr(compared, PACKAGE_VERSION) > 0) {
                        this.badProg("expected newer version of sed");
                    }
                    this.posixBasic = false; // posixicity = POSIXLY_EXTENDED
                    this.cmds.pop(); // discard the version slot
                    continue;
                }
                case LBRACE: {
                    // '{'
                    this.setupLabel(this.blocks, this.cmds.length - 1, null);
                    // Note: bang is NOT toggled here. The bang is set by the '!' character before the command.
                    break;
                }
                case RBRACE: {
                    // '}'
                    if (this.blocks.length === 0)
                        this.badProg("unexpected '}'");
                    if (a1)
                        this.badProg("'}' doesn't want any addresses");
                    this.readEndOfCmd();
                    const block = this.blocks[this.blocks.length - 1];
                    block.vIndex = this.cmds.length - 1; // jump to this '}' command
                    this.blocks.pop();
                    break;
                }
                case 0x65: {
                    // 'e'
                    if (this.sandbox)
                        this.badProg("e/r/w commands disabled in sandbox mode");
                    ch = this.inNonblank();
                    if (ch === EOF || ch === NL) {
                        curCmd.x = { kind: "text", text: new Uint8Array(0), textLength: 0 };
                        break;
                    }
                    this.readTextToSlash(curCmd, ch);
                    break;
                }
                case 0x61:
                case 0x63:
                case 0x69: {
                    // 'a' 'c' 'i'
                    ch = this.inNonblank();
                    this.readTextToSlash(curCmd, ch);
                    break;
                }
                case COLON: {
                    // ':'
                    if (a1)
                        this.badProg("':' doesn't want any addresses");
                    const label = this.readLabel();
                    if (label.length === 0)
                        this.badProg("':' lacks a label");
                    this.setupLabel(this.labels, this.cmds.length - 1, label);
                    break;
                }
                case 0x54:
                case 0x62:
                case 0x74: {
                    // 'T' 'b' 't'
                    const label = this.readLabel();
                    this.setupLabel(this.jumps, this.cmds.length - 1, label);
                    break;
                }
                case 0x51:
                case 0x71: {
                    // 'Q' 'q'
                    if (a2)
                        this.badProg("command only uses one address");
                    ch = this.inNonblank();
                    if (ISDIGIT(ch) && !this.posixBasic) {
                        curCmd.x = { kind: "intArg", value: this.inInteger(ch) };
                    }
                    else {
                        this.savchar(ch);
                        curCmd.x = { kind: "intArg", value: -1 };
                    }
                    this.readEndOfCmd();
                    break;
                }
                case 0x6c: {
                    // 'l'
                    ch = this.inNonblank();
                    if (ISDIGIT(ch) && !this.posixBasic) {
                        curCmd.x = { kind: "intArg", value: this.inInteger(ch) };
                    }
                    else {
                        this.savchar(ch);
                        curCmd.x = { kind: "intArg", value: -1 };
                    }
                    this.readEndOfCmd();
                    break;
                }
                case 0x3d:
                case 0x64:
                case 0x44:
                case 0x46:
                case 0x67:
                case 0x48:
                case 0x68:
                case 0x47:
                case 0x6e:
                case 0x4e:
                case 0x70:
                case 0x50:
                case 0x7a:
                case 0x78: {
                    // '=' 'd' 'D' 'F' 'g' 'G' 'h' 'H' 'n' 'N' 'p' 'P' 'z' 'x'
                    this.readEndOfCmd();
                    break;
                }
                case 0x72: {
                    // 'r'
                    const b = this.readFilename();
                    const fname = new TextDecoder().decode(new Uint8Array(b));
                    if (fname.length === 0)
                        this.badProg("missing filename in r/R/w/W commands");
                    if (a1 && a1.kind === "num" && a1.number === 0 && !a2) {
                        a1.number = 1;
                        curCmd.x = { kind: "readcmd", fname, append: false };
                    }
                    else {
                        curCmd.x = { kind: "readcmd", fname, append: true };
                    }
                    break;
                }
                case 0x52: {
                    // 'R'
                    curCmd.x = { kind: "inf", info: this.getOpenFile(this.fileRead, "r", false) };
                    break;
                }
                case 0x57:
                case 0x77: {
                    // 'W' 'w'
                    curCmd.x = { kind: "outf", info: this.getOpenFile(this.fileWrite, "w", true) };
                    break;
                }
                case 0x73: {
                    // 's'
                    const slash = this.inchar();
                    const b = this.matchSlash(slash, true, true);
                    if (!b)
                        this.badProg("unterminated 's' command");
                    const b2 = this.matchSlash(slash, false, true);
                    if (!b2)
                        this.badProg("unterminated 's' command");
                    const sub = {
                        regx: null,
                        replacement: null,
                        numb: 0,
                        outf: null,
                        global: false,
                        print: 0,
                        eval: false,
                        maxId: 0,
                    };
                    const replText = normalizeText(new Uint8Array(b2), {
                        mode: "replacement",
                    });
                    sub.replacement = this.setupReplacement(sub, replText);
                    const flags = this.markSubstOpts(sub);
                    sub.regx = this.compileRegex(b, flags, sub.maxId + 1);
                    if (sub.eval && this.sandbox) {
                        this.badProg("e/r/w commands disabled in sandbox mode");
                    }
                    curCmd.x = { kind: "subst", data: sub };
                    break;
                }
                case 0x79: {
                    // 'y'
                    const slash = this.inchar();
                    const b = this.matchSlash(slash, false, false);
                    if (!b)
                        this.badProg("unterminated 'y' command");
                    const src = new Uint8Array(b);
                    const srcLen = normalizeText(src, { mode: "buffer" }).length;
                    const b2 = this.matchSlash(slash, false, false);
                    if (!b2)
                        this.badProg("unterminated 'y' command");
                    const dest = new Uint8Array(b2);
                    const destLen = normalizeText(dest, { mode: "buffer" }).length;
                    if (srcLen !== destLen)
                        this.badProg("'y' command strings have different lengths");
                    // byte-mode translate map (multibyte trans_pairs path is dead)
                    const table = new Uint8Array(YMAP_LENGTH);
                    const srcNorm = normalizeText(src, { mode: "buffer" });
                    const destNorm = normalizeText(dest, { mode: "buffer" });
                    for (let i = 0; i < YMAP_LENGTH; i++)
                        table[i] = i;
                    for (let i = 0; i < destNorm.length; i++) {
                        table[srcNorm[i]] = destNorm[i];
                    }
                    curCmd.x = { kind: "translate", table };
                    this.readEndOfCmd();
                    break;
                }
                case EOF: {
                    this.badProg("missing command");
                    break;
                }
                default: {
                    this.badProg(`unknown command: '${String.fromCharCode(ch)}'`);
                }
            }
            // C: ++vector->v_length — committed by virtue of staying in this.cmds.
        }
        if (this.posixBasic && this.pendingText) {
            this.badProg("incomplete command");
        }
    }
    /** read_text_to_slash: the shared a/i/c + e text reader (C label). */
    readTextToSlash(curCmd, ch) {
        if (ch === EOF) {
            this.badProg("expected \\ after 'a', 'c' or 'i'");
        }
        if (ch === BACKSLASH) {
            ch = this.inchar();
        }
        else {
            if (this.posixBasic) {
                this.badProg("expected \\ after 'a', 'c' or 'i'");
            }
            this.savchar(ch);
            ch = NL;
        }
        const buf = { text: null, textLength: 0 };
        curCmd.x = { kind: "text", text: null, textLength: 0 };
        this.readText(buf, ch);
        // readText filled `buf` (it's the old_text_buf); copy into the cmd.
        curCmd.x = { kind: "text", text: buf.text, textLength: buf.textLength };
    }
    // ── check_final_program (C compile.c:1514) ────────────────────────────────
    checkFinalProgram() {
        if (this.blocks.length > 0) {
            // C: memcpy(&cur_input, &blocks->err_info, ...) restores name/line/exprCount,
            // but prog.cur/prog.base are NULL (reset after compile_program), so
            // charPos = prog.cur - prog.base = 0. We mirror this by resetting cur/base
            // in addScript/addFile, so badProg naturally reports charPos=0.
            const block = this.blocks[this.blocks.length - 1];
            if (block.err) {
                this.fileName = block.err.name;
                this.line = block.err.line;
                this.exprCount = block.err.exprCount;
            }
            this.badProg("unmatched '{'");
        }
        if (this.pendingText) {
            // C: flush pending_text into old_text_buf.
            const raw = new Uint8Array(this.pendingText);
            const normalized = normalizeText(raw, { mode: "buffer" });
            if (this.oldTextBuf) {
                this.oldTextBuf.textLength = normalized.length;
                if (normalized.length > 0)
                    this.oldTextBuf.text = normalized;
            }
            this.pendingText = null;
        }
        // Resolve jumps → labels.
        for (const go of this.jumps) {
            let found = null;
            for (const lbl of this.labels) {
                if (lbl.name === go.name) {
                    found = lbl;
                    break;
                }
            }
            if (found) {
                this.cmds[go.vIndex].x = {
                    kind: "jumpIndex",
                    value: found.vIndex,
                };
            }
            else {
                if (go.name && go.name.length > 0) {
                    throw new PanicError(`can't find label for jump to '${go.name}'`);
                }
                // bare b/t → jump to end
                this.cmds[go.vIndex].x = {
                    kind: "jumpIndex",
                    value: this.cmds.length,
                };
            }
        }
        this.jumps = [];
        // Clear labels (C releases them). The pending stack is consumed; labels are
        // not retained on the program (the executor rebuilds a label map if needed).
        this.labels = [];
    }
}
/** Count capturing groups in a parsed regex AST (C re_nsub). */
function countGroups(nodes) {
    let n = 0;
    for (const node of nodes) {
        switch (node.kind) {
            case "group":
                n += 1 + countGroups(node.sub);
                break;
            case "alt":
                for (const br of node.branches)
                    n += countGroups(br);
                break;
            case "repeat":
                n += countGroups([node.body]);
                break;
            default:
                break;
        }
    }
    return n;
}
