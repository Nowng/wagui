/**
 * GNU sed 4.10 → TypeScript executor (plan 4d Task 6).
 *
 * Ports execute.c: process_files → read_pattern_space → execute_program loop.
 * Handles all commands EXCEPT s/// and y/// (T7). Those throw "not yet implemented".
 *
 * C-faithful design:
 * - Pattern space / hold space are Line structs (buffer.ts).
 * - Address matching mirrors match_address_p / match_an_address_p (execute.c:780-938).
 * - Command dispatch mirrors execute_program (execute.c:1280-1580).
 * - Append queue for a/i/c/r commands (next_append_slot, dump_append_queue).
 * - Range state machine: RANGE_ACTIVE / RANGE_CLOSED / RANGE_INACTIVE.
 *
 * Byte-oriented throughout (mb_cur_max === 1).
 */

import {
  type Line,
  createLine,
  lineCopy,
  lineAppend,
  lineExchange,
  strAppend,
  resizeLine,
  lineReset,
  EXIT_PANIC,
  panic,
} from "./buffer.js";
import {
  type SedProgram,
  type SedCmd,
  type Addr,
  type CompiledRegex,
  type FileInfo,
  type Subst,
  type Replacement,
  PanicError,
} from "./script/ast.js";
import { searchRegex } from "./regex/match.js";
import type { RegexNode } from "./regex/ast.js";
import { runSubst, runTranslate } from "./subst.js";
import {
  debugPrintProgram,
  debugPrintInput,
  debugPrintPattern,
  debugPrintHold,
  debugPrintCommandTrace,
  debugPrintEndOfCycle,
  debugPrintRegexRegisters,
} from "./debug.js";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** I/O abstraction for testability. */
export interface Io {
  write(s: string): void;
  writeByte(b: number): void;
  /** Read a line (stripped of trailing \n) from the input. Returns null at EOF. */
  readLine(): string | null;
  /** Read entire file contents. Returns null if file doesn't exist. */
  readFile?(path: string): Uint8Array | null;
  /** Write entire file contents (overwrites). */
  writeFile?(path: string, data: Uint8Array): void;
  /** Append to file (creates if doesn't exist). */
  appendFile?(path: string, data: Uint8Array): void;
}

/** Execution options. */
export interface ExecOptions {
  /** Suppress default output (-n flag). */
  noDefaultOutput?: boolean;
  /** Program name for error messages. */
  programName?: string;
  /** Input file name for F command. Default "-". */
  inputFileName?: string;
  /** Enable debug tracing (--debug flag). */
  debug?: boolean;
  /** Sandbox mode (disables e/r/w commands). */
  sandbox?: boolean;
  /** Use NUL as record delimiter (-z flag). */
  nulDelimiter?: boolean;
}

/** Execution result. */
export interface ExecResult {
  exitCode: number;
}

// ---------------------------------------------------------------------------
// Range state (execute.c: RANGE_ACTIVE / RANGE_CLOSED / RANGE_INACTIVE)
// ---------------------------------------------------------------------------

const RANGE_INACTIVE = 0;
const RANGE_ACTIVE = 1;
const RANGE_CLOSED = 2;

// ---------------------------------------------------------------------------
// Internal state
// ---------------------------------------------------------------------------

interface AppendQueueNode {
  text: Uint8Array | null;
  fname: string | null;
  next: AppendQueueNode | null;
}

