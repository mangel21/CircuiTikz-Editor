import type {
  ArrowTip,
  ComponentElement,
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
import { resolveNodeLabelSide } from "./layout.js";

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
  kilo: "k",
  milli: "m",
  micro: "μ",
  nano: "n",
  pico: "p",
  mega: "M",
  giga: "G",
  ohm: "Ω",
  volt: "V",
  ampere: "A",
  farad: "F",
  henry: "H",
  hertz: "Hz",
  watt: "W",
  second: "s",
  percent: "%",
};

const SUB_DIGITS = "₀₁₂₃₄₅₆₇₈₉";
const SUP_DIGITS = "⁰¹²³⁴⁵⁶⁷⁸⁹";

function xml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function readBalancedGroup(s: string, start: number): { content: string; end: number } | null {
  if (s[start] !== "{") return null;
  let depth = 0;
  for (let i = start; i < s.length; i++) {
    if (s[i] === "\\" && i + 1 < s.length) {
      i++;
      continue;
    }
    if (s[i] === "{") depth++;
    else if (s[i] === "}") {
      depth--;
      if (depth === 0) return { content: s.slice(start + 1, i), end: i + 1 };
    }
  }
  return null;
}

function preprocessTex(raw: string): string {
  let s = raw
    .replace(/\$/g, "")
    .replace(/\\(?:left|right|bigl|bigr|Bigl|Bigr|big|Big|displaystyle|textstyle)\b\s*/g, "")
    .replace(/\\([%&#])/g, "$1")
    .replace(/\\!/g, "")
    .replace(/\\[,;: ]/g, " ");

  // Expand \frac{A}{B}, \SI{val}{unit}, \qty{val}{unit}, \text{...}, \mathrm{...}
  let guard = 0;
  while (guard++ < 30) {
    const m = s.match(/\\(frac|SI|qty|text|mathrm|operatorname|mathit|mathbf)\s*\{/);
    if (!m || m.index === undefined) break;
    const cmd = m[1]!;
    const brace1 = s.indexOf("{", m.index);
    const g1 = readBalancedGroup(s, brace1);
    if (!g1) break;
    // Preserve word boundary if a preceding TeX command like `\mu` immediately precedes `\text{F}`
    const before = s.slice(0, m.index);
    const sep = /\\[a-zA-Z]+$/.test(before) ? " " : "";
    if (cmd === "frac" || cmd === "SI" || cmd === "qty") {
      let nextIdx = g1.end;
      while (nextIdx < s.length && /\s/.test(s[nextIdx]!)) nextIdx++;
      const g2 = readBalancedGroup(s, nextIdx);
      if (!g2) break;
      if (cmd === "frac") {
        const a = g1.content.trim();
        const b = g2.content.trim();
        const wrap = (t: string) => (/[+\-\s]/.test(t) ? `(${t})` : t);
        s = before + sep + `${wrap(a)}/${wrap(b)}` + s.slice(g2.end);
      } else {
        const unit = g2.content.replace(/\\([a-zA-Z]+)/g, (_, k: string) => greek[k] ?? k).replace(/\s+/g, "");
        s = before + sep + `${g1.content} ${unit}` + s.slice(g2.end);
      }
    } else {
      s = before + sep + g1.content + s.slice(g1.end);
    }
  }

  return s
    .replace(/\\([a-zA-Z]+)\s?/g, (full, k: string) =>
      k in greek ? greek[k]! : full.endsWith(" ") ? k + " " : k,
    );
}

interface TextRun {
  text: string;
  script: "normal" | "sub" | "sup";
}

function parseMathRuns(raw: string): TextRun[] {
  const s = preprocessTex(raw);
  const runs: TextRun[] = [];
  const push = (text: string, script: TextRun["script"]) => {
    if (!text) return;
    const last = runs.at(-1);
    if (last && last.script === script) last.text += text;
    else runs.push({ text, script });
  };

  let i = 0;
  while (i < s.length) {
    const ch = s[i]!;
    if ((ch === "_" || ch === "^") && i + 1 < s.length) {
      const script = ch === "_" ? "sub" : "sup";
      let content = "";
      let next = i + 1;
      if (s[next] === "{") {
        const g = readBalancedGroup(s, next);
        if (g) {
          content = g.content.replace(/[{}]/g, "");
          next = g.end;
        }
      } else {
        content = s[next]!;
        next = i + 2;
      }
      if (/^[0-9]+$/.test(content)) {
        const table = script === "sub" ? SUB_DIGITS : SUP_DIGITS;
        push(
          content.replace(/[0-9]/g, (d) => table[Number(d)]!),
          "normal",
        );
      } else {
        push(content, script);
      }
      i = next;
    } else if (ch === "{" || ch === "}") {
      i++;
    } else {
      push(ch, "normal");
      i++;
    }
  }
  return runs;
}

function charWidthWeight(ch: string): number {
  if ("ilIjtfr.,;:!|' ".includes(ch)) return 0.55;
  if ("MWmw@%".includes(ch)) return 1.32;
  if (/[A-Z0-9]/.test(ch)) return 1.05;
  return 0.88;
}

function visibleWidthFactor(runs: TextRun[]): number {
  let total = 0;
  for (const r of runs) {
    const scale = r.script === "normal" ? 1 : 0.72;
    for (const ch of r.text) total += charWidthWeight(ch) * scale;
  }
  return total;
}

/**
 * Renders optional CircuiTikZ visual modifiers (`bodydiode`, `photo`, `bulk`)
 * in the component's local SVG y-down coordinate system so SVG previews, exports,
 * and the web canvas match real pdflatex output.
 */
export function componentOptionOverlaySvg(comp: Pick<ComponentElement, "symbolId" | "options">): string {
  const opts = comp.options;
  if (!opts) return "";
  const parts: string[] = [];
  if (opts.bodydiode === true) {
    parts.push(
      '<path d="M0 -0.46H0.42V-0.11M0.42 0.11V0.46H0M0.31 -0.11H0.53" stroke="currentColor" stroke-width="0.016" fill="none"/>',
      '<path d="M0.32 0.11L0.42 -0.11L0.52 0.11Z" fill="none" stroke="currentColor" stroke-width="0.016"/>',
      '<circle cx="0" cy="-0.46" r="0.042" fill="currentColor" stroke="none"/>',
      '<circle cx="0" cy="0.46" r="0.042" fill="currentColor" stroke="none"/>',
    );
  }
  if (opts.photo === true) {
    parts.push(
      '<path d="M-0.98 -0.22L-0.58 -0.04M-0.98 0.04L-0.58 0.22" stroke="currentColor" stroke-width="0.016" fill="none"/>',
      '<path d="M-0.69 -0.14L-0.54 -0.02L-0.72 -0.03Z M-0.69 0.12L-0.54 0.24L-0.72 0.23Z" fill="currentColor" stroke="none"/>',
    );
  }
  if (opts.bulk === true) {
    parts.push(
      '<path d="M0 0H0.46" stroke="currentColor" stroke-width="0.016" fill="none"/>',
    );
  }
  return parts.join("");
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
    const rawLines = raw.split(/\n|\\\\/);
    const parsedLines = rawLines.map(parseMathRuns);
    const w = Math.max(0.5, ...parsedLines.map(visibleWidthFactor)) * size * 0.55,
      h = parsedLines.length * size * 1.25;
    const left = anchor === "start" ? 0 : anchor === "end" ? -w : -w / 2;
    labels.push(shift(p, left, -h / 2), shift(p, left + w, h / 2));
    const transform = rotation ? ` transform="rotate(${-rotation} ${xy(p)})"` : "";
    const subSize = f(size * 0.72);
    const lineEls = parsedLines
      .map((runs, i) => {
        const baseY = -p.y + size * 0.34 + (i - (parsedLines.length - 1) / 2) * size * 1.25;
        if (runs.length === 0) return "";
        // Keep one outer <tspan x y> per line on the alphabetic baseline and use relative `dy`
        // for sub/superscripts so all renderers (including resvg) keep exact baseline alignment.
        let curOffset = 0;
        const inner = runs
          .map((run) => {
            const targetOffset =
              run.script === "sub" ? size * 0.22 : run.script === "sup" ? -size * 0.32 : 0;
            const dy = roundCoord(targetOffset - curOffset, 6);
            curOffset = targetOffset;
            const dyAttr = dy !== 0 ? ` dy="${f(dy)}"` : "";
            const fsAttr = run.script === "normal" ? "" : ` font-size="${subSize}"`;
            return dyAttr || fsAttr
              ? `<tspan${dyAttr}${fsAttr}>${xml(run.text)}</tspan>`
              : xml(run.text);
          })
          .join("");
        return `<tspan x="${f(p.x)}" y="${f(baseY)}">${inner}</tspan>`;
      })
      .join("");
    paths.push(
      `<text x="${f(p.x)}" y="${f(-p.y + size * 0.34)}"${transform} fill="${xml(color)}" stroke="none" text-anchor="${anchor}" font-size="${size}">${lineEls}</text>`,
    );
  }

  function offsetLabel(p: Point, raw: string, color: string, position = "above", gap = 0.28) {
    const dx = position === "left" ? -gap : position === "right" ? gap : 0;
    const dy = position === "above" ? gap : position === "below" ? -gap : 0;
    text(shift(p, dx, dy), raw, color, 0.32, dx < 0 ? "end" : dx > 0 ? "start" : "middle");
  }

  function drawArrowTip(tip: ArrowTip, at: Point, tangent: Point, color: string) {
    if (tip === "none") return;
    const len = Math.hypot(tangent.x, tangent.y);
    if (len <= 1e-6) return;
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
    if (!shape) return;
    paths.push(
      `<g data-arrow-tip="${xml(tip)}" transform="translate(${xy(at)}) rotate(${angleDeg}) scale(${f(s)})">${shape}</g>`,
    );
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
    paths.push(`<path d="M${xy(from)}L${xy(to)}" stroke="${xml(color)}" stroke-width=".019"/>`);
    if (ann.direction === "<")
      drawArrowTip("stealth", from, { x: from.x - to.x, y: from.y - to.y }, color);
    else drawArrowTip("stealth", to, { x: to.x - from.x, y: to.y - from.y }, color);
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
          left ? 0.16 - s.width / 2 : 0,
          s.labelPos === "bottom"
            ? 0.27 - s.height / 2
            : left || s.labelPos === "top"
              ? s.height / 2 - 0.27
              : 0,
        ),
        s.label,
        color,
        0.28,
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
    const optOverlay = bipole ? "" : componentOptionOverlaySvg(c);
    paths.push(
      `<g data-symbol="${xml(sym.id)}" color="${xml(color)}" transform="translate(${xy(c)}) rotate(${-c.rotation}) scale(${c.mirrorX ? -1 : 1} ${c.mirrorY ? -1 : 1})">`,
    );
    if (bipole)
      paths.push(
        `<path d="M${-half} 0H${-body}M${body} 0H${half}" stroke="currentColor" stroke-width="${width(c.strokeWidth)}"/>`,
      );
    paths.push(
      `<g transform="scale(${scale})">${g.svg.replaceAll("var(--canvas-bg, #0b0b0c)", xml(paper))}${optOverlay}</g></g>`,
    );
    const bounds = getElementBounds(doc, c);
    const vertical = Math.abs(Math.sin((c.rotation * Math.PI) / 180)) > 0.707;
    const top = bipole ? Math.max(0.56, bounds.maxY - c.y + 0.22) : bounds.maxY - c.y + 0.24;
    const bottom = bipole ? Math.max(0.56, c.y - bounds.minY + 0.22) : c.y - bounds.minY + 0.24;
    const pos = bipole
      ? c.labelPos && c.labelPos !== "auto"
        ? c.labelPos
        : vertical
          ? "right"
          : "top"
      : resolveNodeLabelSide(doc, c);
    const caption = (raw: string, side: string, sz = 0.32, extraDy = 0) => {
      const dx = side === "left" ? bounds.minX - c.x - 0.14 : side === "right" ? bounds.maxX - c.x + 0.14 : 0;
      const dy = (side === "top" ? top : side === "bottom" ? -bottom : 0) + extraDy;
      text(shift(c, dx, dy), raw, color, sz, dx < 0 ? "end" : dx > 0 ? "start" : "middle");
    };
    if (bipole) {
      if (c.label) caption(c.label, pos);
      if (c.value) {
        const valSide =
          pos === "top" ? "bottom" : pos === "bottom" ? "top" : pos === "right" ? "left" : "right";
        caption(c.value, valSide);
      }
    } else if (c.label && c.value) {
      // Stack label + value cleanly on the same pin-free side (matching exporter & textbook style)
      const upperDy = pos === "top" ? 0.36 : pos === "bottom" ? 0 : 0.18;
      const lowerDy = pos === "top" ? 0 : pos === "bottom" ? -0.34 : -0.18;
      caption(c.label, pos, 0.32, upperDy);
      caption(c.value, pos, 0.25, lowerDy);
    } else if (c.label) {
      caption(c.label, pos, 0.32);
    } else if (c.value) {
      caption(c.value, pos, 0.25);
    }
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
    paths.push(
      `<path d="M${xy(e.start)}${segment}${xy(e.end)}" stroke="${xml(color)}" stroke-width="${width(e.strokeWidth)}"${dash(e.style)}/>`,
    );
    drawArrowTip(e.startArrow, e.start, { x: -t0.x, y: -t0.y }, color);
    drawArrowTip(e.endArrow, e.end, t1, color);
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
    const parsedLines = e.text.split(/\n|\\\\/).map(parseMathRuns);
    const w = Math.max(0.5, ...parsedLines.map(visibleWidthFactor)) * size * 0.55;
    const h = parsedLines.length * size * 1.3;
    const padX = e.framed ? 0.16 : 0;
    const padY = e.framed ? 0.10 : 0;
    const outerW = w + padX * 2;
    const outerH = h + padY * 2;
    const boxAnchor = e.anchor ?? "center";
    // Lock outer box border to exact (e.x, e.y) matching TikZ anchor=west/east/north/south
    const outerX0 = boxAnchor === "left" ? e.x : boxAnchor === "right" ? e.x - outerW : e.x - outerW / 2;
    const outerYTopTikz = boxAnchor === "top" ? e.y : boxAnchor === "bottom" ? e.y + outerH : e.y + outerH / 2;
    const centerYTikz = outerYTopTikz - outerH / 2;
    paths.push(`<g transform="rotate(${-(e.rotation ?? 0)} ${xy(e)})">`);
    if (e.framed)
      paths.push(
        `<rect x="${f(outerX0)}" y="${f(-outerYTopTikz)}" width="${f(outerW)}" height="${f(outerH)}" stroke="${xml(color)}" stroke-width=".015"/>`,
      );
    const innerX0 = outerX0 + padX;
    const textAlign = e.align ?? (boxAnchor === "left" || boxAnchor === "right" ? boxAnchor : "center");
    const svgAnchor = textAlign === "left" ? "start" : textAlign === "right" ? "end" : "middle";
    const textX =
      textAlign === "left" ? innerX0 : textAlign === "right" ? innerX0 + w : innerX0 + w / 2;
    text({ x: textX, y: centerYTikz }, e.text, color, size, svgAnchor);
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
