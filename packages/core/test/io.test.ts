import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import {
  createEmptyDocument,
  exportToLatex,
  exportToLatexWithMap,
  getTemplate,
  importFromLatex,
  renderSchematicToSvg,
  resolvePinRef,
  validateSchematic,
  TEMPLATES,
  SYMBOLS,
} from "../src/index.js";
import type { SchematicDocument } from "../src/types.js";

function drawing() {
  const d = createEmptyDocument("Example", "european");
  d.elements = [
    {
      kind: "component",
      id: "u",
      symbolId: "op_amp_pos_up",
      designator: "U1",
      rotation: 90,
      mirrorX: true,
      x: 3,
      y: 2,
      label: "U_1",
    },
    {
      kind: "component",
      id: "r",
      symbolId: "resistor",
      designator: "R1",
      x: 0,
      y: 0,
      rotation: 0,
      span: 3,
      label: "R_1",
      labelPos: "bottom",
      value: "10\\,\\mathrm{k}\\Omega",
      voltage: { label: "V_R", direction: "<", position: "below" },
      current: { label: "i", direction: ">" },
      poles: "o-*",
      styleVariant: "american",
    },
    {
      kind: "wire",
      id: "w",
      points: [
        { x: 0, y: 1, pinRef: { componentId: "r", pin: "b" } },
        { x: 1.5, y: 3.19 },
        { x: 0, y: 0, pinRef: { componentId: "u", pin: "+" } },
      ],
      style: "dashed",
      label: { text: "V_i", t: 0.1 },
      endPole: "ocirc",
      currentArrow: { label: "i_1" },
    },
    {
      kind: "curve",
      id: "a",
      start: { x: -2, y: 1 },
      end: { x: -1, y: 2 },
      c1: { x: 1, y: 2 },
      c2: { x: 1, y: 3 },
      curved: true,
      startArrow: "bar",
      endArrow: "open",
      style: "dotted",
      color: "#5ac",
      strokeWidth: 0.7,
      label: "I_2",
      labelT: 0.6,
    },
    {
      kind: "shape",
      id: "s",
      shape: "rect",
      x: 1,
      y: 1,
      width: 6,
      height: 5,
      stroke: "dashed",
      cornerRadius: 0.1,
      fill: "#beefab",
      fillOpacity: 0.2,
      label: "Stage",
      labelPos: "top-left",
    },
    {
      kind: "shape",
      id: "t",
      shape: "polygon",
      x: 2,
      y: 2,
      width: 1,
      height: 1,
      stroke: "solid",
      points: [
        { x: 1, y: 1 },
        { x: 2, y: 2 },
        { x: 1, y: 2 },
      ],
    },
    { kind: "shape", id: "e", shape: "ellipse", x: -2, y: -1, width: 1, height: 2, stroke: "solid" },
    {
      kind: "text",
      id: "text",
      x: 0,
      y: 2,
      text: "$R_1=5\\,\\Omega$",
      rotation: 15,
      fontSize: "lg",
      framed: true,
    },
    { kind: "junction", id: "j", filled: false, x: 2, y: 1 },
  ];
  return d;
}

