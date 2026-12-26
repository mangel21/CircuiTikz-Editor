# CircuiTikZ Editor

Visual schematic editor in the browser that generates ready-to-paste LaTeX [CircuiTikZ](https://ctan.org/pkg/circuitikz) code as you draw.

**[Open live editor](https://mangel21.github.io/CircuiTikz-Editor/)**

![Common-source NMOS amplifier drawn in CircuiTikZ Editor with live generated LaTeX code](docs/screenshot.png)

## What it does

Writing CircuiTikZ coordinates by hand gets tedious fast on anything larger than a voltage divider. CircuiTikZ Editor gives you a grid-based schematic canvas with drag-and-drop components and orthogonal wiring, and updates the `\begin{circuitikz}...\end{circuitikz}` snippet live at the bottom so you can copy it straight into Overleaf or your local LaTeX document.

Everything runs client-side in plain HTML, CSS, and JavaScript with no build step or backend.

## Features

- **Drag-and-drop component palette** with live search across 10 categories.
- **Orthogonal wiring & automatic junctions** with terminal snapping and auto-splitting when dropping a two-terminal part onto an existing wire.
- **Component properties:** custom label, label placement (top/bottom/left/right), value with unit prefixes, rotation, mirror, and transistor-specific options (bulk terminal, solder dot, double gate).
- **Live LaTeX output:** American-style `circuitikz` code updated on every edit, with one-click copy.
- **Canvas controls:** configurable grid snap, zoom/pan, fit to circuit, center at origin, multi-selection, copy/cut/paste, and undo/redo.

## Supported components

- **Grounds & terminals:** Ground, VCC, VEE, Antenna
- **Resistors:** Resistor, Variable resistor, Potentiometer
- **Capacitors & inductors:** Capacitor, Electrolytic, Variable, Curved, Capacitive sensor, Piezoelectric, CPE, Ferroelectric, Inductor
- **Sources:** DC voltage, DC current, Battery, AC source
- **Diodes:** Diode, Zener, LED, Photodiode
- **Transistors:** NPN, PNP, NMOS, PMOS, N-FET, P-FET, N-JFET, P-JFET, N-IGBT, P-IGBT, HEMT
- **Op-amps, switches, meters & logic:** Op-Amp, Switch, Push button, Ammeter, Voltmeter, AND, OR, NOT, Fuse, Lamp

## Keyboard shortcuts

| Shortcut | Action |
|---|---|
| `V` | Select tool |
| `W` | Wire tool |
| `Q` / `E` | Rotate selection −90° / +90° |
| `H` | Flip selection horizontally |
| `Del` / `Backspace` | Delete selection |
| `Ctrl+C` / `Ctrl+X` / `Ctrl+V` | Copy / cut / paste |
| `Ctrl+Z` / `Ctrl+Y` | Undo / redo |

## Using the generated code

Include `circuitikz` (and TikZ `calc` if needed) in your LaTeX preamble:

```latex
\usepackage[american]{circuitikz}
\usetikzlibrary{calc}
```

A minimal standalone example is in [`examples/sample-circuit.tex`](examples/sample-circuit.tex). For package options and symbol reference, see the official [CircuiTikZ manual on CTAN](https://ctan.org/pkg/circuitikz).

## Run locally

Open `index.html` directly in any modern browser, or serve the folder locally:

```bash
python -m http.server 8000
```

## License

MIT — see [LICENSE](LICENSE).
