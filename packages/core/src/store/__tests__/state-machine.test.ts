import { describe, expect, it } from "vitest";
import { canTransition, LEGAL_TRANSITIONS } from "../state-machine.js";

const CTX = { sourceCount: 1, allSourcesVerified: true, edges: [], review: [] };

describe("canTransition", () => {
  it("allows the legal generated -> under_review -> confirmed path", () => {
    expect(canTransition("generated", "under_review", CTX)).toEqual({ ok: true });
    expect(canTransition("under_review", "confirmed", CTX)).toEqual({ ok: true });
  });

  it("rejects confirmed with zero or unverified sources", () => {
    expect(canTransition("under_review", "confirmed", { ...CTX, sourceCount: 0 })).toEqual({
      ok: false,
      reason: "no_sources",
    });
    expect(canTransition("under_review", "confirmed", { ...CTX, allSourcesVerified: false })).toEqual({
      ok: false,
      reason: "unverified_sources",
    });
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