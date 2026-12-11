import type { Status } from "../models/index.js";
export type StoreEvent = {
    at: string;
    specId: string;
    action: string;
    by: string;
    note?: string;
    from?: Status;
    to?: Status;
};
/** Append one event as a JSON line; creates parent directories when needed. */
export declare function appendEvent(logPath: string, event: StoreEvent): void;
/** Read all events; missing file yields an empty list, malformed lines throw. */
export declare function readEvents(logPath: string): StoreEvent[];
