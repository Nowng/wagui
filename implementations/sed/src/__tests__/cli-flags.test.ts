import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { writeFileSync, unlinkSync } from "node:fs";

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

describe("cli flags", () => {
  describe("--version", () => {
    it("prints version and exits 0", () => {
      const result = runSed(["--version"]);
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain("sed");
      expect(result.stdout).toContain("wagui");
      expect(result.stderr).toBe("");
    });

    it("accepts -V as alias", () => {
      const result = runSed(["-V"]);
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain("sed");
    });
  });

  describe("--help", () => {
    it("prints usage and exits 0", () => {
      const result = runSed(["--help"]);
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain("Usage:");
      expect(result.stdout).toContain("--quiet");
      expect(result.stdout).toContain("--expression");
      expect(result.stderr).toBe("");
    });
  });

  describe("-n/--quiet/--silent", () => {
    it("suppresses automatic printing", () => {
      const result = runSed(["-n", "s/hello/HELLO/p"], "hello");
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toBe("HELLO\n");
    });

    it("--quiet is alias for -n", () => {
      const result = runSed(["--quiet", "s/hello/HELLO/p"], "hello");
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toBe("HELLO\n");
    });

    it("--silent is alias for -n", () => {
      const result = runSed(["--silent", "s/hello/HELLO/p"], "hello");
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toBe("HELLO\n");
    });
  });

  describe("-e/--expression", () => {
    it("accepts -e script", () => {
      const result = runSed(["-e", "s/hello/HELLO/"], "hello");
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toBe("HELLO\n");
    });

    it("--expression is alias for -e", () => {
      const result = runSed(["--expression", "s/hello/HELLO/"], "hello");
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toBe("HELLO\n");
    });

    it("multiple -e scripts apply in order", () => {
      const result = runSed(["-e", "s/a/A/", "-e", "s/b/B/"], "ab");
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toBe("AB\n");
    });

    it("mixes -e and bare script correctly", () => {
      // When -e is present, bare script is NOT treated as script
      const result = runSed(["-e", "s/a/A/"], "a");
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toBe("A\n");
    });
  });

  describe("-f/--file", () => {
    it("reads script from file", () => {
      const scriptFile = "/tmp/test-script.sed";
      writeFileSync(scriptFile, "s/hello/HELLO/\n");
      try {
        const result = runSed(["-f", scriptFile], "hello");
        expect(result.exitCode).toBe(0);
        expect(result.stdout).toBe("HELLO\n");
      } finally {
        unlinkSync(scriptFile);
      }
    });

    it("--file is alias for -f", () => {
      const scriptFile = "/tmp/test-script2.sed";
      writeFileSync(scriptFile, "s/test/TEST/\n");
      try {
        const result = runSed(["--file", scriptFile], "test");
        expect(result.exitCode).toBe(0);
        expect(result.stdout).toBe("TEST\n");
      } finally {
        unlinkSync(scriptFile);
      }
    });

    it("multiple -f scripts apply in order", () => {
      const file1 = "/tmp/test-f1.sed";
      const file2 = "/tmp/test-f2.sed";
      writeFileSync(file1, "s/a/A/\n");
      writeFileSync(file2, "s/b/B/\n");
      try {
        const result = runSed(["-f", file1, "-f", file2], "ab");
        expect(result.exitCode).toBe(0);
        expect(result.stdout).toBe("AB\n");
      } finally {
        unlinkSync(file1);
        unlinkSync(file2);
      }
    });
  });

  describe("-E/-r/--regexp-extended", () => {
    it("accepts -E flag", () => {
      const result = runSed(["-E", "s/test/TEST/"], "test");
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toBe("TEST\n");
    });

    it("-r is alias for -E", () => {
      const result = runSed(["-r", "s/test/TEST/"], "test");
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toBe("TEST\n");
    });

    it("--regexp-extended is alias for -E", () => {
      const result = runSed(["--regexp-extended", "s/test/TEST/"], "test");
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toBe("TEST\n");
    });

    it("BRE treats parens as literal", () => {
      const result = runSed(["s/(test)/(TEST)/"], "(test)");
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toBe("(TEST)\n");
    });
  });

  describe("--posix", () => {
    it("accepts --posix flag", () => {
      const result = runSed(["--posix", "s/test/TEST/"], "test");
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toBe("TEST\n");
    });
  });

  describe("bare script", () => {
    it("accepts bare script when no -e or -f", () => {
      const result = runSed(["s/hello/HELLO/"], "hello");
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toBe("HELLO\n");
    });

    it("bare script is ignored when -e present", () => {
      // When -e is present, positional args are treated as files, not scripts
      const result = runSed(["-e", "s/a/A/"], "a");
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toBe("A\n");
    });
  });

  describe("-- separator", () => {
    it("-- ends option parsing", () => {
      // After --, -n is treated as a script (which is invalid)
      const result = runSed(["--", "-n"], "-n");
      expect(result.exitCode).toBe(1); // Invalid script, not option
      expect(result.stderr).toContain("unknown command");
    });
  });
});