interface ExecState {
  /** Current input line (pattern space). */
  line: Line;
  /** Hold space. */
  hold: Line;
  /** Append queue head (a/i/c/r commands). */
  appendQueue: AppendQueueNode | null;
  /** Current line number (1-based). */
  lineNumber: number;
  /** Whether a substitution has occurred (for t/T commands). */
  replaced: boolean;
  /** Output file descriptors for w/W commands. */
  outFiles: Map<string, number>;
  /** Input file descriptors for R command. */
  inFiles: Map<string, number>;
  /** Whether we're at EOF (for $ address). */
  atEof: boolean;
  /** Current command index. */
  curCmd: number;
  /** Range state per command (indexed by cmd index). */
  rangeState: Uint8Array;
  /** Whether to suppress default output. */
  noDefaultOutput: boolean;
  /** Program name for errors. */
  programName: string;
  /** Input file name for F command. */
  inputFileName: string;
  /** Output buffer for collecting output. */
  output: number[];
  /** Whether the last output line was missing a newline. */
  missingNewline: boolean;
  /** Input lines array (for n/N commands). */
  lines: string[];
  /** Current line index in lines array. */
  lineIndex: number;
  /** Whether q/Q command was executed (signals exit). */
  quitRequested: boolean;
  /** Exit code for q/Q command. */
  quitExitCode: number;
  /** Whether D command wants to restart the cycle (without reading new line). */
  restartCycle: boolean;
  /** Whether N command has been executed in this cycle (to avoid re-execution after D). */
  nExecuted: boolean;
  /** Whether D command has been executed in this cycle (to avoid re-execution after restart). */
  dExecuted: boolean;
  /** Sandbox mode (disables e/r/w commands). */
  sandbox: boolean;
  /** I/O interface for file operations. */
  io: Io;
  /** Use NUL as record delimiter (-z flag). */
  nulDelimiter: boolean;
  /** Whether debug tracing is enabled. */
  debug: boolean;
  /** Block address match state: null = not in block, true/false = in block with/without match. */
  blockAddrMatch: boolean | null;
}

// ---------------------------------------------------------------------------
// Address matching (execute.c:780-938)
// ---------------------------------------------------------------------------

/** match_an_address_p: check if a single address matches the current line. */
function matchAnAddress(
  addr: Addr,
  state: ExecState,
  program: SedProgram,
): boolean {
  switch (addr.kind) {
    case "null":
      return true;
    case "num":
      return addr.number === state.lineNumber;
    case "numMod":
      return (
        state.lineNumber >= addr.number &&
        (state.lineNumber - addr.number) % addr.step === 0
      );
    case "step":
      // +N: only valid as a2; matches if lineNumber >= addr.number.
      return state.lineNumber >= addr.number;
    case "stepMod":
      // ~N: only valid as a2; matches if lineNumber >= addr.number (recomputed).
      return state.lineNumber >= addr.number;
    case "last":
      return state.atEof;
    case "regex": {
      if (addr.regex === null) return true;
      const nodes = addr.regex.nodes;
      const text = state.line.text.subarray(
        state.line.active,
        state.line.active + state.line.length,
      );
      const m = searchRegex(nodes, text, 0);
      return m !== null;
    }
  }
}

/** match_address_p: check if the command's address range matches the current line.
 *  Handles range state transitions (ACTIVE → CLOSED, etc.). */
