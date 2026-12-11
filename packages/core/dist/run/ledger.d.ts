export type BatchRecord = {
    index: number;
    mined: number;
    verified: boolean;
    decided: "pending" | "confirmed" | "rejected";
    note?: string;
    at: string;
};
export type RunLedger = {
    runId: string;
    target: string;
    sourceRoot: string;
    storeRoot: string;
    planPath?: string;
    createdAt: string;
    updatedAt: string;
    batches: BatchRecord[];
    totals: {
        mined: number;
        verified: number;
        confirmed: number;
        rejected: number;
    };
};
export type LedgerInput = {
    runId: string;
    target: string;
    sourceRoot: string;
    storeRoot: string;
    planPath?: string;
};
export declare function initLedger(dir: string, input: LedgerInput): RunLedger;
export declare function loadLedger(dir: string): RunLedger;
export declare function recordBatch(dir: string, record: BatchRecord): RunLedger;
export declare function ledgerStatus(dir: string): {
    total: number;
    mined: number;
    verified: number;
    decided: number;
    pending: number;
};
