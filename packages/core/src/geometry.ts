import type {
  BoundingBox,
  ComponentElement,
  PinRef,
  Point,
  SchematicDocument,
  SchematicElement,
  StandardStyle,
  WireElement,
  WorldPin,
} from "./types.js";
import { getSymbol, getEffectiveStandard, getSymbolGraphic } from "./symbols/catalog.js";

export function roundCoord(n: number, precision = 3): number {
  const f = 10 ** precision;
  const r = Math.round(n * f) / f;
  return Object.is(r, -0) ? 0 : r;
}

export function snapValue(v: number, gridSize: number): number {
  if (gridSize <= 0) return roundCoord(v);
  return roundCoord(Math.round(v / gridSize) * gridSize);
}

export function snapPoint(p: Point, gridSize: number): Point {
  return { x: snapValue(p.x, gridSize), y: snapValue(p.y, gridSize) };
}

export function toSvgY(tikzY: number): number {
  return -tikzY;
}

export function fromSvgY(svgY: number): number {
  return -svgY;
}

export function generateId(prefix = "el"): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

export function createEmptyDocument(
  name = "Untitled Schematic",
  standard: StandardStyle = "american",
): SchematicDocument {
  return {
    version: 2,
    name,
    settings: {
      standard,
      gridSize: 0.5,
      showGrid: true,
      snapToGrid: true,
      snapToPins: true,
      scale: 1,
    },
    elements: [],
  };
}

export function rotatePoint(p: Point, degrees: number): Point {
  const rad = (degrees * Math.PI) / 180;
  const c = Math.cos(rad),
    s = Math.sin(rad);
  return { x: roundCoord(p.x * c - p.y * s, 9), y: roundCoord(p.x * s + p.y * c, 9) };
}

function transform(comp: ComponentElement, x: number, y: number, scale = comp.scale ?? 1): Point {
  const p = rotatePoint(
    { x: x * scale * (comp.mirrorX ? -1 : 1), y: y * scale * (comp.mirrorY ? -1 : 1) },
    comp.rotation,
  );
  return { x: roundCoord(comp.x + p.x, 8), y: roundCoord(comp.y + p.y, 8) };
}

export function getComponentPins(comp: ComponentElement, docStandard: StandardStyle): WorldPin[] {
  const sym = getSymbol(comp.symbolId);
  if (!sym) return [];
  const graphic = getSymbolGraphic(sym, getEffectiveStandard(comp, docStandard));
  const half = (comp.span ?? sym.defaultSpan ?? 2) / 2;
  return graphic.pins.map((pin) => {
    // Span is an absolute distance. Only the body and auxiliary anchors scale.
    const pt =
      sym.placement === "bipole" && (pin.id === "a" || pin.id === "b")
        ? transform(comp, pin.id === "a" ? -half : half, 0, 1)
        : transform(comp, pin.x, pin.y);
    const dir = rotatePoint(
      { x: comp.mirrorX ? -pin.dx : pin.dx, y: comp.mirrorY ? -pin.dy : pin.dy },
      comp.rotation,
    );
    return {
      ...pt,
      componentId: comp.id,
      designator: comp.designator,
      pin: pin.id,
      tikzAnchor: pin.tikzAnchor,
      label: pin.label,
      dx: dir.x,
      dy: dir.y,
    };
  });
}

export function resolvePinRef(doc: SchematicDocument, ref: PinRef): WorldPin | undefined {
  const c =
    doc.elements.find((e) => e.kind === "component" && e.id === ref.componentId) ??
    doc.elements.find((e) => e.kind === "component" && e.designator === ref.componentId);
  if (c?.kind !== "component") return;
  const pins = getComponentPins(c, doc.settings.standard);
  return pins.find((p) => p.pin === ref.pin) ?? pins.find((p) => p.tikzAnchor === ref.pin);
}

export function resolveWireVertices(doc: SchematicDocument, wire: WireElement): Point[] {
  return wire.points.map((v) => {
    const { x, y } = (v.pinRef && resolvePinRef(doc, v.pinRef)) || v;
    return { x, y };
  });
}

export function boundsOf(points: Point[]): BoundingBox {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const p of points.length ? points : [{ x: 0, y: 0 }]) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY, width: roundCoord(maxX - minX, 9), height: roundCoord(maxY - minY, 9) };
}