function matchAddress(
  cmd: SedCmd,
  state: ExecState,
  program: SedProgram,
): boolean {
  const a1 = cmd.a1;
  const a2 = cmd.a2;
  const cmdIndex = program.cmds.indexOf(cmd);

  if (a1 === null || a1.kind === "null") {
    return true;
  }

  const rs = state.rangeState[cmdIndex] ?? RANGE_INACTIVE;

  // Not in active range: check if a1 activates it.
  if (rs !== RANGE_ACTIVE) {
    if (a2 === null || a2.kind === "null") {
      // Single address: just match a1.
      return matchAnAddress(a1, state, program);
    }

    // Range start: check if a1 matches.
    if (a1.kind === "num") {
      if (rs === RANGE_CLOSED || state.lineNumber < a1.number) {
        return false;
      }
      if (!matchAnAddress(a1, state, program)) {
        return false;
      }
    } else {
      if (!matchAnAddress(a1, state, program)) {
        return false;
      }
    }

    // a1 matched: activate range.
    state.rangeState[cmdIndex] = RANGE_ACTIVE;

    // Check a2 (range end).
    if (a2.kind === "regex") {
      // Regex end: always include this line.
      return true;
    } else if (a2.kind === "num") {
      if (state.lineNumber >= a2.number) {
        state.rangeState[cmdIndex] = RANGE_CLOSED;
        return state.lineNumber <= a2.number || matchAnAddress(a1, state, program);
      }
      return true;
    } else if (a2.kind === "step" || a2.kind === "stepMod") {
      // +N / ~N: recompute a2.number based on a1.
      // C: ckd_add(&a2.number, line_number, step) or ckd_add(&a2.number, line_number, step - line_number%step).
      // For simplicity, we'll compute it here.
      if (a2.kind === "step") {
        a2.number = state.lineNumber + a2.step;
      } else {
        a2.number = state.lineNumber + a2.step - (state.lineNumber % a2.step);
      }
      return true;
    }
    return true;
  }

  // In active range: check if a2 closes it.
  if (a2 !== null && a2.kind === "num") {
    if (state.lineNumber >= a2.number) {
      state.rangeState[cmdIndex] = RANGE_CLOSED;
      return state.lineNumber <= a2.number;
    }
    return true;
  } else if (a2 !== null && (a2.kind === "regex")) {
    if (matchAnAddress(a2, state, program)) {
      state.rangeState[cmdIndex] = RANGE_CLOSED;
    }
    return true;
  }

  return true;
}

// ---------------------------------------------------------------------------
// I/O helpers
// ---------------------------------------------------------------------------

function outputLine(state: ExecState, text: Uint8Array, nl: boolean): void {
  // Write missing newline from previous output.
  if (state.missingNewline) {
    state.output.push(state.nulDelimiter ? 0x00 : 0x0a);
    state.missingNewline = false;
  }
  // Write the text.
  for (let i = 0; i < text.length; i++) {
    state.output.push(text[i]);
  }
  // Write newline or set flag.
  if (nl) {
    state.output.push(state.nulDelimiter ? 0x00 : 0x0a);
  } else {
    state.missingNewline = true;
  }
}

function outputMissingNewline(state: ExecState): void {
  if (state.missingNewline) {
    state.output.push(state.nulDelimiter ? 0x00 : 0x0a);
    state.missingNewline = false;
  }
}

function getLineBytes(state: ExecState): Uint8Array {
  return state.line.text.subarray(
    state.line.active,
    state.line.active + state.line.length,
  );
}

// ---------------------------------------------------------------------------
// Command execution (execute.c:1280-1580)
// ---------------------------------------------------------------------------

function executeProgram(state: ExecState, program: SedProgram, io: Io): number {
  let curCmd = 0;
  const endCmd = program.cmds.length;

  while (curCmd < endCmd) {
    const cmd = program.cmds[curCmd];

    // If we're inside a block, check if the block's address matched.
    // Commands inside a block only execute if the block's address matched.
    // Skip this check for { and } commands themselves.
    if (
      state.blockAddrMatch !== null &&
      !state.blockAddrMatch &&
      cmd.cmd !== "{" &&
      cmd.cmd !== "}"
    ) {
      // Skip this command (block address didn't match).
      curCmd++;
      continue;
    }

    // Check address match (with bang negation).
    const addrMatched = matchAddress(cmd, state, program);
    const shouldExecute = cmd.bang ? !addrMatched : addrMatched;

    if (!shouldExecute) {
      curCmd++;
      continue;
    }

    // Debug: print command.
    if (state.debug) {
      io.write(debugPrintCommandTrace(program, cmd));
    }

    // Execute command.
    const result = executeCommand(cmd, state, program, curCmd);
    if (result !== 0) {
      return result;
    }
    // Check if q/Q command was executed.
    if (state.quitRequested) {
      return state.quitExitCode;
    }
    // Check if D command wants to restart the cycle.
    if (state.restartCycle) {
      state.restartCycle = false;
      curCmd = 0; // Jump back to beginning (D restarts without reading new line).
      continue;
    }
    curCmd++;
  }

  // Debug: print end of cycle.
  if (state.debug) {
    io.write(debugPrintEndOfCycle());
  }

  // Auto-print at end of cycle.
  if (!state.noDefaultOutput) {
    outputLine(state, getLineBytes(state), true);
  }

  return -1; // Signal end of cycle.
}

