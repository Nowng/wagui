/** Deterministic 32-bit string hash (xmur3). */
function xmur3(str) {
    let h = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i++) {
        h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
        h = (h << 13) | (h >>> 19);
    }
    return () => {
        h = Math.imul(h ^ (h >>> 16), 2246822507);
        h = Math.imul(h ^ (h >>> 13), 3266489909);
        h ^= h >>> 16;
        return h >>> 0;
    };
}
/** Deterministic PRNG (mulberry32) — same seed yields the same sequence. */
function mulberry32(a) {
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
/**
 * Deterministic stratified sample for fidelity review.
 *
 * Groups nodes by module (full first-source path — per-file stratification so
 * every file is represented evenly), shuffles each group with a seeded PRNG,
 * then round-robins across groups so no module is over-represented. The same (nodes, seed) always yields the same ids, so a
 * review session can rerun the identical sample.
 */
export function sampleForReview(nodes, opts = {}) {
    const seed = opts.seed ?? "<unset>";
    const requested = opts.sample ?? Math.max(20, Math.ceil(0.1 * nodes.length));
    if (requested <= 0 || nodes.length === 0) {
        return { ids: [], seed, requested };
    }
    const groups = new Map();
    for (const node of nodes) {
        const path = node.sources[0]?.path ?? "";
        const module = path === "" ? "." : path;
        const bucket = groups.get(module);
        if (bucket)
            bucket.push(node.id);
        else
            groups.set(module, [node.id]);
    }
    const rand = mulberry32(xmur3(seed)());
    const shuffled = [...groups.entries()].map(([module, ids]) => {
        for (let i = ids.length - 1; i > 0; i--) {
            const j = Math.floor(rand() * (i + 1));
            [ids[i], ids[j]] = [ids[j], ids[i]];
        }
        return [module, ids];
    });
    // Stable module order across runs: group insertion order depends on node
    // order, which is stable for a given store; sort for safety.
    shuffled.sort(([a], [b]) => a.localeCompare(b));
    const ids = [];
    const cursors = new Map(shuffled.map(([module]) => [module, 0]));
    while (ids.length < Math.min(requested, nodes.length)) {
        let added = false;
        for (const [module, group] of shuffled) {
            const idx = cursors.get(module);
            if (idx < group.length) {
                ids.push(group[idx]);
                cursors.set(module, idx + 1);
                added = true;
                if (ids.length >= Math.min(requested, nodes.length))
                    break;
            }
        }
        if (!added)
            break; // every group exhausted
    }
    return { ids, seed, requested };
}
