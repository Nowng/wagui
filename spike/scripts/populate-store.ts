#!/usr/bin/env node
/**
 * Populate spec store from batch files
 * 
 * Usage:
 *   node --import tsx spike/scripts/populate-store.ts <project>
 * 
 * Example:
 *   node --import tsx spike/scripts/populate-store.ts sed
 */

import { readFileSync, existsSync, mkdirSync } from "fs";
import { join, dirname } from "path";
import { SpecStore } from "../../packages/core/dist/store/store.js";

const project = process.argv[2];
if (!project) {
  console.error("Usage: populate-store.ts <project>");
  process.exit(1);
}

const batchesDir = join("spike/runs/phase1", project, "batches");
const storeRoot = join("spike/runs/phase1", project, "store");
const sourceRoot = join("spike/targets", project);

console.log(`Populating ${project} spec store...`);
console.log(`  Batches: ${batchesDir}`);
console.log(`  Store: ${storeRoot}`);
console.log(`  Source: ${sourceRoot}`);

// Check if batches directory exists
if (!existsSync(batchesDir)) {
  console.error(`Error: Batches directory not found: ${batchesDir}`);
  process.exit(1);
}

// Check if source root exists
if (!existsSync(sourceRoot)) {
  console.error(`Error: Source root not found: ${sourceRoot}`);
  process.exit(1);
}

// Create store directories if needed
const specsDir = join(storeRoot, "specs");
const metaDir = join(specsDir, "_meta");
mkdirSync(metaDir, { recursive: true });

// Initialize store
const store = new SpecStore(
  storeRoot,
  sourceRoot,
  specsDir,
  join(metaDir, "events.jsonl"),
  join(metaDir, "index.db"),
  join(storeRoot, "graph.json")
);

// Load batch files
const batchFiles = [
  "compile-a.json", "compile-b.json", "compile-c.json",
  "debug.json", "execute-a.json", "execute-b.json", "execute-c.json",
  "includes.json", "mbcs-regexp.json", "sed.json", "utils.json"
];

let totalSpecs = 0;
let totalBatches = 0;

for (const file of batchFiles) {
  const batchPath = join(batchesDir, file);
  
  if (!existsSync(batchPath)) {
    console.warn(`Warning: Batch file not found: ${file}`);
    continue;
  }
  
  try {
    const batch = JSON.parse(readFileSync(batchPath, "utf-8"));
    
    if (!Array.isArray(batch)) {
      console.warn(`Warning: Batch file is not an array: ${file}`);
      continue;
    }
    
    for (const spec of batch) {
      // Fix empty digests in sources
      if (spec.sources && Array.isArray(spec.sources)) {
        for (const source of spec.sources) {
          if (!source.digest || source.digest.length === 0) {
            source.digest = "pending"; // Placeholder digest
          }
        }
      }
      
      store.upsert(spec, "agent");
      totalSpecs++;
    }
    
    totalBatches++;
    console.log(`  ✓ ${file}: ${batch.length} specs`);
  } catch (error) {
    console.error(`Error processing ${file}:`, error);
  }
}

console.log(`\n✅ Store populated successfully`);
console.log(`   Batches processed: ${totalBatches}`);
console.log(`   Total specs: ${totalSpecs}`);

// Verify store
const allSpecs = store.list({});
console.log(`\nVerification:`);
console.log(`   Specs in store: ${allSpecs.length}`);

if (allSpecs.length > 0) {
  console.log(`\nSample spec:`);
  console.log(`   ID: ${allSpecs[0].id}`);
  console.log(`   Type: ${allSpecs[0].type}`);
  console.log(`   Status: ${allSpecs[0].status}`);
}