function executeCommand(
  cmd: SedCmd,
  state: ExecState,
  program: SedProgram,
  cmdIndex: number,
): number {
  switch (cmd.cmd) {
    // # (comment) — no-op.
    case "#":
      return 0;

    // { (block start) — enter block and track address match state.
    case "{":
      // Recalculate address match (with bang negation).
      const addrMatched = matchAddress(cmd, state, program);
      const blockShouldExecute = cmd.bang ? !addrMatched : addrMatched;
      // Track whether the block's address matched.
      // Commands inside the block will only execute if this is true.
      state.blockAddrMatch = blockShouldExecute;
      return 0;

    // } (block end) — exit block and jump back to {.
    case "}":
      // Only jump back if the block's address matched.
      // If the block's address didn't match, just continue to the next command.
      const shouldJumpBack = state.blockAddrMatch === true;
      // Clear block state.
      state.blockAddrMatch = null;
      // Jump back to matching {.
      return shouldJumpBack && cmd.x.kind === "jumpIndex"
        ? cmd.x.value - cmdIndex - 1
        : 0;

    // : (label) — no-op.
    case ":":
      return 0;

    // a (append) — queue text after current line.
    case "a": {
      if (cmd.x.kind !== "text") break;
      const text = cmd.x.text ?? new Uint8Array(0);
      const len = cmd.x.textLength;
      // Append to queue.
      let node: AppendQueueNode = { text: text.slice(0, len), fname: null, next: null };
      if (state.appendQueue === null) {
        state.appendQueue = node;
      } else {
        let cur = state.appendQueue;
        while (cur.next !== null) cur = cur.next;
        cur.next = node;
      }
      return 0;
    }

    // b (branch) — jump to label or end.
    case "b": {
      if (cmd.x.kind !== "jumpIndex") break;
      return cmd.x.value - cmdIndex - 1;
    }

    // c (change) — output text, then delete.
    case "c": {
      if (cmd.x.kind !== "text") break;
      // C: if (cur_cmd->range_state != RANGE_ACTIVE) output text.
      // This ensures the text is output only once when the range is first activated.
      const cmdIndex = program.cmds.indexOf(cmd);
      const rs = state.rangeState[cmdIndex] ?? RANGE_INACTIVE;
      if (rs !== RANGE_ACTIVE) {
        const text = cmd.x.text ?? new Uint8Array(0);
        const len = cmd.x.textLength;
        // C: output_line(cur_cmd->x.cmd_txt.text, cur_cmd->x.cmd_txt.text_length - 1, true, ...)
        // Skip compiler's trailing newline; output_line adds its own.
        outputLine(state, text.slice(0, len - 1), true);
      }
      // Fall through to d.
      return -1; // Signal end of cycle (delete).
    }

    // d (delete) — delete pattern space, read next line.
    case "d":
      return -1;

    // D (if-else delete) — if pattern space has \n, delete up to it and restart.
    case "D": {
      // Check if D has already been executed in this cycle (after restart).
      // If so, skip to avoid infinite loop.
      if (state.dExecuted) {
        return 0;
      }
      const text = getLineBytes(state);
      const nlIndex = text.indexOf(0x0a);
      if (nlIndex === -1) {
        // No newline: just delete and read next line (like 'd').
        return -1;
      }
      // Delete up to newline.
      const newActive = state.line.active + nlIndex + 1;
      const newLength = state.line.length - nlIndex - 1;
      state.line.active = newActive;
      state.line.length = newLength;
      // Mark D as executed in this cycle.
      state.dExecuted = true;
      // Signal cycle restart (D jumps back to beginning without reading new line).
      state.restartCycle = true;
      return 0;
    }

    // e (execute) — not implemented (requires shell).
    case "e":
      throw new PanicError("e command not implemented");

    // F (filename) — print input file name.
    case "F": {
      const name = state.inputFileName;
      outputLine(state, new TextEncoder().encode(name), true);
      return 0;
    }

    // g (get) — copy hold to pattern.
    case "g":
      lineCopy(state.hold, state.line);
      return 0;

    // G (get append) — append hold to pattern.
    case "G":
      lineAppend(state.line, state.hold, 0x0a);
      return 0;

    // h (hold) — copy pattern to hold.
    case "h":
      lineCopy(state.line, state.hold);
      return 0;

    // H (hold append) — append pattern to hold.
    case "H":
      lineAppend(state.hold, state.line, 0x0a);
      return 0;

    // i (insert) — output text before current line.
    case "i": {
      if (cmd.x.kind !== "text") break;
      const text = cmd.x.text ?? new Uint8Array(0);
      const len = cmd.x.textLength;
      // C: output_line(cur_cmd->x.cmd_txt.text, cur_cmd->x.cmd_txt.text_length - 1, true, ...)
      // Skip compiler's trailing newline; output_line adds its own.
      outputLine(state, text.slice(0, len - 1), true);
      return 0;
    }

    // l (list) — print pattern space with escapes.
    case "l": {
      const lineLen = cmd.x.kind === "intArg" ? cmd.x.value : 70;
      doList(state, lineLen);
      return 0;
    }

    // n (next) — read next line, continue with remaining commands.
    case "n": {
      if (!state.noDefaultOutput) {
        outputLine(state, getLineBytes(state), true);
      }
      // Read next line.
      const nextLine = readNextLine(state);
      if (nextLine === null) {
        return -1; // EOF: end cycle.
      }
      // Copy next line to pattern space.
      resizeLine(state.line, nextLine.length);
      state.line.active = 0;
      state.line.length = nextLine.length;
      state.line.text.set(nextLine, 0);
      state.line.chomped = true;
      // Continue with remaining commands on the new line.
      return 0;
    }

    // N (next append) — append next line to pattern.
    case "N": {
      // Check if N has already been executed in this cycle (after D restart).
      // If so, skip reading to avoid infinite loop at EOF.
      if (state.nExecuted) {
        return 0;
      }
      // Check if there's a next line BEFORE appending newline.
      // At EOF, N should exit (return -1) without appending anything.
      const nextLine = readNextLine(state);
      if (nextLine === null) {
        // At EOF, signal to read next line (which will fail and exit).
        return -1;
      }
      // Append newline + next line to pattern space.
      strAppend(state.line, Uint8Array.of(0x0a));
      strAppend(state.line, nextLine);
      // Mark N as executed in this cycle.
      state.nExecuted = true;
      return 0;
    }

    // p (print) — print pattern space.
    case "p":
      outputLine(state, getLineBytes(state), true);
      return 0;

    // P (print partial) — print up to first \n.
    case "P": {
      const text = getLineBytes(state);
      const nlIndex = text.indexOf(0x0a);
      if (nlIndex === -1) {
        outputLine(state, text, true);
      } else {
        outputLine(state, text.slice(0, nlIndex), true);
      }
      return 0;
    }

    // q (quit) — output and exit.
    case "q": {
      if (!state.noDefaultOutput) {
        outputLine(state, getLineBytes(state), true);
      }
      dumpAppendQueue(state);
      // Fall through to Q.
    }
    // Q (quit, no output) — exit with code.
    case "Q": {
      const exitCode = cmd.x.kind === "intArg" ? cmd.x.value : 0;
      state.quitRequested = true;
      state.quitExitCode = Math.max(0, Math.min(exitCode, 0x7fffffff));
      return 0; // Continue to next command (will be ignored due to quitRequested).
    }

    // r (read file) — append file contents to output.
    case "r": {
      if (cmd.x.kind !== "readcmd") break;
      if (state.sandbox) {
        panic(state.programName, "e/r/w commands disabled in sandbox mode");
      }
      const fname = cmd.x.fname;
      // Read file and queue for output.
      try {
        const content = readFileSync(fname);
        let node: AppendQueueNode = { text: content, fname: null, next: null };
        if (state.appendQueue === null) {
          state.appendQueue = node;
        } else {
          let cur = state.appendQueue;
          while (cur.next !== null) cur = cur.next;
          cur.next = node;
        }
      } catch {
        // Ignore errors (C ignores errors).
      }
      return 0;
    }

    // R (read line) — read first line from file, append to queue.
    case "R": {
      if (cmd.x.kind !== "inf") break;
      const info = cmd.x.info;
      // Read first line from file.
      try {
        const content = readFileSync(info.name);
        const nlIndex = content.indexOf(0x0a);
        const firstLine = nlIndex === -1 ? content : content.slice(0, nlIndex);
        let node: AppendQueueNode = { text: firstLine, fname: null, next: null };
        if (state.appendQueue === null) {
          state.appendQueue = node;
        } else {
          let cur = state.appendQueue;
          while (cur.next !== null) cur = cur.next;
          cur.next = node;
        }
      } catch {
        // Ignore errors.
      }
      return 0;
    }

    // s (substitute) — not implemented (T7).
    case "s": {
      if (cmd.x.kind !== "subst") break;
      const sub = cmd.x.data;
      if (!sub.regx) break;

      // Create match function for the regex.
      const matchFn = (input: Uint8Array, from: number) => {
        return searchRegex(sub.regx!.nodes, input, from);
      };

      // Run substitution.
      const replaced = runSubst(sub, state.line, matchFn);

      // Set replaced flag for t/T commands.
      if (replaced) {
        state.replaced = true;
      }

      // Post-substitution actions.
      if (replaced) {
        // p flag: print pattern space.
        if (sub.print & 1) {
          outputLine(state, getLineBytes(state), true);
        }

        // e flag: execute pattern space as shell command.
        if (sub.eval) {
          // TODO: Implement eval via child_process.spawnSync.
          // For now, just skip it.
        }

        // w flag: write pattern space to file.
        if (sub.outf) {
          writeToFile(state, sub.outf.name, getLineBytes(state));
        }
      }

      return 0;
    }

    // t (test branch) — jump if replaced.
    case "t": {
      if (state.replaced) {
        state.replaced = false;
        if (cmd.x.kind !== "jumpIndex") break;
        return cmd.x.value - cmdIndex - 1;
      }
      return 0;
    }

    // T (test not) — jump if NOT replaced.
    case "T": {
      if (!state.replaced) {
        if (cmd.x.kind !== "jumpIndex") break;
        return cmd.x.value - cmdIndex - 1;
      }
      state.replaced = false;
      return 0;
    }

    // w (write) — write pattern space to file.
    case "w": {
      if (cmd.x.kind !== "outf") break;
      const info = cmd.x.info;
      writeToFile(state, info.name, getLineBytes(state));
      return 0;
    }

    // W (write partial) — write up to first \n to file.
    case "W": {
      if (cmd.x.kind !== "outf") break;
      const info = cmd.x.info;
      const text = getLineBytes(state);
      const nlIndex = text.indexOf(0x0a);
      const toWrite = nlIndex === -1 ? text : text.slice(0, nlIndex);
      writeToFile(state, info.name, toWrite);
      return 0;
    }

    // x (exchange) — swap pattern and hold.
    case "x":
      lineExchange(state.line, state.hold);
      return 0;

    // y (translate) — not implemented (T7).
    case "y": {
      if (cmd.x.kind !== "translate") break;
      runTranslate(cmd.x.table, state.line);
      return 0;
    }

    // z (zero) — clear pattern space.
    case "z":
      state.line.length = 0;
      return 0;

    // = (line number) — print line number.
    case "=": {
      const numStr = state.lineNumber.toString();
      outputLine(state, new TextEncoder().encode(numStr), true);
      return 0;
    }

    default:
      throw new PanicError(`unknown command: '${cmd.cmd}'`);
  }

  return 0;
}