describe("CircuiTikZ", () => {
  it("round-trips the entire catalog, mapping circ and ocirc to junctions", () => {
    const doc = createEmptyDocument();
    doc.elements = SYMBOLS.map((sym, i) => ({
      kind: "component",
      id: "x" + i,
      designator: "T" + i,
      symbolId: sym.id,
      x: 5 * i,
      y: 0,
      rotation: 0,
    }));
    const result = importFromLatex(exportToLatex(doc));
    expect(result.warnings).toEqual([]);
    const imported = result.document.elements;
    expect(imported.filter((e) => e.kind === "junction")).toHaveLength(2);
    for (const c of doc.elements) {
      if (c.kind !== "component" || ["circ", "ocirc"].includes(c.symbolId)) continue;
      expect(imported.find((e) => e.kind === "component" && e.designator === c.designator)).toMatchObject({
        symbolId: c.symbolId,
      });
    }
  });
  it("writes standalone preambles, precision, comments, named anchors and color definitions", () => {
    const d = drawing();
    d.settings.preambleExtra = "\\usepackage{amsmath}";
    const s = exportToLatex(d, { standalone: true, scale: 1.25, precision: 1, includeComments: true });
    for (const text of [
      "\\documentclass[border=6pt]{standalone}",
      "\\usepackage{amsmath}",
      "[european, scale=1.25",
      "% Components",
      "(U1.+)",
      "l_={$R_1$}",
      "\\definecolor{ct55AACC}{HTML}{55AACC}",
      "(1.5,3.2)",
      "\\end{document}",
    ])
      expect(s).toContain(text);
    expect(exportToLatex(d)).not.toContain("\\begin{document}");
  });
  it("maps every exported LaTeX line back to its source element id", () => {
    const d = drawing();
    for (const standalone of [false, true]) {
      const res = exportToLatexWithMap(d, { standalone });
      expect(res.latex).toBe(exportToLatex(d, { standalone }));
      const lines = res.latex.trimEnd().split("\n");
      for (const el of d.elements) {
        const lineIdx = res.elementIdToLine[el.id];
        expect(lineIdx, `element ${el.id} mapped (standalone=${standalone})`).toBeTypeOf("number");
        expect(res.lineToElementId[lineIdx!]).toBe(el.id);
        expect(lines[lineIdx!]).toMatch(/^\s+\\(?:draw|node)/);
      }
      expect(lines[res.elementIdToLine.u!]).toContain("(U1)");
      expect(lines[res.elementIdToLine.r!]).toContain("n=R1");
      expect(lines[res.elementIdToLine.w!]).toContain("(U1.+)");
      expect(lines[res.elementIdToLine.s!]).toContain("rectangle");
      expect(lines[res.elementIdToLine.text!]).toContain("R_1=5");
      expect(lines[res.elementIdToLine.j!]).toContain("ocirc");
      // Wrapper lines should not map to any element
      expect(res.lineToElementId[0]).toBeUndefined();
      expect(res.lineToElementId[lines.length - 1]).toBeUndefined();
    }
  });
  it("round-trips components, annotations, polygon, color, junctions and bound vertices", () => {
    const r = importFromLatex(exportToLatex(drawing()));
    expect(r.warnings).toEqual([]);
    const es = r.document.elements;
    expect(es.find((e) => e.kind === "component" && e.designator === "U1")).toMatchObject({
      symbolId: "op_amp_pos_up",
      mirrorX: true,
      rotation: 90,
    });
    expect(es.find((e) => e.kind === "component" && e.designator === "R1")).toMatchObject({
      span: 3,
      styleVariant: "american",
      labelPos: "bottom",
      poles: "o-*",
      voltage: { direction: "<", position: "below" },
    });
    const w = es.find((e) => e.kind === "wire")!;
    expect(w).toMatchObject({
      endPole: "ocirc",
      style: "dashed",
      currentArrow: { label: "$i_1$" },
      label: { text: "$V_i$" },
    });
    expect(w.label?.t).toBeCloseTo(0.1, 2);
    expect(w.points.map((v) => v.pinRef?.pin)).toEqual(["b", undefined, "+"]);
    expect(es.find((e) => e.kind === "curve")).toMatchObject({
      curved: true,
      startArrow: "bar",
      endArrow: "open",
      color: "#55AACC",
      labelT: 0.6,
    });
    expect(es.find((e) => e.kind === "text")).toMatchObject({
      text: "$R_1=5\\,\\Omega$",
      rotation: 15,
      fontSize: "lg",
      framed: true,
    });
    expect(es.filter((e) => e.kind === "shape").map((e) => e.shape)).toEqual(["rect", "polygon", "ellipse"]);
    expect(es.find((e) => e.kind === "shape")).toMatchObject({
      label: "Stage",
      fillOpacity: 0.2,
      cornerRadius: 0.1,
    });
    expect(es.find((e) => e.kind === "junction")).toMatchObject({ filled: false });
  });
  it("preserves elbows and labels on multisegment wires with inline grounds", () => {
    const r = importFromLatex("\\draw (0,0) |- (2,1) -| (3,0) node[ground] (GND) {};");
    expect(r.warnings).toEqual([]);
    expect(r.document.elements[1]).toMatchObject({
      kind: "component",
      symbolId: "ground",
      designator: "GND",
    });
    const s = exportToLatex(r.document);
    expect(s).toContain("(0,0) |- (2,1) -| (3,0)");
    expect(importFromLatex(s).document.elements.find((e) => e.kind === "wire")).toMatchObject({
      points: [
        { x: 0, y: 0 },
        { x: 0, y: 1 },
        { x: 2, y: 1 },
        { x: 3, y: 1 },
        { x: 3, y: 0 },
      ],
    });
  });
  it("uses the last absolute or ++ coordinate as the reference for +", () => {
    const r = importFromLatex(String.raw`\draw (0,0) -- +(1,0) -- ++(0,2) -| (3,4) |- (4,5);`);
    expect(r.warnings).toEqual([]);
    expect(r.document.elements[0]).toMatchObject({
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 0, y: 2 },
        { x: 3, y: 2 },
        { x: 3, y: 4 },
        { x: 3, y: 5 },
        { x: 4, y: 5 },
      ],
    });
  });
  it("recognizes plain nodes, bare ground references and single controls", () => {
    const r = importFromLatex(String.raw`\node[ground] (GND1) at (2,-1) {};
    \node[nmos,bulk,bodydiode,solderdot,xscale=-1] (M1) at (2,1) {};
    \draw (M1.S) -- (GND1);
    \draw[->] (0,0) .. controls (1,1) .. (2,0);
    \draw[Latex-Circle] (0,0) -- (1,0);
    \draw (1,2) circle (1cm);
    \draw (2,3) ellipse (2 and 1);
    \node[draw] at (3,3) {Input path};`);
    expect(r.warnings).toEqual([]);
    expect(r.document.elements[1]).toMatchObject({
      options: { bulk: true, bodydiode: true, solderdot: true },
      mirrorX: true,
    });
    expect(r.document.elements.find((e) => e.kind === "wire")).toMatchObject({
      points: [{ pinRef: { pin: "S" } }, { pinRef: { pin: "in" } }],
    });
    expect(r.document.elements.filter((e) => e.kind === "curve")).toMatchObject([
      { c1: { x: 1, y: 1 }, c2: { x: 1, y: 1 }, endArrow: "stealth" },
      { curved: false, startArrow: "latex", endArrow: "dot" },
    ]);
    expect(r.document.elements.filter((e) => e.kind === "shape")).toMatchObject([
      { shape: "circle", width: 2 },
      { shape: "ellipse", height: 2, width: 4 },
    ]);
  });
  it("keeps chained bipoles and continues past unsupported statements", () => {
    const r = importFromLatex(String.raw`\draw (0,0) to[R,l=$R_1$] ++(2,0) to[C,a=10n] ++(0,-3);
      \draw (bad.out) -- (0,0); \foo{unknown}; \draw (0,0) to[short,o-*,i=$I$] (2,0);`);
    expect(r.warnings).toHaveLength(2);
    expect(r.document.elements).toMatchObject([
      { symbolId: "resistor", span: 2 },
      { symbolId: "capacitor", rotation: -90, span: 3 },
      { kind: "wire", startPole: "ocirc", endPole: "circ", currentArrow: { label: "$I$" } },
    ]);
  });
  it("imports inline path nodes, symbol=label shorthand, trailing node captions, and escapes % in math labels", () => {
    const r = importFromLatex(String.raw`\draw (0,0) node[ground]{} to[R=$R_1$] (0,2);`);
    expect(r.warnings).toEqual([]);
    expect(r.document.elements.some((e) => e.kind === "component" && e.symbolId === "ground")).toBe(true);
    expect(
      r.document.elements.some(
        (e) => e.kind === "component" && e.symbolId === "resistor" && e.label === "$R_1$",
      ),
    ).toBe(true);

    const inv = getTemplate("inverting-opamp")!.document;
    const re = importFromLatex(exportToLatex(inv));
    const u1 = re.document.elements.find((e) => e.kind === "component" && e.designator === "U1");
    expect(u1).toMatchObject({ kind: "component", label: "$U_1$", labelPos: "bottom" });

    const d = createEmptyDocument();
    d.elements.push({ kind: "text", id: "t1", x: 0, y: 0, text: "V_1 (50%)" });
    d.elements.push({ kind: "text", id: "t2", x: 1, y: 2, text: "Controller", anchor: "left" });
    d.elements.push({
      kind: "component",
      id: "q2",
      symbolId: "nigbt",
      designator: "Q2",
      x: 5,
      y: 0,
      rotation: 0,
      label: "Q_2",
      value: "N-IGBT",
      labelPos: "right",
      options: { bodydiode: true },
    });
    const tex = exportToLatex(d);
    expect(tex).toContain("50\\%");
    expect(tex).toContain("anchor=west");
    expect(tex).toContain("{Controller}");
    expect(tex).not.toContain("{$Controller$}");
    expect(tex).toContain("{\\footnotesize N-IGBT}");
    expect(tex).not.toContain("$N-IGBT$");
    const reText = importFromLatex(tex);
    expect(reText.document.elements.find((e) => e.kind === "text" && e.text === "Controller")).toMatchObject({
      anchor: "left",
    });
    expect(reText.document.elements.find((e) => e.kind === "component" && e.designator === "Q2")).toMatchObject({
      label: "$Q_2$",
      value: "N-IGBT",
      labelPos: "right",
    });

    // SVG formats fractions, units & subscripts cleanly without leaking macro names or splitting text chunks
    d.elements.push({
      kind: "text",
      id: "t3",
      x: 0,
      y: -1,
      text: "$V_{\\text{out}} = V_{\\text{ref}}\\left(1 + \\frac{R_1}{R_2}\\right),\\;10\\,\\mu\\text{F}$",
    });
    const svg = renderSchematicToSvg(d);
    expect(svg).not.toContain("frac");
    expect(svg).not.toContain("left(");
    expect(svg).not.toContain("muF");
    expect(svg).toContain("R₁/R₂");
    expect(svg).toContain("μF");
    expect(svg).toContain(">out</tspan>");
    expect(svg).toContain("dy=");
  });
});

