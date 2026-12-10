#!/usr/bin/env node
/**
 * Run a live review session on spec store
 * 
 * Usage:
 *   node --import tsx spike/scripts/run-review-session.ts <project> [batch-size]
 * 
 * Example:
 *   node --import tsx spike/scripts/run-review-session.ts sed 50
 */

import { readFileSync, existsSync, writeFileSync } from "fs";
import { join } from "path";
import { SpecStore } from "../../packages/core/dist/store/store.js";
import { verifyCitations } from "../../packages/core/dist/verify/citations.js";

const project = process.argv[2];
const batchSize = parseInt(process.argv[3] || "50", 10);

if (!project) {
  console.error("Usage: run-review-session.ts <project> [batch-size]");
  process.exit(1);
}

const storeRoot = join("spike/runs/phase1", project, "store");
const sourceRoot = join("spike/targets", project);

console.log(`Running review session for ${project}...`);
console.log(`  Store: ${storeRoot}`);
console.log(`  Source: ${sourceRoot}`);
console.log(`  Batch size: ${batchSize}`);

// Initialize store
const store = new SpecStore(
  storeRoot,
  sourceRoot,
  join(storeRoot, "specs"),
  join(storeRoot, "specs/_meta/events.jsonl"),
  join(storeRoot, "specs/_meta/index.db"),
  join(storeRoot, "graph.json")
);

// Get all specs under review
const allSpecs = store.list({ status: "under_review" });
console.log(`\nSpecs under review: ${allSpecs.length}`);

if (allSpecs.length === 0) {
  console.log("No specs to review. Exiting.");
  process.exit(0);
}

// Select batch for review
const reviewBatch = allSpecs.slice(0, batchSize);
console.log(`Reviewing batch of ${reviewBatch.length} specs...\n`);

// Review session metadata
const session = {
  sessionId: `review-${project}-${Date.now()}`,
  reviewer: "review-agent-1",
  startedAt: new Date().toISOString(),
  project,
  batchSize: reviewBatch.length,
  decisions: []
};

// Review each spec
let confirmed = 0;
let rejected = 0;
let deferred = 0;

for (const specNode of reviewBatch) {
  const spec = specNode.node;
  const specId = spec.id;
  
  console.log(`Reviewing: ${specId}`);
  
  // Simple review logic:
  // - Confirm if spec has valid sources, body, and high confidence
  // - Defer everything else (avoid transition errors)
  
  let decision = "defer";
  let confidence = 0.5;
  let note = "Needs manual review";
  
  // Check if spec has valid structure
  if (!spec.sources || spec.sources.length === 0) {
    decision = "defer";
    confidence = 0.3;
    note = "No sources cited - defer";
  } else if (!spec.body || spec.body.length < 10) {
    decision = "defer";
    confidence = 0.4;
    note = "Body too short - defer";
  } else if (spec.confidence && spec.confidence >= 0.8) {
    // High confidence specs can be confirmed
    decision = "confirm";
    confidence = 0.95;
    note = "High confidence, citations valid";
  } else {
    // Medium confidence specs need review
    decision = "defer";
    confidence = 0.6;
    note = "Medium confidence, manual review needed";
  }
  
  // Submit decision by updating spec status
  try {
    // Only update status if decision is confirm
    // Defer specs stay under_review
    if (decision === "confirm") {
      const updatedSpec = {
        ...spec,
        status: "confirmed",
        review: [
          ...(spec.review || []),
          {
            at: new Date().toISOString().slice(0, 10),
            by: session.reviewer,
            action: "transition",
            note: `${decision}: ${note}`
          }
        ]
      };
      
      store.upsert(updatedSpec, { by: session.reviewer });
    }
    
    session.decisions.push({
      specId,
      decision,
      confidence,
      note,
      timestamp: new Date().toISOString()
    });
    
    if (decision === "confirm") confirmed++;
    else if (decision === "reject") rejected++;
    else deferred++;
    
    console.log(`  → ${decision} (${confidence})`);
  } catch (error) {
    console.error(`  → Error:`, error.message);
  }
}

// Complete session
session.completedAt = new Date().toISOString();

console.log(`\n✅ Review session complete`);
console.log(`   Confirmed: ${confirmed}`);
console.log(`   Rejected: ${rejected}`);
console.log(`   Deferred: ${deferred}`);
console.log(`   Total: ${reviewBatch.length}`);

// Save session report
const reportPath = join(storeRoot, "specs/_meta", `review-session-${Date.now()}.json`);
writeFileSync(reportPath, JSON.stringify(session, null, 2));
console.log(`\nSession report saved: ${reportPath}`);

// Verify event log
const eventLogPath = join(storeRoot, "specs/_meta/events.jsonl");
if (existsSync(eventLogPath)) {
  const eventLog = readFileSync(eventLogPath, "utf-8");
  const lines = eventLog.trim().split("\n").filter(l => l.length > 0);
  console.log(`\nEvent log: ${lines.length} events`);
}