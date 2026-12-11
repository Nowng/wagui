import { describe, expect, it } from "vitest";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { extractFacts, LANGUAGE_REGISTRY } from "../languages.js";
import type { LanguageId } from "../languages.js";

const fixturesDir = resolve(dirname(fileURLToPath(import.meta.url)), "fixtures/langs");
const goldenDir = resolve(fixturesDir, "golden");
const repoRoot = resolve(fixturesDir, "../../../../../../../");

const GOLDEN_LANGUAGES: LanguageId[] = ["rust", "bash", "php", "ruby", "verilog", "perl"];

interface GoldenMaster {
  language: string;
  fixture: string;
  factCount: number;
  facts: Array<{
    file: string;
    name: string;
    kind: string;
    startLine: number;
    endLine: number;
    digest: string;
  }>;
}

describe("golden-master tests (Phase 5 + verilog + perl)", () => {
  it.each(GOLDEN_LANGUAGES)("extracts facts matching golden master for %s", (lang) => {
    // Load golden master
    const goldenPath = resolve(goldenDir, `${lang}.json`);
    const goldenData: GoldenMaster = JSON.parse(readFileSync(goldenPath, "utf-8"));
    
    // Extract facts from fixture
    const spec = LANGUAGE_REGISTRY[lang];
    const fixturePath = resolve(fixturesDir, goldenData.fixture);
    const actualFacts = extractFacts(fixturePath, repoRoot, spec);
    
    // Compare fact counts
    expect(actualFacts.length, `${lang} fact count mismatch`).toBe(goldenData.factCount);
    
    // Compare individual facts
    const actualNames = actualFacts.map(f => `${f.kind}:${f.name}`).sort();
    const goldenNames = goldenData.facts.map(f => `${f.kind}:${f.name}`).sort();
    
    expect(actualNames, `${lang} fact names mismatch`).toEqual(goldenNames);
    
    // Calculate accuracy
    let matchCount = 0;
    for (const goldenFact of goldenData.facts) {
      const actualFact = actualFacts.find(f => 
        f.kind === goldenFact.kind && 
        f.name === goldenFact.name &&
        f.startLine === goldenFact.startLine &&
        f.endLine === goldenFact.endLine
      );
      if (actualFact) {
        matchCount++;
      }
    }
    
    const accuracy = (matchCount / goldenData.facts.length) * 100;
    expect(accuracy, `${lang} extraction accuracy below 90%`).toBeGreaterThanOrEqual(90);
  });
  
  it("achieves ≥90% accuracy across all golden-master languages", () => {
    const results: Array<{ lang: string; accuracy: number }> = [];
    
    for (const lang of GOLDEN_LANGUAGES) {
      const goldenPath = resolve(goldenDir, `${lang}.json`);
      const goldenData: GoldenMaster = JSON.parse(readFileSync(goldenPath, "utf-8"));
      
      const spec = LANGUAGE_REGISTRY[lang];
      const fixturePath = resolve(fixturesDir, goldenData.fixture);
      const actualFacts = extractFacts(fixturePath, repoRoot, spec);
      
      let matchCount = 0;
      for (const goldenFact of goldenData.facts) {
        const actualFact = actualFacts.find(f => 
          f.kind === goldenFact.kind && 
          f.name === goldenFact.name &&
          f.startLine === goldenFact.startLine &&
          f.endLine === goldenFact.endLine
        );
        if (actualFact) {
          matchCount++;
        }
      }
      
      const accuracy = (matchCount / goldenData.facts.length) * 100;
      results.push({ lang, accuracy });
    }
    
    // All languages should achieve ≥90% accuracy
    for (const result of results) {
      expect(result.accuracy, `${result.lang} accuracy: ${result.accuracy.toFixed(1)}%`).toBeGreaterThanOrEqual(90);
    }
    
    // Log results for visibility
    console.log("\nGolden-master accuracy results:");
    for (const result of results) {
      console.log(`  ${result.lang}: ${result.accuracy.toFixed(1)}%`);
    }
  });
});