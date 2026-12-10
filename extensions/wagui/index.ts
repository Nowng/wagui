import path from "node:path";
import { fileURLToPath } from "node:url";

// Minimal structural type — the real ExtensionAPI comes from pi at runtime.
type ExtensionAPI = {
  registerMcpServer?: (name: string, config: { command: string; args: string[] }) => void;
  on: (
    event: string,
    handler: (event: unknown, ctx: { ui: { notify: (msg: string, level?: string) => void } }) => void,
  ) => void;
};

/**
 * wagui extension: registers the wagui MCP server (14 wg_ tools) when the
 * built package is present. Fails softly with a clear message otherwise.
 */
export default function wagui(pi: ExtensionAPI) {
  console.error("[wagui] extension loaded");

  // Resolve packages/mcp/dist/index.js relative to the repo root
  // (this file lives at extensions/wagui/index.ts).
  const pkgRoot = path.resolve(fileURLToPath(import.meta.url), "../../..");
  const serverPath = path.join(pkgRoot, "packages/mcp/dist/index.js");

  if (typeof pi.registerMcpServer === "function") {
    pi.registerMcpServer("wagui", { command: "node", args: [serverPath] });
  } else {
    console.error("[wagui] registerMcpServer unavailable in this pi version");
  }

  pi.on("session_start", (_event, ctx) => {
    ctx.ui.notify("wagui extension loaded", "info");
  });
}