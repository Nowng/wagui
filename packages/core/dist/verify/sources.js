import { checkCitation } from "./citations.js";
/** Verify every source of a spec node against the repository. */
export function verifySpecSources(sources, repoRoot) {
    return sources.map((source) => checkCitation(source, repoRoot));
}
/** True only when at least one source exists and all of them verify. */
export function allSourcesVerified(checks) {
    return checks.length > 0 && checks.every((c) => c.ok);
}
export function verifySpecNodeSources(node, repoRoot) {
    const checks = verifySpecSources(node.sources, repoRoot);
    return { specId: node.id, status: allSourcesVerified(checks) ? "verified" : "unverified", checks };
}
/**
 * Store-level pass rate. Every node counts; nodes with no sources count as
 * unverified (unknown discipline — they are never silently excluded).
 */
export function verifyStoreSpecs(nodes, repoRoot) {
    const verdicts = nodes.map((node) => verifySpecNodeSources(node, repoRoot));
    const total = verdicts.length;
    const passed = verdicts.filter((v) => v.status === "verified").length;
    const rate = total === 0 ? 0 : Math.round((passed / total) * 10000) / 10000;
    return { verdicts, passRate: { passed, total, rate } };
}
