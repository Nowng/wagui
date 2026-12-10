# Phase 2 Review Skill

**Purpose**: Automated spec review agent skill for conducting review sessions with consistent quality.

## Skill Definition

```yaml
name: wg-review
description: Automated spec review for wagui projects
version: 1.0.0
author: wagui team
tags: [review, quality, audit]

inputs:
  - name: root
    type: string
    description: Path to spec store root
    required: true
  - name: batch_size
    type: number
    description: Maximum specs to review per session
    required: false
    default: 20
  - name: reviewer
    type: string
    description: Reviewer identifier for audit log
    required: true
  - name: auto_confirm_threshold
    type: number
    description: Confidence threshold for auto-confirm (0-1)
    required: false
    default: 0.9

outputs:
  - name: summary
    type: object
    description: Review session summary
  - name: decisions
    type: array
    description: List of review decisions made

workflow:
  - name: fetch_queue
    description: Retrieve specs under review
    tool: wg_review_queue
    args:
      root: {{ root }}
      status: ["under_review"]
      limit: {{ batch_size }}
  
  - name: analyze_specs
    description: Analyze each spec for quality and accuracy
    parallel: true
    items: {{ fetch_queue.results }}
    steps:
      - name: get_spec
        tool: wg_spec_get
        args:
          root: {{ root }}
          id: {{ item.id }}
      
      - name: verify_citations
        tool: wg_verify_citations
        args:
          root: {{ root }}
          id: {{ item.id }}
          sample: 5
      
      - name: check_coverage
        tool: wg_coverage
        args:
          root: {{ root }}
          module: {{ item.file }}
      
      - name: evaluate
        action: analyze
        criteria:
          - has_required_fields
          - citations_valid
          - no_contradictions
          - actionable_and_testable
  
  - name: make_decisions
    description: Generate review decisions based on analysis
    action: decision_engine
    rules:
      - if: verification.passed == true AND confidence >= auto_confirm_threshold
        then: confirm
      - if: verification.passed == false OR contradictions_found
        then: reject
      - else: defer
  
  - name: submit_decisions
    description: Submit decisions to store
    parallel: true
    items: {{ make_decisions.results }}
    tool: wg_review_submit
    args:
      root: {{ root }}
      spec_id: {{ item.id }}
      decision: {{ item.decision }}
      reviewer: {{ reviewer }}
      note: {{ item.note }}
  
  - name: generate_summary
    description: Create session summary report
    action: summarize
    metrics:
      - total_reviewed
      - confirmed_count
      - rejected_count
      - deferred_count
      - average_confidence

decision_rules:
  confirm:
    - All required fields present
    - Citations verified with ≥80% accuracy
    - No contradictions with existing specs
    - Confidence score ≥ auto_confirm_threshold
  
  reject:
    - Missing required fields
    - Citations failed verification
    - Contradictions with existing specs
    - Spec is duplicate or obsolete
  
  defer:
    - Insufficient information
    - Requires external verification
    - Dependencies unresolved
    - Ambiguous requirements

audit_log:
  format: jsonl
  fields:
    - timestamp
    - reviewer
    - spec_id
    - decision
    - note
    - confidence_score
    - verification_results
```

## Usage Example

```typescript
import { runSkill } from "@wagui/core";

const result = await runSkill("wg-review", {
  root: "/path/to/spec/store",
  reviewer: "agent-alpha",
  batch_size: 50,
  auto_confirm_threshold: 0.85,
});

console.log(result.summary);
// {
//   total_reviewed: 47,
//   confirmed_count: 38,
//   rejected_count: 5,
//   deferred_count: 4,
//   average_confidence: 0.87
// }
```

## Integration Points

### MCP Tools Required
- `wg_review_queue` - Fetch specs by status
- `wg_spec_get` - Retrieve spec details
- `wg_verify_citations` - Verify source accuracy
- `wg_coverage` - Check coverage metrics
- `wg_review_submit` - Submit decisions

### Event Log
All decisions are logged to `spec.review` array:
```json
{
  "timestamp": "2026-12-09T17:50:00Z",
  "reviewer": "agent-alpha",
  "decision": "confirm",
  "note": "Citations verified, no contradictions",
  "confidence": 0.92
}
```

## Quality Assurance

### Validation Checks
1. **Schema validation**: Ensure spec matches SpecNode schema
2. **Citation validation**: Verify sources exist and are accurate
3. **Consistency check**: Detect contradictions with existing specs
4. **Completeness check**: Verify all required fields present

### Confidence Scoring
- 1.0: Perfect match, all citations verified
- 0.8-0.9: High confidence, minor issues
- 0.6-0.7: Medium confidence, needs review
- <0.6: Low confidence, defer or reject

## Batch Processing

### Recommended Batch Sizes
- **Small (10-20)**: Initial review, complex specs
- **Medium (20-50)**: Standard review sessions
- **Large (50-100)**: Experienced reviewers, simple specs

### Parallel Processing
- Citation verification: Up to 10 concurrent
- Spec analysis: Up to 20 concurrent
- Decision submission: Sequential (to avoid conflicts)

## Error Handling

### Retry Logic
- Network errors: Retry 3 times with exponential backoff
- Validation errors: No retry, log and skip
- Timeout errors: Retry once, then defer

### Failure Modes
- **Store unreachable**: Abort session, notify reviewer
- **Spec not found**: Log warning, continue with next
- **Verification failed**: Defer spec for manual review

## Reporting

### Session Summary
```json
{
  "session_id": "review-2026-12-09-001",
  "reviewer": "agent-alpha",
  "started_at": "2026-12-09T17:50:00Z",
  "completed_at": "2026-12-09T18:15:00Z",
  "total_reviewed": 47,
  "decisions": {
    "confirm": 38,
    "reject": 5,
    "defer": 4
  },
  "average_confidence": 0.87,
  "issues_found": 3
}
```

### Detailed Report
Generated as Markdown with:
- Executive summary
- Decision breakdown by category
- Rejected specs with reasons
- Deferred specs with blockers
- Recommendations for next session

---

**Status**: T3 Deliverable  
**Next**: Update .gitignore for spec stores