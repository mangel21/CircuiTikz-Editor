# AGENTS.md — CircuiTikZ Editor

Editor visual de esquemáticos, CLI y **servidor MCP** para LaTeX [CircuiTikZ](https://ctan.org/pkg/circuitikz). Monorepo npm workspaces (`v2.0.0`, requiere Node.js >= 20).

## Estructura

- `packages/core` (`@circuitikz-editor/core`): IR en TypeScript puro, 146 símbolos auténticos de CircuiTikZ 1.8.2 (169 variantes americanas/europeas), enrutado ortogonal, importador/exportador LaTeX, renderizador SVG, validador y plantillas.
- `packages/web` (`@circuitikz-editor/web`): editor web estático React + TypeScript + Vite (publicado en GitHub Pages).
- `packages/mcp` (`@circuitikz-editor/mcp`): servidor MCP stdio (`dist/bin-mcp.js`), CLI (`dist/cli.js`), renderizado de vistas previas (`resvg` / `pdflatex`) y puente HTTP/WebSocket en vivo (`http://127.0.0.1:4178`).
- `tools/extract-symbols.mjs`: extracción limpia de SVGs y anclas desde LaTeX (`pdflatex` + `dvisvgm`).
- `docs/`, `examples/`, `vitest.config.ts`, `tsconfig.base.json`.

## Comandos verificados

```bash
# Desarrollo web con recarga
npm run dev

# Verificación de tipos (compila core y comprueba core, web y mcp)
npm run typecheck

# Pruebas unitarias, de integración MCP/puente y compilación pdflatex si hay TeX local
npm test

# Compilación completa (o solo core + web)
npm run build
npm run build:web

# Levantar editor + puente MCP en vivo (http://127.0.0.1:4178) o servidor MCP stdio
npm run serve
npm run mcp

# Regenerar catálogo de símbolos desde CircuiTikZ (requiere pdflatex + dvisvgm)
npm run extract:symbols
```

## Convenciones y límites

- Compila `packages/core` (o ejecuta `npm run build`) antes de probar `packages/mcp` o el servidor MCP stdio.
- Para validar cambios en esquemáticos, símbolos, enrutado o LaTeX I/O ejecuta `npm run typecheck` y `npm test`.
- Mantén el árbol limpio y sin archivos temporales de prueba; usa el correo `noreply` configurado en Git para commits.
