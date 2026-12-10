import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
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
export function appendEvent(logPath: string, event: StoreEvent): void {
  mkdirSync(dirname(logPath), { recursive: true });
  appendFileSync(logPath, `${JSON.stringify(event)}\n`, "utf-8");
}

/** Read all events; missing file yields an empty list, malformed lines throw. */
export function readEvents(logPath: string): StoreEvent[] {
  if (!existsSync(logPath)) return [];
  const lines = readFileSync(logPath, "utf-8").split("\n");
  const events: StoreEvent[] = [];
  lines.forEach((line, index) => {
    if (line.trim() === "") return;
    try {
      events.push(JSON.parse(line) as StoreEvent);
    } catch {
      throw new Error(`malformed event at line ${index + 1}: ${line.slice(0, 80)}`);
    }
  });
  return events;
}