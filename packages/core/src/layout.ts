import type {
  ArrowTip,
  BoundingBox,
  ComponentElement,
  CurveArrowElement,
  Diagnostic,
  LineStyle,
  PinRef,
  Point,
  SchematicDocument,
  SchematicElement,
  ShapeElement,
  TextElement,
  WireElement,
} from "./types.js";
import {
  boundsOf,
  distance,
  evaluateCubicBezier,
  fontSizes,
  generateId,
  getComponentPins,
  getElementBounds,
  projectSegment,
  resolvePinRef,
  resolveWireVertices,
  roundCoord,
} from "./geometry.js";
import { getEffectiveStandard, getSymbol, getSymbolGraphic } from "./symbols/catalog.js";

export type BoxEdge = "left" | "right" | "top" | "bottom";
export type ResolvedLabelSide = "top" | "bottom" | "left" | "right" | "center";

export interface LabelBox {
  ownerId: string;
  role:
    | "label"
    | "value"
    | "voltage"
    | "current"
    | "wire-label"
    | "curve-label"
    | "shape-label"
    | "text";
  text: string;
  box: BoundingBox;
}

/**
 * Estimates visible rendered dimensions (in TikZ cm) for a LaTeX/plain text string,
 * ignoring TeX formatting syntax (`\text`, `\left`, `\frac`, etc.).
 */
export function estimateTextDimensions(
  raw: string,
  fontSize: TextElement["fontSize"] | number = "md",
): { width: number; height: number } {
  const size = typeof fontSize === "number" ? fontSize : fontSizes[fontSize ?? "md"];
  const lines = raw.split(/\n|\\\\/);
  const visibleLen = (line: string) => {
    const cleaned = line
      .replace(/\$/g, "")
      .replace(/\\(?:left|right|bigl|bigr|Bigl|Bigr|big|Big|displaystyle|textstyle|footnotesize|small|normalsize|large|Large|scriptsize)\b/g, "")
      .replace(/\\(?:text|mathrm|operatorname|mathit|mathbf)\s*\{([^}]*)\}/g, "$1")
      .replace(/\\frac\s*\{([^}]*)\}\s*\{([^}]*)\}/g, (_, a: string, b: string) =>
        a.length >= b.length ? a : b,
      )
      .replace(/\\(?:SI|qty)\s*\{([^}]*)\}\s*\{([^}]*)\}/g, "$1 $2")
      .replace(/\\([a-zA-Z]+)/g, "X")
      .replace(/\\[,;: ]/g, " ")
      .replace(/[_^{}]/g, "");
    return Math.max(1, cleaned.trim().length);
  };
  const maxChars = Math.max(1, ...lines.map(visibleLen));
  return {
    width: roundCoord(maxChars * size * 0.54 + 0.14, 4),
    height: roundCoord(lines.length * size * 1.28 + 0.08, 4),
  };
}

/**
 * Picks the cleanest side for a `node` component's label when `labelPos` is `"auto"`:
 * chooses a side with no active pins exiting it (e.g., `right` for vertical transistors,
 * `top` for horizontal PMOS with gate down, `bottom` for op-amps).
 */
export function resolveNodeLabelSide(
  doc: Pick<SchematicDocument, "settings">,
  comp: ComponentElement,
): ResolvedLabelSide {
  if (comp.labelPos && comp.labelPos !== "auto") return comp.labelPos;
  const sym = getSymbol(comp.symbolId);
  if (!sym || sym.placement !== "node") return "top";
  if (sym.category === "amplifiers") return "bottom";

  const pins = getComponentPins(comp, doc.settings.standard).filter(
    (p) => !["bulk", "up", "down"].includes(p.pin),
  );
  if (pins.length <= 1) {
    // Grounds/ports: put label away from the single pin exit direction
    const p = pins[0];
    if (p) {
      if (p.dy > 0.5) return "bottom";
      if (p.dy < -0.5) return "top";
      if (p.dx > 0.5) return "left";
      if (p.dx < -0.5) return "right";
    }
    return "top";
  }

  const occupied = new Set<BoxEdge>();
  for (const p of pins) {
    if (p.dx > 0.4) occupied.add("right");
    if (p.dx < -0.4) occupied.add("left");
    if (p.dy > 0.4) occupied.add("top");
    if (p.dy < -0.4) occupied.add("bottom");
  }
  const preference: BoxEdge[] =
    sym.category === "transistors"
      ? ["right", "top", "left", "bottom"]
      : ["top", "right", "bottom", "left"];
  for (const side of preference) {
    if (!occupied.has(side)) return side;
  }
  return "top";
}

function boxFromAnchor(at: Point, w: number, h: number, growX: number, growY: number): BoundingBox {
  const minX = growX > 0 ? at.x : growX < 0 ? at.x - w : at.x - w / 2;
  const minY = growY > 0 ? at.y : growY < 0 ? at.y - h : at.y - h / 2;
  return {
    minX: roundCoord(minX, 4),
    minY: roundCoord(minY, 4),
    maxX: roundCoord(minX + w, 4),
    maxY: roundCoord(minY + h, 4),
    width: roundCoord(w, 4),
    height: roundCoord(h, 4),
  };
}

