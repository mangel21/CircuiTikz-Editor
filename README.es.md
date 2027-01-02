# CircuiTikZ Editor

Editor visual de esquemáticos, CLI y servidor MCP para LaTeX [CircuiTikZ](https://ctan.org/pkg/circuitikz).

**[Abrir editor online](https://mangel21.github.io/CircuiTikz-Editor/)** · [English version](README.md)

![Amplificador inversor en CircuiTikZ Editor (tema oscuro)](docs/screenshot.png)

## Qué hace

- **146 símbolos de CircuiTikZ 1.8.2 (169 variantes americanas y europeas)** extraídos de LaTeX con anclajes PGF reales.
- **Lienzo SVG:** enrutado ortogonal sensible a pines (`Espacio` invierte el codo), uniones en T y división automática de cables, flechas Bézier, marcos geométricos, etiquetas KaTeX, análisis de trazado, paleta `Ctrl+K`, tres temas (Negro, Papel claro, Crema) e interfaz EN/ES. Pulsa `?` para ver los atajos.
- **LaTeX bidireccional:** genera CircuiTikZ usando anclajes reales (`(U1.-)`, `(M1.G)`, `(U1.out)`), importa código `.tex` existente y exporta a `.tex`, `.svg`, `.png` (2×) y `.ctz.json`.
- **MCP y sincronización en vivo:** 20 herramientas MCP, `render_preview` (SVG o `pdflatex` + `dvisvgm`) y sincronización bidireccional por WebSocket con el navegador.

## Uso rápido en local

Requiere Node.js 20+.

```bash
npm install
npm run build
npm run serve   # http://127.0.0.1:4178 (indicador verde MCP cuando el puente está activo)
```

## Conectar un agente por MCP

```bash
claude mcp add circuitikz-editor -- node /ruta/absoluta/a/CircuiTikz-Editor/packages/mcp/dist/bin-mcp.js
```

Ver configuración JSON, comandos de CLI y pruebas en el [README en inglés](README.md).

## Licencia

MIT — ver [LICENSE](LICENSE) y [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
