import path from "node:path";
const DEFINITION_KINDS = new Set(["function", "macro", "class"]);
export function computeCoverage(facts, nodes, opts) {
    const cited = new Set();
    for (const node of nodes) {
        for (const s of node.sources) {
            cited.add(`${s.path}:${s.startLine}-${s.endLine}`);
        }
    }
    const denominatorFacts = facts.filter((f) => {
        if (!DEFINITION_KINDS.has(f.kind))
            return false;
        if (opts?.kind && f.kind !== opts.kind)
            return false;
        if (opts?.module && path.basename(f.file) !== opts.module)
            return false;
        return true;
    });
    const gaps = [];
    const byModule = {};
    for (const f of denominatorFacts) {
        const mod = path.basename(f.file);
        const bucket = (byModule[mod] ??= { covered: 0, total: 0 });
        bucket.total++;
        const key = `${f.file}:${f.startLine}-${f.endLine}`;
        if (cited.has(key)) {
            bucket.covered++;
        }
        else {
            gaps.push({
                path: f.file,
                kind: f.kind,
                name: f.name,
                startLine: f.startLine,
                endLine: f.endLine,
            });
        }
    }
    return {
        denominator: denominatorFacts.length,
        covered: denominatorFacts.length - gaps.length,
        gaps,
        byModule,
    };
}
