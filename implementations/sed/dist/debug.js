/**
 * Debug trace printer for GNU sed TypeScript port.
 *
 * Mirrors sed/debug.c from GNU sed 4.10. Provides debug output for:
 * - Program structure (SED PROGRAM header)
 * - Command execution traces
 * - Pattern space and hold space contents
 * - Regex match registers
 * - Address matching
 */
/**
 * Block indentation level for program printing.
 */
let blockLevel = 0;
/**
 * Print a single character with proper escaping.
 * Mirrors debug_print_char from sed/debug.c:32-62.
 */
export function debugPrintChar(c) {
    // ISPRINT: 32-126 (printable ASCII), excluding backslash
    if (c >= 32 && c <= 126 && c !== 92) {
        return String.fromCharCode(c);
    }
    switch (c) {
        case 7: return "\\a"; // \a (alert)
        case 12: return "\\f"; // \f (form feed)
        case 13: return "\\r"; // \r (carriage return)
        case 9: return "\\t"; // \t (tab)
        case 11: return "\\v"; // \v (vertical tab)
        case 10: return "\\n"; // \n (newline)
        case 92: return "\\\\"; // \\ (backslash)
        default:
            // Octal escape: \NNN
            return "\\o" + c.toString(8).padStart(3, "0");
    }
}
/**
 * Print a regex pattern with escaped slashes.
 * Mirrors debug_print_regex_pattern from sed/debug.c:64-74.
 */
function debugPrintRegexPattern(pattern) {
    let result = "";
    for (let i = 0; i < pattern.length; i++) {
        const byte = pattern[i];
        if (byte === 47) { // '/'
            result += "\\/";
        }
        else {
            result += debugPrintChar(byte);
        }
    }
    return result;
}
/**
 * Print regex flags (i, m, I, M).
 * Mirrors debug_print_regex_flags from sed/debug.c:76-93.
 */
function debugPrintRegexFlags(regex, isAddr) {
    if (!regex)
        return "";
    let flags = "";
    // Note: REG_DOTALL and REG_EXTENDED are not implemented in our port
    if (regex.icase) {
        flags += isAddr ? "I" : "i";
    }
    if (regex.newline) {
        flags += isAddr ? "M" : "m";
    }
    return flags;
}
/**
 * Print a regex (pattern only, no flags).
 * Mirrors debug_print_regex from sed/debug.c:95-106.
 */
function debugPrintRegex(regex) {
    if (!regex) {
        return "//"; // Previous Regex
    }
    return "/" + debugPrintRegexPattern(regex.pattern) + "/";
}
/**
 * Print an address.
 * Mirrors debug_print_addr from sed/debug.c:108-134.
 */
function debugPrintAddr(addr) {
    if (!addr)
        return "";
    switch (addr.kind) {
        case "null":
            return "[ADDR-NULL]";
        case "regex":
            return debugPrintRegex(addr.regex) + debugPrintRegexFlags(addr.regex, true);
        case "num":
            return addr.number.toString();
        case "numMod":
            return `${addr.number}~${addr.step}`;
        case "step":
            return `+${addr.step}`;
        case "stepMod":
            return `~${addr.step}`;
        case "last":
            return "$";
        default:
            return "";
    }
}
/**
 * Print a substitution replacement string.
 * Mirrors debug_print_subst_replacement from sed/debug.c:136-177.
 */
function debugPrintSubstReplacement(replacement) {
    if (!replacement)
        return "";
    let result = "";
    let lastType = 0; // REPL_ASIS
    let p = replacement;
    while (p !== null) {
        // Print type modifier if it changed
        if (p.type !== lastType) {
            result += "\\";
            if (p.type === 0) {
                result += "E";
            }
            else if (p.type === 2) { // REPL_UPPERCASE
                result += "U";
            }
            else if (p.type === 4) { // REPL_LOWERCASE
                result += "L";
            }
            else if ((p.type & 12) === 8) { // REPL_UPPERCASE_FIRST
                result += "u";
            }
            else if ((p.type & 12) === 4) { // REPL_LOWERCASE_FIRST
                result += "l";
            }
            lastType = p.type;
        }
        // Print prefix (literal text)
        if (p.prefix.length > 0) {
            result += new TextDecoder().decode(p.prefix);
        }
        // Print backreference
        if (p.substId !== -1) {
            if (p.substId === 0) {
                result += "&";
            }
            else {
                result += "\\" + p.substId.toString();
            }
        }
        p = p.next;
    }
    return result;
}
/**
 * Print an output file name.
 * Mirrors debug_print_output_file from sed/debug.c:179-186.
 */
