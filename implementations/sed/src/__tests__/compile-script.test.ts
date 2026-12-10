import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

import {
  ScriptCompiler,
  type Addr,
  type SedCmd,
  type SedProgram,
  type CompiledRegex,
  type Subst,
  type CmdData,
} from "../script/compile.js";
import { CompileError } from "../script/ast.js";

/**
 * Task 5 — Script compiler.
 *
 * Ground truth: the REAL GNU sed 4.10 binary (implementations/sed/.reference).
 * The compiler error messages + `char N` offsets are pinned against it via a
 * differential probe (mirrors match.test.ts's differential style). Structural
 * assertions (AST shape, address kinds, substitution split) come from the
 * C-faithful design in compile.ts.
 *
 * Error-format note: the real binary prints `<binary-path>: -e expression #1,
 * char N: <msg>`. Our ScriptCompiler exposes the message + charPos as SEPARATE
 * fields on CompileError (the CLI layer assembles the final surface), so the
 * unit test compares `message` and `charPos` directly — the binary's path
 * prefix is irrelevant here.
 */

// Real GNU sed 4.10 reference binary — T5 ground-truth oracle.
// Regenerable: `cd implementations/sed && make reference-sed`.
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "..", "..", "..", "..");
const SED = resolve(
  REPO_ROOT,
  "implementations/sed/.reference/build/sed/sed",
);

/** Run the real sed with `-e SCRIPT`; return {rc, stderr, stdout}. Never throws
 *  on nonzero exit (that's the signal we're pinning). Feeds one blank line of
 *  stdin so `p`/`q`-style scripts don't block. */
function runRef(script: string): { rc: number; stderr: string; stdout: string } {
  try {
    const stdout = execFileSync(SED, ["-e", script, "/dev/null"], {
      input: "\n",
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
    });
    return { rc: 0, stderr: "", stdout };
  } catch (e) {
    const err = e as { status?: number; stderr?: string; stdout?: string };
    return {
      rc: err.status ?? -1,
      stderr: err.stderr ?? "",
      stdout: err.stdout ?? "",
    };
  }
}

/** Extract `<char N>` and the trailing message from a reference stderr line.
 *  Input shape: `<path>: -e expression #1, char N: <msg>`. */
function parseRefErr(stderr: string): { charPos: number; message: string } | null {
  const m = stderr.match(/char (\d+): (.+?)\s*$/);
  if (!m) return null;
  return { charPos: Number(m[1]), message: m[2] };
}

/** Compile `script` with programName "sed"; return the CompileError or null. */
function compileErr(
  script: string,
): { charPos: number; message: string } | null {
  const c = new ScriptCompiler({ programName: "sed" });
  try {
    c.addScript(script);
    c.finish();
    return null;
  } catch (e) {
    if (e instanceof CompileError) {
      return { charPos: e.charPos, message: e.message };
    }
    throw e;
  }
}

