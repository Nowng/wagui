#!/usr/bin/env node
/**
 * Generate golden-master files for Phase 5 languages
 * 
 * This script extracts facts from golden fixture files and saves them as
 * golden JSON files for use in golden-master tests.
 */

import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { extractFacts, LANGUAGE_REGISTRY } from "../src/facts/languages.js";
import type { LanguageId } from "../src/facts/languages.js";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const fixturesDir = resolve(scriptDir, "../src/facts/__tests__/fixtures/langs");
const goldenDir = join(fixturesDir, "golden");
const repoRoot = resolve(scriptDir, "../../../..");

const LANGUAGES: LanguageId[] = ["rust", "bash", "php", "ruby"];

const EXTENSIONS: Record<LanguageId, string> = {
  c: ".c",
  cpp: ".cpp",
  javascript: ".js",
  typescript: ".ts",
  python: ".py",
  go: ".go",
  java: ".java",
  rust: ".rs",
  bash: ".sh",
  php: ".php",
  ruby: ".rb",
};

console.log("Generating golden-master files for Phase 5 languages...");
console.log("Output directory:", goldenDir);
console.log("");

// Create golden directory if it doesn't exist
mkdirSync(goldenDir, { recursive: true });

for (const lang of LANGUAGES) {
  const fixtureFile = join(fixturesDir, `golden-${lang}${EXTENSIONS[lang]}`);
  const goldenFile = join(goldenDir, `${lang}.json`);
  
  console.log(`Processing ${lang}...`);
  console.log(`  Input: ${fixtureFile}`);
  console.log(`  Output: ${goldenFile}`);
  
  try {
    // Get the language spec from the registry
    const spec = LANGUAGE_REGISTRY[lang];
    if (!spec) {
      throw new Error(`Language spec not found for ${lang}`);
    }
    
    // Extract facts from the fixture
    const facts = extractFacts(fixtureFile, repoRoot, spec);
    
    // Write golden file
    const goldenData = {
      language: lang,
      fixture: `golden-${lang}${EXTENSIONS[lang]}`,
      factCount: facts.length,
      facts: facts,
    };
    
    writeFileSync(goldenFile, JSON.stringify(goldenData, null, 2), "utf-8");
    
    console.log(`  ✓ Extracted ${facts.length} facts`);
    console.log("");
  } catch (error) {
    console.error(`  ✗ Error processing ${lang}:`, error);
    console.error("");
    process.exit(1);
  }
}

console.log("✅ Golden-master files generated successfully!");
console.log(`   ${LANGUAGES.length} languages processed`);