import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const SED_BIN = resolve(__dirname, "../../bin/sed");

function runSed(args: string[], input?: string): { stdout: string; stderr: string; exitCode: number } {
  const result = spawnSync("node", [SED_BIN, ...args], {
    input: input || "",
    encoding: "utf8",
    timeout: 5000,
  });
  return {
    stdout: result.stdout || "",
    stderr: result.stderr || "",
    exitCode: result.status ?? 1,
  };
}

describe("cli errors", () => {
  describe("unrecognized option", () => {
    it("prints error and usage for unknown option", () => {
      const result = runSed(["--bogus"]);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("unrecognized option");
      expect(result.stderr).toContain("--bogus");
      expect(result.stderr).toContain("Usage:");
    });

    it("prints error for unknown short option", () => {
      const result = runSed(["-X"]);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("Usage:");
    });
  });

  describe("bad script syntax", () => {
    it("reports unterminated s command", () => {
      const result = runSed(["s/[unclosed/broken/"]);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("-e expression #1");
      expect(result.stderr).toContain("unterminated 's' command");
    });

    it("reports invalid regex", () => {
      const result = runSed(["s/*/x/"]);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("-e expression #1");
    });

    it("reports multiple expressions with correct numbering", () => {
      const result = runSed(["-e", "s/a/b/", "-e", "s/[bad/"]);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("-e expression #2");
    });

    it("reports char position in error", () => {
      const result = runSed(["s/test/"]);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toMatch(/char \d+/);
    });
  });

  describe("missing script", () => {
    it("errors when no script provided", () => {
      const result = runSed([]);
      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain("no script given");
    });
  });

  describe("missing -f file", () => {
    it("reports missing script file", () => {
      const result = runSed(["-f", "nonexistent.sed"]);
      expect(result.exitCode).toBe(4);
      expect(result.stderr).toContain("couldn't open file");
      expect(result.stderr).toContain("nonexistent.sed");
      expect(result.stderr).toContain("No such file or directory");
    });
  });

  describe("missing input file", () => {
    it("reports missing input file", () => {
      const result = runSed(["s/a/b/", "nonexistent.txt"]);
      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain("can't read");
      expect(result.stderr).toContain("nonexistent.txt");
      expect(result.stderr).toContain("No such file or directory");
    });
  });

  describe("no input (stdin)", () => {
    it("reads from stdin when no files given", () => {
      const result = runSed(["s/hello/HELLO/"], "hello");
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toBe("HELLO\n");
    });

    it("handles empty stdin", () => {
      const result = runSed(["s/a/b/"], "");
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toBe("");
    });
  });
});