function sideVector(side: "above" | "below" | "left" | "right" | "top" | "bottom" | "center"): Point {
  switch (side) {
    case "above":
    case "top":
      return { x: 0, y: 1 };
    case "below":
    case "bottom":
      return { x: 0, y: -1 };
    case "left":
      return { x: -1, y: 0 };
    case "right":
      return { x: 1, y: 0 };
    default:
      return { x: 0, y: 0 };
  }
}

function polylinePointAt(points: readonly Point[], t: number): Point {
  const lengths = points.slice(1).map((b, i) => distance(points[i]!, b));
  let offset = lengths.reduce((a, b) => a + b, 0) * Math.max(0, Math.min(1, t));
  for (let i = 0; i < lengths.length; i++) {
    const len = lengths[i]!;
    if (offset <= len || i === lengths.length - 1) {
      const k = len ? offset / len : 0;
      const a = points[i]!,
        b = points[i + 1]!;
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    }
    offset -= len;
  }
  return points[0] ?? { x: 0, y: 0 };
}

/**
 * Returns estimated world-space bounding boxes for every text/label belonging to an element.
 */
export function getElementLabelBoxes(doc: SchematicDocument, el: SchematicElement): LabelBox[] {
  const out: LabelBox[] = [];
  if (el.kind === "text") {
    const { width, height } = estimateTextDimensions(el.text, el.fontSize ?? "md");
    const padX = el.framed ? 0.16 : 0;
    const padY = el.framed ? 0.1 : 0;
    const w = width + padX * 2;
    const h = height + padY * 2;
    const anchor = el.anchor ?? "center";
    const growX = anchor === "left" ? 1 : anchor === "right" ? -1 : 0;
    const growY = anchor === "bottom" ? 1 : anchor === "top" ? -1 : 0;
    out.push({
      ownerId: el.id,
      role: "text",
      text: el.text,
      box: boxFromAnchor({ x: el.x, y: el.y }, w, h, growX, growY),
    });
    return out;
  }

  if (el.kind === "shape") {
    if (!el.label) return out;
    const { width, height } = estimateTextDimensions(el.label, "sm");
    const pos = el.labelPos ?? "center";
    const topY = el.y + el.height / 2 - 0.1;
    const botY = el.y - el.height / 2 + 0.1;
    const at =
      pos === "top-left"
        ? { x: el.x - el.width / 2 + 0.14, y: topY }
        : pos === "top"
          ? { x: el.x, y: topY }
          : pos === "bottom"
            ? { x: el.x, y: botY }
            : { x: el.x, y: el.y };
    const grow =
      pos === "top-left"
        ? { x: 1, y: -1 }
        : pos === "top"
          ? { x: 0, y: -1 }
          : pos === "bottom"
            ? { x: 0, y: 1 }
            : { x: 0, y: 0 };
    out.push({
      ownerId: el.id,
      role: "shape-label",
      text: el.label,
      box: boxFromAnchor(at, width, height, grow.x, grow.y),
    });
    return out;
  }

  if (el.kind === "wire") {
    const pts = resolveWireVertices(doc, el);
    if (pts.length < 2) return out;
    if (el.label?.text) {
      const p = polylinePointAt(pts, el.label.t ?? 0.5);
      const g = sideVector(el.label.position ?? "above");
      const { width, height } = estimateTextDimensions(el.label.text, 0.32);
      out.push({
        ownerId: el.id,
        role: "wire-label",
        text: el.label.text,
        box: boxFromAnchor({ x: p.x + g.x * 0.1, y: p.y + g.y * 0.1 }, width, height, g.x, g.y),
      });
    }
    if (el.currentArrow?.label) {
      let best = 1;
      let bestLen = 0;
      for (let i = 1; i < pts.length; i++) {
        const len = distance(pts[i - 1]!, pts[i]!);
        if (len > bestLen) {
          bestLen = len;
          best = i;
        }
      }
      const a = pts[best - 1]!,
        b = pts[best]!;
      const len = distance(a, b) || 1;
      const side = el.currentArrow.position === "below" ? -1 : 1;
      const nx = ((a.y - b.y) / len) * side;
      const ny = ((b.x - a.x) / len) * side;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const { width, height } = estimateTextDimensions(el.currentArrow.label, 0.29);
      out.push({
        ownerId: el.id,
        role: "current",
        text: el.currentArrow.label,
        box: boxFromAnchor({ x: mid.x + nx * 0.16, y: mid.y + ny * 0.16 }, width, height, nx, ny),
      });
    }
    return out;
  }

  if (el.kind === "curve") {
    if (!el.label) return out;
    const t = el.labelT ?? 0.5;
    const p = el.curved
      ? evaluateCubicBezier(el.start, el.c1, el.c2, el.end, t)
      : { x: el.start.x + (el.end.x - el.start.x) * t, y: el.start.y + (el.end.y - el.start.y) * t };
    const g = sideVector(el.labelPos ?? "above");
    const { width, height } = estimateTextDimensions(el.label, 0.32);
    out.push({
      ownerId: el.id,
      role: "curve-label",
      text: el.label,
      box: boxFromAnchor({ x: p.x + g.x * 0.12, y: p.y + g.y * 0.12 }, width, height, g.x, g.y),
    });
    return out;
  }

  if (el.kind === "component") {
    const sym = getSymbol(el.symbolId);
    if (!sym) return out;
    if (sym.placement === "bipole") {
      const pins = getComponentPins(el, doc.settings.standard);
      const a = pins.find((p) => p.pin === "a");
      const b = pins.find((p) => p.pin === "b");
      if (!a || !b) return out;
      const len = distance(a, b) || 1;
      const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
      const n = { x: -u.y, y: u.x };
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const g = getSymbolGraphic(sym, getEffectiveStandard(el, doc.settings.standard));
      const s = el.scale ?? 1;
      const leftExt = Math.max(0.18, (-g.viewBox[1] - 0.08) * s);
      const rightExt = Math.max(0.18, (g.viewBox[1] + g.viewBox[3] - 0.08) * s);
      const flipped = !!el.mirrorX !== !!el.mirrorY;
      const extPos = flipped ? rightExt : leftExt;
      const extNeg = flipped ? leftExt : rightExt;

      let side = 1;
      if (el.labelPos && el.labelPos !== "auto" && el.labelPos !== "center") {
        const dot =
          el.labelPos === "top"
            ? n.y
            : el.labelPos === "bottom"
              ? -n.y
              : el.labelPos === "left"
                ? -n.x
                : n.x;
        side = Math.abs(dot) < 1e-6 ? (el.labelPos === "right" || el.labelPos === "bottom" ? -1 : 1) : dot > 0 ? 1 : -1;
      }

      const pushSide = (role: "label" | "value", txt: string, sgn: number) => {
        const ext = (sgn > 0 ? extPos : extNeg) + 0.1;
        const { width, height } = estimateTextDimensions(txt, 0.32);
        const at = { x: mid.x + n.x * sgn * ext, y: mid.y + n.y * sgn * ext };
        out.push({
          ownerId: el.id,
          role,
          text: txt,
          box: boxFromAnchor(at, width, height, n.x * sgn, n.y * sgn),
        });
      };
      if (el.label) pushSide("label", el.label, side);
      if (el.value) pushSide("value", el.value, -side);
      return out;
    }

    // Node component: label & value stack cleanly on the resolved side (never dropping value onto pins)
    if (!el.label && !el.value) return out;
    const box = getElementBounds(doc, el);
    const side = resolveNodeLabelSide(doc, el);
    const lines: string[] = [];
    if (el.label) lines.push(el.label);
    if (el.value) lines.push(el.value);
    const combined = lines.join("\n");
    const dim = estimateTextDimensions(combined, 0.32);
    const gap = 0.1;
    const at =
      side === "left"
        ? { x: box.minX - gap, y: el.y }
        : side === "right"
          ? { x: box.maxX + gap, y: el.y }
          : side === "bottom"
            ? { x: el.x, y: box.minY - gap }
            : side === "top"
              ? { x: el.x, y: box.maxY + gap }
              : { x: el.x, y: el.y };
    const gv = sideVector(side);
    out.push({
      ownerId: el.id,
      role: el.label ? "label" : "value",
      text: combined,
      box: boxFromAnchor(at, dim.width, dim.height, gv.x, gv.y),
    });
  }

  return out;
}

