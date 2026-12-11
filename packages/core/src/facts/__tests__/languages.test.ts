import { describe, expect, it } from "vitest";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { LANGUAGE_REGISTRY, languagesForFile, extractFacts } from "../languages.js";
import type { LanguageId } from "../languages.js";
import { computeDigest } from "../../verify/digest.js";

const fixturesDir = resolve(dirname(fileURLToPath(import.meta.url)), "fixtures/langs");
const repoRoot = resolve(fixturesDir, "../../../../../../../"); // repo root

const SAMPLES: Record<LanguageId, string> = {
  c: "sample.c",
  cpp: "sample.cpp",
  javascript: "sample.js",
  typescript: "sample.ts",
  python: "sample.py",
  go: "sample.go",
  java: "sample.java",
  rust: "sample.rs",
  bash: "sample.sh",
  php: "sample.php",
  ruby: "sample.rb",
  verilog: "sample.v",
  perl: "sample.pl",
};

const ALL_LANGS = Object.keys(SAMPLES) as LanguageId[];

describe("language registry", () => {
  it("covers 13 languages (7 v1 + 4 Phase 5 + verilog + perl)", () => {
    expect(Object.keys(LANGUAGE_REGISTRY).sort()).toEqual([...ALL_LANGS].sort());
  });

  it.each(ALL_LANGS)("extracts verifiable facts from %s sample", (lang) => {
    const spec = LANGUAGE_REGISTRY[lang];
    expect(spec.id).toBe(lang);
    const absPath = resolve(fixturesDir, SAMPLES[lang]);
    const facts = extractFacts(absPath, repoRoot, spec);
    expect(facts.length).toBeGreaterThanOrEqual(1);
  });

  it("emits facts with valid ranges and recomputable digests for every language", () => {
    for (const lang of ALL_LANGS) {
      const spec = LANGUAGE_REGISTRY[lang];
      const absPath = resolve(fixturesDir, SAMPLES[lang]);
      const facts = extractFacts(absPath, repoRoot, spec);
      expect(facts.length, `${lang} produced no facts`).toBeGreaterThanOrEqual(1);
      for (const fact of facts) {
        expect(fact.startLine, `${lang} bad startLine`).toBeGreaterThanOrEqual(1);
        expect(fact.endLine, `${lang} endLine < startLine`).toBeGreaterThanOrEqual(fact.startLine);
        expect(fact.file, `${lang} file not repo-relative`).toBe(
          `packages/core/src/facts/__tests__/fixtures/langs/${SAMPLES[lang]}`
        );
        expect(fact.digest, `${lang} digest mismatch`).toBe(
          computeDigest(absPath, fact.startLine, fact.endLine)
        );
      }
    }
  });

  it("resolves languages by file extension", () => {
    expect(languagesForFile("main.py")?.id).toBe("python");
    expect(languagesForFile("app.TS")?.id).toBe("typescript");
    expect(languagesForFile("util.js")?.id).toBe("javascript");
    expect(languagesForFile("Main.java")?.id).toBe("java");
    expect(languagesForFile("main.rs")?.id).toBe("rust");
    expect(languagesForFile("script.sh")?.id).toBe("bash");
    expect(languagesForFile("script.php")?.id).toBe("php");
    expect(languagesForFile("script.rb")?.id).toBe("ruby");
    expect(languagesForFile("rtl.v")?.id).toBe("verilog");
    expect(languagesForFile("rtl.SV")?.id).toBe("verilog");
    expect(languagesForFile("defs.vh")?.id).toBe("verilog");
    expect(languagesForFile("defs.svh")?.id).toBe("verilog");
    expect(languagesForFile("script.pl")?.id).toBe("perl");
    expect(languagesForFile("Module.pm")?.id).toBe("perl");
  });
});