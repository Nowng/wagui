/** Allowed status transitions (spec §6.2). superseded and deleted are terminal. */
export const LEGAL_TRANSITIONS = {
    generated: ["under_review", "unknown", "deleted"],
    under_review: ["confirmed", "generated", "unknown", "deleted"],
    confirmed: ["superseded", "under_review"],
    unknown: ["under_review", "deleted"],
    superseded: [],
    deleted: [],
};
/**
 * Pure gate check for a status transition.
 * Order: legality first, then the confirmation and retirement gates.
 */
export function canTransition(from, to, ctx) {
    if (!LEGAL_TRANSITIONS[from].includes(to)) {
        return { ok: false, reason: "illegal_transition" };
    }
    if (to === "confirmed") {
        if (ctx.sourceCount === 0)
            return { ok: false, reason: "no_sources" };
        if (!ctx.allSourcesVerified)
            return { ok: false, reason: "unverified_sources" };
    }
    if (to === "superseded" || to === "deleted") {
        if (!ctx.edges.some((e) => e.type === "supersedes")) {
            return { ok: false, reason: "missing_successor_edge" };
        }
        if (ctx.review.length === 0) {
            return { ok: false, reason: "missing_review_event" };
        }
    }
    return { ok: true };
}
