# Wagui Phase 1 MVP Implementation Plan (Store + MCP Server + wg-reverse Skill)

> **Status: COMPLETE** — executed without per-step checkbox tracking; boxes below were never checked during execution. Evidence: store + MCP server + wg-reverse skill shipped; 336 specs with 397/397 citations verified (see `README.md` project statistics).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (or superpowers:subagent-driven-development) to work through this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the three-state spec store (files + SQLite index + event log), the MCP server exposing 11 `wg_` tools, and the `wg-reverse` skill, then prove the Phase 1 exit criteria: ≥ 200 classified items on the GNU sed core subset with 100% mechanically verified citations, and the whole cJSON project completed in one session with no state loss on interrupted reruns.

**Architecture:** Extend `@wagui/core` with spec models, a state machine, a Markdown+YAML file store (source of truth), a rebuildable SQLite/FTS5 derived index, and an append-only event log. Add a new `@wagui/mcp` workspace package: a thin stdio MCP server that validates arguments and delegates to core (iron rule: no business logic in the server, no spec files written outside the store API). Wire the server into the pi package via `pi.registerMcpServer`, and ship the `wg-reverse` skill playbook. Phase 1 runs (sed, cJSON) are executed by the host model through the store write API.

**Tech Stack:** TypeScript 5.x (ESM, Node 20+), zod ^3, Vitest, tree-sitter (existing), `yaml`, `better-sqlite3`, `@modelcontextprotocol/sdk`, pnpm workspaces.

**Spec:** docs/superpowers/specs/2026-12-06-wagui-design.md (§6 storage model, §7 MCP tools, §10 Phase 1 scope; builder freedom per §11)

## Global Constraints

- Node.js 20+, TypeScript 5.x, ESM (`"type": "module"`), Vitest for all tests. (spec §3)
- Host-model only: NO LLM client, API keys, or inference code in core or the MCP server. (spec D8)
- Markdown files under `specs/` are the source of truth; SQLite is a rebuildable derived index that may be deleted at any time without data loss. (spec D4)
- `unknown` items are never silently filtered; every report lists unknown counts separately. (spec §6.3)
- All spec writes go through the store API (validated: schema, state machine, edge target existence, citation verification). Skills and scripts never write `specs/` files directly. (spec §8 iron rule)
- MCP tool prefix `wg_`; read tools are side-effect free. (spec §7)
- v1 languages: C, C++, JavaScript, TypeScript, Python, Go, Java (registry already in core).
- All repo docs and code comments in American English, concise and unambiguous.
- Git commits: `git -c user.name=sensei -c user.email=sensei@local commit ...` on branch `phase1-mvp` (create from `phase0-spike` before Task 1).
- pnpm 12: native build approvals live in `pnpm-workspace.yaml` `onlyBuiltDependencies` (the package.json `pnpm` field is ignored).
- Test command convention: `cd packages/core && pnpm exec vitest run <test-file>`; full core suite `pnpm --filter @wagui/core test`.

## Review Focus (most likely failure inputs, each pinned by a test)

| # | Input class that bites | Pinned by |
|---|---|---|
| 1 | Transition to `confirmed` while any source fails verification or sources are empty | Task 2 state-machine tests + Task 7 store tests |
| 2 | Upsert/link referencing a spec id that does not exist | Task 7 store tests (`unknown edge target`) |
| 3 | `specs/_meta/index.db` deleted or corrupted mid-run | Task 5 index tests + Task 7 fallback/rebuild tests |
| 4 | `unknown` items dropped from counts/reports | Task 7 `counts()` test + Task 12 report check |
| 5 | Interrupted rerun: duplicate items or lost review history | Task 7 idempotent-upsert test + Task 13 interruption test |

## File Structure Map

```
packages/core/src/
  models/spec.ts                  # Task 1: SpecNode/Source/Edge/ReviewEvent Zod schemas
  models/index.ts                 # Task 1: re-export spec models
  store/state-machine.ts          # Task 2: LEGAL_TRANSITIONS + canTransition
  store/markdown.ts               # Task 3: specToMarkdown / markdownToSpec
  store/events.ts                 # Task 4: appendEvent / readEvents
  store/index-db.ts               # Task 5: SpecIndex (better-sqlite3 + FTS5)
  verify/sources.ts               # Task 6: verifySpecSources / verifySpecNodeSources
  verify/citations.ts             # Task 6: export existing checkCitation
  store/store.ts                  # Task 7: SpecStore facade
  facts/scan.ts                   # Task 8: scanRepo / loadFacts
  facts/external.ts               # Task 9: extractor protocol + runExtractor
  facts/extractors/annotation.ts  # Task 9: example extractor logic
  facts/extractors/annotation-cli.ts # Task 9: stdio CLI wrapper
  index.ts                        # Task 10: public package entry
packages/mcp/                     # Task 10: new package
  package.json, tsconfig.json, tsconfig.build.json, vitest.config.ts
  src/server.ts                   # 11 wg_ tools
  src/index.ts                    # stdio entry
  src/__tests__/server.test.ts
extensions/wagui/index.ts         # Task 11: registerMcpServer
skills/wg-reverse/SKILL.md        # Task 11: reverse playbook
spike/scripts/upsert-candidates.ts # Task 12: batch store writer (uses SpecStore API)
spike/runs/phase1/                # Tasks 12–13: sed + cJSON acceptance runs
spike/REPORT-phase1.md            # Task 13: acceptance report
```

---

### Task 1: SpecNode / Source / Edge / ReviewEvent models

**Files:**
- Create: `packages/core/src/models/spec.ts`
- Modify: `packages/core/src/models/index.ts` (re-export `./spec.js`)
- Test: `packages/core/src/models/__tests__/spec.test.ts`

**Interfaces:**
- Consumes: `zod` (existing core dependency).
- Produces:
  - `SpecTypeSchema` = enum `requirement|design-decision|impl-note|test-case|constraint`; `EarsSchema` = enum `ubiquitous|event|state|unwanted|optional`; `StatusSchema` = enum `generated|under_review|confirmed|superseded|deleted|unknown`; `NatureSchema` = enum `business|presentation|technical`; `OriginSchema` = enum `explicit|inferred`; `EdgeTypeSchema` = enum `satisfies|tested_by|supersedes|derives_from|related_to`; `ReviewActionSchema` = enum `create|confirm|reject|edit|note|transition|link`
  - `SourceSchema` = `{ path: string(min 1), startLine: int positive, endLine: int positive, digest: string(min 1), certainty: enum static|proved default "static" }` refined `startLine <= endLine`; type `Source`
  - `EdgeSchema` = `{ type: EdgeTypeSchema, to: string(min 1) }`; type `Edge`
  - `ReviewEventSchema` = `{ at: string, by: string, action: ReviewActionSchema, note?: string }`; type `ReviewEvent`
  - `SpecNodeSchema` = `{ id: /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)*$/, type, ears: nullable, status, nature, origin, confidence: 0..1, title: min 1, sources: Source[] default [], edges: Edge[] default [], review: ReviewEvent[] default [] }`; types `SpecNode`, `SpecType`, `Status`, `Nature`, `Origin`, `EdgeType`, `ReviewAction`
  - `parseSpecNode(json: unknown): SpecNode` — `SpecNodeSchema.parse` with a wrapped error message prefixing `"invalid spec node: "`

- [ ] **Step 1: Write the failing test**

