import {
  getComponentPins,
  projectSegment,
  resolveWireVertices,
  type ComponentElement,
  type Point,
  type SchematicDocument,
  type WorldPin,
} from "@circuitikz-editor/core";

const EPS = 0.02;
const CELL = 1;
/** Very long diagonals would fill thousands of cells; those are checked against every point instead. */
const MAX_CELLS = 400;

const near = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) <= EPS;

/** Buckets items by the cells their box touches, so a lookup only needs the cell of the point. */
class CellIndex<T> {
  private cells = new Map<string, T[]>();
  private wide: T[] = [];

  add(item: T, a: Point, b: Point = a) {
    const x0 = Math.floor((Math.min(a.x, b.x) - EPS) / CELL);
    const x1 = Math.floor((Math.max(a.x, b.x) + EPS) / CELL);
    const y0 = Math.floor((Math.min(a.y, b.y) - EPS) / CELL);
    const y1 = Math.floor((Math.max(a.y, b.y) + EPS) / CELL);
    if (!((x1 - x0 + 1) * (y1 - y0 + 1) <= MAX_CELLS)) {
      this.wide.push(item);
      return;
    }
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const key = `${x},${y}`;
        const cell = this.cells.get(key);
        if (cell) cell.push(item);
        else this.cells.set(key, [item]);
      }
    }
  }

  at(p: Point): readonly T[] {
    const cell = this.cells.get(`${Math.floor(p.x / CELL)},${Math.floor(p.y / CELL)}`);
    if (!this.wide.length) return cell ?? [];
    return cell ? [...cell, ...this.wide] : this.wide;
  }
}

/**
 * Same result as the core's `computeAutoJunctions`, which compares every point with every wire.
 * The canvas asks on each frame of a drag, so here both are looked up by cell.
 */
export function autoJunctions(
  doc: SchematicDocument,
  pinsOf: (comp: ComponentElement) => readonly WorldPin[] = (c) => getComponentPins(c, doc.settings.standard),
): Point[] {
  const pins: Point[] = [];
  const candidates: Point[] = [];
  const pinIndex = new CellIndex<Point>();
  const segments = new CellIndex<readonly [Point, Point]>();

  for (const el of doc.elements) {
    if (el.kind === "component") {
      for (const pin of pinsOf(el)) {
        pins.push(pin);
        pinIndex.add(pin, pin);
      }
    }
    if (el.kind !== "wire") continue;
    const pts = resolveWireVertices(doc, el);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      if (!near(a, b)) segments.add([a, b], a, b);
    }
    if (pts.length > 1) candidates.push(pts[0]!, pts.at(-1)!);
    for (let i = 1; i < pts.length - 1; i++) if (el.points[i]?.pinRef) candidates.push(pts[i]!);
  }

  const result: Point[] = [];
  const found = new CellIndex<Point>();
  for (const p of [...candidates, ...pins]) {
    if (found.at(p).some((q) => near(p, q))) continue;
    let degree = 0;
    for (const q of pinIndex.at(p)) if (near(p, q)) degree++;
    for (const [a, b] of segments.at(p)) {
      if (near(a, p) || near(b, p)) degree++;
      else if (projectSegment(p, a, b).distance <= EPS) degree += 2;
    }
    if (degree >= 3) {
      const dot = { x: p.x, y: p.y };
      result.push(dot);
      found.add(dot, dot);
    }
  }
  return result;
}