// ---------------------------------------------------------------------------
// Helper functions
// ---------------------------------------------------------------------------

function doList(state: ExecState, lineLen: number): void {
  outputMissingNewline(state);
  const text = getLineBytes(state);
  const escaped: number[] = [];
  let width = 0;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    let escLen = 0;

    if (c >= 0x20 && c <= 0x7e) {
      // Printable.
      escaped.push(c);
      escLen = 1;
      if (c === 0x5c) {
        // Backslash: escape it.
        escaped.push(0x5c);
        escLen = 2;
      }
    } else {
      // Non-printable: escape.
      escaped.push(0x5c);
      escLen = 1;
      switch (c) {
        case 0x07: escaped.push(0x61); break; // \a
        case 0x08: escaped.push(0x62); break; // \b
        case 0x0c: escaped.push(0x66); break; // \f
        case 0x0a: escaped.push(0x6e); break; // \n
        case 0x0d: escaped.push(0x72); break; // \r
        case 0x09: escaped.push(0x74); break; // \t
        case 0x0b: escaped.push(0x76); break; // \v
        default:
          // Octal.
          escaped.push(0x30 + ((c & 0xc0) >> 6));
          escaped.push(0x30 + ((c & 0x38) >> 3));
          escaped.push(0x30 + ((c & 0x07) >> 0));
          escLen = 4;
          break;
      }
    }

    // Check if we need to wrap.
    if (0 < lineLen && lineLen - escaped.length <= width) {
      // Wrap: output \ and newline.
      for (let j = 0; j < width; j++) {
        state.output.push(escaped[j]);
      }
      state.output.push(0x5c); // \
      state.output.push(0x0a); // \n
      width = 0;
      // Reset escaped buffer.
      escaped.length = 0;
      escaped.push(...Array.from(text.slice(i, i + escLen)));
      escLen = 0; // Already added.
    } else {
      width += escLen;
    }
  }

  // Output remaining.
  for (let i = 0; i < escaped.length; i++) {
    state.output.push(escaped[i]);
  }

  // Output $ and newline.
  state.output.push(0x24); // $
  state.output.push(0x0a); // \n
}

