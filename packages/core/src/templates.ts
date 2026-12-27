import type { ComponentElement, Point, SchematicTemplate, WireElement, WireVertex } from "./types.js";
import { createEmptyDocument, resolvePinRef } from "./geometry.js";

type Terminal = string | [number, number];

function build(
  id: string,
  name: string,
  nameEs: string,
  category: string,
  description: string,
  descriptionEs: string,
  draw: (tools: ReturnType<typeof drawing>) => void,
): SchematicTemplate {
  const tools = drawing(name);
  draw(tools);
  return { id, name, nameEs, category, description, descriptionEs, document: tools.doc };
}

function drawing(name: string) {
  const doc = createEmptyDocument(name);
  function node(
    designator: string,
    symbolId: string,
    x: number,
    y: number,
    extra: Partial<ComponentElement> = {},
  ) {
    doc.elements.push({
      kind: "component",
      id: designator,
      designator,
      symbolId,
      x,
      y,
      rotation: 0,
      ...extra,
    });
  }
  function part(
    designator: string,
    symbol: string,
    x: number,
    y: number,
    rotation: number,
    label: string,
    value = "",
    span = 2,
    extra: Partial<ComponentElement> = {},
  ) {
    node(designator, symbol, x, y, { rotation, label, value, span, ...extra });
  }
  const ground = (x: number, y: number, id = "GND") => node(id, "ground", x, y);
  function vertex(t: Terminal): WireVertex {
    if (typeof t !== "string") return { x: t[0], y: t[1] };
    const [componentId, pin = "in"] = t.split(".");
    const pinRef = { componentId: componentId!, pin };
    const p = resolvePinRef(doc, pinRef);
    if (!p) throw new Error("Missing template pin " + t);
    return { x: p.x, y: p.y, pinRef };
  }
  function wire(path: Terminal[], opts: Partial<WireElement> = {}) {
    doc.elements.push({ kind: "wire", id: "w" + doc.elements.length, points: path.map(vertex), ...opts });
  }
  function port(pin: Terminal, x: number, y: number, text: string) {
    wire([pin, [x, y]], { endPole: "ocirc", label: { text, position: "above", t: 0.7 } });
  }
  function arrow(start: Point, c1: Point, c2: Point, end: Point, label: string) {
    doc.elements.push({
      kind: "curve",
      id: "arrow",
      start,
      c1,
      c2,
      end,
      curved: true,
      startArrow: "none",
      endArrow: "stealth",
      style: "dashed",
      label,
      labelPos: "above",
      color: "#287D91",
      strokeWidth: 0.65,
    });
  }
  function text(x: number, y: number, text: string) {
    doc.elements.push({ kind: "text", id: "eq" + doc.elements.length, x, y, text, fontSize: "md" });
  }
  return { doc, node, part, ground, wire, port, arrow, text };
}

