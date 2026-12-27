#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createCircuitikzMcpServer } from "./server.js";

function getArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : undefined;
}

async function main() {
  const args = process.argv.slice(2);
  const { server } = createCircuitikzMcpServer({
    bridgeUrl: getArg(args, "--bridge"),
    filePath: getArg(args, "--file"),
  });
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("circuitikz-mcp fatal error:", err);
  process.exit(1);
});
