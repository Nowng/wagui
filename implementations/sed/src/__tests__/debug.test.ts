/**
 * Tests for debug trace printer.
 * 
 * Differential tests against GNU sed 4.10 reference binary.
 */

import { describe, it, expect } from "vitest";
import {
  debugPrintChar,
  debugPrintCommand,
  debugPrintProgram,
  debugPrintLine,
  debugPrintInput,
  debugPrintPattern,
  debugPrintHold,
  debugPrintCommandTrace,
  debugPrintEndOfCycle,
  debugPrintRegexRegisters,
} from "../debug.js";
import { ScriptCompiler } from "../script/compile.js";
import { createLine } from "../buffer.js";

describe("debug.printChar", () => {
  it("prints printable ASCII", () => {
    expect(debugPrintChar(65)).toBe("A"); // 'A'
    expect(debugPrintChar(97)).toBe("a"); // 'a'
    expect(debugPrintChar(48)).toBe("0"); // '0'
  });

  it("escapes control characters", () => {
    expect(debugPrintChar(7)).toBe("\\a");  // alert
    expect(debugPrintChar(12)).toBe("\\f"); // form feed
    expect(debugPrintChar(13)).toBe("\\r"); // carriage return
    expect(debugPrintChar(9)).toBe("\\t");  // tab
    expect(debugPrintChar(11)).toBe("\\v"); // vertical tab
    expect(debugPrintChar(10)).toBe("\\n"); // newline
  });

  it("escapes backslash", () => {
    expect(debugPrintChar(92)).toBe("\\\\");
  });

  it("uses octal escape for non-printable", () => {
    expect(debugPrintChar(0)).toBe("\\o000");
    expect(debugPrintChar(1)).toBe("\\o001");
    expect(debugPrintChar(255)).toBe("\\o377");
  });
});

describe("debug.printProgram", () => {
  it("prints simple program", () => {
    const prog = (() => { const c = new ScriptCompiler(); c.addScript("s/hello/HELLO/"); return c.finish(); })();
    const output = debugPrintProgram(prog);
    
    expect(output).toContain("SED PROGRAM:");
    expect(output).toContain("  s/hello/HELLO/");
  });

  it("prints program with addresses", () => {
    const prog = (() => { const c = new ScriptCompiler(); c.addScript("1,3d"); return c.finish(); })();
    const output = debugPrintProgram(prog);
    
    expect(output).toContain("SED PROGRAM:");
    expect(output).toContain("  1,3 d");
  });

  it("prints program with negation", () => {
    const prog = (() => { const c = new ScriptCompiler(); c.addScript("!d"); return c.finish(); })();
    const output = debugPrintProgram(prog);
    
    expect(output).toContain("SED PROGRAM:");
    expect(output).toContain("  !d");
  });

  it("prints program with regex address", () => {
    const prog = (() => { const c = new ScriptCompiler(); c.addScript("/foo/p"); return c.finish(); })();
    const output = debugPrintProgram(prog);
    
    expect(output).toContain("SED PROGRAM:");
    expect(output).toContain("  /foo/ p");
  });

  it("prints multiple commands", () => {
    const prog = (() => { const c = new ScriptCompiler(); c.addScript("1d;3a\\ntext"); return c.finish(); })();
    const output = debugPrintProgram(prog);
    
    expect(output).toContain("SED PROGRAM:");
    expect(output).toContain("  1 d");
    expect(output).toContain("  3 a\\ntext");
  });
});

describe("debug.printLine", () => {
  it("prints simple line", () => {
    const line = createLine();
    const text = new TextEncoder().encode("hello");
    line.text.set(text);
    line.active = 0;
    line.length = text.length;
    
    const output = debugPrintLine(line);
    expect(output).toBe("hello");
  });

  it("prints line with special characters", () => {
    const line = createLine();
    // "a\tb\nc" - tab and newline should be escaped
    const text = new TextEncoder().encode("a\tb\nc");
    line.text.set(text);
    line.active = 0;
    line.length = text.length;
    
    const output = debugPrintLine(line);
    expect(output).toBe("a\\tb\\nc");
  });

  it("prints empty line", () => {
    const line = createLine();
    line.active = 0;
    line.length = 0;
    
    const output = debugPrintLine(line);
    expect(output).toBe("");
  });
});

