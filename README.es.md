# CircuiTikZ Editor

Editor visual de esquemáticos, CLI y **servidor MCP (Model Context Protocol)** para LaTeX [CircuiTikZ](https://ctan.org/pkg/circuitikz).

**[Abrir editor online](https://mangel21.github.io/CircuiTikz-Editor/)** · [English version](README.md)

![Amplificador inversor en CircuiTikZ Editor (tema oscuro)](docs/screenshot.png)

## Qué hace

Escribir coordenadas de CircuiTikZ a mano se vuelve lento en cuanto un circuito pasa de un par de nodos. CircuiTikZ Editor ofrece un lienzo SVG rápido centrado en teclado con **146 símbolos auténticos de CircuiTikZ 1.8.2** (norma americana y europea) extraídos directamente de LaTeX, fórmulas matemáticas en vivo con KaTeX, enrutado ortogonal de cables inteligente, flechas curvas Bézier y un **servidor MCP nativo** para que agentes de IA puedan construir, editar y verificar circuitos con precisión, incluso sincronizados en tiempo real con el navegador.

## Funcionalidades principales

- **Del código al esquema.** Desde el panel de LaTeX puedes resaltar los elementos correspondientes en el dibujo. El análisis del trazado avisa si los componentes o los cables paralelos quedan demasiado juntos.
- **146 símbolos auténticos de CircuiTikZ 1.8.2 (169 variantes americanas y europeas):** resistencias, condensadores, inductores, diodos, potencia, BJT/MOSFET/JFET/IGBT/HEMT, operacionales y bloques analógicos, puertas lógicas IEEE/IEC, biestables, multiplexores, interruptores, instrumentos, transformadores, líneas de transmisión, filtros y bloques RF, con coordenadas reales de pines extraídas de PGF.
- **Edición rápida y sin fricción:**
  - Enrutado de cables sensible a la dirección de salida del pin (al salir de un operacional el cable sale recto, nunca en perpendicular forzada; pulsa `Espacio` para invertir el codo al vuelo).
  - Uniones en T automáticas sin puntos falsos en cruces, división automática de cable al soltar un bipolo encima y arrastre elástico manteniendo conexiones ortogonales.
  - **Flechas rectas y curvas (Bézier cúbicas)** con tiradores `c1`/`c2`, puntas configurables (`Stealth`, `Latex`, `Open`, `Bar`, `Dot`), estilos de trazo y etiquetas matemáticas sobre la curva.
  - Figuras geométricas y marcos de bloque (rectángulos con esquinas redondeadas o discontinuos, círculos, elipses, polígonos) y etiquetas con **KaTeX**.
  - Paleta de comandos `Ctrl+K` para buscar e insertar cualquier símbolo, plantilla o acción en menos de un segundo.
  - Tres temas (**Negro**, **Papel claro** para ver el aspecto real en LaTeX, **Crema**) e interfaz en inglés y español.
- **LaTeX bidireccional y exportación vectorial:**
  - Código CircuiTikZ limpio usando anclajes reales (`(U1.-)`, `(M1.G)`, `(U1.out)`), en fragmento o documento completo.
  - **Importador de CircuiTikZ** integrado para pegar código `.tex` existente y editarlo visualmente.
  - Exportación a `.tex`, `.svg`, `.png` (2×) y `.ctz.json`.
- **Pensado para agentes de IA (MCP + sincronización en vivo):**
  - 20 herramientas MCP estructuradas (`list_symbols`, `get_symbol_info`, `add_component`, `connect_pins`, `add_curved_arrow`, `add_shape`, `add_text`, `import_latex`, `export_latex`, `validate_schematic`, `render_preview`, etc.).
  - `render_preview` devuelve una imagen PNG directamente al agente (~20 ms desde el renderizador SVG o compilada de verdad con `pdflatex` + `dvisvgm` si hay TeX instalado).
  - Al lanzar `npm run serve`, cualquier cambio hecho por un agente por MCP aparece al instante en el navegador por WebSocket, y cualquier ajuste manual vuelve al agente.

## Uso rápido en local

```bash
npm install
npm run build
npm run serve
```

Abre `http://127.0.0.1:4178` en tu navegador. La cabecera mostrará el indicador verde **MCP** conectado al puente local.

## Conectar un agente por MCP

```bash
claude mcp add circuitikz-editor -- node /ruta/absoluta/a/CircuiTikz-Editor/packages/mcp/dist/bin-mcp.js
```

## Licencia

MIT — ver [LICENSE](LICENSE) y [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
