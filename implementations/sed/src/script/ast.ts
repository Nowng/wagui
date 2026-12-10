// Compiled-program AST for the sed script compiler (plan 4d Task 5).
//
// C-faithful design: this mirrors GNU sed 4.10 `struct sed_cmd` / `struct addr`
// / `struct subst` / `struct replacement` / `struct output` (sed/compile.c,
// sed/sed.h) rather than the plan's simplified Address/Command/Program sketch
// (the sketch collapses C's separate a1/a2 into a single `addr`, which loses the
// a1/a2 distinction the executor needs; see Design Conformance Notes). Addresses
// are therefore stored as two independent fields (a1, a2) on each command, and a
// "range" is simply a command whose a2 is non-null.
//
// Byte-oriented throughout (mb_cur_max === 1); the multibyte trans_pairs path in
// the 'y' command and the \c atomic-escape handling are dead in this port.

import type { RegexNode } from "../regex/ast.js";

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/** Error context for the final diagnostic surface (GNU `struct error_info`).
 *  In -e (string) mode the CLI prints `sed: -e expression #N, char M: msg`
 *  using `exprCount` + `charPos`; in -f (file) mode it prints
 *  `sed: file NAME line L: msg` using `fileName` + `line`. */
export interface ErrorContext {
  /** -f mode: the script file name (null in -e mode). */
  fileName: string | null;
  /** -f mode: the script line number (1-based). */
  line: number;
  /** -e mode: the 1-based index of the -e expression. */
  exprCount: number;
}

/** A bad-program error: maps to GNU `bad_prog` / `EXIT_BAD_USAGE` (rc 1).
 *  `charPos` is the SCRIPT CURSOR OFFSET (prog.cur - prog.base) at throw time
 *  in -e (string) mode — NOT a pattern-relative position. The CLI layer (T9)
 *  assembles the final `sed: -e expression #N, char M: <message>` surface from
 *  `charPos` + `ctx`. */
export class CompileError extends Error {
  readonly charPos: number;
  readonly ctx: ErrorContext;
  constructor(message: string, charPos: number, ctx?: Partial<ErrorContext>) {
    super(message);
    this.name = "CompileError";
    this.charPos = charPos;
    this.ctx = {
      fileName: ctx?.fileName ?? null,
      line: ctx?.line ?? 1,
      exprCount: ctx?.exprCount ?? 0,
    };
  }
}

/** A fatal internal error: maps to GNU `panic` / `EXIT_PANIC` (rc 4). Thrown for
 *  example when a jump target label cannot be resolved (check_final_program). */
export class PanicError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PanicError";
  }
}

// ---------------------------------------------------------------------------
// Addresses (struct addr; C keeps a1/a2 separate — no "range" node)
// ---------------------------------------------------------------------------

export type Addr =
  | { kind: "null" }
  | { kind: "num"; number: number }
  | { kind: "numMod"; number: number; step: number }
  | { kind: "step"; number: number; step: number } // +N (only valid as a2; number computed at runtime)
  | { kind: "stepMod"; number: number; step: number } // ~N (only valid as a2; number computed at runtime)
  | { kind: "last" } // $
  | { kind: "regex"; regex: CompiledRegex | null };

// ---------------------------------------------------------------------------
// Compiled regular expression (struct regex)
// ---------------------------------------------------------------------------

export interface CompiledRegex {
  /** Parsed match tree consumed by the T4 matcher (regex/match.ts). */
  nodes: RegexNode[];
  /** Normalized (TEXT_REGEX) pattern bytes; kept for display / recompile. */
  pattern: Uint8Array;
  /** REG_ICASE ('i' flag / 'I' address modifier). */
  icase: boolean;
  /** REG_NEWLINE ('m' flag / 'M' address modifier). */
  newline: boolean;
  /** Single-char pattern "^" / "$" optimizations (struct regex begline/endline). */
  begline: boolean;
  endline: boolean;
}

// ---------------------------------------------------------------------------
// Open output / input file (struct output)
// ---------------------------------------------------------------------------

export interface FileInfo {
  name: string;
  /** fs.openSync descriptor; null for the special /dev/std* files (which alias
   *  process stdio and are never chained or closed). */
  fd: number | null;
  /** true for /dev/stdin|stdout|stderr in GNU mode: returned without chaining
   *  (finish_program must not close them). */
  special: boolean;
  missingNewline: boolean;
}

// ---------------------------------------------------------------------------
// s/// replacement list (struct replacement)
// ---------------------------------------------------------------------------

/** One node of the replacement list. `prefix` is the materialized literal byte
 *  run; `substId` is -1 for pure literal text, 0 for the matched text (`&`, and
 *  `\0`), or N (>=1) for the back-reference `\N`; `type` is a REPL_* bitmask. */
export interface Replacement {
  prefix: Uint8Array;
  substId: number;
  type: number;
  next: Replacement | null;
}

/** struct subst — the 's' command payload. */
export interface Subst {
  regx: CompiledRegex | null;
  replacement: Replacement | null;
  /** >0: substitute only for the Nth match ('s/.../N' numeric option). */
  numb: number;
  /** 'w file' option: write each substituted line to this file. */
  outf: FileInfo | null;
  global: boolean; // 'g'
  /** 'p' option: 0 absent, 1 before eval, 2 after eval (bit set by eval). */
  print: number;
  eval: boolean; // 'e'
  maxId: number; // largest back-reference on the RHS (struct subst max_id)
}

// ---------------------------------------------------------------------------
// Per-command auxiliary data (the sed_cmd union `x`)
// ---------------------------------------------------------------------------

export type CmdData =
  | { kind: "none" } // =, d, D, F, g, G, h, H, n, N, p, P, x, z
  | { kind: "text"; text: Uint8Array | null; textLength: number } // a, i, c, e
  | { kind: "intArg"; value: number } // l, q, Q
  | { kind: "jumpIndex"; value: number } // {, }, b, t, T (backpatched at checkFinal)
  | { kind: "readcmd"; fname: string; append: boolean } // r
  | { kind: "inf"; info: FileInfo } // R
  | { kind: "outf"; info: FileInfo } // w, W
  | { kind: "subst"; data: Subst } // s
  | { kind: "translate"; table: Uint8Array } // y
  | { kind: "label"; name: string }; // : (debug only)

// ---------------------------------------------------------------------------
// Command + program
// ---------------------------------------------------------------------------

/** struct sed_cmd. `cmd` is the command letter (or '\0' for an unfilled slot).
 *  `a1`/`a2` are the (optional) first/second addresses; a non-null a2 marks a
 *  range command. `bang` is the `!` negation. */
export interface SedCmd {
  a1: Addr | null;
  a2: Addr | null;
  bang: boolean;
  cmd: string;
  x: CmdData;
}

/** struct vector (the compiled program) plus the file chains and the
 *  no-default-output flag computed while compiling a leading `#n` comment. */
export interface SedProgram {
  cmds: SedCmd[];
  /** file_read chain (R command), in allocation order. */
  fileRead: FileInfo[];
  /** file_write chain (w/W command), in allocation order. */
  fileWrite: FileInfo[];
  /** true when the program begins with a `#n` comment (suppresses default output). */
  noDefaultOutput: boolean;
}

/** A pending label/jump/block reference resolved by check_final_program. */
export interface PendingLabel {
  /** index into cmds of the command carrying the jump/brace. */
  vIndex: number;
  /** label name (empty string for a bare b/t/T or a `{`). */
  name: string;
  /** error-info snapshot for `unmatched '{'` (blocks only). */
  err?: { name: string | null; line: number; exprCount: number };
  next: PendingLabel | null;
}