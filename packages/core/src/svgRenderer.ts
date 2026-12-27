import type {
  ArrowTip,
  CurrentAnnotation,
  Point,
  SchematicDocument,
  SvgRenderOptions,
  WireElement,
} from "./types.js";
import {
  boundsOf,
  computeAutoJunctions,
  distance,
  evaluateCubicBezier,
  evaluateCubicBezierTangent,
  fontSizes,
  getComponentPins,
  getDocumentBounds,
  getElementBounds,
  resolveWireVertices,
  roundCoord,
} from "./geometry.js";
import { getSymbol, getEffectiveStandard, getSymbolGraphic } from "./symbols/catalog.js";

const themes = {
  dark: { bg: "#0b0b0c", ink: "#ededeb", muted: "#82827d", grid: "#1c1c20" },
  light: { bg: "#ffffff", ink: "#111112", muted: "#57575a", grid: "#e8e8ec" },
  cream: { bg: "#fffcf0", ink: "#100f0f", muted: "#6f6e69", grid: "#e6e4d9" },
  transparent: { bg: "none", ink: "#111112", muted: "#57575a", grid: "none" },
};

const greek: Record<string, string> = {
  Omega: "Ω",
  omega: "ω",
  mu: "μ",
  pi: "π",
  theta: "θ",
  Delta: "Δ",
  delta: "δ",
  alpha: "α",
  beta: "β",
  gamma: "γ",
  lambda: "λ",
  phi: "φ",
  tau: "τ",
  sigma: "σ",
  rho: "ρ",
  epsilon: "ε",
  eta: "η",
  nu: "ν",
  chi: "χ",
  cdot: "·",
  times: "×",
  pm: "±",
  infty: "∞",
  approx: "≈",
  leq: "≤",
  geq: "≥",
  sqrt: "√",
  to: "→",
  parallel: "∥",
};
function plain(s: string) {
  return s
    .replace(/\$/g, "")
    .replace(/\\(?:mathrm|text|operatorname|mathit|mathbf)\b/g, "")
    .replace(/\\([a-zA-Z]+)/g, (_, k) => greek[k] ?? k)
    .replace(/\\[,;: ]/g, " ")
    .replace(/_({[0-9]+}|\d)/g, (_, v: string) => v.replace(/[0-9]/g, (k) => "₀₁₂₃₄₅₆₇₈₉"[Number(k)]!))
    .replace(/\^({[0-9]+}|\d)/g, (_, v: string) => v.replace(/[0-9]/g, (k) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[Number(k)]!))
    .replace(/[{}_]/g, "");
}
function xml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
const f = (x: number) => roundCoord(x, 6);
const xy = (p: Point) => `${f(p.x)},${f(-p.y)}`;
const shift = (p: Point, dx: number, dy: number) => ({ x: p.x + dx, y: p.y + dy });
const interp = (a: Point, b: Point, t: number) => shift(a, (b.x - a.x) * t, (b.y - a.y) * t);
const dash = (style?: string) =>
  style === "dashed"
    ? ' stroke-dasharray=".15 .1"'
    : style === "dotted"
      ? ' stroke-dasharray=".015 .08"'
      : "";
const width = (pt?: number) => (pt ? f((pt * 2.54) / 72.27) : 0.018);

function atLength(points: Point[], t: number) {
  const lengths = points.slice(1).map((b, i) => distance(points[i]!, b));
  let offset = lengths.reduce((a, b) => a + b, 0) * t;
  for (let i = 0; i < lengths.length; i++) {
    const len = lengths[i]!;
    if (offset <= len) return interp(points[i]!, points[i + 1]!, offset / (len || 1));
    offset -= len;
  }
  return points.at(-1)!;
}

