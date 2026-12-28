# CircuiTikZ Editor

Visual schematic editor, CLI, and **Model Context Protocol (MCP) server** for LaTeX [CircuiTikZ](https://ctan.org/pkg/circuitikz).

**[Open live editor](https://mangel21.github.io/CircuiTikz-Editor/)** · [Versión en español](README.es.md)

![Inverting Op-Amp drawn in CircuiTikZ Editor (Dark theme)](docs/screenshot.png)

## Why this exists

Writing CircuiTikZ coordinates by hand gets slow fast once a schematic has more than a handful of nodes. CircuiTikZ Editor gives you a fast, keyboard-first SVG canvas backed by **146 authentic CircuiTikZ 1.8.2 symbols** (both American and European standards) extracted directly from LaTeX, live KaTeX math rendering on the canvas, clean orthogonal wire routing, curved Bézier arrows, and a **first-class MCP server** so AI coding agents can construct, inspect, and verify schematics programmatically — even synced live to your browser tab.

## Highlights

- **From code to canvas.** Use the LaTeX panel to highlight the corresponding elements in the diagram. The layout linter flags crowded components and parallel wires that run too close together.
- **146 authentic CircuiTikZ 1.8.2 symbols (169 American + European variants):** resistors, capacitors, inductors, diodes, power semiconductors, BJT/MOSFET/JFET/IGBT/HEMT, op-amps & analog blocks, IEEE/IEC logic gates, flip-flops, muxes, switches, meters, transformers, transmission lines, filters, couplers, and RF blocks — with exact PGF anchor coordinates.
- **Friction-free schematic editing:**
  - Pin-direction-aware orthogonal wiring (exiting an op-amp pin leaves straight out, never awkwardly perpendicular; press `Space` mid-wire to flip bend direction).
  - Automatic T-junction detection without false dots on wire crossings, auto-splitting wires when dropping a bipole onto a wire, and orthogonal rubber-banding when dragging wired components.
  - **Curved & straight Bézier arrows** with tactile `c1`/`c2` control handles, customizable arrow tips (`Stealth`, `Latex`, `Open`, `Bar`, `Dot`), line styles, and math labels along the curve.
  - Geometric shapes/frames (dashed subcircuit blocks, circles, ellipses, polygons) and live **KaTeX** LaTeX labels.
  - Instant `Ctrl+K` Command Palette across all 146 symbols, templates, and actions.
  - Three themes (**Dark**, **Paper Light** for LaTeX preview, **Cream**) and English / Spanish UI.
- **Bidirectional LaTeX & vector export:**
  - Clean, idiomatic CircuiTikZ output using real node anchors (`(U1.-)`, `(M1.G)`, `(U1.out)`), snippet or standalone `.tex`.
  - Built-in **CircuiTikZ importer** to paste existing `.tex` code back onto the canvas.
  - Export to `.tex`, `.svg`, `2× .png`, or `.ctz.json`.
- **Built for AI agents (MCP + Live Browser Sync):**
  - Expose 20 structured MCP tools (`list_symbols`, `get_symbol_info`, `add_component`, `connect_pins`, `add_curved_arrow`, `add_shape`, `add_text`, `import_latex`, `export_latex`, `validate_schematic`, `render_preview`, etc.).
  - `render_preview` returns a PNG image directly to the agent (~20 ms headless SVG rasterization, or real local `pdflatex` + `dvisvgm` compilation verification).
  - Run `npm run serve` locally and any MCP edit updates the browser canvas in real time over WebSocket — and manual tweaks in the browser sync right back to the agent.

![2nd-Order Sallen-Key Low-Pass Filter in Paper Light mode](docs/screenshot-light.png)

## Quick start (Web + Live MCP Bridge)

Requires Node.js 20+.

```bash
npm install
npm run build
npm run serve
```

Open `http://127.0.0.1:4178` in your browser. The header shows a green **MCP** indicator when connected to the local live-sync bridge.

For development with hot reload:

```bash
npm run dev
```

## Connecting an AI agent via MCP

Build the workspace once (`npm run build`), then register the stdio MCP server in your client:

### Claude Code / Codex / Cursor / MCP clients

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

Or with Claude Code CLI:

```bash
claude mcp add circuitikz-editor -- node /absolute/path/to/CircuiTikz-Editor/packages/mcp/dist/bin-mcp.js
```

When `npm run serve` is running on `http://127.0.0.1:4178` (override with `CIRCUITIKZ_BRIDGE_URL`), every MCP edit streams live into the open browser editor. Without the bridge running, the MCP server works standalone in memory or against `CIRCUITIKZ_FILE`.

### CLI commands

```bash
node packages/mcp/dist/cli.js serve [--port 4178] [--file circuit.ctz.json]
node packages/mcp/dist/cli.js mcp [--bridge http://127.0.0.1:4178] [--file circuit.ctz.json]
node packages/mcp/dist/cli.js export circuit.ctz.json --standalone --out circuit.tex
node packages/mcp/dist/cli.js render circuit.ctz.json --out circuit.png --theme light [--latex]
node packages/mcp/dist/cli.js symbols "op amp"
```

## Keyboard shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+K` | Command Palette (symbols, templates, actions) |
| `/` | Focus symbol search |
| `V` / `W` / `A` / `S` / `O` / `T` / `H` | Select / Wire / Arrow / Rect / Circle / Text / Pan |
| `Space` (while wiring) | Cycle orthogonal bend direction (`Auto` / `H` / `V` / `Straight`) |
| `Q` / `E` / `R` | Rotate −90° / +90° |
| `X` / `Y` | Mirror horizontal / vertical |
| `F` / `0` | Fit view / Reset zoom to 100% |
| `Ctrl+\`` | Toggle live LaTeX code drawer |
| `Ctrl+Z` / `Ctrl+Shift+Z` | Undo / Redo |
| `?` | Full shortcuts reference |

## Architecture

```text
packages/
├── core/   # Pure TypeScript schematic IR, 146 authentic CircuiTikZ symbols, router, LaTeX I/O, SVG renderer, validator, templates
├── web/    # Static React + TypeScript + Vite monochrome canvas editor (deployed to GitHub Pages)
└── mcp/    # Node.js MCP server (stdio), CLI, resvg/pdflatex preview renderer, and HTTP/WebSocket live bridge
tools/
└── extract-symbols.mjs   # Clean-room script that extracts authentic symbol SVGs & anchors from LaTeX CircuiTikZ via pdflatex + dvisvgm
```

## Verification & tests

```bash
npm run typecheck
npm test
npm run build
```

`npm test` runs geometry, orthogonal routing, LaTeX import/export round-trips, headless SVG XML checks, MCP end-to-end tool + live bridge sync tests, and real `pdflatex` compilation of all 6 built-in templates when a local TeX distribution is installed.

## License

MIT — see [LICENSE](LICENSE) and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