`packages/core/src/models/__tests__/spec.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { parseSpecNode, SpecNodeSchema } from "../spec.js";

const VALID = {
  id: "rule.billing.prorata-activation",
  type: "requirement",
  ears: "event",
  status: "under_review",
  nature: "business",
  origin: "inferred",
  confidence: 0.8,
  title: "Prorata activates on billing event",
  sources: [{ path: "src/billing.ts", startLine: 10, endLine: 20, digest: "sha256:abc", certainty: "static" }],
  edges: [{ type: "satisfies", to: "req.billing" }],
  review: [{ at: "2026-12-06", by: "agent", action: "create", note: "mined from billing.ts" }],
};

describe("SpecNodeSchema", () => {
  it("parses a valid node and applies defaults", () => {
    const node = parseSpecNode(VALID);
    expect(node.id).toBe("rule.billing.prorata-activation");
    const minimal = parseSpecNode({ ...VALID, sources: undefined, edges: undefined, review: undefined });
    expect(minimal.sources).toEqual([]);
    expect(minimal.ears).toBe("event");
  });
  it("rejects bad enums, confidence out of range, and bad ids", () => {
    expect(() => parseSpecNode({ ...VALID, status: "shipped" })).toThrow();
    expect(() => parseSpecNode({ ...VALID, confidence: 1.5 })).toThrow();
    expect(() => parseSpecNode({ ...VALID, id: "Bad ID" })).toThrow();
  });
  it("rejects sources with startLine > endLine and missing certainty default", () => {
    expect(() => parseSpecNode({ ...VALID, sources: [{ path: "a.c", startLine: 9, endLine: 2, digest: "sha256:x" }] })).toThrow();
    const s = SpecNodeSchema.parse({ ...VALID, sources: [{ path: "a.c", startLine: 1, endLine: 1, digest: "sha256:x" }] });
    expect(s.sources[0].certainty).toBe("static");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd packages/core && pnpm exec vitest run src/models/__tests__/spec.test.ts`
Expected: FAIL — `Failed to load url ../spec.js`.

- [ ] **Step 3: Implement models**

Create `packages/core/src/models/spec.ts` with the schemas/types listed under Produces above. Keep the id regex exactly `/^[a-z][a-z0-9-]*(\.[a-z0-9-]+)*$/` (matches `req.auth.session-timeout`, `test.billing.prorata-01`). `parseSpecNode` wraps parse errors:

```ts
export function parseSpecNode(json: unknown): SpecNode {
  const result = SpecNodeSchema.safeParse(json);
  if (!result.success) throw new Error(`invalid spec node: ${result.error.message}`);
  return result.data;
}
```

Add `export * from "./spec.js";` to `packages/core/src/models/index.ts`.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd packages/core && pnpm exec vitest run src/models/__tests__/spec.test.ts`
Expected: PASS (3 tests). Then `pnpm exec tsc --noEmit` clean.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/models
git -c user.name=sensei -c user.email=sensei@local commit -m "feat(core): spec node, source, edge, and review event models"
```

---

### Task 2: Lifecycle state machine

**Files:**
- Create: `packages/core/src/store/state-machine.ts`
- Test: `packages/core/src/store/__tests__/state-machine.test.ts`

**Interfaces:**
- Consumes: types `Status`, `Edge`, `ReviewEvent` from `../models/index.js` (Task 1).
- Produces:
  - `LEGAL_TRANSITIONS: Record<Status, readonly Status[]>`:
    - `generated: ["under_review", "unknown", "deleted"]`
    - `under_review: ["confirmed", "generated", "unknown", "deleted"]`
    - `confirmed: ["superseded", "under_review"]`
    - `unknown: ["under_review", "deleted"]`
    - `superseded: []`, `deleted: []`
  - `TransitionRejection = "no_sources" | "unverified_sources" | "missing_successor_edge" | "missing_review_event" | "illegal_transition"`
  - `TransitionContext = { sourceCount: number; allSourcesVerified: boolean; edges: Edge[]; review: ReviewEvent[] }`
  - `canTransition(from: Status, to: Status, ctx: TransitionContext): { ok: true } | { ok: false; reason: TransitionRejection }` — check legality first; then `to === "confirmed"` requires `sourceCount > 0` (else `no_sources`) and `allSourcesVerified` (else `unverified_sources`); `to === "superseded" | "deleted"` requires an edge with `type === "supersedes"` (else `missing_successor_edge`) and `review.length > 0` (else `missing_review_event`).

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import { canTransition, LEGAL_TRANSITIONS } from "../state-machine.js";

const CTX = { sourceCount: 1, allSourcesVerified: true, edges: [], review: [] };