export const TEMPLATES: readonly SchematicTemplate[] = [
  build(
    "inverting-opamp",
    "Inverting Op-Amp Amplifier",
    "Amplificador inversor",
    "Amplifiers",
    "An inverting stage with a gain of −10.",
    "Etapa inversora con ganancia de −10.",
    ({ node, part, ground, wire, port, arrow }) => {
      node("U1", "op_amp", 0, 0, { label: "U_1", labelPos: "bottom" });
      part("R1", "resistor", -4, 0.49, 0, "R_1", "10\\,\\mathrm{k}\\Omega");
      part("Rf", "resistor", 0, 2.4, 0, "R_f", "100\\,\\mathrm{k}\\Omega");
      ground(-2, -1.3);
      port("R1.a", -6.6, 0.49, "V_{in}");
      wire(["R1.b", "U1.-"]);
      wire(["U1.+", [-2, -0.49], "GND"]);
      wire(["Rf.a", [-2.5, 2.4], [-2.5, 0.49]]);
      wire(["Rf.b", [2, 2.4], [2, 0]]);
      port("U1.out", 3.9, 0, "V_{out}");
      arrow(
        { x: 1.9, y: 2.8 },
        { x: 1, y: 4.1 },
        { x: -1.6, y: 4.1 },
        { x: -2.3, y: 2.8 },
        "$A_v = -R_f/R_1$",
      );
    },
  ),
  build(
    "sallen-key-lpf",
    "2nd-Order Sallen-Key Low-Pass Filter",
    "Paso bajo Sallen-Key de segundo orden",
    "Filters",
    "Unity-gain active filter with equal R and C values.",
    "Filtro activo de ganancia unidad con resistencias y condensadores iguales.",
    ({ node, part, ground, wire, port, text }) => {
      node("U1", "op_amp_pos_up", 1, 0, { label: "U_1", labelPos: "bottom" });
      part("R1", "resistor", -6, 0.49, 0, "R_1", "10\\,\\mathrm{k}\\Omega");
      part("R2", "resistor", -3, 0.49, 0, "R_2", "10\\,\\mathrm{k}\\Omega");
      part("C1", "capacitor", -1, 2.6, 0, "C_1", "10\\,\\mathrm{nF}");
      part("C2", "capacitor", -1.8, -1.2, -90, "C_2", "10\\,\\mathrm{nF}");
      ground(-1.8, -2.6);
      port("R1.a", -8.5, 0.49, "V_{in}");
      wire(["R1.b", "R2.a"]);
      wire(["R2.b", "U1.+"]);
      wire(["C1.a", [-4.5, 2.6], [-4.5, 0.49]]);
      wire(["C1.b", [3.5, 2.6], [3.5, 0]]);
      wire(["C2.a", [-1.8, 0.49]]);
      wire(["C2.b", "GND"]);
      wire(["U1.-", [-0.55, -0.49], [-0.55, -1.85], [2.8, -1.85], [2.8, 0]]);
      port("U1.out", 5.2, 0, "V_{out}");
      text(-5.6, -1.45, "$f_c = 1/(2\\pi\\sqrt{R_1 R_2 C_1 C_2})$");
    },
  ),
  build(
    "common-source-nmos",
    "Common-Source NMOS Amplifier",
    "Amplificador NMOS en fuente común",
    "Amplifiers",
    "AC-coupled input and capacitive output load.",
    "Entrada con acoplamiento capacitivo y carga capacitiva.",
    ({ node, part, ground, wire, port }) => {
      node("VDD", "vcc", 0, 4, { label: "V_{DD}" });
      part("RD", "resistor", 0, 2.35, -90, "R_D", "10\\,\\mathrm{k}\\Omega");
      node("M1", "nmos", 0, 0, { label: "M_1", labelPos: "right" });
      part("Cin", "capacitor", -4, 0, 0, "C_{in}", "100\\,\\mathrm{nF}");
      part("RG", "resistor", -2.2, -1.55, -90, "R_G", "1\\,\\mathrm{M}\\Omega");
      part("CL", "capacitor", 2.4, -0.45, -90, "C_L", "10\\,\\mathrm{pF}");
      part("Vin", "svsource", -6, -1.55, 90, "V_{in}");
      ground(-6, -3, "GND1");
      ground(-2.2, -3, "GND2");
      ground(0, -3, "GND3");
      ground(2.4, -3, "GND4");
      wire(["VDD", "RD.a"]);
      wire(["RD.b", "M1.D"]);
      wire(["M1.S", "GND3"]);
      wire(["Vin.a", "GND1"]);
      wire(["Vin.b", [-6, 0], "Cin.a"]);
      wire(["Cin.b", "M1.G"]);
      wire(["RG.a", [-2.2, 0]]);
      wire(["RG.b", "GND2"]);
      wire(["CL.a", [2.4, 1.05]]);
      wire(["CL.b", "GND4"]);
      port([0, 1.05], 4, 1.05, "V_{out}");
    },
  ),
  build(
    "differential-pair",
    "CMOS Differential Pair",
    "Par diferencial CMOS",
    "Amplifiers",
    "Matched NMOS devices with a shared tail current.",
    "Dos NMOS con resistencias de carga y una fuente de corriente común.",
    ({ node, part, ground, wire, port }) => {
      node("VDD", "vcc", 0, 3.8, { label: "V_{DD}" });
      for (const [i, x] of [
        [1, -1.65],
        [2, 1.65],
      ] as const) {
        node("M" + i, "nmos", x, 0, {
          mirrorX: i === 2,
          label: "M_" + i,
          labelPos: i === 1 ? "right" : "left",
        });
        part("RD" + i, "resistor", x, 2.35, -90, "R_{D" + i + "}");
        wire(["RD" + i + ".a", [x, 3.8], "VDD"]);
        wire(["RD" + i + ".b", "M" + i + ".D"]);
        wire(["M" + i + ".S", [x, -1.2], [0, -1.2]]);
        port("M" + i + ".G", i === 1 ? -4.8 : 4.8, 0, i === 1 ? "$V_{in+}$" : "$V_{in-}$");
      }
      part("Ibias", "isource", 0, -2.55, -90, "I_{bias}");
      ground(0, -4);
      wire([[0, -1.2], "Ibias.a"]);
      wire(["Ibias.b", "GND"]);
    },
  ),
  build(
    "rc-lowpass",
    "RC Low-Pass Filter",
    "Filtro RC paso bajo",
    "Filters",
    "First-order response with voltage and current annotations.",
    "Respuesta de primer orden con indicaciones de tensión y corriente.",
    ({ part, ground, wire, text }) => {
      part("Vs", "svsource", -3, 0, 90, "V_s", "", 3.6);
      part("R1", "resistor", -0.75, 1.8, 0, "R_1", "1\\,\\mathrm{k}\\Omega", 3, {
        current: { label: "$I(t)$", position: "below" },
      });
      part("C1", "capacitor", 2, 0, -90, "C_1", "", 3.6, {
        labelPos: "left",
        voltage: { label: "$V_{out}$", position: "above" },
        poles: "o-o",
      });
      ground(-0.75, -1.8);
      wire(["Vs.b", "R1.a"]);
      wire(["R1.b", "C1.a"]);
      wire(["Vs.a", "GND", "C1.b"]);
      text(-0.5, -3.1, "$H(j\\omega) = 1/(1+j\\omega R_1 C_1)$");
    },
  ),
  build(
    "buck-converter",
    "Buck DC-DC Converter",
    "Convertidor reductor CC-CC",
    "Power",
    "Asynchronous buck stage with a Schottky freewheel diode.",
    "Etapa reductora asíncrona con diodo Schottky de rueda libre.",
    ({ doc, node, part, ground, wire, arrow }) => {
      doc.elements.push({
        kind: "shape",
        shape: "rect",
        id: "cell",
        x: -1.35,
        y: 0.65,
        width: 4.1,
        height: 5.25,
        cornerRadius: 0.15,
        stroke: "dashed",
        color: "#738394",
      });
      part("Vin", "vsource", -5, 0, -90, "V_{in}", "", 4);
      node("M1", "nfet", -2, 2, { rotation: 90, mirrorX: true, label: "M_1", labelPos: "bottom" });
      part("D1", "schottky", -0.3, -0.25, 90, "D_1", "", 2.5);
      part("L1", "inductor", 2.5, 2, 0, "L_1", "47\\,\\mu\\mathrm{H}", 2.8);
      part("C1", "capacitor", 4.6, 0, -90, "C_1", "100\\,\\mu\\mathrm{F}", 3);
      part("Rload", "resistor", 7.1, 0, -90, "R_{load}", "", 3);
      ground(-0.3, -2.5);
      wire(["Vin.a", "M1.D"]);
      wire(["M1.S", "L1.a"]);
      wire(["D1.b", [-0.3, 2]]);
      wire(["L1.b", [7.1, 2], "Rload.a"]);
      wire(["C1.a", [4.6, 2]]);
      wire(["Vin.b", [-5, -2.5], [7.1, -2.5], "Rload.b"]);
      wire(["C1.b", [4.6, -2.5]]);
      wire(["D1.a", "GND"]);
      wire(["M1.G", [-2, 4.1]], { endPole: "ocirc", label: { text: "PWM", position: "left", t: 0.62 } });
      arrow({ x: 1.45, y: 2.9 }, { x: 2, y: 3.55 }, { x: 3, y: 3.55 }, { x: 3.55, y: 2.9 }, "$i_L(t)$");
    },
  ),
];

export function getTemplate(id: string): SchematicTemplate | undefined {
  const template = TEMPLATES.find((t) => t.id === id);
  return template && structuredClone(template);
}
