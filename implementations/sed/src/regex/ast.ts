// AST + error type for the POSIX regex parser (plan 4d Task 3).
// Shapes pinned in docs/superpowers/plans/2026-12-08-wagui-4d-sed-impl.md Task 3,
// extended per probe-verified GNU sed 4.10 semantics (see parse.ts header).

/** Error thrown by normalizeText/parseRegex. charPos is pattern/byte-relative;
 *  the CLI layer (T5/T9) maps it to the script-cursor position GNU reports. */
export class RegexError extends Error {
  readonly charPos: number;
  constructor(message: string, charPos: number) {
    super(message);
    this.name = "RegexError";
    this.charPos = charPos;
  }
}

export type RegexNode =
  | { kind: "char"; byte: number }
  | { kind: "anyChar" }
  | { kind: "anchorStart" }
  | { kind: "anchorEnd" }
  | { kind: "wordBoundary"; which: "b" | "B" | "start" | "end" }
  | { kind: "wordChar"; negated: boolean }
  | { kind: "class"; negated: boolean; items: ClassItem[] }
  | { kind: "group"; sub: RegexNode[] }
  | { kind: "backref"; n: number }
  | { kind: "alt"; branches: RegexNode[][] }
  | { kind: "repeat"; min: number; max: number | null; body: RegexNode };

export type ClassItem =
  | { kind: "char"; byte: number }
  | { kind: "range"; from: number; to: number }
  | { kind: "posixName"; name: string }
  | { kind: "collSymOrBrkt"; text: string };