// ── Differential pins: rc + message against real sed ───────────────────────
describe("compile script — differential pins vs real GNU sed 4.10", () => {
  const pins: Array<[string, number, string]> = [
    // [script, expected rc, expected message ("-" = rc 0, no error pinned)]
    ["1px", 1, "extra characters after command"],
    ["1p x", 1, "extra characters after command"],
    ["1,2p x", 1, "extra characters after command"],
    ["a\\", 0, "-"], // trailing-backslash a: rc 0
    ["a", 1, "expected \\ after 'a', 'c' or 'i'"],
    ["b", 0, "-"], // bare b: valid (jump to end)
    [":a", 0, "-"],
    ["t", 0, "-"], // bare t: valid (jump to end)
    ["0~2p", 0, "-"],
    ["1,0p", 0, "-"], // range with 0 second addr is valid (not line-addr-0)
    ["0p", 1, "invalid usage of line address 0"],
    ["0,1p", 1, "invalid usage of line address 0"],
    ["+2p", 1, "invalid usage of +N or ~N as first address"],
    ["~2p", 1, "invalid usage of +N or ~N as first address"],
    ["s/a", 1, "unterminated 's' command"],
    ["s/a/b", 1, "unterminated 's' command"],
    ["s/a/b/", 0, "-"], // trailing / = empty flags section (valid)
    ["s/\\(a\\)/\\2/", 1, "invalid reference \\2 on 's' command's RHS"],
    ["{", 1, "unmatched '{'"],
    ["}", 1, "unexpected '}'"],
    ["z", 0, "-"], // z is a valid command in GNU sed (suppresses output)
    ["q", 0, "-"],
    ["Q", 0, "-"],
    ["1!q", 0, "-"],
    ["1~", 1, "missing command"],
    ["/x", 1, "unterminated address regex"],
    ["1,2!p", 0, "-"],
    ["s/x/y/gp", 0, "-"],
    ["s/x/y/g", 0, "-"],
    ["s/x/y/", 0, "-"],
    ["s/x/y/i", 0, "-"],
    ["s/x/y/m", 0, "-"],
    ["s/x/y/w", 1, "missing filename in r/R/w/W commands"],
    ["1p;2p", 0, "-"],
    ["1p # comment", 0, "-"],
  ];

  it("matches real sed rc + message for each pin", () => {
    const mismatches: string[] = [];
    for (const [script, expRc, expMsg] of pins) {
      const ref = runRef(script);
      const ours = compileErr(script);
      const refErr = ref.rc === 0 ? null : parseRefErr(ref.stderr);

      if (ref.rc !== expRc) {
        mismatches.push(
          `${JSON.stringify(script)}: reference rc=${ref.rc} expected ${expRc}`,
        );
        continue;
      }
      if (expMsg !== "-") {
        const refMsg = refErr?.message ?? null;
        const ourMsg = ours?.message ?? null;
        if (refMsg !== expMsg) {
          mismatches.push(
            `${JSON.stringify(script)}: reference msg=${JSON.stringify(refMsg)} expected ${JSON.stringify(expMsg)}`,
          );
        }
        if (ourMsg !== refMsg) {
          mismatches.push(
            `${JSON.stringify(script)}: our msg=${JSON.stringify(ourMsg)} ref msg=${JSON.stringify(refMsg)}`,
          );
        }
        if (refErr && ours && refErr.charPos !== ours.charPos) {
          mismatches.push(
            `${JSON.stringify(script)}: our charPos=${ours.charPos} ref charPos=${refErr.charPos}`,
          );
        }
      } else {
        if (ours !== null) {
          mismatches.push(
            `${JSON.stringify(script)}: our compile errored (${JSON.stringify(ours.message)}) but reference rc=0`,
          );
        }
      }
    }
    expect(mismatches, mismatches.join("\n")).toEqual([]);
  });
});

