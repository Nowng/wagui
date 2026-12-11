import type { Edge, ReviewEvent, Status } from "../models/index.js";
/** Allowed status transitions (spec §6.2). superseded and deleted are terminal. */
export declare const LEGAL_TRANSITIONS: Record<Status, readonly Status[]>;
export type TransitionRejection = "no_sources" | "unverified_sources" | "missing_successor_edge" | "missing_review_event" | "illegal_transition";
export type TransitionContext = {
    sourceCount: number;
    allSourcesVerified: boolean;
    edges: Edge[];
    review: ReviewEvent[];
};
/**
 * Pure gate check for a status transition.
 * Order: legality first, then the confirmation and retirement gates.
 */
export declare function canTransition(from: Status, to: Status, ctx: TransitionContext): {
    ok: true;
} | {
    ok: false;
    reason: TransitionRejection;
};