function dumpAppendQueue(state: ExecState): void {
  // C: dump_append_queue calls output_missing_newline at start, then writes text as-is.
  outputMissingNewline(state);
  
  let node = state.appendQueue;
  while (node !== null) {
    if (node.text !== null) {
      // The text from a/i/c/r commands already includes a trailing newline.
      // Write it as-is without setting missingNewline (matches C: ck_fwrite).
      for (let i = 0; i < node.text.length; i++) {
        state.output.push(node.text[i]);
      }
    } else if (node.fname !== null) {
      // Print file name (for r command with filename).
      // This should add a newline and set missingNewline.
      outputLine(state, new TextEncoder().encode(node.fname), true);
    }
    node = node.next;
  }
  state.appendQueue = null;
}

function readNextLine(state: ExecState): Uint8Array | null {
  // Read the next line from the lines array.
  if (state.lineIndex >= state.lines.length) {
    return null;
  }
  const line = state.lines[state.lineIndex];
  state.lineIndex++;
  state.lineNumber++;
  state.atEof = state.lineIndex >= state.lines.length;
  return new TextEncoder().encode(line);
}

function readFileSync(fname: string): Uint8Array {
  // Placeholder — actual implementation will use Node fs.
  return new Uint8Array(0);
}

function writeToFile(state: ExecState, fname: string, data: Uint8Array): void {
  // Check sandbox restrictions.
  if (state.sandbox) {
    panic(state.programName, "e/r/w commands disabled in sandbox mode");
  }
  
  // Use Io interface if available, otherwise fall back to fs.
  if (state.io.appendFile) {
    state.io.appendFile(fname, data);
  } else {
    // Fall back to direct fs call (for backward compatibility).
    const { appendFileSync } = require("node:fs");
    appendFileSync(fname, data);
  }
}

