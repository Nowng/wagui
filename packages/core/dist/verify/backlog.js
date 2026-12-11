import { computeCoverage } from "./coverage.js";
export function planMining(facts, nodes, opts) {
    const batchSize = opts?.batchSize ?? 40;
    const gaps = computeCoverage(facts, nodes).gaps;
    const byPath = new Map();
    for (const gap of gaps) {
        const list = byPath.get(gap.path) ?? [];
        list.push(gap);
        byPath.set(gap.path, list);
    }
    const batches = [];
    let index = 0;
    for (const file of [...byPath.keys()].sort()) {
        const items = byPath
            .get(file)
            .sort((a, b) => a.startLine - b.startLine)
            .map(({ name, kind, startLine, endLine }) => ({ name, kind, startLine, endLine }));
        for (let i = 0; i < items.length; i += batchSize) {
            batches.push({ index: index++, file, items: items.slice(i, i + batchSize) });
        }
    }
    return { batches, totalGaps: gaps.length, batchSize };
}
