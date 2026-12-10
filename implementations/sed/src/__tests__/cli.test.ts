import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.resolve(here, "../../bin/sed");

function run(args: string[]) {
  return spawnSync(process.execPath, [bin, ...args], { encoding: "utf8" });
}

describe("sed CLI (T1 stub)", () => {
  it("prints the version line", () => {
    const r = run(["--version"]);
    expect(r.status).toBe(0);
    expect(r.stdout.startsWith("(wagui-sed) 0.1.0")).toBe(true);
    expect(r.stdout).toContain("not GNU sed");
  });

  it("stub exits 2 on bare invocation", () => {
    const r = run([]);
    expect(r.status).toBe(2);
  });
});