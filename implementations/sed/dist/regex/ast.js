// AST + error type for the POSIX regex parser (plan 4d Task 3).
// Shapes pinned in docs/superpowers/plans/2026-12-08-wagui-4d-sed-impl.md Task 3,
// extended per probe-verified GNU sed 4.10 semantics (see parse.ts header).
/** Error thrown by normalizeText/parseRegex. charPos is pattern/byte-relative;
 *  the CLI layer (T5/T9) maps it to the script-cursor position GNU reports. */
export class RegexError extends Error {
    charPos;
    constructor(message, charPos) {
        super(message);
        this.name = "RegexError";
        this.charPos = charPos;
    }
}
