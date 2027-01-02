# CircuiTikZ Editor

Visual schematic editor, CLI, and MCP server for LaTeX [CircuiTikZ](https://ctan.org/pkg/circuitikz).

**[Open live editor](https://mangel21.github.io/CircuiTikz-Editor/)** · [Versión en español](README.es.md)

![Inverting Op-Amp drawn in CircuiTikZ Editor (Dark theme)](docs/screenshot.png)

## Features

- **146 CircuiTikZ 1.8.2 symbols (169 American + European variants)** extracted from LaTeX with exact PGF pin anchors.
- **Schematic canvas:** pin-aware orthogonal wiring (`Space` flips bends), automatic T-junctions and wire splitting, Bézier arrows, geometric frames, live KaTeX math labels, layout linter, `Ctrl+K` command palette, 3 themes (Dark, Paper Light, Cream), and EN/ES UI. Press `?` in the editor for shortcuts.
- **Bidirectional LaTeX & export:** clean CircuiTikZ output using real anchors (`(U1.-)`, `(M1.G)`, `(U1.out)`), `.tex` importer, and export to `.tex`, `.svg`, `2× .png`, or `.ctz.json`.
- **MCP server + live browser sync:** 20 stdio MCP tools for AI agents, `render_preview` (headless SVG or local `pdflatex` + `dvisvgm`), and real-time WebSocket sync when `npm run serve` is running.

![2nd-Order Sallen-Key Low-Pass Filter in Paper Light mode](docs/screenshot-light.png)

## Quick start

Requires Node.js 20+.

```bash
npm install
npm run build
npm run serve   # http://127.0.0.1:4178 (green MCP indicator when bridge is connected)
```

For development with hot reload: `npm run dev`.

## MCP & CLI

Build once (`npm run build`), then register the stdio server (`claude mcp add circuitikz-editor -- node /absolute/path/to/CircuiTikz-Editor/packages/mcp/dist/bin-mcp.js`) or add to your MCP client config:

```json
{
  "mcpServers": {
    "circuitikz-editor": {
      "command": "node",
      "args": ["/absolute/path/to/CircuiTikz-Editor/packages/mcp/dist/bin-mcp.js"]
    }
  }
}
```

With `npm run serve` running (`CIRCUITIKZ_BRIDGE_URL`, default `http://127.0.0.1:4178`), MCP edits sync live to the browser and vice versa. Without the bridge, it runs standalone in memory or against `CIRCUITIKZ_FILE`.

```bash
node packages/mcp/dist/cli.js serve [--port 4178] [--file circuit.ctz.json]
node packages/mcp/dist/cli.js mcp [--bridge http://127.0.0.1:4178] [--file circuit.ctz.json]
node packages/mcp/dist/cli.js export circuit.ctz.json --standalone --out circuit.tex
node packages/mcp/dist/cli.js render circuit.ctz.json --out circuit.png --theme light [--latex]
node packages/mcp/dist/cli.js symbols "op amp"
```

## Development & tests

Workspace packages: `packages/core` (IR, symbols, router, LaTeX I/O, SVG), `packages/web` (React/Vite editor), `packages/mcp` (MCP server, CLI, bridge), and `tools/extract-symbols.mjs`.

```bash
npm run typecheck
npm test
npm run build
```

`npm test` covers routing, LaTeX round-trips, SVG/MCP/bridge tests, and `pdflatex` compilation of built-in templates when TeX is installed.

## License

MIT — see [LICENSE](LICENSE) and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