function debugPrintOutputFile(info) {
    if (!info)
        return "";
    return info.name;
}
/**
 * Print a substitution command.
 * Mirrors debug_print_subst from sed/debug.c:188-213.
 */
function debugPrintSubst(subst) {
    if (!subst)
        return "";
    let result = "";
    result += debugPrintRegex(subst.regx);
    result += debugPrintSubstReplacement(subst.replacement);
    result += "/";
    result += debugPrintRegexFlags(subst.regx, false);
    if (subst.global) {
        result += "g";
    }
    if (subst.eval) {
        result += "e";
    }
    if (subst.print) {
        result += "p";
    }
    if (subst.numb) {
        result += subst.numb.toString();
    }
    if (subst.outf) {
        result += "w";
        result += debugPrintOutputFile(subst.outf);
    }
    return result;
}
/**
 * Print a translation (y///) command.
 * Mirrors debug_print_translation from sed/debug.c:215-242.
 */
function debugPrintTranslation(cmd) {
    // Unibyte translation: print source and destination bytes
    const table = cmd.x.kind === "translate" ? cmd.x.table : null;
    if (!table)
        return "//";
    let result = "/";
    for (let i = 0; i < 256; i++) {
        if (table[i] !== i) {
            result += debugPrintChar(i);
        }
    }
    result += "/";
    result += "/";
    for (let i = 0; i < 256; i++) {
        if (table[i] !== i) {
            result += debugPrintChar(table[i]);
        }
    }
    result += "/";
    return result;
}
/**
 * Print a function (command body).
 * Mirrors debug_print_function from sed/debug.c:244-336.
 */
function debugPrintFunction(program, cmd) {
    if (!cmd)
        return "";
    let result = cmd.cmd;
    switch (cmd.cmd) {
        case "=":
            break;
        case ":":
            if (cmd.x.kind === "label") {
                // Label name is not stored in our AST, skip
            }
            break;
        case "{":
        case "}":
            break;
        case "#":
            // Should not happen - discarded during compilation
            break;
        case "a":
        case "c":
        case "i":
            result += "\\";
            if (cmd.x.kind === "text" && cmd.x.text) {
                result += new TextDecoder().decode(cmd.x.text);
            }
            break;
        case "b":
        case "t":
        case "T":
            if (cmd.x.kind === "jumpIndex") {
                const jumpIndex = cmd.x.value;
                if (jumpIndex < program.cmds.length) {
                    const target = program.cmds[jumpIndex];
                    if (target && target.x.kind === "label") {
                        // Label name not stored, skip
                    }
                }
            }
            break;
        case "D":
        case "d":
            break;
        case "e":
            result += " ";
            if (cmd.x.kind === "text" && cmd.x.text) {
                result += new TextDecoder().decode(cmd.x.text);
            }
            break;
        case "F":
        case "g":
        case "G":
        case "h":
        case "H":
            break;
        case "l":
        case "q":
        case "Q":
            if (cmd.x.kind === "intArg" && cmd.x.value !== -1) {
                result += " " + cmd.x.value.toString();
            }
            break;
        case "n":
        case "N":
        case "P":
        case "p":
            break;
        case "r":
            result += " ";
            if (cmd.x.kind === "readcmd") {
                result += cmd.x.fname;
            }
            break;
        case "R":
            result += " ";
            if (cmd.x.kind === "inf") {
                result += cmd.x.info.name;
            }
            break;
        case "s":
            if (cmd.x.kind === "subst") {
                result += debugPrintSubst(cmd.x.data);
            }
            break;
        case "v":
            // Should not happen - handled during compilation then discarded
            break;
        case "W":
        case "w":
            if (cmd.x.kind === "outf") {
                result += debugPrintOutputFile(cmd.x.info);
            }
            break;
        case "x":
            break;
        case "y":
            result += debugPrintTranslation(cmd);
            break;
        case "z":
            break;
        default:
            // Should not happen
            break;
    }
    return result;
}
/**
 * Print a command with address and indentation.
 * Mirrors debug_print_command from sed/debug.c:338-368.
 */
