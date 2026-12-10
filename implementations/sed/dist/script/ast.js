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
/** A bad-program error: maps to GNU `bad_prog` / `EXIT_BAD_USAGE` (rc 1).
 *  `charPos` is the SCRIPT CURSOR OFFSET (prog.cur - prog.base) at throw time
 *  in -e (string) mode — NOT a pattern-relative position. The CLI layer (T9)
 *  assembles the final `sed: -e expression #N, char M: <message>` surface from
 *  `charPos` + `ctx`. */
export class CompileError extends Error {
    charPos;
    ctx;
    constructor(message, charPos, ctx) {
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
    constructor(message) {
        super(message);
        this.name = "PanicError";
    }
}