export function getAllLabelBoxes(doc: SchematicDocument): LabelBox[] {
  return doc.elements.flatMap((el) => getElementLabelBoxes(doc, el));
}

/**
 * Full visual bounding box of an element including its body, pins, options (bodydiode/photo),
 * and optionally all attached labels/values.
 */
export function getElementVisualBounds(
  doc: SchematicDocument,
  el: SchematicElement,
  includeLabels = true,
): BoundingBox {
  const b = getElementBounds(doc, el);
  const pts: Point[] = [
    { x: b.minX, y: b.minY },
    { x: b.maxX, y: b.maxY },
  ];
  if (includeLabels) {
    for (const lb of getElementLabelBoxes(doc, el)) {
      pts.push({ x: lb.box.minX, y: lb.box.minY }, { x: lb.box.maxX, y: lb.box.maxY });
    }
  }
  return boundsOf(pts);
}

export interface FrameElementsOptions {
  padding?: number;
  topPadding?: number;
  includeInternalWires?: boolean;
  label?: string;
  labelPos?: ShapeElement["labelPos"];
}

/**
 * Computes an auto-fitted rectangle wrapping the requested elements (by id or designator),
 * their full labels/options, and any wires connecting them internally — guaranteed not to
 * slice through components, gate sticks, internal wires, or labels.
 */