describe("SVG", () => {
  it.each([
    ["dark", "#0b0b0c"],
    ["light", "#ffffff"],
    ["cream", "#fffcf0"],
    ["transparent", "none"],
  ] as const)("renders %s with escaped markup and arrows", (theme, bg) => {
    const d = drawing();
    d.elements.push({ kind: "text", id: "extra", x: 0, y: 0, text: "A & B < 2" });
    const svg = renderSchematicToSvg(d, { theme, showGrid: true });
    expect(svg).toContain('fill="' + bg + '"');
    expect(svg.includes('id="ct-grid"')).toBe(theme !== "transparent");
    for (const part of [
      "R₁",
      "Ω",
      'data-arrow-tip="open"',
      'data-arrow-tip="bar"',
      'data-arrow-tip="stealth"',
      "<ellipse",
      "<polygon",
      "op_amp_pos_up",
      "A &amp; B &lt; 2",
    ])
      expect(svg).toContain(part);
    expect(svg).not.toMatch(/NaN|undefined|\$/);
  });
  const python = ["python", "python3"].find((bin) => spawnSync(bin, ["--version"]).status === 0);
  it.skipIf(!python)("parses every SVG as well-formed XML", () => {
    const docs = [drawing(), ...TEMPLATES.map((t) => t.document)];
    const input = JSON.stringify(docs.map((d) => renderSchematicToSvg(d)));
    const run = spawnSync(
      python!,
      [
        "-c",
        "import json,sys,xml.etree.ElementTree as ET; [ET.fromstring(s) for s in json.loads(sys.stdin.buffer.read())]",
      ],
      { input, encoding: "utf8" },
    );
    expect(run.status, run.stderr).toBe(0);
  });
});

describe("templates", () => {
  for (const t of TEMPLATES) {
    it(t.id + " has exact orthogonal connections and reimports without broken nets", () => {
      const d = getTemplate(t.id)!.document;
      expect(d).not.toBe(t.document);
      expect(validateSchematic(d)).toEqual([]);
      for (const w of d.elements) {
        if (w.kind !== "wire") continue;
        for (const [i, v] of w.points.entries()) {
          if (v.pinRef) expect(resolvePinRef(d, v.pinRef)).toMatchObject({ x: v.x, y: v.y });
          const prev = w.points[i - 1];
          if (prev) expect(prev.x === v.x || prev.y === v.y).toBe(true);
        }
      }
      const result = importFromLatex(exportToLatex(d, { standalone: true }));
      expect(result.warnings).toEqual([]);
      expect(validateSchematic(result.document)).toEqual([]);
      const components = (doc: SchematicDocument) =>
        doc.elements
          .filter((e) => e.kind === "component")
          .map((e) => e.symbolId)
          .sort();
      expect(components(result.document)).toEqual(components(d));
    });
  }
});
