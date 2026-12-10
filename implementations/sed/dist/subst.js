/**
 * subst.ts — Substitution engine for sed: s/// and y/// commands.
 *
 * Implements do_subst and append_replacement from sed/execute.c.
 */
// Substitution flags (bit positions per compile.mark-subst-opts spec).
export const SUBST_G = 1; // global
export const SUBST_P = 2; // print
export const SUBST_N = 4; // count limit
export const SUBST_E = 8; // eval
export const SUBST_W = 16; // write to file
// REPL_* bitmask flags (from compile.ts, not exported — redefine here).
const REPL_ASIAS = 0;
const REPL_LOWERCASE = 1 << 0;
const REPL_UPPERCASE = 1 << 1;
const REPL_LOWERCASEFIRST = 1 << 2;
const REPL_UPPERCASEFIRST = 1 << 3;
/**
 * Run the s/// substitution command.
 *
 * @param sub - The substitution data (regex, replacement, flags).
 * @param line - The pattern space buffer to modify in-place.
 * @param matchFn - Function to match the regex against the pattern space.
 * @returns true if a substitution was made, false otherwise.
 */
export function runSubst(sub, line, matchFn) {
    if (!sub.regx) {
        // No regex compiled — should not happen in practice.
        return false;
    }
    const text = line.text.subarray(line.active, line.active + line.length);
    let start = 0;
    let lastEnd = 0;
    let count = 0;
    let replaced = false;
    // Optimization: s/xxx// when xxx is at start or end.
    if (sub.replacement === null && sub.numb <= 1) {
        const match = matchFn(text, start);
        if (match === null) {
            return false;
        }
        if (match.start === 0 && !sub.global) {
            // Match at start, not global: truncate from end of match.
            replaced = true;
            line.length -= match.end;
            line.text.copyWithin(0, match.end, line.length + match.end);
            return true;
        }
        else if (match.end === line.length) {
            // Match at end: truncate to start of match.
            replaced = true;
            line.length = match.start;
            return true;
        }
    }
    // General case: build output buffer.
    const output = new Uint8Array(line.length * 2 + 100);
    let outPos = 0;
    let again = true;
    do {
        const match = matchFn(text, start);
        if (match === null) {
            break;
        }
        const offset = match.start;
        const matched = match.end - match.start;
        // Copy stuff to the left of this match.
        if (start < offset) {
            output.set(text.subarray(start, offset), outPos);
            outPos += offset - start;
            start = offset;
        }
        // Check if we've reached the count limit.
        // Empty match skip rule: skip empty matches immediately following another match.
        if ((matched > 0 || count === 0 || offset > lastEnd) && ++count >= sub.numb) {
            // Found a match, expand replacement.
            replaced = true;
            outPos = appendReplacement(output, outPos, sub.replacement, line, match);
            again = sub.global;
        }
        else {
            // Match not replaced: copy the text until its end.
            if (matched === 0) {
                if (start < line.length) {
                    output.set(text.subarray(start, start + 1), outPos);
                    outPos += 1;
                    start += 1;
                }
                else {
                    break;
                }
            }
            else {
                output.set(text.subarray(start, start + matched), outPos);
                outPos += matched;
                start += matched;
            }
        }
        // Start after the match.
        start = offset + matched;
        lastEnd = match.end;
    } while (again && start <= line.length);
    // Copy stuff to the right of the last match.
    if (start < line.length) {
        output.set(text.subarray(start), outPos);
        outPos += line.length - start;
    }
    // Exchange line and output.
    if (replaced) {
        line.text.set(output.subarray(0, outPos), 0);
        line.length = outPos;
    }
    return replaced;
}
/**
 * Expand the replacement string into the output buffer.
 *
 * @param output - The output buffer.
 * @param outPos - Current position in the output buffer.
 * @param repl - The replacement linked list.
 * @param line - The pattern space (for backreference access).
 * @param match - The current match.
 * @returns New position in the output buffer.
 */