export function computeFrameForElements(
  doc: SchematicDocument,
  elementIds: string[],
  options: FrameElementsOptions = {},
): { x: number; y: number; width: number; height: number; includedIds: string[] } | null {
  const targets = new Set(elementIds);
  const selected: SchematicElement[] = [];
  const selectedIds = new Set<string>();
  const selectedCompIds = new Set<string>();
  const selectedDesignators = new Set<string>();

  for (const el of doc.elements) {
    const matched =
      targets.has(el.id) || (el.kind === "component" && targets.has(el.designator));
    if (matched) {
      selected.push(el);
      selectedIds.add(el.id);
      if (el.kind === "component") {
        selectedCompIds.add(el.id);
        selectedDesignators.add(el.designator);
      }
    }
  }
  if (selected.length === 0) return null;

  // Compute component/explicit element bounds first
  const basePts: Point[] = [];
  for (const el of selected) {
    const vb = getElementVisualBounds(doc, el, true);
    basePts.push({ x: vb.minX, y: vb.minY }, { x: vb.maxX, y: vb.maxY });
  }
  const compBox = boundsOf(basePts);

  // Include internal wires whose BOTH endpoints belong to selected components or lie on/inside compBox
  if (options.includeInternalWires !== false) {
    const isInternalEndpoint = (v: { x: number; y: number; pinRef?: PinRef }) => {
      if (v.pinRef) {
        return (
          selectedCompIds.has(v.pinRef.componentId) ||
          selectedDesignators.has(v.pinRef.componentId)
        );
      }
      return (
        v.x >= compBox.minX - 0.25 &&
        v.x <= compBox.maxX + 0.25 &&
        v.y >= compBox.minY - 0.25 &&
        v.y <= compBox.maxY + 0.25
      );
    };
    for (const el of doc.elements) {
      if (el.kind !== "wire" || selectedIds.has(el.id) || el.points.length < 2) continue;
      const first = el.points[0]!;
      const last = el.points.at(-1)!;
      if (isInternalEndpoint(first) && isInternalEndpoint(last)) {
        selected.push(el);
        selectedIds.add(el.id);
        const vb = getElementVisualBounds(doc, el, true);
        basePts.push({ x: vb.minX, y: vb.minY }, { x: vb.maxX, y: vb.maxY });
      }
    }
  }

  const full = boundsOf(basePts);
  const pad = options.padding ?? 0.34;
  const hasTopTitle = Boolean(options.label && (options.labelPos ?? "top-left") !== "bottom" && options.labelPos !== "center");
  const hasBotTitle = Boolean(options.label && options.labelPos === "bottom");
  const topPad = options.topPadding ?? (hasTopTitle ? pad + 0.42 : pad);
  const botPad = hasBotTitle ? pad + 0.42 : pad;

  let minX = full.minX - pad;
  let maxX = full.maxX + pad;
  let minY = full.minY - botPad;
  let maxY = full.maxY + topPad;

  // Ensure the frame is wide enough for its own header label without overflowing
  if (options.label) {
    const lblDim = estimateTextDimensions(options.label, "sm");
    const minWidth = lblDim.width + 0.45;
    if (maxX - minX < minWidth) {
      const extra = minWidth - (maxX - minX);
      if ((options.labelPos ?? "top-left") === "top-left") {
        maxX += extra;
      } else {
        minX -= extra / 2;
        maxX += extra / 2;
      }
    }
  }

  // Nudge any frame border that would run parallel and nearly coincident with a wire segment
  const allWireSegs: [Point, Point][] = [];
  for (const el of doc.elements) {
    if (el.kind !== "wire") continue;
    const pts = resolveWireVertices(doc, el);
    for (let i = 1; i < pts.length; i++) allWireSegs.push([pts[i - 1]!, pts[i]!]);
  }
  const minClear = 0.22;
  for (let pass = 0; pass < 2; pass++) {
    for (const [a, b] of allWireSegs) {
      const horiz = Math.abs(a.y - b.y) < 1e-4;
      const vert = Math.abs(a.x - b.x) < 1e-4;
      if (horiz) {
        const x0 = Math.min(a.x, b.x),
          x1 = Math.max(a.x, b.x);
        const overlap = Math.min(maxX, x1) - Math.max(minX, x0);
        if (overlap > 0.25) {
          if (Math.abs(a.y - minY) < minClear) {
            // Pull inward if still safely clear of enclosed elements, else push outward past wire
            minY = a.y + minClear <= full.minY - 0.14 ? a.y + minClear : a.y - minClear;
          }
          if (Math.abs(a.y - maxY) < minClear) {
            maxY = a.y - minClear >= full.maxY + (hasTopTitle ? 0.48 : 0.14) ? a.y - minClear : a.y + minClear;
          }
        }
      } else if (vert) {
        const y0 = Math.min(a.y, b.y),
          y1 = Math.max(a.y, b.y);
        const overlap = Math.min(maxY, y1) - Math.max(minY, y0);
        if (overlap > 0.25) {
          if (Math.abs(a.x - minX) < minClear) {
            minX = a.x + minClear <= full.minX - 0.14 ? a.x + minClear : a.x - minClear;
          }
          if (Math.abs(a.x - maxX) < minClear) {
            maxX = a.x - minClear >= full.maxX + 0.14 ? a.x - minClear : a.x + minClear;
          }
        }
      }
    }
  }

  return {
    x: roundCoord((minX + maxX) / 2, 3),
    y: roundCoord((minY + maxY) / 2, 3),
    width: roundCoord(maxX - minX, 3),
    height: roundCoord(maxY - minY, 3),
    includedIds: [...selectedIds],
  };
}

function edgeNormal(edge: BoxEdge): Point {
  switch (edge) {
    case "left":
      return { x: -1, y: 0 };
    case "right":
      return { x: 1, y: 0 };
    case "top":
      return { x: 0, y: 1 };
    case "bottom":
      return { x: 0, y: -1 };
  }
}

