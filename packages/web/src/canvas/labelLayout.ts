/** Where the text of each element goes, following CircuiTikZ's own placement rules. */
import {
  evaluateCubicBezier,
  getEffectiveStandard,
  getElementBounds,
  getSymbol,
  getSymbolGraphic,
  resolveNodeLabelSide,
  type ComponentElement,
  type CurveArrowElement,
  type Point,
  type SchematicDocument,
  type ShapeElement,
  type StandardStyle,
  type WireElement,
} from "@circuitikz-editor/core";
import type { EditField } from "../store/editor";
import { pinsOf } from "./snapping";

export interface LabelSpot {
  key: string;
  text: string;
  /** World position of the anchor. */
  at: Point;
  /** Which way the text grows from the anchor: a unit vector, y up. {0,0} centres it. */
  grow: Point;
  field?: EditField;
}

const GAP = 0.09;

export interface BipoleFrame {
  a: Point;
  b: Point;
  /** Unit vector a → b and its left normal. */
  u: Point;
  n: Point;
  mid: Point;
  half: number;
  body: number;
  /** Body extent on the +n and −n sides. */
  left: number;
  right: number;
}

export function bipoleFrame(comp: ComponentElement, standard: StandardStyle): BipoleFrame | null {
  const sym = getSymbol(comp.symbolId);
  if (sym?.placement !== "bipole") return null;
  const pins = pinsOf(comp, standard);
  const a = pins.find((p) => p.pin === "a");
  const b = pins.find((p) => p.pin === "b");
  if (!a || !b) return null;
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
  const g = getSymbolGraphic(sym, getEffectiveStandard(comp, standard));
  const s = comp.scale ?? 1;
  // The extracted viewBox carries a 0.08 cm margin.
  const top = (-g.viewBox[1] - 0.08) * s;
  const bottom = (g.viewBox[1] + g.viewBox[3] - 0.08) * s;
  const flipped = !!comp.mirrorX !== !!comp.mirrorY;
  return {
    a,
    b,
    u,
    n: { x: -u.y, y: u.x },
    mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    half: len / 2,
    body: (g.bodyHalfWidth ?? 0.5) * s,
    left: flipped ? bottom : top,
    right: flipped ? top : bottom,
  };
}

/** +1 when the label goes to the left of a → b (CircuiTikZ's `l^`), −1 for the right (`l_`). */
export function labelSide(comp: ComponentElement, f: BipoleFrame): 1 | -1 {
  const pos = comp.labelPos;
  if (!pos || pos === "auto" || pos === "center") return 1;
  const s = pos === "top" ? f.n.y : pos === "bottom" ? -f.n.y : pos === "left" ? -f.n.x : f.n.x;
  if (Math.abs(s) < 1e-6) return pos === "right" || pos === "bottom" ? -1 : 1;
  return s > 0 ? 1 : -1;
}

export function voltageSide(comp: ComponentElement): 1 | -1 {
  return comp.voltage?.position === "above" ? 1 : -1;
}

const along = (p: Point, d: Point, k: number): Point => ({ x: p.x + d.x * k, y: p.y + d.y * k });

export function voltageOffset(comp: ComponentElement, f: BipoleFrame): number {
  const side = voltageSide(comp);
  const extent = side > 0 ? f.left : f.right;
  const label = comp.label ? labelSide(comp, f) : 1;
  const taken = side === label ? !!comp.label : !!comp.value;
  return extent + (taken ? 0.62 : 0.26);
}

