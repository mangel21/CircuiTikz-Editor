import type { ArrowTip, CurveArrowElement, Point } from "@circuitikz-editor/core";
import { DEFAULT_LINE_PT, PT } from "./units";

export interface TipPath {
  d: string;
  filled: boolean;
}

/** Arrow tip in SVG centimetres (y down). `angle` points in the direction of travel, in radians. */
export function tipPath(tip: ArrowTip, at: Point, angle: number, widthPt: number): TipPath | null {
  if (tip === "none") return null;
  const s = 0.75 + (widthPt / DEFAULT_LINE_PT) * 0.25;
  const c = Math.cos(angle);
  const n = Math.sin(angle);
  const pt = (x: number, y: number) => `${(at.x + (x * c - y * n) * s).toFixed(4)} ${(at.y + (x * n + y * c) * s).toFixed(4)}`;
  switch (tip) {
    case "stealth":
      return { d: `M${pt(0, 0)}L${pt(-0.21, 0.075)}L${pt(-0.145, 0)}L${pt(-0.21, -0.075)}Z`, filled: true };
    case "open":
      return { d: `M${pt(0, 0)}L${pt(-0.21, 0.08)}L${pt(-0.145, 0)}L${pt(-0.21, -0.08)}Z`, filled: false };
    case "latex":
      return {
        d: `M${pt(0, 0)}C${pt(-0.08, 0.016)} ${pt(-0.16, 0.05)} ${pt(-0.21, 0.08)}L${pt(-0.21, -0.08)}C${pt(-0.16, -0.05)} ${pt(-0.08, -0.016)} ${pt(0, 0)}Z`,
        filled: true,
      };
    case "bar":
      return { d: `M${pt(0, 0.1)}L${pt(0, -0.1)}`, filled: false };
    case "dot": {
      const r = 0.06;
      return { d: `M${pt(-r * 2, 0)}A${r * s} ${r * s} 0 1 1 ${pt(0, 0)}A${r * s} ${r * s} 0 1 1 ${pt(-r * 2, 0)}Z`, filled: true };
    }
  }
}

const inset = (tip: ArrowTip, widthPt: number) => {
  const s = 0.75 + (widthPt / DEFAULT_LINE_PT) * 0.25;
  return tip === "none" || tip === "bar" ? 0 : (tip === "dot" ? 0.06 : 0.14) * s;
};

export interface CurveGeometry {
  shaft: string;
  hit: string;
  startTip: TipPath | null;
  endTip: TipPath | null;
}

export function curveGeometry(el: CurveArrowElement): CurveGeometry {
  const f = (p: Point): Point => ({ x: p.x, y: -p.y });
  const [a, b] = [f(el.start), f(el.end)];
  const c1 = el.curved ? f(el.c1) : b;
  const c2 = el.curved ? f(el.c2) : a;
  const angle = (from: Point, to: Point, alt: Point) => {
    const t = Math.hypot(to.x - from.x, to.y - from.y) < 1e-4 ? alt : from;
    return Math.atan2(to.y - t.y, to.x - t.x);
  };
  const endAngle = angle(c2, b, a);
  const startAngle = angle(c1, a, b);
  const w = el.strokeWidth ?? DEFAULT_LINE_PT;
  const back = (p: Point, ang: number, by: number): Point => ({ x: p.x - Math.cos(ang) * by, y: p.y - Math.sin(ang) * by });
  const s = back(a, startAngle, inset(el.startArrow, w));
  const e = back(b, endAngle, inset(el.endArrow, w));
  const n = (p: Point) => `${p.x.toFixed(4)} ${p.y.toFixed(4)}`;
  const link = (p: Point, q: Point) => (el.curved ? `M${n(p)}C${n(c1)} ${n(c2)} ${n(q)}` : `M${n(p)}L${n(q)}`);
  return {
    shaft: link(s, e),
    hit: link(a, b),
    startTip: tipPath(el.startArrow, a, startAngle, w),
    endTip: tipPath(el.endArrow, b, endAngle, w),
  };
}