describe("canTransition", () => {
  it("allows the legal generated -> under_review -> confirmed path", () => {
    expect(canTransition("generated", "under_review", CTX)).toEqual({ ok: true });
    expect(canTransition("under_review", "confirmed", CTX)).toEqual({ ok: true });
  });
  it("rejects confirmed with zero or unverified sources", () => {
    expect(canTransition("under_review", "confirmed", { ...CTX, sourceCount: 0 })).toEqual({ ok: false, reason: "no_sources" });
    expect(canTransition("under_review", "confirmed", { ...CTX, allSourcesVerified: false })).toEqual({ ok: false, reason: "unverified_sources" });
  });
  it("rejects generated -> confirmed as illegal even with verified sources", () => {
    expect(canTransition("generated", "confirmed", CTX)).toEqual({ ok: false, reason: "illegal_transition" });
  });
  it("requires successor edge and review event for superseded/deleted", () => {
    expect(canTransition("confirmed", "superseded", CTX)).toEqual({ ok: false, reason: "missing_successor_edge" });
    const withEdge = { ...CTX, edges: [{ type: "supersedes" as const, to: "rule.new" }] };
    expect(canTransition("confirmed", "superseded", withEdge)).toEqual({ ok: false, reason: "missing_review_event" });
    const full = { ...withEdge, review: [{ at: "2026-12-06", by: "human", action: "transition" as const }] };
    expect(canTransition("confirmed", "superseded", full)).toEqual({ ok: true });
  });
  it("treats superseded and deleted as terminal", () => {
    expect(LEGAL_TRANSITIONS.superseded).toEqual([]);
    expect(LEGAL_TRANSITIONS.deleted).toEqual([]);
    expect(canTransition("superseded", "under_review", CTX)).toEqual({ ok: false, reason: "illegal_transition" });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd packages/core && pnpm exec vitest run src/store/__tests__/state-machine.test.ts`
Expected: FAIL — `Failed to load url ../state-machine.js`.

- [ ] **Step 3: Implement**

Create `packages/core/src/store/state-machine.ts` implementing the Produces contract above. Pure functions only; no filesystem access.

- [ ] **Step 4: Run test + full suite**

Run: `cd packages/core && pnpm exec vitest run src/store/__tests__/state-machine.test.ts && pnpm exec vitest run`
Expected: PASS (5 tests; full suite green).

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/store
git -c user.name=sensei -c user.email=sensei@local commit -m "feat(core): spec lifecycle state machine with verification gates"
```

---
### Task 3: Markdown + YAML frontmatter serialization

**Files:**
- Create: `packages/core/src/store/markdown.ts`
- Modify: `packages/core/package.json` (add dependency `yaml`)
- Test: `packages/core/src/store/__tests__/markdown.test.ts`

**Interfaces:**
- Consumes: `SpecNode`, `parseSpecNode` (Task 1); `yaml` package (`parse`, `stringify`).
- Produces:
  - `SpecFile = { node: SpecNode; body: string }`
  - `specToMarkdown(file: SpecFile): string` — `"---\n" + yaml.stringify({ id, type, ears, status, nature, origin, confidence, title, sources, edges, review }) + "---\n\n" + body + "\n"`. Frontmatter key order fixed as listed (diff-friendly).
  - `markdownToSpec(text: string): SpecFile` — throws `Error("invalid spec file: <cause>")` when: no leading `---` fence, unterminated fence, invalid YAML, or schema failure. Body is everything after the closing fence (leading blank line trimmed); empty body allowed.

- [ ] **Step 1: Add the dependency**

Run: `cd packages/core && pnpm add yaml`
Expected: `yaml` appears in `packages/core/package.json` dependencies.

- [ ] **Step 2: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import { markdownToSpec, specToMarkdown, type SpecFile } from "../markdown.js";

const FILE: SpecFile = {
  node: {
    id: "req.auth.session-timeout",
    type: "requirement",
    ears: "state",
    status: "generated",
    nature: "business",
    origin: "inferred",
    confidence: 0.6,
    title: "Session expires after idle timeout",
    sources: [{ path: "auth/session.c", startLine: 40, endLine: 55, digest: "sha256:def", certainty: "static" }],
    edges: [],
    review: [],
  },
  body: "Details live in the prose body.",
};

describe("markdown serialization", () => {
  it("round-trips node and body", () => {
    const text = specToMarkdown(FILE);
    expect(text.startsWith("---\n")).toBe(true);
    expect(markdownToSpec(text)).toEqual(FILE);
  });
  it("round-trips unicode titles and bodies", () => {
    const uni: SpecFile = { node: { ...FILE.node, title: "Workspace Spec" }, body: "Body text with émoji 🎯" };
    expect(markdownToSpec(specToMarkdown(uni))).toEqual(uni);
  });
  it("rejects text without frontmatter and invalid status", () => {
    expect(() => markdownToSpec("just prose")).toThrow(/invalid spec file/);
    expect(() => markdownToSpec("---\nstatus: nope\n---\nbody")).toThrow(/invalid spec file/);
  });
  it("allows an empty body", () => {
    const text = specToMarkdown({ ...FILE, body: "" });
    expect(markdownToSpec(text).body).toBe("");
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `cd packages/core && pnpm exec vitest run src/store/__tests__/markdown.test.ts`
Expected: FAIL — `Failed to load url ../markdown.js`.

- [ ] **Step 4: Implement**

Create `packages/core/src/store/markdown.ts`. Splitting rule: `text` must start with `---\n`; find the next line that is exactly `---`; YAML is between; body is the remainder with one leading newline stripped. Serialize with `yaml.stringify` (block style is fine).

- [ ] **Step 5: Run test + full suite**

Run: `cd packages/core && pnpm exec vitest run src/store/__tests__/markdown.test.ts && pnpm exec vitest run`
Expected: PASS (4 tests; full suite green).

- [ ] **Step 6: Commit**

```bash
git add packages/core/package.json packages/core/pnpm-lock.yaml packages/core/src/store
git -c user.name=sensei -c user.email=sensei@local commit -m "feat(core): markdown + YAML frontmatter serialization for spec files"
```

(If the lockfile lives at repo root, `git add` the root `pnpm-lock.yaml` instead.)

---

### Task 4: Append-only event log

**Files:**
- Create: `packages/core/src/store/events.ts`
- Test: `packages/core/src/store/__tests__/events.test.ts`

**Interfaces:**
- Consumes: `Status` type (Task 1); node `fs`.
- Produces:
  - `StoreEvent = { at: string; specId: string; action: string; by: string; note?: string; from?: Status; to?: Status }`
  - `appendEvent(logPath: string, event: StoreEvent): void` — creates parent dirs; appends `JSON.stringify(event) + "\n"`.
  - `readEvents(logPath: string): StoreEvent[]` — missing file returns `[]`; a malformed JSON line throws `Error("malformed event at line <n>")`.

- [ ] **Step 1: Write the failing test**

```ts
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { appendEvent, readEvents } from "../events.js";

let dir: string;
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

describe("event log", () => {
  it("round-trips appended events in order", () => {
    dir = mkdtempSync(join(tmpdir(), "wagui-events-"));
    const log = join(dir, "_meta", "events.jsonl");
    appendEvent(log, { at: "2026-12-06", specId: "req.a", action: "create", by: "agent" });
    appendEvent(log, { at: "2026-12-06", specId: "req.a", action: "transition", by: "human", from: "generated", to: "under_review" });
    expect(readEvents(log)).toEqual([
      { at: "2026-12-06", specId: "req.a", action: "create", by: "agent" },
      { at: "2026-12-06", specId: "req.a", action: "transition", by: "human", from: "generated", to: "under_review" },
    ]);
  });
  it("returns [] for a missing log and throws on a malformed line", async () => {
    dir = mkdtempSync(join(tmpdir(), "wagui-events-"));
    const log = join(dir, "events.jsonl");
    expect(readEvents(log)).toEqual([]);
    const { writeFile } = await import("node:fs/promises");
    await writeFile(log, '{"at":"2026-12-06","specId":"a","action":"create","by":"agent"}\nnot json\n');
    expect(() => readEvents(log)).toThrow(/malformed event at line 2/);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd packages/core && pnpm exec vitest run src/store/__tests__/events.test.ts`
Expected: FAIL — `Failed to load url ../events.js`.

- [ ] **Step 3: Implement**

Create `packages/core/src/store/events.ts` per the Produces contract. Use `fs.mkdirSync(dirname, { recursive: true })` and `fs.appendFileSync`. `readEvents` uses `readFileSync(..., "utf-8").split("\n")`, skipping only the trailing empty element.

- [ ] **Step 4: Run test + full suite**

Run: `cd packages/core && pnpm exec vitest run src/store/__tests__/events.test.ts && pnpm exec vitest run`
Expected: PASS (2 tests; full suite green).

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/store
git -c user.name=sensei -c user.email=sensei@local commit -m "feat(core): append-only event log for spec writes"
```

---

### Task 5: SQLite derived index (rebuildable, FTS5 search)

**Files:**
- Create: `packages/core/src/store/index-db.ts`
- Modify: `packages/core/package.json` (add dependency `better-sqlite3`, devDependency `@types/better-sqlite3`), `pnpm-workspace.yaml` (`onlyBuiltDependencies` += `better-sqlite3`)
- Test: `packages/core/src/store/__tests__/index-db.test.ts`

**Interfaces:**
- Consumes: `SpecNode`, `SpecType`, `Status` types (Task 1); `SpecFile` (Task 3); `better-sqlite3`.
- Produces `class SpecIndex`:
  - `static open(dbPath: string): SpecIndex` — mkdir parent; `new Database(dbPath)`; `PRAGMA journal_mode = WAL`; create tables if absent. On open error (corrupt file) delete the file, recreate, and retry once (derived data — safe to reset).
  - `rebuild(files: Array<{ path: string; node: SpecNode; body: string }>): void` — inside one transaction: delete all rows; insert.
  - `upsert(path: string, node: SpecNode, body: string): void`
  - `remove(id: string): void`
  - `idsByFilter(filter: { status?: Status[]; type?: SpecType[]; missingEvidence?: boolean }): string[]` — AND across dimensions; `missingEvidence: true` selects rows with zero `spec_source` rows.
  - `searchIds(text: string, limit = 20): string[]` — FTS5 query over `title` + `body`: sanitize by keeping only `[A-Za-z0-9_]` runs, joining with `" OR "`; empty result falls back to nothing (no crash).
  - `close(): void`
  - Schema: `spec(id TEXT PRIMARY KEY, file TEXT NOT NULL, type TEXT NOT NULL, status TEXT NOT NULL, nature TEXT NOT NULL, origin TEXT NOT NULL, confidence REAL NOT NULL, title TEXT NOT NULL)`; `spec_source(id TEXT, path TEXT, start_line INTEGER, end_line INTEGER, digest TEXT, certainty TEXT)`; `spec_edge(id TEXT, edge_type TEXT, to_id TEXT)`; `CREATE VIRTUAL TABLE spec_fts USING fts5(id UNINDEXED, title, body)` kept in sync inside `upsert`/`rebuild`/`remove` transactions.

- [ ] **Step 1: Add dependencies**

Run: `cd packages/core && pnpm add better-sqlite3 && pnpm add -D @types/better-sqlite3`
Then add `better-sqlite3` to `onlyBuiltDependencies` in the root `pnpm-workspace.yaml` and run `pnpm install` at repo root.
Expected: install succeeds; `node -e "require('better-sqlite3')"` from `packages/core` prints no error (prebuilt binary).

- [ ] **Step 2: Write the failing test**

```ts
import { existsSync, mkdtempSync, rmSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SpecIndex } from "../index-db.js";
import type { SpecNode } from "../../models/index.js";

let dir: string;
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

const NODE = (over: Partial<SpecNode>): SpecNode => ({
  id: "req.a", type: "requirement", ears: null, status: "generated", nature: "business",
  origin: "inferred", confidence: 0.5, title: "Alpha prorata rule", sources: [], edges: [], review: [],
  ...over,
} as SpecNode);

describe("SpecIndex", () => {
  it("rebuilds, filters, and searches", () => {
    dir = mkdtempSync(join(tmpdir(), "wagui-index-"));
    const db = join(dir, "_meta", "index.db");
    const index = SpecIndex.open(db);
    const a = NODE({});
    const b = NODE({ id: "test.a.01", type: "test-case", status: "confirmed",
      sources: [{ path: "a.c", startLine: 1, endLine: 2, digest: "sha256:x", certainty: "static" }] });
    index.rebuild([
      { path: "specs/requirements/req.a.md", node: a, body: "handles prorata activation" },
      { path: "specs/tests/test.a.01.md", node: b, body: "" },
    ]);
    expect(index.idsByFilter({ status: ["confirmed"] })).toEqual(["test.a.01"]);
    expect(index.idsByFilter({ type: ["requirement"] })).toEqual(["req.a"]);
    expect(index.idsByFilter({ missingEvidence: true })).toEqual(["req.a"]);
    expect(index.searchIds("prorata")).toContain("req.a");
    index.close();
  });
  it("deleting the db loses nothing: reopen empty, rebuild restores", () => {
    dir = mkdtempSync(join(tmpdir(), "wagui-index-"));
    const db = join(dir, "_meta", "index.db");
    const files = [{ path: "x.md", node: NODE({}), body: "body text" }];
    let index = SpecIndex.open(db);
    index.rebuild(files);
    expect(index.searchIds("body")).toEqual(["req.a"]);
    index.close();
    unlinkSync(db);
    index = SpecIndex.open(db);
    expect(index.idsByFilter({})).toEqual([]);
    index.rebuild(files);
    expect(index.searchIds("body")).toEqual(["req.a"]);
    index.close();
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `cd packages/core && pnpm exec vitest run src/store/__tests__/index-db.test.ts`
Expected: FAIL — `Failed to load url ../index-db.js`.

- [ ] **Step 4: Implement**

Create `packages/core/src/store/index-db.ts` per the Produces contract. Notes: use `db.prepare(...)` statements cached per method; FTS5 sync = delete matching `spec_fts` row then insert on every upsert/rebuild row write; corruption recovery: wrap the `new Database` + pragma + DDL in try/catch, on error `close` (if openable), `rmSync(dbPath, {force:true})`, retry once.

- [ ] **Step 5: Run test + full suite**

Run: `cd packages/core && pnpm exec vitest run src/store/__tests__/index-db.test.ts && pnpm exec vitest run`
Expected: PASS (2 tests; full suite green).

- [ ] **Step 6: Commit**

```bash
git add packages/core/package.json pnpm-lock.yaml pnpm-workspace.yaml packages/core/src/store
git -c user.name=sensei -c user.email=sensei@local commit -m "feat(core): rebuildable SQLite index with FTS5 search"
```

---

### Task 6: Citation verification for spec sources

**Files:**
- Modify: `packages/core/src/verify/citations.ts:19` — add `export` keyword to the existing `checkCitation` function (no logic change; `CitationCheck` is already exported at line 6)
- Create: `packages/core/src/verify/sources.ts`
- Test: `packages/core/src/verify/__tests__/sources.test.ts`

**Interfaces:**
- Consumes: `checkCitation(citation: Citation, repoRoot: string): CitationCheck` (now exported); types `Source` (Task 1).
- Produces:
  - `verifySpecSources(sources: Source[], repoRoot: string): CitationCheck[]` — maps each source through `checkCitation` (sources are structurally compatible with `Citation`; the extra `certainty` field is ignored).
  - `allSourcesVerified(checks: CitationCheck[]): boolean` — `checks.length > 0 && checks.every((c) => c.ok)`.
  - `SpecSourceVerdict = { specId: string; status: "verified" | "unverified"; checks: CitationCheck[] }`
  - `verifySpecNodeSources(node: { id: string; sources: Source[] }, repoRoot: string): SpecSourceVerdict`
  - `verifyStoreSpecs(nodes: Array<{ id: string; sources: Source[] }>, repoRoot: string): { verdicts: SpecSourceVerdict[]; passRate: { passed: number; total: number; rate: number } }` — `passed` counts verified nodes; `total` counts all nodes (unknown/empty-source nodes count as unverified, never excluded).

- [ ] **Step 1: Write the failing test**

Use a tmp fixture file `src/target.c` containing 3 lines. Digests come from `computeDigest` (existing, `../digest.js`).

```ts
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { computeDigest } from "../digest.js";
import { allSourcesVerified, verifySpecNodeSources, verifyStoreSpecs, verifySpecSources } from "../sources.js";
import type { Source } from "../../models/index.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "wagui-src-"));
  writeFileSync(join(root, "target.c"), "line one\nline two\nline three\n");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const SRC = (over: Partial<Source>): Source => ({ path: "target.c", startLine: 1, endLine: 2, digest: computeDigest(join(root, "target.c"), 1, 2), certainty: "static", ...over });

describe("verifySpecSources", () => {
  it("passes a good source and fails mismatched ones", () => {
    expect(allSourcesVerified(verifySpecSources([SRC({})], root))).toBe(true);
    expect(allSourcesVerified(verifySpecSources([SRC({ digest: "sha256:wrong" })], root))).toBe(false);
    expect(allSourcesVerified(verifySpecSources([SRC({ path: "gone.c" })], root))).toBe(false);
    expect(allSourcesVerified(verifySpecSources([], root))).toBe(false);
  });
  it("verdicts mark empty-source nodes unverified", () => {
    const v = verifySpecNodeSources({ id: "req.a", sources: [] }, root);
    expect(v.status).toBe("unverified");
  });
  it("store-level pass rate counts every node", () => {
    const r = verifyStoreSpecs([
      { id: "a", sources: [SRC({})] },
      { id: "b", sources: [] },
    ], root);
    expect(r.passRate).toEqual({ passed: 1, total: 2, rate: 0.5 });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd packages/core && pnpm exec vitest run src/verify/__tests__/sources.test.ts`
Expected: FAIL — `Failed to load url ../sources.js`.

- [ ] **Step 3: Implement**

Add `export` to `checkCitation` in `packages/core/src/verify/citations.ts:19`. Create `packages/core/src/verify/sources.ts` per the Produces contract (rate rounded to 4 decimals).

- [ ] **Step 4: Run test + full suite**

Run: `cd packages/core && pnpm exec vitest run src/verify/__tests__/sources.test.ts && pnpm exec vitest run`
Expected: PASS (3 tests; full suite green — the `checkCitation` export must not break existing citation tests).

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/verify
git -c user.name=sensei -c user.email=sensei@local commit -m "feat(core): citation verification for spec node sources"
```

---

### Task 7: SpecStore facade (files as truth)

**Files:**
- Create: `packages/core/src/store/store.ts`
- Test: `packages/core/src/store/__tests__/store.test.ts` (+ fixture `__tests__/fixtures/store-src/target.c` with ≥ 3 lines)

**Interfaces:**
- Consumes: Tasks 1–6 (`SpecNode`, state machine, markdown, events, `SpecIndex`, `verifySpecSources`/`allSourcesVerified`); `computeDigest`.
- Produces:
  - `SpecStoreError extends Error` with `code: "not_found" | "invalid" | "transition_rejected"`.
  - `SpecQueryFilter = { status?: Status[]; type?: SpecType[]; nature?: Nature[]; missingEvidence?: boolean }`
  - `UpsertOptions = { body?: string; by?: string; note?: string }`
  - `class SpecStore`:
    - `static open(root: string, opts?: { sourceRoot?: string }): SpecStore` — `sourceRoot` (default `root`) is where citation `path` values resolve. Creates `specs/{requirements,design,impl,tests}` and `specs/_meta` on open.
    - `readonly root: string; readonly sourceRoot: string`
    - `specPath(node: SpecNode): string` — type → dir: `requirement|constraint → requirements`, `design-decision → design`, `impl-note → impl`, `test-case → tests`; file `<id>.md`.
    - `list(): SpecFile[]` — reads all `specs/**/*.md`; any invalid file throws with its path in the message (fail loudly).
    - `get(id: string): SpecFile | undefined`
    - `query(filter: SpecQueryFilter): SpecNode[]` — via index `idsByFilter` when the db exists, else full scan (identical results).
    - `search(text: string, limit?: number): SpecNode[]` — FTS via index when present, else case-insensitive substring on `id` + `title` + body.
    - `upsert(node: SpecNode, opts?: UpsertOptions): { created: boolean }` — validates: every `edge.to` exists in the store or equals `node.id` (else `SpecStoreError("invalid", ...)` containing `unknown edge target`); if the id exists and status changes, the change must pass `canTransition` with a context computed by verifying sources against `sourceRoot` (else `transition_rejected`); if `node.status === "confirmed"` and not all sources verified → `transition_rejected` with reason `unverified_sources`/`no_sources`. Writes atomically (tmp file + `renameSync`); appends event `create` or `update`/`transition`; auto-appends a `ReviewEvent` to `node.review` (`at` = today `YYYY-MM-DD`, `by` = `opts.by ?? "agent"`, action `create` on first write, `transition` when status changed, else `edit`; `note` = `opts.note`). Idempotent: re-upserting the same id updates, never duplicates.
    - `transition(id: string, to: Status, opts?: { by?: string; note?: string }): void` — loads node, computes context (sourceCount, allSourcesVerified via `verifySpecSources`, edges, review + pending event), `canTransition` or throw `transition_rejected`; persists new status + review event + log event with `from`/`to`.
    - `link(id: string, edge: Edge): void` / `unlink(id: string, edge: Edge): void` — `edge.to` must exist; dedupe on link; event `link`.
    - `note(id: string, entry: { by?: string; note: string; action?: ReviewAction }): void` — appends to `node.review` + event log.
    - `counts(): { total: number; byStatus: Record<Status, number>; byType: Record<SpecType, number>; unknownCount: number }` — every status and type key present even at 0; `unknownCount` mirrors `byStatus.unknown` (reports must never filter unknown out).
    - `rebuildIndex(): void` — rescan files, rebuild db, and write `specs/_graph/graph.json` = `{ generatedAt, nodes: [{ id, type, status, edges }] }`.
    - `close(): void`

- [ ] **Step 1: Write the failing test**

Cover every row of Review Focus that this task owns. Test sketch (exact asserts in the file):

```ts
// setup: tmp storeRoot + sourceRoot containing fixtures/store-src/target.c
// VALID node factory: id "req.demo", status "generated", sources [] unless overridden

it("creates spec files and events on upsert", () => {
  const { created } = store.upsert(NODE({}));
  expect(created).toBe(true);
  expect(existsSync(join(store.root, "specs/requirements/req.demo.md"))).toBe(true);
  expect(readEvents(join(store.root, "specs/_meta/events.jsonl"))).toHaveLength(1);
  expect(store.get("req.demo")!.node.review[0].action).toBe("create");
});
it("re-upserting the same id updates without duplicating (idempotent rerun)", () => {
  store.upsert(NODE({})); const r = store.upsert(NODE({ title: "New title" }));
  expect(r.created).toBe(false);
  expect(store.get("req.demo")!.node.title).toBe("New title");
  expect(store.get("req.demo")!.node.review).toHaveLength(2);
});
it("rejects edges to unknown ids", () => {
  expect(() => store.upsert(NODE({ edges: [{ type: "satisfies", to: "req.ghost" }] })))
    .toThrow(SpecStoreError); // message contains "unknown edge target"
});
it("rejects confirmed without verified sources and accepts with them", () => {
  expect(() => store.upsert(NODE({ status: "confirmed", sources: [] }))).toThrow(/unverified_sources|no_sources|transition_rejected/i);
  const good = NODE({ status: "under_review", sources: [goodSource()] });
  store.upsert(good);
  store.transition("req.demo", "confirmed"); // sources verified against sourceRoot
  expect(store.get("req.demo")!.node.status).toBe("confirmed");
});
it("enforces the state machine on transition", () => {
  store.upsert(NODE({}));
  expect(() => store.transition("req.demo", "confirmed")).toThrow(SpecStoreError); // illegal from generated
  store.transition("req.demo", "under_review");
  expect(store.get("req.demo")!.node.status).toBe("under_review");
});
it("requires successor edge + review for superseded", () => {
  /* drive req.demo to confirmed with verified sources, upsert req.repl, then: */
  expect(() => store.transition("req.demo", "superseded", { note: "replaced" })).toThrow(SpecStoreError);
  store.link("req.demo", { type: "supersedes", to: "req.repl" });
  store.transition("req.demo", "superseded", { note: "replaced" });
  expect(store.get("req.demo")!.node.status).toBe("superseded");
});
it("query fallback: deleting index.db changes nothing observable", () => {
  /* upsert 3 nodes; rm index.db; query + search still return correct results */
});
it("counts report unknown separately and never filter it", () => {
  store.upsert(NODE({ id: "req.k1" }));
  store.upsert(NODE({ id: "unknown.demo", status: "unknown", title: "no evidence yet" }));
  const c = store.counts();
  expect(c.total).toBe(2);
  expect(c.byStatus.unknown).toBe(1);
  expect(c.unknownCount).toBe(1);
  expect(store.query({}).map((n) => n.id)).toContain("unknown.demo");
});
it("leaves no temp files behind after upserts", () => {
  /* after several upserts, no *.tmp-* files under specs/ */
});
```

`goodSource()` = `{ path: "target.c", startLine: 1, endLine: 2, digest: computeDigest(join(sourceRoot, "target.c"), 1, 2), certainty: "static" }`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd packages/core && pnpm exec vitest run src/store/__tests__/store.test.ts`
Expected: FAIL — `Failed to load url ../store.js`.

- [ ] **Step 3: Implement**

Create `packages/core/src/store/store.ts`. Implementation notes:
- In-memory map `id -> { path, node, body }` loaded lazily on first access after `open` (files are truth; the map is a cache).
- Atomic write: `writeFileSync(path + ".tmp-" + process.pid, text)` then `renameSync`.
- Index handling: open `specs/_meta/index.db` via `SpecIndex` if present or on first `rebuildIndex`; when absent, `query`/`search` fall back to the in-memory map (never throw on missing index).
- `counts()` builds `byStatus`/`byType` from the full node list, initializing every enum key to 0.
- Upsert status-change path: when existing and new status differ, treat as transition: run `canTransition(existing.status, node.status, ctx)` where ctx uses the NEW node's sources/edges/review plus the pending event; reject with `SpecStoreError(msg, "transition_rejected")`.

- [ ] **Step 4: Run test + full suite**

Run: `cd packages/core && pnpm exec vitest run src/store/__tests__/store.test.ts && pnpm exec vitest run`
Expected: PASS (≈9 tests; full suite green).

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/store packages/core/src/verify
git -c user.name=sensei -c user.email=sensei@local commit -m "feat(core): SpecStore facade with state machine, event log, and derived index"
```

---

### Task 8: Repository scan (generic, incremental)

**Files:**
- Create: `packages/core/src/facts/scan.ts`
- Test: `packages/core/src/facts/__tests__/scan.test.ts`

**Interfaces:**
- Consumes: `languagesForFile`, `extractFacts` (Phase 0 Task 9); `parseSpecNode`-style validation not needed; node `fs`, `crypto`.
- Produces:
  - `ScanOptions = { repoRoot: string; outPath?: string; incremental?: boolean; excludeDirs?: string[] }` — default excludes: `.git`, `node_modules`, `dist`, `build`, `specs`, `facts`, `.wagui`, plus `excludeDirs`.
  - `ScanResult = { fileCount: number; factCount: number; byLanguage: Record<string, number>; byKind: Record<string, number>; cached: number; outPath: string }`
  - `scanRepo(opts: ScanOptions): ScanResult` — walk `repoRoot` (skip excluded dirs by name at any depth); for each file with a registered extension run `extractFacts(absPath, repoRoot, spec)`; write `{ generatedAt, fileCount, facts }` to `outPath` (default `<repoRoot>/facts/facts.json`, mkdir parent).
  - Incremental cache at `<dirname(outPath)>/.scan-cache.json`: `{ [relPath]: { sha256: string; facts: FactNode[] } }` keyed by full-file SHA-256; on `incremental: true`, unchanged files reuse cached facts (counted in `cached`); changed/new files re-extract. Cache is written after every run.
  - `loadFacts(outPath: string): { generatedAt: string; fileCount: number; facts: FactNode[] }` — throws with a clear message on missing/invalid file.

- [ ] **Step 1: Write the failing test**

Fixture: `__tests__/fixtures/scan-repo/` containing `sample.c` (≥ 2 functions), `sub/sample.py` (≥ 1 function), `node_modules/junk.c` (must be skipped), `readme.txt` (ignored).

```ts
it("scans registered languages and skips excluded dirs", () => {
  const r = scanRepo({ repoRoot: FIXTURE, outPath: join(out, "facts.json") });
  expect(r.fileCount).toBe(2);
  expect(r.byLanguage.c).toBeGreaterThanOrEqual(1);
  expect(r.byLanguage.python).toBeGreaterThanOrEqual(1);
  expect(r.byKind.function).toBeGreaterThanOrEqual(3);
  expect(loadFacts(join(out, "facts.json")).facts.length).toBe(r.factCount);
});
it("incremental rerun reuses cache; edited file re-extracts", () => {
  scanRepo({ repoRoot: FIXTURE, outPath, incremental: true }); // cached: 0
  const second = scanRepo({ repoRoot: FIXTURE, outPath, incremental: true });
  expect(second.cached).toBe(2);
  appendFileSync(join(FIXTURE, "sample.c"), "\nint extra_fn(void) { return 1; }\n");
  const third = scanRepo({ repoRoot: FIXTURE, outPath, incremental: true });
  expect(third.cached).toBe(1); // sample.c re-extracted, sample.py cached
});
```

(`out` and a writable copy of the fixture are mkdtemp'd per test; never mutate the checked-in fixture — copy it.)

- [ ] **Step 2: Run test to verify it fails**

Run: `cd packages/core && pnpm exec vitest run src/facts/__tests__/scan.test.ts`
Expected: FAIL — `Failed to load url ../scan.js`.

- [ ] **Step 3: Implement**

Create `packages/core/src/facts/scan.ts` per the Produces contract. Walk with `readdirSync(dir, { withFileTypes: true })` recursion; relative paths use POSIX separators.

- [ ] **Step 4: Run test + full suite**

Run: `cd packages/core && pnpm exec vitest run src/facts/__tests__/scan.test.ts && pnpm exec vitest run`
Expected: PASS (2 tests; full suite green).

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/facts
git -c user.name=sensei -c user.email=sensei@local commit -m "feat(core): incremental repository scan producing the facts denominator"
```

---

### Task 9: External extractor protocol + example extractor

**Files:**
- Modify: `packages/core/src/models/facts.ts` — add `"annotation"` to the `FactNodeSchema` kind enum
- Create: `packages/core/src/facts/external.ts`
- Create: `packages/core/src/facts/extractors/annotation.ts`
- Create: `packages/core/src/facts/extractors/annotation-cli.ts`
- Create: `packages/core/src/facts/__tests__/fixtures/todo.c`
- Test: `packages/core/src/facts/__tests__/external.test.ts`

**Interfaces:**
- Consumes: `FactNodeSchema`, `parseFacts`; `computeDigest`; `ExtractorManifest` below; `child_process.spawnSync`.
- Produces:
  - `ExtractorManifestSchema` = `{ name: string(min 1), languages: string[](min 1), command: string(min 1), args: string[] default [], description: string(default "") }`; type `ExtractorManifest`.
  - `runExtractor(manifest: ExtractorManifest, opts: { repoRoot: string; files: string[] }): FactNode[]` — `spawnSync(manifest.command, manifest.args, { input: JSON.stringify({ repoRoot, files }), encoding: "utf-8" })`; non-zero exit or unparseable/invalid stdout throws `Error("extractor <name> failed: <stderr|message>")`; stdout is validated with `parseFacts`.
  - Example extractor logic `extractAnnotations(content: string, relPath: string, absPath: string): FactNode[]` — each line matching `/\/\*\s*wagui:\s*(.+?)\s*\*\//` produces a fact `{ id: "annotation:<sha256(text+relPath+line).slice(0,12)>:<line>", kind: "annotation", name: <text>, file: relPath, startLine: line, endLine: line, digest: computeDigest(absPath, line, line) }`.
  - `annotation-cli.ts` — stdio entry: read stdin JSON `{ repoRoot, files }`, run `extractAnnotations` per `.c`/`.h` file, print `JSON.stringify(facts)` to stdout. Not imported by tests directly; tested through `runExtractor`.

- [ ] **Step 1: Write the failing test**

Fixture `todo.c`:

```c
/* wagui: session timeout is 30 minutes */
int session_timeout(void) { return 1800; }
/* wagui: retry backoff doubles on failure */
```

```ts
it("runs the example annotation extractor through the protocol", () => {
  const manifest = ExtractorManifestSchema.parse({
    name: "annotation", languages: ["c"],
    command: process.execPath,
    args: [fileURLToPath(new URL("../extractors/annotation-cli.ts", import.meta.url))],
    description: "example: wagui comment annotations",
  });
  // tests execute the CLI through tsx: command = process.execPath of the test runner is fine,
  // but simplest is command: "pnpm", args: ["exec", "tsx", <cli path>] — choose whichever runs
  // cleanly in vitest; the manifest shape is what is under test.
  const facts = runExtractor(manifest, { repoRoot: FIXTURE_DIR, files: [join(FIXTURE_DIR, "todo.c")] });
  expect(facts.length).toBe(2);
  expect(facts.every((f) => f.kind === "annotation")).toBe(true);
  expect(facts[0].digest).toMatch(/^sha256:/);
});
it("fails loudly when the extractor command is broken", () => {
  expect(() => runExtractor({ name: "broken", languages: ["c"], command: "false", args: [] },
    { repoRoot: "/tmp", files: [] })).toThrow(/extractor broken failed/);
});
```

Also add one assertion to the existing facts model test that `"annotation"` is a valid kind.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd packages/core && pnpm exec vitest run src/facts/__tests__/external.test.ts`
Expected: FAIL — `Failed to load url ../external.js`.

- [ ] **Step 3: Implement**

Add `"annotation"` to the kind enum in `models/facts.ts`. Create `external.ts` and the two extractor files per the Produces contract. For the CLI, since plain `node` cannot run TypeScript, the manifest used in tests invokes it via tsx (`command: "pnpm"`, `args: ["exec", "tsx", <abs cli path>]`); document this in the extractor file header.

- [ ] **Step 4: Run test + full suite**

Run: `cd packages/core && pnpm exec vitest run src/facts/__tests__/external.test.ts && pnpm exec vitest run`
Expected: PASS (3 tests incl. the model assertion; full suite green).

- [ ] **Step 5: Commit**

```bash
git add packages/core/src
git -c user.name=sensei -c user.email=sensei@local commit -m "feat(core): external extractor protocol with example annotation extractor"
```

---

### Task 10: MCP server package (`@wagui/mcp`, 11 tools)

**Files:**
- Create: `packages/mcp/package.json`, `packages/mcp/tsconfig.json`, `packages/mcp/tsconfig.build.json`, `packages/mcp/vitest.config.ts`
- Modify: `packages/core/package.json` (add `"exports": { ".": "./dist/index.js" }`, `"types": "./dist/index.d.ts"`, scripts: `"typecheck": "tsc --noEmit"`, change `"build"` to `"tsc -p tsconfig.build.json"`), create `packages/core/tsconfig.build.json`, create `packages/core/src/index.ts`
- Create: `packages/mcp/src/server.ts`, `packages/mcp/src/index.ts`
- Test: `packages/mcp/src/__tests__/server.test.ts`

**Interfaces:**
- Consumes: `@wagui/core` public entry — `packages/core/src/index.ts` re-exports `./models/index.js`, `./verify/digest.js`, `./verify/citations.js`, `./verify/sources.js`, `./facts/languages.js`, `./facts/scan.js`, `./store/store.js`, `./store/index-db.js`, `./store/events.js`, `./store/markdown.js`, `./store/state-machine.js`; `@modelcontextprotocol/sdk` (`McpServer`, `StdioServerTransport`, `Client`, `InMemoryTransport`, `McpError`-free error style: tool errors returned as `{ isError: true, content: [{ type: "text", text }] }`).
- Produces:
  - `createWaguiServer(): McpServer` — registers exactly these 11 tools (names and input fields are the contract):
    1. `wg_store_open { root: string }` → `{ ok, specCount }` (opens/caches `SpecStore` in a module-level `Map<root, SpecStore>`)
    2. `wg_spec_get { id: string }` → node JSON
    3. `wg_spec_query { status?: string[], type?: string[], nature?: string[], missingEvidence?: boolean }` → node JSON array
    4. `wg_spec_search { query: string, limit?: number }` → node JSON array
    5. `wg_spec_upsert { node: object, body?: string, by?: string, note?: string }` → `{ created }`
    6. `wg_spec_transition { id: string, to: string, by?: string, note?: string }` → `{ ok }`
    7. `wg_spec_link { id: string, edge: { type: string, to: string }, remove?: boolean }` → `{ ok }`
    8. `wg_spec_note { id: string, by?: string, note: string }` → `{ ok }`
    9. `wg_scan { root: string, incremental?: boolean }` → `ScanResult`
    10. `wg_reverse_report { root: string }` → `{ counts, unknownIds: string[], passRate }` (counts from `store.counts()`; unknownIds = ids with status `unknown`; passRate from `verifyStoreSpecs` over all nodes — unknown nodes count as unverified, never excluded)
    11. `wg_verify_citations { root: string }` → `{ verdicts, passRate }`
    - Tools 2–8 resolve the store from the module-level map keyed by the `root` most recently opened (error `call wg_store_open first` when none); thin handlers only — every validation lives in core.
  - `packages/mcp/src/index.ts` — stdio entry: `const server = createWaguiServer(); await server.connect(new StdioServerTransport());` plus a stderr line `[wagui-mcp] listening on stdio`.
  - `packages/core/tsconfig.build.json` — extends the existing core tsconfig, adds `"outDir": "dist", "declaration": true, "rootDir": "src"`, excludes tests/fixtures.

- [ ] **Step 1: Add the package and dependencies**

Create `packages/mcp/package.json`:

```json
{
  "name": "@wagui/mcp",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": { "build": "tsc -p tsconfig.build.json", "test": "vitest run", "typecheck": "tsc --noEmit" },
  "dependencies": { "@modelcontextprotocol/sdk": "^1.0.0", "@wagui/core": "workspace:*", "zod": "^3.23.0" },
  "devDependencies": { "@types/node": "^22.0.0", "tsx": "^4.0.0", "typescript": "^5.5.0", "vitest": "^2.0.0" }
}
```

Run `pnpm install` at repo root (workspace glob `packages/*` picks it up). Then add the core build config + `packages/core/src/index.ts` re-exports and run `pnpm --filter @wagui/core build && node -e "import('@wagui/core').then(m => console.log(typeof m.SpecStore))"` → prints `function`.

- [ ] **Step 2: Write the failing test**

`server.test.ts` uses `InMemoryTransport.createLinkedPair()`: connect a `Client` to `createWaguiServer()`. Fixture: tmp repo with `target.c` + tmp store root.

```ts
it("lists exactly the 11 wg_ tools", async () => {
  const { tools } = await client.listTools();
  expect(tools.map((t) => t.name).sort()).toEqual([
    "wg_reverse_report", "wg_scan", "wg_spec_get", "wg_spec_link", "wg_spec_note",
    "wg_spec_query", "wg_spec_search", "wg_spec_transition", "wg_spec_upsert",
    "wg_store_open", "wg_verify_citations",
  ].sort());
});
it("end-to-end: open, upsert, query, transition, verify, report", async () => {
  await call("wg_store_open", { root: storeRoot });
  await call("wg_spec_upsert", { node: { ...NODE, status: "under_review", sources: [goodSource()] }, by: "agent" });
  expect((await callJson("wg_spec_get", { id: "req.demo" })).status).toBe("under_review");
  await call("wg_spec_transition", { id: "req.demo", to: "confirmed", by: "human" });
  const report = await callJson("wg_reverse_report", { root: storeRoot });
  expect(report.counts.total).toBe(1);
  expect(report.passRate.rate).toBe(1);
});
it("returns tool errors instead of crashing", async () => {
  const res = await call("wg_spec_get", { id: "req.ghost" });
  expect(res.isError).toBe(true);
  expect(res.content[0].text).toMatch(/not found|not_found/i);
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `cd packages/mcp && pnpm exec vitest run`
Expected: FAIL — `Failed to load url ./server.js` (or unresolved `@wagui/core` if Step 1 skipped).

- [ ] **Step 4: Implement**

Create `server.ts` (tool registrations; each handler: zod-parse input → core call → `JSON.stringify` result as text content; catch `SpecStoreError`/`Error` → `isError` result) and `index.ts` (stdio entry). Keep `server.ts` under ~250 lines; no business logic.

- [ ] **Step 5: Run test + full workspace suite**

Run: `cd packages/mcp && pnpm exec vitest run && cd ../.. && pnpm -r test`
Expected: PASS (3 tests; all workspaces green).

- [ ] **Step 6: Commit**

```bash
git add packages/mcp packages/core
git -c user.name=sensei -c user.email=sensei@local commit -m "feat(mcp): stdio MCP server exposing 11 wg_ tools"
```

---

### Task 11: Pi wiring — registerMcpServer, wg-reverse skill, build pipeline

**Files:**
- Modify: `extensions/wagui/index.ts` (register the MCP server), root `package.json` (scripts: `"build": "pnpm --filter @wagui/core build && pnpm --filter @wagui/mcp build"`), `scripts/setup.sh` (run `pnpm build` after install), `scripts/verify-env.sh` (check `packages/mcp/dist/index.js` exists after build), `README.md` (Phase 1 section: tool table, wg-reverse usage)
- Create: `skills/wg-reverse/SKILL.md`

**Interfaces:**
- Consumes: `pi.registerMcpServer(name, config)` from `@earendil-works/pi-coding-agent` (type-only import, same pattern as the Phase 0 stub); `packages/mcp/dist/index.js` (built).
- Produces:
  - Extension registers server name `"wagui"` with `{ command: process.execPath, args: [<abs path to packages/mcp/dist/index.js>] }`, path derived via `fileURLToPath(new URL("../../packages/mcp/dist/index.js", import.meta.url))`; keeps the existing `session_start` notify; registration wrapped in try/catch that logs `[wagui] mcp registration failed: <msg>` without breaking the extension.
  - `skills/wg-reverse/SKILL.md` — frontmatter `name: wg-reverse` + description; playbook body: (1) `wg_scan` the module's directory to build the facts denominator; (2) mine ONE module at a time (read source within the module's line budget, generate EARS candidates citing facts verbatim — path/startLine/endLine copied from facts, digest from facts, never invented); (3) classify three states: evidence-backed → `under_review` (`origin: inferred`), explicit doc/comment evidence → `under_review` (`origin: explicit`), no evidence → `unknown` (kept, never dropped); (4) persist ONLY via `wg_spec_upsert` / `wg_spec_transition` (iron rule: never write `specs/` files directly); (5) `confirmed` is a human decision after review — the skill proposes, never self-confirms; (6) finish with `wg_reverse_report` and present unknown counts separately.

- [ ] **Step 1: Implement extension + build wiring**

Apply the modifications above. Run `pnpm build` → both `packages/core/dist/index.js` and `packages/mcp/dist/index.js` exist.

- [ ] **Step 2: Verify the MCP server over real stdio**

```bash
(printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"smoke","version":"0"}}}' \
 '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
 '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'; sleep 1) \
  | node packages/mcp/dist/index.js 2>/dev/null | tail -1
```

Expected: JSON-RPC response for id 2 whose `tools` array contains all 11 `wg_` names; stderr shows `[wagui-mcp] listening on stdio`.

- [ ] **Step 3: Verify the extension loads and registers the server**

Run: `timeout 120 pi -e ./extensions/wagui/index.ts --no-session --mode json -p "Reply with exactly: OK"`
Expected: exit 0; log contains `[wagui] extension loaded`; no registration errors.

- [ ] **Step 4: Update README**

Add a Phase 1 section: what the store is, the 11 tools in a table, `wg-reverse` skill usage, and the note that the project must be trusted (`pi config` / `--approve`) for project-local MCP registration.

- [ ] **Step 5: Commit**

```bash
git add extensions skills README.md package.json scripts
git -c user.name=sensei -c user.email=sensei@local commit -m "feat: register wagui MCP server in pi package and add wg-reverse skill"
```

---

### Task 12: Acceptance run A — GNU sed core subset, ≥ 200 classified items

**Files:**
- Create: `spike/scripts/upsert-candidates.ts` (batch writer over the store API)
- Create: `spike/runs/phase1/sed/` (store root: `specs/`, `facts/`, `batches/`)
- Modify: root `.gitignore` (ignore `spike/runs/phase1/*/specs/` and `spike/runs/phase1/*/facts/`; keep `batches/` and reports tracked)
- Create: `spike/runs/phase1/verify-log.md` (numbers)

**Interfaces:**
- Consumes: `SpecStore` (Task 7), `scanRepo` (Task 8), `verifyStoreSpecs` (Task 6); the `wg-reverse` playbook (Task 11) as the mining procedure.
- Produces:
  - `upsert-candidates.ts` CLI: `tsx spike/scripts/upsert-candidates.ts <storeRoot> <sourceRoot> <candidates.json> [--limit N] [--dry-run]` — parses the array with `parseSpecNode` per item, calls `store.upsert(node, { by: "agent" })`, prints per-item result lines and a summary `{ created, updated, failed: [{ id, message }] }`; exit 1 if any item failed schema validation (store-level rejections like transition rules are reported, not hidden). `--limit` supports the interruption test in Task 13.
  - Sed store at `spike/runs/phase1/sed/` with `sourceRoot = spike/targets/sed` (citation paths relative to that root, e.g. `sed/execute.c`).

- [ ] **Step 1: Write and smoke-test the batch writer**

Implement `upsert-candidates.ts`. Smoke test on a throwaway tmp store with one hand-written candidate (valid + one invalid id) → expect `created: 1, failed: 1` and exit 1.

- [ ] **Step 2: Scan the sed subset**

Core subset modules (per spec §10 "GNU sed core subset"): `spike/targets/sed/sed/{sed.c, execute.c, compile.c, input.c, output.c, str-buffer.c, routine.c, advance.c, prog.c}`. Run scan restricted to these files (scanRepo over `spike/targets/sed` then filter, or scanRepo with `excludeDirs` for the rest — document the choice in verify-log.md) → `spike/runs/phase1/sed/facts/facts.json`.

- [ ] **Step 3: Mine and upsert in batches until total ≥ 200**

Host-model loop following `wg-reverse`: per module, read the facts, generate EARS SpecNodes (sources cite facts verbatim with digests from facts.json), write `spike/runs/phase1/sed/batches/<module>.json`, upsert via the CLI. Checkpoint every batch (`counts()`); when `counts().total >= 200` stop. Statuses: mined-with-evidence items enter as `under_review`; leave `confirmed` for the human review pass (do NOT self-confirm).

- [ ] **Step 4: Verify citations 100%**

Run `wg_verify_citations` equivalent (tsx script or MCP via pi): every node's sources must pass. Expected: `passRate.rate === 1`. Any failure: fix the candidate's citation (path/lines/digest from facts) and re-upsert.

- [ ] **Step 5: Record numbers + commit**

Write `spike/runs/phase1/verify-log.md`: module list, facts denominator, items per status (unknown listed separately), citation pass rate, scan stats. Commit:

```bash
git add spike/scripts spike/runs/phase1/verify-log.md spike/runs/phase1/sed/batches .gitignore
git -c user.name=sensei -c user.email=sensei@local commit -m "test(phase1): sed core subset acceptance run (>=200 items, citations verified)"
```

---

### Task 13: Acceptance run B — cJSON one session + interruption safety + Phase 1 report

**Files:**
- Create: `spike/runs/phase1/cjson/` (store root), `spike/runs/phase1/cjson/batches/`
- Modify: `spike/runs/phase1/verify-log.md` (cJSON section)
- Create: `spike/REPORT-phase1.md`

**Interfaces:**
- Consumes: everything from Tasks 7–12; `SpecStore.rebuildIndex`, `search`.
- Produces: cJSON store + acceptance numbers + `spike/REPORT-phase1.md` (exit-criteria checklist with measured values).

- [ ] **Step 1: Full cJSON scan + store**

`scanRepo` over `spike/targets/cjson` (all 76 files) → `spike/runs/phase1/cjson/facts/facts.json`. Open store `spike/runs/phase1/cjson` with `sourceRoot = spike/targets/cjson`.

- [ ] **Step 2: Mine cJSON within this session**

Batches per source file (`cJSON.c`, `cJSON_Utils.c`, plus headers where evidence exists). Upsert all batches. Target: every module mined in this session (spec §10 exit criterion "the whole cJSON project completes within a single session").

- [ ] **Step 3: Interruption / rerun safety test**

1. Upsert only the first half of one batch with `--limit` → record `counts()`.
2. "Interrupt": discard the run (no rollback needed) and rerun the FULL batch via the CLI.
3. Assert: re-run items report `updated` (not `created`), `counts().total` unchanged from expectation, review history length grew only by the documented events, and no `*.tmp-*` files remain.
4. Delete `specs/_meta/index.db`; `wg_spec_search` still returns results (fallback); `rebuildIndex()` restores FTS.
Record all four assertions in verify-log.md.

- [ ] **Step 4: Verify + report**

Run citation verification over the cJSON store → expect rate 1 (fix candidates otherwise). Write `spike/REPORT-phase1.md`:
- Exit criteria table: sed subset ≥ 200 items (measured), all citations mechanically verified (rate), unknown counts correct (unknown listed separately), interrupted reruns lose no state (4 assertions), cJSON completed in one session.
- Carry items to Phase 2 (e.g., `wg_reverse_run` orchestration, budget ledger, drift checks).

- [ ] **Step 5: Commit + task-done**

```bash
git add spike/runs/phase1 spike/REPORT-phase1.md
git -c user.name=sensei -c user.email=sensei@local commit -m "test(phase1): cJSON single-session acceptance and interruption safety"
```

Then record via the executing-plans task-done script with the plan file path, task number 13, base SHA of Task 12's commit, and test command `pnpm -r test`. Present `spike/REPORT-phase1.md` to the owner and wait for review before Phase 2 planning.

---

## Out of scope for this plan (Phase 2+, tracked in spec §10)

`wg_reverse_run` orchestration, budget ledger (`.wagui/` checkpoints beyond the scan cache), `wg_check_drift`, semantic search embeddings, multi-target queueing, and the pi gallery packaging. Builder-freedom items deferred per spec §11: exact FTS5 tokenization tuning, MCP process model beyond single stdio instance, test file organization beyond the layout above.
