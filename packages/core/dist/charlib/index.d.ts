/** One input/output file of a recorded program invocation. `content` is base64 (NUL-safe). */
export type CharFile = {
    origPath: string;
    content: string;
};
/** One recorded characterizing observation. All byte-ish fields are base64. */
export type CharRecord = {
    id: string;
    argv: string[];
    stdin: string;
    exitCode: number;
    stdout: string;
    stderr: string;
    files: CharFile[];
    source: "testsuite" | "generated";
    recordedAt: string;
};
/** Observed result of running a candidate implementation on one record. */
export type Actual = {
    exitCode: number;
    stdout: string;
    stderr: string;
    spawnError?: string;
};
/** Result of diffing one record against one actual run. */
export type ReplayOutcome = {
    id: string;
    kind: "match" | "stdout" | "stderr" | "exit" | "spawn";
    detail?: {
        expected?: string;
        actual?: string;
    };
};
/** Deterministic record id: sha256 hex over {argv, stdin, files sorted by origPath}. */
export declare function makeRecordId(argv: string[], stdin: string, files: CharFile[]): string;
/** Read a JSONL corpus, skipping blank lines. Throws naming the 1-based line number on bad lines. */
export declare function readCorpus(path: string): CharRecord[];
/** Write records as JSONL, one record per line, fixed key order, trailing newline. */
export declare function writeCorpus(records: CharRecord[], path: string): void;
/** Compare one record against one actual run. Priority: spawn > exit > stdout > stderr. */
export declare function diffOutcome(rec: CharRecord, actual: Actual): ReplayOutcome;
export * from "./generate.js";