function corners(x: number, y: number, w: number, h: number): Point[] {
  return [
    { x, y },
    { x: x + w, y },
    { x, y: y + h },
    { x: x + w, y: y + h },
  ];
}

export const fontSizes = { xs: 0.23, sm: 0.29, md: 0.35, lg: 0.43, xl: 0.52 };

export function getElementBounds(doc: SchematicDocument, el: SchematicElement): BoundingBox {
  switch (el.kind) {
    case "wire":
      return boundsOf(resolveWireVertices(doc, el));
    case "component": {
      const sym = getSymbol(el.symbolId);
      if (!sym) return boundsOf([el]);
      const g = getSymbolGraphic(sym, getEffectiveStandard(el, doc.settings.standard));
      let [x, y, w, h] = g.viewBox;
      if (sym.placement === "bipole") {
        // The extracted viewport includes default leads and their margins.
        const half = Math.max(g.bodyHalfWidth ?? 0, (el.span ?? sym.defaultSpan ?? 2) / 2 / (el.scale || 1));
        x += 1 - half;
        w += 2 * (half - 1);
      } else {
        if (el.options?.bodydiode === true) w += 0.55;
        if (el.options?.photo === true) {
          x -= 0.35;
          w += 0.35;
        }
      }
      return boundsOf([
        ...corners(x, y, w, h).map((p) => transform(el, p.x, -p.y)),
        ...getComponentPins(el, doc.settings.standard),
      ]);
    }
    case "curve": {
      const { start: a, c1: b, c2: c, end: d } = el;
      const pts = [a, d];
      if (el.curved) {
        // Solve B'(t)=0 on both axes to include extrema between samples.
        for (const k of ["x", "y"] as const) {
          const A = -a[k] + 3 * b[k] - 3 * c[k] + d[k],
            B = 2 * (a[k] - 2 * b[k] + c[k]),
            C = b[k] - a[k];
          const disc = Math.sqrt(B * B - 4 * A * C);
          for (const t of Math.abs(A) < 1e-12 ? [-C / B] : [(-B + disc) / (2 * A), (-B - disc) / (2 * A)]) {
            if (t > 0 && t < 1) pts.push(evaluateCubicBezier(a, b, c, d, t));
          }
        }
      }
      return boundsOf(pts);
    }
    case "junction":
      return boundsOf(corners(el.x - 0.06, el.y - 0.06, 0.12, 0.12));
    case "text":
    case "shape": {
      let pts: Point[];
      if (el.kind === "text") {
        const lines = el.text.split(/\n|\\\\/),
          size = fontSizes[el.fontSize ?? "md"];
        const visibleLen = (s: string) =>
          s
            .replace(/\$/g, "")
            .replace(/\\(?:left|right|big|Big|bigl|bigr|mathrm|text|operatorname|mathit|mathbf|frac|SI|qty)\b/g, "")
            .replace(/\\([a-zA-Z]+)/g, "X")
            .replace(/\\[,;: ]/g, " ")
            .replace(/[{}]/g, "").length;
        const padX = el.framed ? 0.14 : 0;
        const padY = el.framed ? 0.08 : 0;
        const w = Math.max(1, ...lines.map(visibleLen)) * size * 0.56 + 0.16 + padX * 2,
          h = size * 1.3 * lines.length + 0.12 + padY * 2;
        const anchor = el.anchor ?? "center";
        const x0 = anchor === "left" ? 0 : anchor === "right" ? -w : -w / 2;
        const y0 = anchor === "bottom" ? 0 : anchor === "top" ? -h : -h / 2;
        pts = corners(x0, y0, w, h);
      } else if (el.shape === "polygon" && el.points) {
        pts = el.points.map((p) => ({ x: p.x - el.x, y: p.y - el.y }));
      } else if (el.shape === "ellipse" || el.shape === "circle") {
        const a = rotatePoint({ x: el.width / 2, y: 0 }, el.rotation ?? 0);
        const b = rotatePoint({ x: 0, y: el.height / 2 }, el.rotation ?? 0);
        const x = Math.hypot(a.x, b.x),
          y = Math.hypot(a.y, b.y);
        return boundsOf(corners(el.x - x, el.y - y, 2 * x, 2 * y));
      } else pts = corners(-el.width / 2, -el.height / 2, el.width, el.height);
      return boundsOf(
        pts.map((p) => {
          const q = rotatePoint(p, el.rotation ?? 0);
          return { x: el.x + q.x, y: el.y + q.y };
        }),
      );
    }
  }
}

