import type { SpecNode, Status } from "../models/spec.js";
export type PrescreenReportOptions = {
    /** Keep only nodes with this status. Default: render all given nodes as-is. */
    status?: Status;
};
export declare function renderPrescreenReport(nodes: SpecNode[], opts?: PrescreenReportOptions): string;
