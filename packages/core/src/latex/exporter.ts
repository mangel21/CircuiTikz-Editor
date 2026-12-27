import type {
  ArrowTip,
  ComponentElement,
  CurrentAnnotation,
  LatexExportOptions,
  Point,
  SchematicDocument,
  WireElement,
} from "../types.js";
import {
  computeAutoJunctions,
  distance,
  getElementBounds,
  getComponentPins,
  resolvePinRef,
  resolveWireVertices,
  roundCoord,
} from "../geometry.js";
import { getSymbol, getEffectiveStandard, getSymbolTikzToken } from "../symbols/catalog.js";
import { resolveNodeLabelSide } from "../layout.js";

const tips: Record<ArrowTip, string> = {
  none: "",
  stealth: "Stealth",
  latex: "Latex",
  open: "{Stealth[open]}",
  bar: "|",
  dot: "Circle",
};
const fonts = { xs: "scriptsize", sm: "small", md: "normalsize", lg: "large", xl: "Large" };
const positions = {
  auto: "above",
  top: "above",
  bottom: "below",
  left: "left",
  right: "right",
  center: "center",
};
const namedColors = new Set(
  "black blue brown cyan darkgray gray green lightgray lime magenta olive orange pink purple red teal violet white yellow".split(
    " ",
  ),
);

function looksLikeMath(s: string): boolean {
  if (/[_^\\]/.test(s)) return true;
  if (/^[A-Za-z]{2,}$/.test(s) || /^[A-Za-z]+(?:-[A-Za-z]{2,})+$/.test(s)) return false;
  return /^[\w.+\-=/()]+$/.test(s);
}

