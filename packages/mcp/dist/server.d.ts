import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
/**
 * Build the wagui MCP server with the 16 wg_ tools.
 * Thin handlers only: every validation and business rule lives in @wagui/core.
 */
export declare function createWaguiServer(): McpServer;