export function componentLabels(comp: ComponentElement, standard: StandardStyle): LabelSpot[] {
  const out: LabelSpot[] = [];
  const f = bipoleFrame(comp, standard);
  if (f) {
    const side = labelSide(comp, f);
    const spot = (s: number, extent: number): Pick<LabelSpot, "at" | "grow"> => ({
      at: along(f.mid, f.n, s * (extent + GAP)),
      grow: { x: f.n.x * s, y: f.n.y * s },
    });
    if (comp.label) out.push({ key: "label", field: "label", text: comp.label, ...spot(side, side > 0 ? f.left : f.right) });
    if (comp.value) out.push({ key: "value", field: "value", text: comp.value, ...spot(-side, side > 0 ? f.right : f.left) });
    if (comp.voltage?.label) {
      const s = voltageSide(comp);
      out.push({
        key: "v",
        text: comp.voltage.label,
        at: along(f.mid, f.n, s * voltageOffset(comp, f)),
        grow: { x: f.n.x * s * 0.6, y: f.n.y * s * 0.6 },
      });
    }
    if (comp.current?.label) {
      const s = comp.current.position === "below" ? -1 : 1;
      out.push({
        key: "i",
        text: comp.current.label,
        at: along(along(f.mid, f.u, (f.half + f.body) / 2), f.n, s * 0.14),
        grow: { x: f.n.x * s, y: f.n.y * s },
      });
    }
    return out;
  }
  if (!comp.label && !comp.value) return out;
  const docStub = { settings: { standard }, elements: [] } as unknown as SchematicDocument;
  const box = getElementBounds(docStub, comp);
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;
  const pos = resolveNodeLabelSide(docStub, comp);
  const spots = {
    top: { at: { x: cx, y: box.maxY }, grow: { x: 0, y: 1 } },
    bottom: { at: { x: cx, y: box.minY }, grow: { x: 0, y: -1 } },
    left: { at: { x: box.minX, y: cy }, grow: { x: -1, y: 0 } },
    right: { at: { x: box.maxX, y: cy }, grow: { x: 1, y: 0 } },
    center: { at: { x: comp.x, y: comp.y }, grow: { x: 0, y: 0 } },
  } as const;
  const base = spots[pos];
  if (comp.label && comp.value) {
    const labelDy = pos === "top" ? 0.34 : pos === "bottom" ? 0 : 0.17;
    const valueDy = pos === "top" ? 0 : pos === "bottom" ? -0.34 : -0.17;
    out.push({
      key: "label",
      field: "label",
      text: comp.label,
      at: { x: base.at.x, y: base.at.y + labelDy },
      grow: base.grow,
    });
    out.push({
      key: "value",
      field: "value",
      text: comp.value,
      at: { x: base.at.x, y: base.at.y + valueDy },
      grow: base.grow,
    });
  } else if (comp.label) {
    out.push({ key: "label", field: "label", text: comp.label, ...base });
  } else if (comp.value) {
    out.push({ key: "value", field: "value", text: comp.value, ...base });
  }
  return out;
}

const sideGrow = { above: { x: 0, y: 1 }, below: { x: 0, y: -1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } } as const;

/** Point at fraction `t` of the length of a polyline. */
export function pointAlong(points: readonly Point[], t: number): Point {
  const lens = points.slice(1).map((p, i) => Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y));
  let rest = lens.reduce((x, y) => x + y, 0) * Math.max(0, Math.min(1, t));
  for (let i = 0; i < lens.length; i++) {
    const len = lens[i]!;
    if (rest <= len || i === lens.length - 1) {
      const k = len ? rest / len : 0;
      const [a, b] = [points[i]!, points[i + 1]!];
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    }
    rest -= len;
  }
  return points[0] ?? { x: 0, y: 0 };
}

export interface CurrentMark {
  at: Point;
  u: Point;
  n: Point;
}

/** Mid-point and direction of the longest segment, where the current arrow sits. */
export function wireCurrentMark(points: readonly Point[]): CurrentMark | null {
  let best: CurrentMark | null = null;
  let bestLen = 0;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len <= bestLen) continue;
    bestLen = len;
    const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    best = { at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, u, n: { x: -u.y, y: u.x } };
  }
  return best;
}

export function wireLabels(wire: WireElement, points: readonly Point[]): LabelSpot[] {
  const out: LabelSpot[] = [];
  if (wire.label?.text) {
    const grow = sideGrow[wire.label.position ?? "above"];
    out.push({ key: "label", field: "label", text: wire.label.text, at: along(pointAlong(points, wire.label.t ?? 0.5), grow, GAP), grow });
  }
  if (wire.currentArrow?.label) {
    const m = wireCurrentMark(points);
    if (m) {
      const s = wire.currentArrow.position === "below" ? -1 : 1;
      out.push({ key: "i", text: wire.currentArrow.label, at: along(m.at, m.n, s * 0.14), grow: { x: m.n.x * s, y: m.n.y * s } });
    }
  }
  return out;
}

export function curveLabelPoint(el: CurveArrowElement): Point {
  const t = el.labelT ?? 0.5;
  return el.curved
    ? evaluateCubicBezier(el.start, el.c1, el.c2, el.end, t)
    : { x: el.start.x + (el.end.x - el.start.x) * t, y: el.start.y + (el.end.y - el.start.y) * t };
}

export function curveLabels(el: CurveArrowElement): LabelSpot[] {
  if (!el.label) return [];
  const grow = sideGrow[el.labelPos ?? "above"];
  return [{ key: "label", field: "label", text: el.label, at: along(curveLabelPoint(el), grow, GAP), grow }];
}

export function shapeLabels(el: ShapeElement): LabelSpot[] {
  if (!el.label) return [];
  const top = el.y + el.height / 2 - GAP;
  const pos = el.labelPos ?? "center";
  const at =
    pos === "top-left"
      ? { x: el.x - el.width / 2 + 0.12, y: top }
      : pos === "top"
        ? { x: el.x, y: top }
        : pos === "bottom"
          ? { x: el.x, y: el.y - el.height / 2 + GAP }
          : { x: el.x, y: el.y };
  const grow =
    pos === "top-left" ? { x: 1, y: -1 } : pos === "top" ? { x: 0, y: -1 } : pos === "bottom" ? { x: 0, y: 1 } : { x: 0, y: 0 };
  return [{ key: "label", field: "label", text: el.label, at, grow }];
}