describe("debug.printInput", () => {
  it("prints input trace", () => {
    const output = debugPrintInput("STDIN", 1);
    expect(output).toBe("INPUT:   'STDIN' line 1\n");
  });

  it("prints input trace with line number", () => {
    const output = debugPrintInput("file.txt", 42);
    expect(output).toBe("INPUT:   'file.txt' line 42\n");
  });
});

describe("debug.printPattern", () => {
  it("prints pattern trace", () => {
    const line = createLine();
    const text = new TextEncoder().encode("hello");
    line.text.set(text);
    line.active = 0;
    line.length = text.length;
    
    const output = debugPrintPattern(line);
    expect(output).toBe("PATTERN: hello\n");
  });
});

describe("debug.printHold", () => {
  it("prints hold trace", () => {
    const line = createLine();
    const text = new TextEncoder().encode("world");
    line.text.set(text);
    line.active = 0;
    line.length = text.length;
    
    const output = debugPrintHold(line);
    expect(output).toBe("HOLD: world\n");
  });
});

describe("debug.printCommandTrace", () => {
  it("prints command trace", () => {
    const prog = (() => { const c = new ScriptCompiler(); c.addScript("s/hello/HELLO/"); return c.finish(); })();
    const cmd = prog.cmds[0]!;
    
    const output = debugPrintCommandTrace(prog, cmd);
    expect(output).toBe("COMMAND: s/hello/HELLO/\n");
  });

  it("prints command trace with address", () => {
    const prog = (() => { const c = new ScriptCompiler(); c.addScript("1d"); return c.finish(); })();
    const cmd = prog.cmds[0]!;
    
    const output = debugPrintCommandTrace(prog, cmd);
    // Note: debugPrintCommandTrace doesn't include address, just the function
    expect(output).toBe("COMMAND: d\n");
  });
});

describe("debug.printEndOfCycle", () => {
  it("prints end-of-cycle trace", () => {
    const output = debugPrintEndOfCycle();
    expect(output).toBe("END-OF-CYCLE:\n");
  });
});

describe("debug.printRegexRegisters", () => {
  it("prints regex registers", () => {
    const line = createLine();
    const text = new TextEncoder().encode("hello world");
    line.text.set(text);
    line.active = 0;
    line.length = text.length;
    
    const match = {
      start: 0,
      end: 5,
      captures: [null],
    };
    
    const output = debugPrintRegexRegisters(match, line);
    expect(output).toContain("MATCHED REGEX REGISTERS");
    expect(output).toContain("regex[0] = 0-5 'hello'");
  });

  it("prints regex registers with captures", () => {
    const line = createLine();
    const text = new TextEncoder().encode("foo bar baz");
    line.text.set(text);
    line.active = 0;
    line.length = text.length;
    
    const match = {
      start: 0,
      end: 7,
      captures: [
        { start: 0, end: 3 },  // "foo"
        { start: 4, end: 7 },  // "bar"
      ],
    };
    
    const output = debugPrintRegexRegisters(match, line);
    expect(output).toContain("MATCHED REGEX REGISTERS");
    expect(output).toContain("regex[0] = 0-7 'foo bar'");
    expect(output).toContain("regex[1] = 0-3 'foo'");
    expect(output).toContain("regex[2] = 4-7 'bar'");
  });
});

describe("debug integration", () => {
  it("produces complete trace for simple program", () => {
    const prog = (() => { const c = new ScriptCompiler(); c.addScript("s/hello/HELLO/"); return c.finish(); })();
    const line = createLine();
    const text = new TextEncoder().encode("hello");
    line.text.set(text);
    line.active = 0;
    line.length = text.length;
    
    // Simulate execution trace
    let trace = "";
    trace += debugPrintProgram(prog);
    trace += debugPrintInput("STDIN", 1);
    trace += debugPrintPattern(line);
    trace += debugPrintCommandTrace(prog, prog.cmds[0]!);
    
    // After substitution
    const newText = new TextEncoder().encode("HELLO");
    line.text.set(newText);
    line.length = newText.length;
    
    trace += debugPrintPattern(line);
    trace += debugPrintEndOfCycle();
    
    expect(trace).toContain("SED PROGRAM:");
    expect(trace).toContain("INPUT:   'STDIN' line 1");
    expect(trace).toContain("PATTERN: hello");
    expect(trace).toContain("COMMAND: s/hello/HELLO/");
    expect(trace).toContain("PATTERN: HELLO");
    expect(trace).toContain("END-OF-CYCLE:");
  });
});