function label(text?: string) {
  if (typeof text !== "string") return "";
  const s = text.trim();
  if (!s) return "";
  const escaped = s.replace(/(?<!\\)([%#])/g, "\\$1");
  if (escaped.includes("$") || /^\\(?:\(|\[|text|SI|qty|unit)/.test(escaped)) return escaped;
  if (looksLikeMath(escaped)) return "$" + escaped + "$";
  return escaped.replace(/(?<!\\)&/g, "\\&");
}

function annotation(key: string, a: CurrentAnnotation) {
  return (
    key +
    (a.position === "above" ? "^" : a.position === "below" ? "_" : "") +
    (a.direction ?? "") +
    "={" +
    label(a.label) +
    "}"
  );
}

function opts(items: string[]) {
  return items.length ? "[" + items.join(", ") + "]" : "";
}

function pole(p: WireElement["startPole"]) {
  return p === "circ" ? "*" : p === "ocirc" ? "o" : "";
}

export interface LatexExportWithMapResult {
  latex: string;
  /** 0-indexed line index -> SchematicElement.id emitted on that line. */
  lineToElementId: Record<number, string>;
  /** SchematicElement.id -> 0-indexed line index emitted for that element. */
  elementIdToLine: Record<string, number>;
}

export function exportToLatex(doc: SchematicDocument, options: LatexExportOptions = {}): string {
  return exportToLatexWithMap(doc, options).latex;
}

export function exportToLatexWithMap(
  doc: SchematicDocument,
  options: LatexExportOptions = {},
): LatexExportWithMapResult {
  const { standalone = false, includeComments = false, precision = 2, scale = doc.settings.scale } = options;
  const n = (v: number) => String(roundCoord(v, precision));
  const xy = (p: Point) => `(${n(p.x)},${n(p.y)})`;
  const colors = new Map<string, string>();
  function color(val: string) {
    const raw = val.trim().toLowerCase();
    if (namedColors.has(raw) || raw === "none") return raw;
    let hex = raw.replace(/^#/, "");
    if (/^[a-f0-9]{3}$/.test(hex))
      hex = hex
        .split("")
        .map((c) => c + c)
        .join("");
    if (!/^[a-f0-9]{6}([a-f0-9]{2})?$/.test(hex)) return "black";
    hex = hex.slice(0, 6).toUpperCase();
    const name = "ct" + hex;
    colors.set(name, hex);
    return name;
  }
  function line(e: { color?: string; strokeWidth?: number; style?: string }) {
    const o: string[] = [];
    if (e.color) o.push("color=" + color(e.color));
    if (e.strokeWidth) o.push("line width=" + e.strokeWidth + "pt");
    if (e.style && e.style !== "solid") o.push(e.style);
    return o;
  }
  const entries: Array<{ text: string; elementId?: string }> = [];
  const pushLine = (text: string, elementId?: string) => {
    entries.push(elementId ? { text, elementId } : { text });
  };
  function section(s: string) {
    if (includeComments) pushLine("% " + s);
  }
  const components = doc.elements.filter((e): e is ComponentElement => e.kind === "component");
  const names = new Map<string, string>();
  const used = new Set<string>();
  for (const c of components) {
    let name = c.designator.replace(/[^A-Za-z0-9_+-]/g, "") || "X";
    while (used.has(name)) name += "_";
    names.set(c.id, name);
    used.add(name);
  }
  const explicit = doc.elements.filter((e) => e.kind === "junction");
  const dots: Point[] = [],
    occupied: Point[] = [];
  function remember(p: Point, mark?: string) {
    if (mark === "o" || mark === "*") occupied.push(p);
  }

  section("Shapes");
  for (const e of doc.elements) {
    if (e.kind !== "shape") continue;
    const o = line(e);
    if (e.stroke === "none") o.push("draw=none");
    else if (e.stroke !== "solid") o.push(e.stroke);
    if (e.fill) o.push("fill=" + color(e.fill));
    if (e.fillOpacity !== undefined) o.push("fill opacity=" + e.fillOpacity);
    if (e.cornerRadius) o.push("rounded corners=" + n(e.cornerRadius) + "cm");
    if (e.rotation) o.push("rotate around={" + n(e.rotation) + ":" + xy(e) + "}");
    const x = e.x - e.width / 2,
      y = e.y - e.height / 2;
    let path: string;
    if (e.shape === "rect") path = xy({ x, y }) + " rectangle " + xy({ x: x + e.width, y: y + e.height });
    else if (e.shape === "polygon") {
      if (!e.points?.length) continue;
      path = e.points.map(xy).join(" -- ") + " -- cycle";
    } else path = xy(e) + " ellipse [x radius=" + n(e.width / 2) + "cm, y radius=" + n(e.height / 2) + "cm]";
    if (e.label) {
      const pos = e.labelPos ?? "center";
      const anchor =
        pos === "top-left" ? "north west" : pos === "top" ? "north" : pos === "bottom" ? "south" : "center";
      const at = {
        x: pos === "top-left" ? x : e.x,
        y: pos === "bottom" ? y : pos === "center" ? e.y : y + e.height,
      };
      path +=
        " node[anchor=" +
        anchor +
        ", font=\\small, inner sep=4pt, text opacity=1] at " +
        xy(at) +
        " {" +
        label(e.label) +
        "}";
    }
    pushLine("\\draw" + opts(o) + " " + path + ";", e.id);
  }

  section("Components");
  for (const c of components) {
    const sym = getSymbol(c.symbolId);
    if (!sym) {
      if (includeComments) pushLine("% Unknown symbol " + c.symbolId.replace(/\s+/g, " "));
      continue;
    }
    const name = names.get(c.id)!;
    const standard = getEffectiveStandard(c, doc.settings.standard);
    const o = [getSymbolTikzToken(sym, standard), ...(sym.tikzExtraOptions ?? [])];
    if (c.styleVariant && c.styleVariant !== "inherit") o.unshift(standard);
    for (const key of ["bulk", "bodydiode", "solderdot", "emptycircle", "nocircle", "photo"]) {
      if (c.options?.[key] === true) o.push(key);
    }
    if (sym.placement === "node") {
      if (c.rotation) o.push("rotate=" + n(c.rotation));
      if (c.mirrorX) o.push("xscale=-1");
      if (c.mirrorY) o.push("yscale=-1");
      if (c.scale && c.scale !== 1) o.push("scale=" + n(c.scale));
      o.push(...line(c));
      const box = getElementBounds(doc, c);
      const sideKey = resolveNodeLabelSide(doc, c);
      const side = positions[sideKey];
      const textAlign = side === "right" ? "left" : side === "left" ? "right" : "center";
      const caption = (s: string, content: string, multiLine = false) => {
        const x = s === "left" ? box.minX : s === "right" ? box.maxX : c.x;
        const y = s === "below" ? box.minY : s === "above" ? box.maxY : c.y;
        const placement = s === "center" ? "anchor=center" : s;
        return (
          " node[" +
          placement +
          (multiLine ? ", align=" + textAlign : "") +
          (c.color ? ", text=" + color(c.color) : "") +
          "] at " +
          xy({ x, y }) +
          " {" +
          content +
          "}"
        );
      };
      let node = "\\node" + opts(o) + " (" + name + ") at " + xy(c) + " {" + (sym.nodeText ?? "") + "}";
      if (c.label && c.value) {
        node += caption(side, label(c.label) + "\\\\{\\footnotesize " + label(c.value) + "}", true);
      } else if (c.label) {
        node += caption(side, label(c.label));
      } else if (c.value) {
        node += caption(side, "{\\footnotesize " + label(c.value) + "}");
      }
      pushLine(node + ";", c.id);
    } else {
      const pins = getComponentPins(c, doc.settings.standard);
      const a = pins.find((p) => p.pin === "a")!,
        b = pins.find((p) => p.pin === "b")!;
      o.push("n=" + name);
      if (!!c.mirrorY !== !!c.mirrorX) o.push("mirror");
      if (c.scale && c.scale !== 1) o.push("bipoles/length=" + roundCoord(1.4 * c.scale, 5) + "cm");
      if (c.label) {
        let side = "";
        if (c.labelPos && c.labelPos !== "auto" && c.labelPos !== "center") {
          const normal = { x: a.y - b.y, y: b.x - a.x };
          const sign =
            c.labelPos === "top"
              ? normal.y
              : c.labelPos === "bottom"
                ? -normal.y
                : c.labelPos === "left"
                  ? -normal.x
                  : normal.x;
          side = sign < 0 || (sign === 0 && ["right", "bottom"].includes(c.labelPos)) ? "_" : "^";
        }
        o.push("l" + side + "={" + label(c.label) + "}");
        if (c.value)
          o.push("a" + (side === "_" ? "^" : side === "^" ? "_" : "") + "={" + label(c.value) + "}");
      } else if (c.value) o.push("a={" + label(c.value) + "}");
      if (c.voltage?.label) o.push(annotation("v", c.voltage));
      if (c.current?.label) o.push(annotation("i", c.current));
      if (c.poles) {
        o.push(c.poles);
        const [l, r] = c.poles.split("-");
        remember(a, l);
        remember(b, r);
      }
      pushLine("\\draw" + opts(line(c)) + " " + xy(a) + " to" + opts(o) + " " + xy(b) + ";", c.id);
    }
  }

  section("Wires");
  for (const w of doc.elements) {
    if (w.kind !== "wire" || w.points.length < 2) continue;
    const pts = resolveWireVertices(doc, w);
    const at = (i: number) => {
      const ref = w.points[i]?.pinRef;
      const p = ref && resolvePinRef(doc, ref);
      if (p) {
        const c = components.find((c) => c.id === p.componentId)!;
        if (getSymbol(c.symbolId)?.placement === "node" || !["a", "b"].includes(p.pin)) {
          return "(" + names.get(c.id) + (p.tikzAnchor ? "." + p.tikzAnchor : "") + ")";
        }
      }
      return xy(pts[i]!);
    };
    const lengths = pts.slice(1).map((p, i) => distance(p, pts[i]!));
    const total = lengths.reduce((x, y) => x + y, 0);
    let remaining = total * (w.label?.t ?? 0.5),
      labeled = false;
    const longest = lengths.indexOf(Math.max(...lengths));
    let path = at(0),
      wireLabel = "",
      skipBend = false;
    for (let i = 1; i < pts.length; i++) {
      const left = i === 1 ? pole(w.startPole) : "",
        right = i === pts.length - 1 ? pole(w.endPole) : "";
      const o = ["short"];
      if (left || right) o.push(left + "-" + right);
      if (i - 1 === longest && w.currentArrow?.label) o.push(annotation("i", w.currentArrow));
      // Collapse a plain elbow only when neither leg has its own annotation or anchor.
      const prev = pts[i - 1]!,
        corner = pts[i]!,
        next = pts[i + 1];
      if (skipBend) skipBend = false;
      else if (
        next &&
        !w.points[i]?.pinRef &&
        !w.currentArrow &&
        !left &&
        !(i + 1 === pts.length - 1 && pole(w.endPole)) &&
        prev.x !== next.x &&
        prev.y !== next.y &&
        ((prev.x === corner.x && corner.y === next.y) || (prev.y === corner.y && corner.x === next.x))
      ) {
        path += (prev.x === corner.x ? " |- " : " -| ") + at(i + 1);
        skipBend = true;
      } else path += (o.length > 1 ? " to" + opts(o) + " " : " -- ") + at(i);
      const len = lengths[i - 1]!;
      if (w.label?.text && !labeled && (remaining <= len || i === pts.length - 1)) {
        // CircuiTikZ's "short" path resets TikZ's pos reference. Use the actual wire coordinate.
        const a = pts[i - 1]!,
          b = pts[i]!,
          t = remaining / (len || 1);
        wireLabel =
          " node[" +
          (w.label.position ?? "above") +
          "] at " +
          xy({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }) +
          " {" +
          label(w.label.text) +
          "}";
        labeled = true;
      }
      remaining -= len;
    }
    remember(pts[0]!, pole(w.startPole));
    remember(pts.at(-1)!, pole(w.endPole));
    pushLine("\\draw" + opts(line(w)) + " " + path + wireLabel + ";", w.id);
  }
  section("Junctions");
  for (const p of [...explicit, ...computeAutoJunctions(doc)]) {
    if (
      dots.some((q) => distance(p, q) <= 0.02) ||
      (!("kind" in p) && occupied.some((q) => distance(p, q) <= 0.02))
    )
      continue;
    dots.push(p);
    pushLine(
      "\\node[" + ("filled" in p && p.filled === false ? "ocirc" : "circ") + "] at " + xy(p) + " {};",
      "id" in p && typeof p.id === "string" ? p.id : undefined,
    );
  }

  section("Annotations");
  for (const e of doc.elements) {
    if (e.kind === "curve") {
      const o = line(e);
      if (e.startArrow !== "none" || e.endArrow !== "none")
        o.push(tips[e.startArrow] + "-" + tips[e.endArrow]);
      const segment = e.curved ? " .. controls " + xy(e.c1) + " and " + xy(e.c2) + " .. " : " -- ";
      const text = e.label
        ? " node[pos=" + n(e.labelT ?? 0.5) + ", " + (e.labelPos ?? "above") + "] {" + label(e.label) + "}"
        : "";
      pushLine("\\draw" + opts(o) + " " + xy(e.start) + segment + xy(e.end) + text + ";", e.id);
    }
    if (e.kind === "text") {
      const o = ["align=" + (e.align ?? "center"), "font=\\" + fonts[e.fontSize ?? "md"], ...line(e)];
      if (e.anchor === "left") o.push("anchor=west");
      else if (e.anchor === "right") o.push("anchor=east");
      else if (e.anchor === "top") o.push("anchor=north");
      else if (e.anchor === "bottom") o.push("anchor=south");
      if (e.framed) o.push("draw", "inner xsep=5pt", "inner ysep=3.5pt");
      if (e.rotation) o.push("rotate=" + n(e.rotation));
      pushLine(
        "\\node" + opts(o) + " at " + xy(e) + " {" + e.text.split("\n").map(label).join("\\\\") + "};",
        e.id,
      );
    }
  }
  const env: string[] = [doc.settings.standard];
  if (scale !== 1) env.push("scale=" + scale, "transform shape");
  const out: string[] = [];
  const lineToElementId: Record<number, string> = {};
  const elementIdToLine: Record<string, number> = {};
  if (standalone) {
    out.push(
      "\\documentclass[border=6pt]{standalone}",
      "\\usepackage[siunitx]{circuitikz}",
      "\\usetikzlibrary{arrows.meta, calc, positioning}",
    );
    if (doc.settings.preambleExtra) out.push(doc.settings.preambleExtra);
    out.push("\\begin{document}");
  }
  out.push("\\begin{circuitikz}" + opts(env));
  for (const [name, hex] of colors) out.push("  \\definecolor{" + name + "}{HTML}{" + hex + "}");
  for (const entry of entries) {
    const idx = out.length;
    out.push("  " + entry.text);
    if (entry.elementId) {
      lineToElementId[idx] = entry.elementId;
      if (elementIdToLine[entry.elementId] === undefined) {
        elementIdToLine[entry.elementId] = idx;
      }
    }
  }
  out.push("\\end{circuitikz}");
  if (standalone) out.push("\\end{document}");
  return {
    latex: out.join("\n") + "\n",
    lineToElementId,
    elementIdToLine,
  };
}