// ── Structural assertions ───────────────────────────────────────────────────
describe("compile script — structural", () => {
  it("compiles `1,2p` into one command with num addr1 + num addr2", () => {
    const c = new ScriptCompiler({ programName: "sed" });
    c.addScript("1,2p");
    const prog = c.finish();
    expect(prog.cmds.length).toBe(1);
    const cmd = prog.cmds[0];
    expect(cmd.cmd).toBe("p");
    expect(cmd.a1!.kind).toBe("num");
    expect((cmd.a1 as { number: number }).number).toBe(1);
    expect(cmd.a2).not.toBeNull();
    expect(cmd.a2!.kind).toBe("num");
    expect(cmd.bang).toBe(false);
  });

  it("addr bang `1!p` sets bang", () => {
    const c = new ScriptCompiler({ programName: "sed" });
    c.addScript("1!p");
    const prog = c.finish();
    expect(prog.cmds[0].bang).toBe(true);
    expect(prog.cmds[0].cmd).toBe("p");
  });

  it("regex address `/x/p` produces a regex addr", () => {
    const c = new ScriptCompiler({ programName: "sed" });
    c.addScript("/x/p");
    const prog = c.finish();
    expect(prog.cmds[0].a1!.kind).toBe("regex");
  });

  it("splits `s/x/y/g` into regex + replacement linked list with g flag", () => {
    const c = new ScriptCompiler({ programName: "sed" });
    c.addScript("s/x/y/g");
    const prog = c.finish();
    const cmd = prog.cmds[0];
    expect(cmd.cmd).toBe("s");
    if (cmd.x.kind !== "subst") throw new Error("expected subst");
    const sub = cmd.x.data;
    expect(sub.regx).not.toBeNull();
    expect(sub.global).toBe(true);
    expect(sub.replacement).not.toBeNull();
    // literal 'y' → one node with subst_id -1
    expect(sub.replacement!.substId).toBe(-1);
  });

  it("`s/\\(a\\)/\\1/` in BRE has one capturing group (re_nsub=1)", () => {
    const c = new ScriptCompiler({ programName: "sed" });
    c.addScript("s/\\(a\\)/\\1/");
    const prog = c.finish();
    const cmd = prog.cmds[0];
    if (cmd.x.kind !== "subst") throw new Error("expected subst");
    expect(cmd.x.data.regx).not.toBeNull();
    // replacement backref \1 → subst_id 1
    expect(cmd.x.data.replacement!.substId).toBe(1);
    expect(cmd.x.data.maxId).toBe(1);
  });

  it("bare `b` and `t` jump to end (jumpIndex = command count)", () => {
    const c = new ScriptCompiler({ programName: "sed" });
    c.addScript("b");
    const prog = c.finish();
    const cmd = prog.cmds[0];
    if (cmd.x.kind !== "jumpIndex") throw new Error("expected jumpIndex");
    expect(cmd.x.value).toBe(prog.cmds.length);
  });

  it("label `:a` + `ta` resolves t's jump to the label", () => {
    const c = new ScriptCompiler({ programName: "sed" });
    c.addScript(":a\nta");
    const prog = c.finish();
    // :a is command 0, ta is command 1
    const t = prog.cmds[1];
    if (t.x.kind !== "jumpIndex") throw new Error("expected jumpIndex");
    expect(t.x.value).toBe(0); // points at the :a command
  });

  it("`{ }` block: basic structure", () => {
    const c = new ScriptCompiler({ programName: "sed" });
    c.addScript("{p\n}");
    const prog = c.finish();
    expect(prog.cmds.length).toBe(3); // '{', 'p', '}' = 3 commands
    expect(prog.cmds[0].cmd).toBe("{");
    expect(prog.cmds[0].bang).toBe(false); // no bang by default
    expect(prog.cmds[2].cmd).toBe("}");
  });

  it("multiple -e scripts accumulate into one program", () => {
    const c = new ScriptCompiler({ programName: "sed" });
    c.addScript("1p");
    c.addScript("2p");
    const prog = c.finish();
    expect(prog.cmds.length).toBe(2);
    expect(prog.cmds[0].a1!.kind).toBe("num");
    expect((prog.cmds[0].a1 as { number: number }).number).toBe(1);
    expect((prog.cmds[1].a1 as { number: number }).number).toBe(2);
  });

  it("text command `a\\nhello` stores text", () => {
    const c = new ScriptCompiler({ programName: "sed" });
    c.addScript("a\\\nhello");
    const prog = c.finish();
    const cmd = prog.cmds[0];
    expect(cmd.cmd).toBe("a");
    if (cmd.x.kind !== "text") throw new Error("expected text");
    expect(cmd.x.text).not.toBeNull();
    expect(cmd.x.textLength).toBeGreaterThan(0);
  });

  it("sandbox disables e/r/w", () => {
    const c = new ScriptCompiler({ programName: "sed", sandbox: true });
    expect(() => {
      c.addScript("1e");
      c.finish();
    }).toThrow(/disabled in sandbox mode/);
  });

  it("--posix rejects e/F/v/Q/z/T/R/W and a/i/l/=/r with a2", () => {
    for (const bad of ["e", "F", "v", "Q", "z", "T", "R", "W", "1,2a", "1,2i", "1,2l", "1,2=", "1,2r"]) {
      const c = new ScriptCompiler({ programName: "sed", posix: true });
      let threw = false;
      try {
        c.addScript(bad);
        c.finish();
      } catch (e) {
        threw = true;
        expect(e).toBeInstanceOf(CompileError);
      }
      expect(threw, `expected --posix to reject ${JSON.stringify(bad)}`).toBe(
        true,
      );
    }
  });
});