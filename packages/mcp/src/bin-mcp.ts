#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createCircuitikzMcpServer } from "./server.js";

async function main() {
  const { server } = createCircuitikzMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("circuitikz-mcp fatal error:", err);
  process.exit(1);
});
