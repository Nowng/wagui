# Phase 2 Review Prompt Template

**Purpose**: Standardized prompt for conducting spec review sessions with complete audit trail.

## Prompt Template

```
You are conducting a spec review session for the {project} project.

## Context
- Spec store: {root}
- Total specs: {total}
- Under review: {under_review_count}
- Your role: Review each spec and decide: confirm, reject, or defer

## Instructions

1. **Fetch the review queue**
   - Use `wg_review_queue` with status=["under_review"] to get specs needing review
   - Review up to {batch_size} specs per session

2. **For each spec, evaluate:**
   - Is the spec well-formed (has required fields)?
   - Are citations (sources) present and accurate?
   - Does the spec match the actual code behavior?
   - Is the spec actionable and testable?

3. **Make a decision:**
   - **confirm**: Spec is accurate and ready
   - **reject**: Spec is inaccurate, unclear, or incomplete
   - **defer**: Spec needs more information or investigation

4. **Submit your decision**
   - Use `wg_review_submit` with:
     - specId: the spec ID
     - decision: "confirm" | "reject" | "defer"
     - reviewer: your name/identifier
     - note: (optional) explanation for reject/defer decisions

5. **Track progress**
   - Log each decision to maintain complete audit trail
   - Report summary at end: confirmed/rejected/deferred counts

## Quality Criteria

### Confirm if:
- Spec has clear, testable requirements
- Sources accurately reference the code
- No contradictions with existing specs
- Implementation (if any) matches spec intent

### Reject if:
- Spec is contradictory or impossible
- Sources are missing or incorrect
- Spec duplicates existing requirement
- Spec is too vague to implement

### Defer if:
- Spec needs clarification from stakeholder
- Implementation details are unclear
- Dependencies not yet resolved
- Requires external verification

## Example Session

```bash
# 1. Fetch queue
wg_review_queue --root /path/to/store --limit 10

# 2. Review each spec
wg_spec_get --root /path/to/store --id "spec.123"

# 3. Verify citations
wg_verify_citations --root /path/to/store --id "spec.123" --sample 5

# 4. Submit decision
wg_review_submit --root /path/to/store \
  --spec-id "spec.123" \
  --decision confirm \
  --reviewer "agent-name"

# 5. Report summary
echo "Session complete: 7 confirmed, 2 rejected, 1 deferred"
```

## Audit Requirements

Every review session must:
- Log all decisions with timestamp and reviewer ID
- Include rejection reasons for rejected specs
- Maintain complete event history in spec.review array
- Be reproducible (same inputs → same outputs)

---

**Usage**: Copy this template and fill in project-specific details before starting a review session.
```

## Integration with MCP Tools

### Required Tools
- `wg_review_queue` - Fetch specs by status
- `wg_spec_get` - Retrieve full spec details
- `wg_verify_citations` - Verify source accuracy
- `wg_review_submit` - Submit review decision

### Optional Tools
- `wg_coverage` - Check coverage metrics
- `wg_check_drift` - Detect code changes
- `wg_spec_query` - Find related specs

## Session Guidelines

### Batch Size
- Start with 10-20 specs per session
- Increase to 50+ for experienced reviewers
- Adjust based on spec complexity

### Reviewer Qualification
- Must understand project domain
- Should have access to source code
- Needs authority to make accept/reject decisions

### Frequency
- Weekly for active projects
- Ad-hoc for critical changes
- After major code commits (drift detection)

---

**Status**: T3 Deliverable  
**Next**: Create `wg-review` agent skill for automated review