function edgePoint(box: BoundingBox, edge: BoxEdge, gap: number): Point {
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;
  switch (edge) {
    case "left":
      return { x: roundCoord(box.minX - gap, 4), y: roundCoord(cy, 4) };
    case "right":
      return { x: roundCoord(box.maxX + gap, 4), y: roundCoord(cy, 4) };
    case "top":
      return { x: roundCoord(cx, 4), y: roundCoord(box.maxY + gap, 4) };
    case "bottom":
      return { x: roundCoord(cx, 4), y: roundCoord(box.minY - gap, 4) };
  }
}

function boxCenter(box: BoundingBox): Point {
  return { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
}

function boxesOverlap(a: BoundingBox, b: BoundingBox, shrink = 0): boolean {
  return (
    a.minX + shrink < b.maxX - shrink &&
    a.maxX - shrink > b.minX + shrink &&
    a.minY + shrink < b.maxY - shrink &&
    a.maxY - shrink > b.minY + shrink
  );
}

export interface CalloutSpec {
  /** New callout text to create (mutually exclusive with fromElementId). */
  text?: string;
  /** Exact anchor position of the new callout text (its exiting edge locks to `at` when left/right). */
  at?: Point;
  fontSize?: TextElement["fontSize"];
  framed?: boolean;
  /** Existing element id/designator to start the arrow from (instead of creating text). */
  fromElementId?: string;
  /** Target element id/designator, pinRef, or explicit point. */
  target: { componentId: string; pin?: string } | Point;
  exitEdge?: "auto" | BoxEdge;
  entryEdge?: "auto" | BoxEdge;
  gap?: number;
  curvature?: number;
  style?: LineStyle;
  startArrow?: ArrowTip;
  endArrow?: ArrowTip;
  color?: string;
  strokeWidth?: number;
}

/**
 * Computes a perpendicular-exit curved callout arrow connecting a text box (new or existing)
 * to a target component body, pin, shape, or point, respecting both bounding boxes and
 * avoiding target labels.
 */
export function buildPerpendicularCallout(
  doc: SchematicDocument,
  spec: CalloutSpec,
): { textElement?: TextElement; curveElement: CurveArrowElement } | { error: string } {
  const gap = spec.gap ?? 0.14;
  const tension = Math.max(0.2, Math.min(1.0, spec.curvature ?? 0.55));

  // 1. Resolve target point/box + label-occupied edges on target
  let targetBox: BoundingBox;
  let targetPinDir: Point | undefined;
  const targetLabelEdges = new Set<BoxEdge>();
  let targetElement: SchematicElement | undefined;

  if ("componentId" in spec.target) {
    if (spec.target.pin) {
      const resolved = resolvePinRef(doc, {
        componentId: spec.target.componentId,
        pin: spec.target.pin,
      });
      if (!resolved) {
        return { error: `Unknown pin ${spec.target.componentId}.${spec.target.pin}.` };
      }
      targetBox = {
        minX: resolved.x,
        minY: resolved.y,
        maxX: resolved.x,
        maxY: resolved.y,
        width: 0,
        height: 0,
      };
      if (resolved.dx || resolved.dy) targetPinDir = { x: resolved.dx, y: resolved.dy };
    } else {
      const targetId = spec.target.componentId;
      targetElement = doc.elements.find(
        (e) =>
          e.id === targetId ||
          (e.kind === "component" && e.designator === targetId),
      );
      if (!targetElement) {
        return { error: `Unknown target element '${targetId}'.` };
      }
      // Target the component BODY (not its label), and track which edges carry its labels so we avoid them!
      targetBox = getElementBounds(doc, targetElement);
      const tc = boxCenter(targetBox);
      for (const lb of getElementLabelBoxes(doc, targetElement)) {
        const lc = boxCenter(lb.box);
        const dx = lc.x - tc.x;
        const dy = lc.y - tc.y;
        if (Math.abs(dx) >= Math.abs(dy)) {
          targetLabelEdges.add(dx >= 0 ? "right" : "left");
        } else {
          targetLabelEdges.add(dy >= 0 ? "top" : "bottom");
        }
      }
    }
  } else {
    targetBox = {
      minX: spec.target.x,
      minY: spec.target.y,
      maxX: spec.target.x,
      maxY: spec.target.y,
      width: 0,
      height: 0,
    };
  }
  const targetCenter = boxCenter(targetBox);

  // 2. Resolve source box & exit edge (locking TextElement.anchor so LaTeX/SVG/Web edges match 100%!)
  let sourceCenter: Point;
  let exitEdge: BoxEdge;
  let start: Point;
  let textElement: TextElement | undefined;

  if (spec.fromElementId) {
    const src = doc.elements.find(
      (e) =>
        e.id === spec.fromElementId ||
        (e.kind === "component" && e.designator === spec.fromElementId),
    );
    if (!src) return { error: `Unknown source element '${spec.fromElementId}'.` };
    const srcBox = getElementBounds(doc, src);
    sourceCenter = boxCenter(srcBox);
    if (spec.exitEdge && spec.exitEdge !== "auto") {
      exitEdge = spec.exitEdge;
    } else {
      const dx = targetCenter.x - sourceCenter.x;
      const dy = targetCenter.y - sourceCenter.y;
      exitEdge =
        Math.abs(dx) >= Math.abs(dy)
          ? dx >= 0
            ? "right"
            : "left"
          : dy >= 0
            ? "top"
            : "bottom";
    }
    const flushSrc = src.kind === "shape" || (src.kind === "text" && src.framed === true);
    start = edgePoint(srcBox, exitEdge, flushSrc ? 0 : Math.min(gap, 0.08));
  } else {
    if (!spec.text || !spec.at) {
      return { error: "Provide either (text + at) or fromElementId for add_callout." };
    }
    const fontSize = spec.fontSize ?? "sm";
    const dim = estimateTextDimensions(spec.text, fontSize);
    const dx = targetCenter.x - spec.at.x;
    const dy = targetCenter.y - spec.at.y;

    if (spec.exitEdge && spec.exitEdge !== "auto") {
      exitEdge = spec.exitEdge;
    } else {
      exitEdge =
        Math.abs(dx) >= Math.abs(dy)
          ? dx >= 0
            ? "right"
            : "left"
          : dy >= 0
            ? "top"
            : "bottom";
    }

    // Lock the text box's outer exit edge directly to spec.at in pdflatex, SVG, and Web!
    // When framed: true, the arrow attaches FLUSH (0 gap) to the exact border of the box.
    const anchor: TextElement["anchor"] = exitEdge;
    const align: TextElement["align"] =
      exitEdge === "right" ? "right" : exitEdge === "left" ? "left" : "center";

    textElement = {
      id: generateId("txt"),
      kind: "text",
      x: roundCoord(spec.at.x, 3),
      y: roundCoord(spec.at.y, 3),
      text: spec.text,
      fontSize,
      align,
      anchor,
      ...(spec.color ? { color: spec.color } : {}),
      ...(spec.framed ? { framed: true } : {}),
    };

    const srcGap = spec.framed ? 0 : Math.min(gap, 0.08);
    const nExit = edgeNormal(exitEdge);
    start = {
      x: roundCoord(spec.at.x + nExit.x * srcGap, 4),
      y: roundCoord(spec.at.y + nExit.y * srcGap, 4),
    };
    sourceCenter = {
      x: spec.at.x - nExit.x * (dim.width / 2),
      y: spec.at.y - nExit.y * (dim.height / 2),
    };
  }

  // 3. Choose target entry edge (preferring unobstructed edges without labels!)
  let entryEdge: BoxEdge;
  if (spec.entryEdge && spec.entryEdge !== "auto") {
    entryEdge = spec.entryEdge;
  } else if (targetPinDir) {
    entryEdge =
      Math.abs(targetPinDir.x) >= Math.abs(targetPinDir.y)
        ? targetPinDir.x >= 0
          ? "right"
          : "left"
        : targetPinDir.y >= 0
          ? "top"
          : "bottom";
  } else {
    const candidates: BoxEdge[] = ["left", "right", "top", "bottom"];
    let bestEdge: BoxEdge = "left";
    let bestScore = Infinity;
    for (const edge of candidates) {
      const ep = edgePoint(targetBox, edge, gap);
      const n2 = edgeNormal(edge);
      const toStart = { x: start.x - ep.x, y: start.y - ep.y };
      const dist = Math.hypot(toStart.x, toStart.y) || 1;
      const facing = (toStart.x * n2.x + toStart.y * n2.y) / dist; // +1 if facing start
      let score = dist - facing * 1.1;
      if (targetLabelEdges.has(edge)) score += 2.2; // strongly avoid stabbing the component's own label!
      if (score < bestScore) {
        bestScore = score;
        bestEdge = edge;
      }
    }
    entryEdge = bestEdge;
  }

  const end =
    targetBox.width === 0 && targetBox.height === 0
      ? {
          x: roundCoord(targetBox.minX + edgeNormal(entryEdge).x * gap, 4),
          y: roundCoord(targetBox.minY + edgeNormal(entryEdge).y * gap, 4),
        }
      : edgePoint(targetBox, entryEdge, gap);

  // 4. Compute smooth perpendicular-exit cubic Bézier control points (c1 strictly along n1, c2 along n2)
  const n1 = edgeNormal(exitEdge);
  const n2 = edgeNormal(entryEdge);
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const chord = Math.hypot(dx, dy) || 0.5;
  const dot = n1.x * n2.x + n1.y * n2.y;

  let c1: Point;
  let c2: Point;
  if (Math.abs(dot) < 0.01) {
    // Orthogonal edges (quarter-arc): leave text strictly perpendicular, arrive at target strictly perpendicular!
    const h1 = Math.max(0.35, Math.abs(dx * n1.x + dy * n1.y) * tension);
    const h2 = Math.max(0.35, Math.abs(-dx * n2.x - dy * n2.y) * tension);
    c1 = { x: roundCoord(start.x + n1.x * h1, 4), y: roundCoord(start.y + n1.y * h1, 4) };
    c2 = { x: roundCoord(end.x + n2.x * h2, 4), y: roundCoord(end.y + n2.y * h2, 4) };
  } else if (dot < 0) {
    // Facing edges (smooth S-curve): strictly perpendicular exit and entry
    const along = Math.max(0.35, Math.abs(dx * n1.x + dy * n1.y) * tension);
    c1 = { x: roundCoord(start.x + n1.x * along, 4), y: roundCoord(start.y + n1.y * along, 4) };
    c2 = { x: roundCoord(end.x + n2.x * along, 4), y: roundCoord(end.y + n2.y * along, 4) };
  } else {
    // Same-direction edges (smooth U-arch)
    const arch = Math.max(0.5, chord * 0.45 * (tension / 0.55));
    c1 = { x: roundCoord(start.x + n1.x * arch, 4), y: roundCoord(start.y + n1.y * arch, 4) };
    c2 = { x: roundCoord(end.x + n2.x * arch, 4), y: roundCoord(end.y + n2.y * arch, 4) };
  }

  const curveElement: CurveArrowElement = {
    id: generateId("arr"),
    kind: "curve",
    start,
    end,
    c1,
    c2,
    curved: true,
    startArrow: spec.startArrow ?? "none",
    endArrow: spec.endArrow ?? "stealth",
    style: spec.style ?? "dashed",
    ...(spec.color ? { color: spec.color } : {}),
    ...(spec.strokeWidth !== undefined ? { strokeWidth: spec.strokeWidth } : {}),
  };

  return { ...(textElement ? { textElement } : {}), curveElement };
}

function segmentIntersectsBox(a: Point, b: Point, box: BoundingBox, shrink = 0.04): boolean {
  const minX = box.minX + shrink;
  const maxX = box.maxX - shrink;
  const minY = box.minY + shrink;
  const maxY = box.maxY - shrink;
  if (minX >= maxX || minY >= maxY) return false;
  // Fast AABB reject
  if (Math.max(a.x, b.x) < minX || Math.min(a.x, b.x) > maxX) return false;
  if (Math.max(a.y, b.y) < minY || Math.min(a.y, b.y) > maxY) return false;
  // Orthogonal segments (wires) are exact with AABB check
  if (Math.abs(a.x - b.x) < 1e-6 || Math.abs(a.y - b.y) < 1e-6) return true;
  // Liang-Barsky for diagonal segments
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0,
    t1 = 1;
  const checks: [number, number][] = [
    [-dx, a.x - minX],
    [dx, maxX - a.x],
    [-dy, a.y - minY],
    [dy, maxY - a.y],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
}

/**
 * Geometric layout quality linter: detects overlapping labels, labels sitting on wires,
 * and stage/group frames whose dashed border slices through a component or label.
 */
export function lintLayoutGeometry(doc: SchematicDocument): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const labelBoxes = getAllLabelBoxes(doc);

  // 1. Label-on-label overlap
  for (let i = 0; i < labelBoxes.length; i++) {
    const a = labelBoxes[i]!;
    for (let j = i + 1; j < labelBoxes.length; j++) {
      const b = labelBoxes[j]!;
      if (a.ownerId === b.ownerId) continue;
      if (boxesOverlap(a.box, b.box, 0.05)) {
        diagnostics.push({
          severity: "warning",
          code: "LABEL_OVERLAP",
          message: `Label '${a.text}' overlaps '${b.text}'.`,
          elementIds: [a.ownerId, b.ownerId],
          point: boxCenter(a.box),
        });
      }
    }
  }

  // 2. Label sitting on top of a wire segment
  const wires = doc.elements.filter((e): e is WireElement => e.kind === "wire");
  for (const lb of labelBoxes) {
    if (lb.role === "shape-label") continue;
    for (const w of wires) {
      if (w.id === lb.ownerId) continue;
      const pts = resolveWireVertices(doc, w);
      let hits = false;
      for (let i = 1; i < pts.length; i++) {
        if (segmentIntersectsBox(pts[i - 1]!, pts[i]!, lb.box, 0.05)) {
          hits = true;
          break;
        }
      }
      if (hits) {
        diagnostics.push({
          severity: "warning",
          code: "LABEL_OVERLAP_WIRE",
          message: `Label '${lb.text}' (${lb.ownerId}) overlaps wire ${w.id}.`,
          elementIds: [lb.ownerId, w.id],
          point: boxCenter(lb.box),
        });
        break;
      }
    }
  }

  // 3. Stage frame border slicing through a component body or label/text box
  const frames = doc.elements.filter(
    (e): e is ShapeElement => e.kind === "shape" && e.shape === "rect" && e.stroke !== "none",
  );
  for (const frame of frames) {
    const fMinX = frame.x - frame.width / 2;
    const fMaxX = frame.x + frame.width / 2;
    const fMinY = frame.y - frame.height / 2;
    const fMaxY = frame.y + frame.height / 2;
    const borderSegments: [Point, Point][] = [
      [{ x: fMinX, y: fMinY }, { x: fMaxX, y: fMinY }],
      [{ x: fMaxX, y: fMinY }, { x: fMaxX, y: fMaxY }],
      [{ x: fMaxX, y: fMaxY }, { x: fMinX, y: fMaxY }],
      [{ x: fMinX, y: fMaxY }, { x: fMinX, y: fMinY }],
    ];

    for (const lb of labelBoxes) {
      if (lb.ownerId === frame.id) continue;
      if (borderSegments.some(([a, b]) => segmentIntersectsBox(a, b, lb.box, 0.04))) {
        diagnostics.push({
          severity: "warning",
          code: "FRAME_CLIPS_LABEL",
          message: `Frame '${frame.label ?? frame.id}' border cuts through label '${lb.text}' (${lb.ownerId}).`,
          elementIds: [frame.id, lb.ownerId],
          point: boxCenter(lb.box),
        });
      }
    }

    for (const el of doc.elements) {
      if (el.kind !== "component") continue;
      const cb = getElementBounds(doc, el);
      if (borderSegments.some(([a, b]) => segmentIntersectsBox(a, b, cb, 0.06))) {
        diagnostics.push({
          severity: "warning",
          code: "FRAME_CLIPS_COMPONENT",
          message: `Frame '${frame.label ?? frame.id}' border cuts through component ${el.designator}.`,
          elementIds: [frame.id, el.id],
          point: { x: el.x, y: el.y },
        });
      }
    }

    // 3b. Frame border running parallel and nearly coincident with a wire segment
    for (const w of wires) {
      const pts = resolveWireVertices(doc, w);
      let coincides = false;
      let hitPt: Point | undefined;
      for (let i = 1; i < pts.length && !coincides; i++) {
        const a = pts[i - 1]!,
          b = pts[i]!;
        if (Math.abs(a.y - b.y) < 1e-4) {
          const overlap = Math.min(fMaxX, Math.max(a.x, b.x)) - Math.max(fMinX, Math.min(a.x, b.x));
          if (overlap > 0.25 && (Math.abs(a.y - fMinY) < 0.16 || Math.abs(a.y - fMaxY) < 0.16)) {
            coincides = true;
            hitPt = { x: (Math.max(fMinX, Math.min(a.x, b.x)) + Math.min(fMaxX, Math.max(a.x, b.x))) / 2, y: a.y };
          }
        } else if (Math.abs(a.x - b.x) < 1e-4) {
          const overlap = Math.min(fMaxY, Math.max(a.y, b.y)) - Math.max(fMinY, Math.min(a.y, b.y));
          if (overlap > 0.25 && (Math.abs(a.x - fMinX) < 0.16 || Math.abs(a.x - fMaxX) < 0.16)) {
            coincides = true;
            hitPt = { x: a.x, y: (Math.max(fMinY, Math.min(a.y, b.y)) + Math.min(fMaxY, Math.max(a.y, b.y))) / 2 };
          }
        }
      }
      if (coincides) {
        diagnostics.push({
          severity: "warning",
          code: "FRAME_COINCIDES_WIRE",
          message: `Frame '${frame.label ?? frame.id}' border runs nearly on top of parallel wire ${w.id}.`,
          elementIds: [frame.id, w.id],
          point: hitPt,
        });
      }
    }
  }

  // 4. Curve arrow tip stabbing inside a label box
  for (const el of doc.elements) {
    if (el.kind !== "curve") continue;
    const endpoints: Point[] = [];
    if (el.startArrow !== "none") endpoints.push(el.start);
    if (el.endArrow !== "none") endpoints.push(el.end);
    for (const tip of endpoints) {
      for (const lb of labelBoxes) {
        if (lb.ownerId === el.id || lb.role === "shape-label") continue;
        if (
          tip.x > lb.box.minX + 0.03 &&
          tip.x < lb.box.maxX - 0.03 &&
          tip.y > lb.box.minY + 0.03 &&
          tip.y < lb.box.maxY - 0.03
        ) {
          diagnostics.push({
            severity: "warning",
            code: "ARROW_HITS_LABEL",
            message: `Arrow ${el.id} tip lands inside label '${lb.text}' (${lb.ownerId}).`,
            elementIds: [el.id, lb.ownerId],
            point: tip,
          });
        }
      }
    }
  }

  // 5. Wire segment grazing or cutting through a non-connected multi-pin component body (e.g. feedback hugging op-amp corner)
  const bodyComps = doc.elements.filter((e): e is ComponentElement => {
    if (e.kind !== "component") return false;
    const sym = getSymbol(e.symbolId);
    return Boolean(sym && sym.placement === "node" && sym.category !== "grounds");
  });
  for (const w of wires) {
    const pts = resolveWireVertices(doc, w);
    for (const c of bodyComps) {
      const pins = getComponentPins(c, doc.settings.standard);
      const cb = getElementBounds(doc, c);
      // Use a tight clearance envelope (+0.08 cm outside the symbol graphic)
      const padded: BoundingBox = {
        minX: cb.minX - 0.06,
        minY: cb.minY - 0.06,
        maxX: cb.maxX + 0.06,
        maxY: cb.maxY + 0.06,
        width: cb.width + 0.12,
        height: cb.height + 0.12,
      };
      let grazes = false;
      let hitPt: Point | undefined;
      for (let i = 1; i < pts.length && !grazes; i++) {
        const a = pts[i - 1]!,
          b = pts[i]!;
        // Skip segments that intentionally terminate on a pin of this component
        const touchesOwnPin = pins.some(
          (p) => distance(a, p) <= 0.08 || distance(b, p) <= 0.08,
        );
        if (touchesOwnPin) continue;
        if (segmentIntersectsBox(a, b, padded, 0)) {
          grazes = true;
          hitPt = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        }
      }
      if (grazes) {
        diagnostics.push({
          severity: "warning",
          code: "WIRE_GRAZES_COMPONENT",
          message: `Wire ${w.id} runs too close to ${c.designator} body; leave at least 0.25 cm clearance.`,
          elementIds: [w.id, c.id],
          point: hitPt,
        });
      }
    }
  }

  return diagnostics;
}

// Re-export projectSegment usage guard if needed
export { projectSegment };