export function debugPrintCommand(program, cmd) {
    if (!program || !cmd)
        return "";
    if (cmd.cmd === "}") {
        --blockLevel;
    }
    let result = "";
    for (let i = 0; i < blockLevel; i++) {
        result += "  ";
    }
    result += debugPrintAddr(cmd.a1);
    if (cmd.a2) {
        result += ",";
    }
    result += debugPrintAddr(cmd.a2);
    let addrBang = cmd.bang;
    // Implementation detail: GNU sed implements beginning of block
    // by negating the matched address and jumping if there's no match.
    if (cmd.cmd === "{") {
        addrBang = !addrBang;
    }
    if (addrBang) {
        result += "!";
    }
    if (cmd.a1 || cmd.a2) {
        result += " ";
    }
    result += debugPrintFunction(program, cmd);
    result += "\n";
    if (cmd.cmd === "{") {
        ++blockLevel;
    }
    return result;
}
/**
 * Print the entire program.
 * Mirrors debug_print_program from sed/debug.c:370-380.
 */
export function debugPrintProgram(program) {
    if (!program)
        return "";
    blockLevel = 1;
    let result = "SED PROGRAM:\n";
    for (let i = 0; i < program.cmds.length; i++) {
        result += debugPrintCommand(program, program.cmds[i]);
    }
    blockLevel = 0;
    return result;
}
/**
 * Print a line (pattern space or hold space).
 * Mirrors debug_print_line from sed/execute.c:1265-1275.
 */
export function debugPrintLine(line) {
    let result = "";
    for (let i = 0; i < line.length; i++) {
        result += debugPrintChar(line.text[line.active + i]);
    }
    return result;
}
/**
 * Print the INPUT trace line.
 * Format: "INPUT:   '<file>' line <N>\n"
 */
export function debugPrintInput(fileName, lineNumber) {
    return `INPUT:   '${fileName}' line ${lineNumber}\n`;
}
/**
 * Print the PATTERN trace line.
 * Format: "PATTERN: <content>\n"
 */
export function debugPrintPattern(line) {
    return `PATTERN: ${debugPrintLine(line)}\n`;
}
/**
 * Print the HOLD trace line.
 * Format: "HOLD: <content>\n"
 */
export function debugPrintHold(line) {
    return `HOLD: ${debugPrintLine(line)}\n`;
}
/**
 * Print the COMMAND trace line.
 * Format: "COMMAND: <command>\n"
 */
export function debugPrintCommandTrace(program, cmd) {
    return "COMMAND: " + debugPrintFunction(program, cmd) + "\n";
}
/**
 * Print the END-OF-CYCLE trace line.
 * Format: "END-OF-CYCLE:\n"
 */
export function debugPrintEndOfCycle() {
    return "END-OF-CYCLE:\n";
}
/**
 * Print matched regex registers.
 * Format: "MATCHED REGEX REGISTERS\n  regex[0] = <start>-<end> '<matched>'\n"
 */
export function debugPrintRegexRegisters(match, line) {
    let result = "MATCHED REGEX REGISTERS\n";
    const decoder = new TextDecoder();
    // Print match 0 (whole match)
    const matchText = decoder.decode(line.text.subarray(line.active + match.start, line.active + match.end));
    result += `  regex[0] = ${match.start}-${match.end} '${matchText}'\n`;
    // Print captures
    for (let i = 0; i < match.captures.length; i++) {
        const capture = match.captures[i];
        if (capture) {
            const capText = decoder.decode(line.text.subarray(line.active + capture.start, line.active + capture.end));
            result += `  regex[${i + 1}] = ${capture.start}-${capture.end} '${capText}'\n`;
        }
    }
    return result;
}
