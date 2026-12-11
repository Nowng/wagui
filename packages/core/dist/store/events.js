import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
/** Append one event as a JSON line; creates parent directories when needed. */
export function appendEvent(logPath, event) {
    mkdirSync(dirname(logPath), { recursive: true });
    appendFileSync(logPath, `${JSON.stringify(event)}\n`, "utf-8");
}
/** Read all events; missing file yields an empty list, malformed lines throw. */
export function readEvents(logPath) {
    if (!existsSync(logPath))
        return [];
    const lines = readFileSync(logPath, "utf-8").split("\n");
    const events = [];
    lines.forEach((line, index) => {
        if (line.trim() === "")
            return;
        try {
            events.push(JSON.parse(line));
        }
        catch {
            throw new Error(`malformed event at line ${index + 1}: ${line.slice(0, 80)}`);
        }
    });
    return events;
}