export function renderSchematicToSvg(doc: SchematicDocument, options: SvgRenderOptions = {}): string {
  const theme = themes[options.theme ?? "light"];
  const ink = options.strokeColor ?? theme.ink,
    bg = options.backgroundColor ?? theme.bg;
  const paper = bg === "none" ? "#ffffff" : bg;
  const paths: string[] = [],
    defs: string[] = [],
    labels: Point[] = [],
    poles: Point[] = [];
  const colorOf = (e: { color?: string }) => e.color ?? ink;

  function text(p: Point, raw: string, color: string, size = 0.32, anchor = "middle", rotation = 0) {
    const lines = raw.split(/\n|\\\\/).map(plain);
    const w = Math.max(...lines.map((s) => s.length)) * size * 0.62,
      h = lines.length * size * 1.25;
    const left = anchor === "start" ? 0 : anchor === "end" ? -w : -w / 2;
    labels.push(shift(p, left, -h / 2), shift(p, left + w, h / 2));
    const transform = rotation ? ` transform="rotate(${-rotation} ${xy(p)})"` : "";
    paths.push(
      `<text x="${f(p.x)}" y="${f(-p.y)}"${transform} fill="${xml(color)}" stroke="none" text-anchor="${anchor}" dominant-baseline="central" font-size="${size}">` +
        lines
          .map(
            (str, i) =>
              `<tspan x="${f(p.x)}" y="${f(-p.y + (i - (lines.length - 1) / 2) * size * 1.25)}">${xml(str)}</tspan>`,
          )
          .join("") +
        "</text>",
    );
  }
  function offsetLabel(p: Point, raw: string, color: string, position = "above", gap = 0.28) {
    const dx = position === "left" ? -gap : position === "right" ? gap : 0;
    const dy = position === "above" ? gap : position === "below" ? -gap : 0;
    text(shift(p, dx, dy), raw, color, 0.32, dx < 0 ? "end" : dx > 0 ? "start" : "middle");
  }
  const markerIds = new Map<string, string>();
  function drawArrowTip(tip: ArrowTip, at: Point, tangent: Point, color: string, where: "start" | "end") {
    if (tip === "none") return "";
    const len = Math.hypot(tangent.x, tangent.y);
    // SVG is y-down, TikZ is y-up -> angle in SVG coords is atan2(-ty, tx)
    const angleDeg = roundCoord((Math.atan2(-tangent.y, tangent.x) * 180) / Math.PI, 3);
    const s = 0.019;
    const shape = {
      stealth: `<path d="M-10 -5L0 0L-10 5L-7.3 0Z" fill="${xml(color)}" stroke="none"/>`,
      latex: `<path d="M-10 -4Q-4 -3 0 0Q-4 3 -10 4L-9 0Z" fill="${xml(color)}" stroke="none"/>`,
      open: `<path d="M-10 -5L0 0L-10 5" fill="none" stroke="${xml(color)}" stroke-width="1.35"/>`,
      bar: `<path d="M0 -5V5" fill="none" stroke="${xml(color)}" stroke-width="1.5"/>`,
      dot: `<circle cx="0" cy="0" r="3.6" fill="${xml(color)}" stroke="none"/>`,
    }[tip];
    if (!shape) return "";
    const key = tip + ":" + color;
    let id = markerIds.get(key);
    if (!id) {
      id = "ct-" + tip + "-" + markerIds.size;
      if (!markerIds.size)
        defs.push(
          "<style>@supports (marker-end: url(#ct-tip)) { .ct-tip-fallback { display:none } }</style>",
        );
      defs.push(
        `<marker id="${id}" markerUnits="userSpaceOnUse" markerWidth=".19" markerHeight=".19" viewBox="-10 -5 10 10" refX="0" refY="0" orient="auto-start-reverse" overflow="visible">${shape}</marker>`,
      );
      markerIds.set(key, id);
    }
    // Keep an explicit tip for PDF converters that ignore SVG markers and CSS feature queries.
    if (len > 1e-6)
      paths.push(
        `<g class="ct-tip-fallback" data-arrow-tip="${xml(tip)}" transform="translate(${xy(at)}) rotate(${angleDeg}) scale(${f(s)})">${shape}</g>`,
      );
    return ` marker-${where}="url(#${id})"`;
  }
  function pole(p: Point, kind: string | undefined, color: string) {
    if (!kind || kind === "none") return;
    poles.push(p);
    const open = kind === "o" || kind === "ocirc";
    paths.push(
      `<circle cx="${f(p.x)}" cy="${f(-p.y)}" r="${open ? 0.064 : 0.055}" fill="${xml(open ? paper : color)}" stroke="${xml(color)}" stroke-width=".017"/>`,
    );
  }
  function measure(a: Point, b: Point, ann: CurrentAnnotation, color: string, voltage = false) {
    const len = distance(a, b);
    if (!len) return;
    const side = ann.position === "below" ? -1 : 1;
    const nx = ((a.y - b.y) / len) * side,
      ny = ((b.x - a.x) / len) * side;
    const gap = voltage ? 0.82 : 0;
    const from = shift(interp(a, b, voltage ? 0.15 : 0.19), nx * gap, ny * gap);
    const to = shift(interp(a, b, voltage ? 0.85 : 0.65), nx * gap, ny * gap);
    const marker =
      ann.direction === "<"
        ? drawArrowTip("stealth", from, { x: from.x - to.x, y: from.y - to.y }, color, "start")
        : drawArrowTip("stealth", to, { x: to.x - from.x, y: to.y - from.y }, color, "end");
    paths.push(`<path d="M${xy(from)}L${xy(to)}" stroke="${xml(color)}" stroke-width=".019"${marker}/>`);
    const p = shift(interp(from, to, 0.5), nx * 0.26, ny * 0.26);
    text(p, ann.label, color, 0.29, Math.abs(nx) > 0.7 ? (nx < 0 ? "end" : "start") : "middle");
  }
  for (const s of doc.elements) {
    if (s.kind !== "shape") continue;
    const color = colorOf(s);
    const op =
      typeof s.fillOpacity === "number" && Number.isFinite(s.fillOpacity)
        ? Math.min(1, Math.max(0, s.fillOpacity))
        : 1;
    const rot = typeof s.rotation === "number" && Number.isFinite(s.rotation) ? s.rotation : 0;
    const cr =
      typeof s.cornerRadius === "number" && Number.isFinite(s.cornerRadius) && s.cornerRadius > 0
        ? s.cornerRadius
        : 0;
    const attrs = `fill="${xml(s.fill ?? "none")}" fill-opacity="${f(op)}" stroke="${s.stroke === "none" ? "none" : xml(color)}" stroke-width="${width(s.strokeWidth)}"${dash(s.stroke)}`;
    paths.push(`<g transform="rotate(${-rot} ${xy(s)})">`);
    if (s.shape === "rect")
      paths.push(
        `<rect x="${f(s.x - s.width / 2)}" y="${f(-s.y - s.height / 2)}" width="${f(s.width)}" height="${f(s.height)}" rx="${f(cr)}" ${attrs}/>`,
      );
    else if (s.shape === "polygon")
      paths.push(`<polygon points="${s.points?.map(xy).join(" ") ?? ""}" ${attrs}/>`);
    else
      paths.push(
        `<ellipse cx="${f(s.x)}" cy="${f(-s.y)}" rx="${f(s.width / 2)}" ry="${f(s.height / 2)}" ${attrs}/>`,
      );
    if (s.label) {
      const left = s.labelPos === "top-left";
      text(
        shift(
          s,
          left ? 0.14 - s.width / 2 : 0,
          s.labelPos === "bottom"
            ? 0.27 - s.height / 2
            : left || s.labelPos === "top"
              ? s.height / 2 - 0.27
              : 0,
        ),
        s.label,
        color,
        0.3,
        left ? "start" : "middle",
      );
    }
    paths.push("</g>");
  }
  const wires = doc.elements.filter((w): w is WireElement => w.kind === "wire");
  for (const w of wires) {
    const pts = resolveWireVertices(doc, w),
      color = colorOf(w);
    if (pts.length < 2) continue;
    paths.push(
      `<polyline points="${pts.map(xy).join(" ")}" stroke="${xml(color)}" stroke-width="${width(w.strokeWidth)}"${dash(w.style)}/>`,
    );
    pole(pts[0]!, w.startPole, color);
    pole(pts.at(-1)!, w.endPole, color);
    if (w.label) offsetLabel(atLength(pts, w.label.t ?? 0.5), w.label.text, color, w.label.position);
    if (w.currentArrow) {
      let j = 1;
      for (let i = 2; i < pts.length; i++)
        if (distance(pts[i - 1]!, pts[i]!) > distance(pts[j - 1]!, pts[j]!)) j = i;
      measure(pts[j - 1]!, pts[j]!, w.currentArrow, color);
    }
  }

  for (const c of doc.elements) {
    if (c.kind !== "component") continue;
    const sym = getSymbol(c.symbolId);
    if (!sym) continue;
    const g = getSymbolGraphic(sym, getEffectiveStandard(c, doc.settings.standard));
    const pins = getComponentPins(c, doc.settings.standard);
    const scale = c.scale ?? 1,
      color = colorOf(c),
      bipole = sym.placement === "bipole";
    const half = (c.span ?? sym.defaultSpan ?? 2) / 2,
      body = (g.bodyHalfWidth ?? 0) * scale;
    paths.push(
      `<g data-symbol="${xml(sym.id)}" color="${xml(color)}" transform="translate(${xy(c)}) rotate(${-c.rotation}) scale(${c.mirrorX ? -1 : 1} ${c.mirrorY ? -1 : 1})">`,
    );
    if (bipole)
      paths.push(
        `<path d="M${-half} 0H${-body}M${body} 0H${half}" stroke="currentColor" stroke-width="${width(c.strokeWidth)}"/>`,
      );
    paths.push(
      `<g transform="scale(${scale})">${g.svg.replaceAll("var(--canvas-bg, #0b0b0c)", xml(paper))}</g></g>`,
    );
    const bounds = getElementBounds(doc, c);
    const vertical = Math.abs(Math.sin((c.rotation * Math.PI) / 180)) > 0.707;
    const top = bipole ? Math.max(0.56, bounds.maxY - c.y + 0.22) : bounds.maxY - c.y + 0.24;
    const bottom = bipole ? Math.max(0.56, c.y - bounds.minY + 0.22) : c.y - bounds.minY + 0.24;
    const pos = c.labelPos && c.labelPos !== "auto" ? c.labelPos : bipole && vertical ? "right" : "top";
    const caption = (raw: string, side: string) => {
      const dx = side === "left" ? bounds.minX - c.x - 0.12 : side === "right" ? bounds.maxX - c.x + 0.12 : 0;
      const dy = side === "top" ? top : side === "bottom" ? -bottom : 0;
      text(shift(c, dx, dy), raw, color, 0.32, dx < 0 ? "end" : dx > 0 ? "start" : "middle");
    };
    if (c.label) caption(c.label, pos);
    else if (sym.category !== "grounds") caption(c.designator, pos);
    if (c.value)
      caption(
        c.value,
        pos === "top" ? "bottom" : pos === "bottom" ? "top" : pos === "right" ? "left" : "right",
      );
    if (bipole) {
      const a = pins.find((p) => p.pin === "a")!,
        b = pins.find((p) => p.pin === "b")!;
      const [left, right] = c.poles?.split("-") ?? [];
      pole(a, left, color);
      pole(b, right, color);
      if (c.current)
        measure(a, interp(a, b, Math.max(0.15, (half - body) / (half * 2 || 1))), c.current, color);
      if (c.voltage) measure(a, b, c.voltage, color, true);
    }
    if (options.showPinDots) {
      for (const pin of pins)
        paths.push(`<circle cx="${pin.x}" cy="${-pin.y}" r=".05" fill="${theme.muted}"/>`);
    }
  }

  for (const e of doc.elements) if (e.kind === "junction") pole(e, e.filled === false ? "o" : "*", ink);
  for (const p of computeAutoJunctions(doc))
    if (!poles.some((q) => distance(p, q) <= 0.02)) pole(p, "*", ink);
  for (const e of doc.elements) {
    if (e.kind !== "curve") continue;
    const color = colorOf(e),
      t = e.labelT ?? 0.5;
    const segment = e.curved ? `C${xy(e.c1)} ${xy(e.c2)} ` : "L";
    const t0 = e.curved
      ? evaluateCubicBezierTangent(e.start, e.c1, e.c2, e.end, 0)
      : { x: e.end.x - e.start.x, y: e.end.y - e.start.y };
    const t1 = e.curved
      ? evaluateCubicBezierTangent(e.start, e.c1, e.c2, e.end, 1)
      : { x: e.end.x - e.start.x, y: e.end.y - e.start.y };
    const startMarker = drawArrowTip(e.startArrow, e.start, { x: -t0.x, y: -t0.y }, color, "start");
    const endMarker = drawArrowTip(e.endArrow, e.end, t1, color, "end");
    paths.push(
      `<path d="M${xy(e.start)}${segment}${xy(e.end)}" stroke="${xml(color)}" stroke-width="${width(e.strokeWidth)}"${dash(e.style)}${startMarker}${endMarker}/>`,
    );
    if (e.label)
      offsetLabel(
        e.curved ? evaluateCubicBezier(e.start, e.c1, e.c2, e.end, t) : interp(e.start, e.end, t),
        e.label,
        color,
        e.labelPos,
      );
  }
  for (const e of doc.elements) {
    if (e.kind !== "text") continue;
    const color = colorOf(e),
      size = fontSizes[e.fontSize ?? "md"];
    const w = Math.max(...e.text.split(/\n|\\\\/).map((s) => plain(s).length)) * size * 0.62;
    const h = e.text.split(/\n|\\\\/).length * size * 1.3;
    paths.push(`<g transform="rotate(${-(e.rotation ?? 0)} ${xy(e)})">`);
    if (e.framed)
      paths.push(
        `<rect x="${e.x - w / 2 - 0.1}" y="${-e.y - h / 2 - 0.06}" width="${w + 0.2}" height="${h + 0.12}" stroke="${xml(color)}" stroke-width=".015"/>`,
      );
    const left = e.align === "left",
      right = e.align === "right";
    text(
      shift(e, left ? -w / 2 : right ? w / 2 : 0, 0),
      e.text,
      color,
      size,
      left ? "start" : right ? "end" : "middle",
    );
    paths.push("</g>");
  }

  const b = getDocumentBounds(doc);
  const bounds = boundsOf([...labels, { x: b.minX, y: b.minY }, { x: b.maxX, y: b.maxY }]);
  const padding = options.paddingCm ?? 0.5,
    px = options.pxPerCm ?? 64;
  const x = f(bounds.minX - padding),
    y = f(-bounds.maxY - padding),
    w = f(Math.max(0.01, bounds.width + 2 * padding)),
    h = f(Math.max(0.01, bounds.height + 2 * padding));
  const rect = `<rect x="${x}" y="${y}" width="${w}" height="${h}"`;
  const backdrop = bg === "none" ? [] : [rect + ` fill="${xml(bg)}"/>`];
  const grid = doc.settings.gridSize;
  if ((options.showGrid ?? doc.settings.showGrid) && grid > 0 && theme.grid !== "none") {
    defs.push(
      `<pattern id="ct-grid" width="${grid}" height="${grid}" patternUnits="userSpaceOnUse"><path d="M${grid} 0H0V${grid}" fill="none" stroke="${theme.grid}" stroke-width="${f(1.5 / px)}"/></pattern>`,
    );
    backdrop.push(rect + ' fill="url(#ct-grid)"/>');
  }
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${f(w * px)}" height="${f(h * px)}" viewBox="${x} ${y} ${w} ${h}" fill="none" font-family="Cambria, Georgia, serif" stroke-linecap="round" stroke-linejoin="round">`,
    "<defs>",
    ...defs,
    "</defs>",
    ...backdrop,
    ...paths,
    "</svg>",
  ].join("\n");
}