export function getDocumentBounds(doc: SchematicDocument): BoundingBox {
  return boundsOf(
    doc.elements.flatMap((el) => {
      const b = getElementBounds(doc, el);
      return [
        { x: b.minX, y: b.minY },
        { x: b.maxX, y: b.maxY },
      ];
    }),
  );
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function projectSegment(p: Point, a: Point, b: Point) {
  const x = b.x - a.x,
    y = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1)));
  const point = { x: a.x + x * t, y: a.y + y * t };
  return { point, distance: distance(p, point), t };
}

export function findNearestPin(
  doc: SchematicDocument,
  pt: Point,
  maxDistCm = Infinity,
  excludeComponentId?: string,
): (WorldPin & { distance: number }) | undefined {
  let best: (WorldPin & { distance: number }) | undefined;
  for (const e of doc.elements) {
    if (e.kind !== "component" || e.id === excludeComponentId) continue;
    for (const p of getComponentPins(e, doc.settings.standard)) {
      const d = distance(pt, p);
      if (d <= maxDistCm && (!best || d < best.distance)) best = { ...p, distance: d };
    }
  }
  return best;
}

export function findNearestWirePoint(
  doc: SchematicDocument,
  pt: Point,
  maxDistCm = Infinity,
  excludeWireId?: string,
): { wireId: string; segmentIndex: number; point: Point; distance: number } | undefined {
  let best: { wireId: string; segmentIndex: number; point: Point; distance: number } | undefined;
  for (const w of doc.elements) {
    if (w.kind !== "wire" || w.id === excludeWireId) continue;
    const pts = resolveWireVertices(doc, w);
    for (let i = 1; i < pts.length; i++) {
      const { point, distance: d } = projectSegment(pt, pts[i - 1]!, pts[i]!);
      if (d <= maxDistCm && (!best || d < best.distance))
        best = { wireId: w.id, segmentIndex: i - 1, point, distance: d };
    }
  }
  return best;
}

export function computeAutoJunctions(doc: SchematicDocument): Point[] {
  const eps = 0.02,
    pins: Point[] = [],
    segments: [Point, Point][] = [],
    candidates: Point[] = [];
  for (const e of doc.elements) {
    if (e.kind === "component") pins.push(...getComponentPins(e, doc.settings.standard));
    if (e.kind !== "wire") continue;
    const pts = resolveWireVertices(doc, e);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!,
        b = pts[i]!;
      if (distance(a, b) > eps) segments.push([a, b]);
    }
    if (pts.length > 1) candidates.push(pts[0]!, pts.at(-1)!);
    for (let i = 1; i < pts.length - 1; i++) if (e.points[i]?.pinRef) candidates.push(pts[i]!);
  }
  // Only terminals can join a net. A through-segment contributes two branches.
  const result: Point[] = [];
  for (const p of [...candidates, ...pins]) {
    if (result.some((q) => distance(p, q) <= eps)) continue;
    let degree = pins.filter((q) => distance(p, q) <= eps).length;
    for (const [a, b] of segments) {
      if (distance(a, p) <= eps || distance(b, p) <= eps) degree++;
      else if (projectSegment(p, a, b).distance <= eps) degree += 2;
    }
    if (degree >= 3) result.push({ x: p.x, y: p.y });
  }
  return result;
}

export function evaluateCubicBezier(p0: Point, c1: Point, c2: Point, p3: Point, t: number): Point {
  const u = 1 - t;
  const axis = (k: keyof Point) =>
    u ** 3 * p0[k] + 3 * u * u * t * c1[k] + 3 * u * t * t * c2[k] + t ** 3 * p3[k];
  return { x: axis("x"), y: axis("y") };
}

export function evaluateCubicBezierTangent(p0: Point, c1: Point, c2: Point, p3: Point, t: number): Point {
  const u = 1 - t;
  const axis = (k: keyof Point) =>
    3 * (u * u * (c1[k] - p0[k]) + 2 * u * t * (c2[k] - c1[k]) + t * t * (p3[k] - c2[k]));
  return { x: axis("x"), y: axis("y") };
}

export function nextDesignator(doc: SchematicDocument, prefix: string): string {
  const used = new Set(doc.elements.flatMap((e) => (e.kind === "component" ? [e.designator] : [])));
  let i = 1;
  while (used.has(prefix + i)) i++;
  return prefix + i;
}
