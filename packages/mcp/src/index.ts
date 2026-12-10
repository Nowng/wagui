import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createWaguiServer } from "./server.js";

const server = createWaguiServer();
await server.connect(new StdioServerTransport());
console.error("[wagui-mcp] listening on stdio");