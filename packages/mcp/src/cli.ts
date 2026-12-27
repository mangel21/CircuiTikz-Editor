#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  exportToLatex,
  importFromLatex,
  renderSchematicToSvg,
  searchSymbols,
  type SchematicDocument,
} from "@circuitikz-editor/core";
import { startBridgeServer } from "./bridge.js";
import { compileLatexPreview, svgToPngBuffer } from "./latexCompile.js";
import { createCircuitikzMcpServer } from "./server.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function getArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx >= 0 && idx + 1 < args.length) return args[idx + 1];
  return undefined;
}

function hasFlag(args: string[], flag: string): boolean {
  return args.includes(flag);
}

function loadDocFromFile(filePath: string): SchematicDocument {
  const raw = fs.readFileSync(filePath, "utf8");
  if (filePath.endsWith(".tex")) {
    return importFromLatex(raw).document;
  }
  return JSON.parse(raw) as SchematicDocument;
}

function printHelp() {
  console.log(`circuitikz-editor — Visual editor, CLI, and MCP server for LaTeX CircuiTikZ

Usage:
  circuitikz-editor mcp [--bridge <url>] [--file <path>]
      Run the Model Context Protocol (MCP) server over stdio.

  circuitikz-editor serve [--port 4178] [--file <path>]
      Start the local editor web server + live MCP sync bridge.

  circuitikz-editor export <input.ctz.json> [--standalone] [--out <file.tex>]
      Export a schematic document to clean CircuiTikZ LaTeX.

  circuitikz-editor render <input.ctz.json|input.tex> [--out <file.svg|file.png>] [--theme light|dark|cream] [--latex]
      Render a schematic to SVG or PNG (optionally compiled via local pdflatex).

  circuitikz-editor symbols [query]
      Search the 146 built-in CircuiTikZ symbols.
`);
}

async function main() {
  const [, , cmd, ...rest] = process.argv;

  if (!cmd || cmd === "-h" || cmd === "--help") {
    printHelp();
    return;
  }

  if (cmd === "mcp") {
    const bridgeUrl = getArg(rest, "--bridge");
    const filePath = getArg(rest, "--file");
    const { server } = createCircuitikzMcpServer({ bridgeUrl, filePath });
    const transport = new StdioServerTransport();
    await server.connect(transport);
    return;
  }

  if (cmd === "serve") {
    const port = Number(getArg(rest, "--port") ?? "4178");
    const filePath = getArg(rest, "--file");
    const webDist = path.resolve(__dirname, "../../web/dist");
    const bridge = await startBridgeServer({
      port,
      filePath,
      staticDir: fs.existsSync(webDist) ? webDist : undefined,
    });
    console.log(`CircuiTikZ Editor live bridge running at ${bridge.url}`);
    console.log(`WebSocket sync endpoint: ${bridge.wsUrl}`);
    if (!fs.existsSync(webDist)) {
      console.log(`Note: packages/web/dist not built yet. Run \`npm run dev\` or \`npm run build:web\`.`);
    }
    process.on("SIGINT", async () => {
      await bridge.close();
      process.exit(0);
    });
    return;
  }

  if (cmd === "export") {
    const input = rest[0];
    if (!input) throw new Error("Missing input file path.");
    const doc = loadDocFromFile(input);
    const tex = exportToLatex(doc, { standalone: hasFlag(rest, "--standalone") });
    const out = getArg(rest, "--out");
    if (out) {
      fs.writeFileSync(out, tex, "utf8");
      console.log(`Exported LaTeX to ${out}`);
    } else {
      process.stdout.write(tex + "\n");
    }
    return;
  }

  if (cmd === "render") {
    const input = rest[0];
    if (!input) throw new Error("Missing input file path.");
    const doc = loadDocFromFile(input);
    const out = getArg(rest, "--out") ?? "schematic.png";
    const theme = (getArg(rest, "--theme") as "light" | "dark" | "cream") ?? "light";

    if (hasFlag(rest, "--latex")) {
      const tex = exportToLatex(doc, { standalone: true });
      const res = await compileLatexPreview(tex, { background: theme === "cream" ? "#fffcf0" : "#ffffff" });
      if (!res.ok || !res.png || !res.svg) {
        console.error("LaTeX compilation failed:\n" + res.errors.join("\n"));
        process.exit(1);
      }
      fs.writeFileSync(out, out.endsWith(".svg") ? res.svg : res.png);
      console.log(`Rendered compiled LaTeX preview to ${out} (${res.elapsedMs} ms)`);
      return;
    }

    const svg = renderSchematicToSvg(doc, { theme });
    if (out.endsWith(".svg")) {
      fs.writeFileSync(out, svg, "utf8");
    } else {
      fs.writeFileSync(out, svgToPngBuffer(svg, 1400));
    }
    console.log(`Rendered preview to ${out}`);
    return;
  }

  if (cmd === "symbols") {
    const query = rest.join(" ");
    const syms = searchSymbols(query);
    for (const s of syms) {
      console.log(`${s.id.padEnd(20)} [${s.category.padEnd(12)}] ${s.tikzAmerican.padEnd(22)} pins: ${s.graphicAmerican.pins.map((p) => p.id).join(", ")}`);
    }
    return;
  }

  console.error(`Unknown command: ${cmd}`);
  printHelp();
  process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