function appendReplacement(output, outPos, repl, line, match) {
    let pos = outPos;
    let replMod = REPL_ASIAS;
    const text = line.text.subarray(line.active, line.active + line.length);
    for (let p = repl; p !== null; p = p.next) {
        const i = p.substId;
        // Apply a \[lu] modifier that was given earlier, but which we have not
        // had yet the occasion to apply. But don't do it if this replacement has
        // a modifier of its own.
        let currType = p.type & (REPL_LOWERCASE | REPL_UPPERCASE | REPL_LOWERCASEFIRST | REPL_UPPERCASEFIRST)
            ? p.type
            : p.type | replMod;
        replMod = REPL_ASIAS;
        // Append prefix (literal text).
        if (p.prefix.length > 0) {
            pos = appendModified(output, pos, p.prefix, currType);
            currType &= ~(REPL_LOWERCASE | REPL_UPPERCASE | REPL_LOWERCASEFIRST | REPL_UPPERCASEFIRST);
        }
        // Append backreference or matched text.
        if (i === 0) {
            // Backreference to whole match (&).
            const capStart = match.start;
            const capEnd = match.end;
            const capLen = capEnd - capStart;
            if (capLen === 0 && currType !== REPL_ASIAS) {
                // Empty match with a modifier: save the modifier for later.
                replMod = currType & (REPL_LOWERCASE | REPL_UPPERCASE | REPL_LOWERCASEFIRST | REPL_UPPERCASEFIRST);
            }
            else if (capLen > 0) {
                const capBytes = text.subarray(capStart, capEnd);
                pos = appendModified(output, pos, capBytes, currType);
            }
        }
        else if (i > 0 && i < match.captures.length) {
            // Backreference to capture group (\1, \2, etc.).
            const capture = match.captures[i - 1]; // captures array is 0-indexed for \1, \2, etc.
            if (capture === null) {
                // Capture didn't participate in the match: skip.
                continue;
            }
            const capStart = capture.start;
            const capEnd = capture.end;
            const capLen = capEnd - capStart;
            if (capLen === 0 && currType !== REPL_ASIAS) {
                // Empty capture with a modifier: save the modifier for later.
                replMod = currType & (REPL_LOWERCASE | REPL_UPPERCASE | REPL_LOWERCASEFIRST | REPL_UPPERCASEFIRST);
            }
            else if (capLen > 0) {
                const capBytes = text.subarray(capStart, capEnd);
                pos = appendModified(output, pos, capBytes, currType);
            }
        }
    }
    return pos;
}
/**
 * Append bytes to the output buffer, applying case transformations.
 *
 * @param output - The output buffer.
 * @param pos - Current position in the output buffer.
 * @param bytes - The bytes to append.
 * @param type - The REPL_* modifiers to apply.
 * @returns New position in the output buffer.
 */
function appendModified(output, pos, bytes, type) {
    if (type === REPL_ASIAS) {
        // No transformation: copy bytes directly.
        output.set(bytes, pos);
        return pos + bytes.length;
    }
    let i = 0;
    let outPos = pos;
    if (type & REPL_LOWERCASE) {
        // Lowercase everything until \E or \e.
        for (; i < bytes.length; i++) {
            const b = bytes[i];
            if (b === 0x01) {
                // \E or \e: stop lowercasing.
                i++;
                break;
            }
            output[outPos++] = toLower(b);
        }
    }
    else if (type & REPL_UPPERCASE) {
        // Uppercase everything until \E or \e.
        for (; i < bytes.length; i++) {
            const b = bytes[i];
            if (b === 0x01) {
                // \E or \e: stop uppercasing.
                i++;
                break;
            }
            output[outPos++] = toUpper(b);
        }
    }
    else if (type & REPL_LOWERCASEFIRST) {
        // Lowercase the first character only.
        if (i < bytes.length) {
            output[outPos++] = toLower(bytes[i++]);
        }
    }
    else if (type & REPL_UPPERCASEFIRST) {
        // Uppercase the first character only.
        if (i < bytes.length) {
            output[outPos++] = toUpper(bytes[i++]);
        }
    }
    // Copy the rest without transformation.
    output.set(bytes.subarray(i), outPos);
    return outPos + (bytes.length - i);
}
/** Convert a byte to lowercase (ASCII only). */
function toLower(b) {
    return b >= 0x41 && b <= 0x5a ? b + 0x20 : b;
}
/** Convert a byte to uppercase (ASCII only). */
function toUpper(b) {
    return b >= 0x61 && b <= 0x7a ? b - 0x20 : b;
}
/**
 * Run the y/// translation command.
 *
 * @param table - The translation table (256 bytes).
 * @param line - The pattern space buffer to modify in-place.
 */
export function runTranslate(table, line) {
    const start = line.active;
    for (let i = 0; i < line.length; i++) {
        line.text[start + i] = table[line.text[start + i]];
    }
}