// ---------------------------------------------------------------------------
// Main entry point
// ---------------------------------------------------------------------------

export function runProgram(
  program: SedProgram,
  input: Uint8Array,
  io: Io,
  opts: ExecOptions = {},
): ExecResult {
  // Initialize state.
  const debug = opts.debug ?? false;
  const state: ExecState = {
    line: createLine(),
    hold: createLine(),
    appendQueue: null,
    lineNumber: 0,
    replaced: false,
    outFiles: new Map(),
    inFiles: new Map(),
    atEof: false,
    curCmd: 0,
    rangeState: new Uint8Array(program.cmds.length),
    noDefaultOutput: opts.noDefaultOutput ?? false,
    programName: opts.programName ?? "sed",
    inputFileName: opts.inputFileName ?? "-",
    output: [],
    missingNewline: false,
    quitRequested: false,
    quitExitCode: 0,
    restartCycle: false,
    nExecuted: false,
    dExecuted: false,
    lines: [],
    lineIndex: 0,
    debug,
    sandbox: opts.sandbox ?? false,
    io,
    nulDelimiter: opts.nulDelimiter ?? false,
    blockAddrMatch: null,
  };

  // Print program structure if debug enabled.
  if (debug) {
    io.write(debugPrintProgram(program));
  }

  // Parse input into lines.
  // In sed, "hello\n" is one line "hello" (the trailing newline is just a terminator).
  // "hello" (no trailing newline) is also one line "hello".
  // "hello\nworld\n" is two lines: "hello" and "world".
  // "hello\nworld" (no trailing newline) is also two lines: "hello" and "world".
  // With -z, use NUL (\0) as delimiter instead of \n.
  const inputStr = new TextDecoder().decode(input);
  const delimiter = state.nulDelimiter ? "\0" : "\n";
  let lines: string[];
  if (inputStr.length === 0) {
    lines = [];
  } else if (inputStr.endsWith(delimiter)) {
    // Remove the trailing delimiter before splitting.
    lines = inputStr.slice(0, -1).split(delimiter);
  } else {
    lines = inputStr.split(delimiter);
  }

  // Initialize state with lines array.
  state.lines = lines;
  state.lineIndex = 0;

  // Main loop.
  while (state.lineIndex < lines.length) {
    // Dump append queue from previous cycle (C: dump_append_queue in read_pattern_space).
    dumpAppendQueue(state);

    const line = lines[state.lineIndex];
    state.lineIndex++;

    // Check if this is the last line (for $ address).
    state.atEof = state.lineIndex >= lines.length;

    // Set pattern space.
    const lineBytes = new TextEncoder().encode(line);
    resizeLine(state.line, lineBytes.length);
    state.line.active = 0;
    state.line.length = lineBytes.length;
    state.line.text.set(lineBytes, 0);
    state.line.chomped = true;

    // Increment line number.
    state.lineNumber++;

    // Reset N and D executed flags for new cycle.
    state.nExecuted = false;
    state.dExecuted = false;

    // Reset replaced flag.
    state.replaced = false;

    // Debug: print input and pattern.
    if (debug) {
      io.write(debugPrintInput(state.inputFileName, state.lineNumber));
      io.write(debugPrintPattern(state.line));
    }

    // Execute commands.
    const result = executeProgram(state, program, io);

    // Handle result.
    if (result >= 0) {
      // Exit code. Write output before returning.
      if (state.output.length > 0) {
        io.write(new TextDecoder().decode(new Uint8Array(state.output)));
      }
      return { exitCode: result };
    }

    // result === -1: end of cycle, continue to next line.
  }

  // Output any remaining append queue.
  dumpAppendQueue(state);

  // Write output.
  if (state.output.length > 0) {
    io.write(new TextDecoder().decode(new Uint8Array(state.output)));
  }

  return { exitCode: 0 };
}