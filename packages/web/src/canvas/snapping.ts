import {
  findNearestWirePoint,
  getComponentPins,
  snapPoint,
  snapValue,
  type ComponentElement,
  type Point,
  type SchematicDocument,
  type StandardStyle,
  type WorldPin,
} from "@circuitikz-editor/core";
import { pxPerCm } from "../store/camera";
import { dist } from "../store/ops";

export interface Guide {
  axis: "x" | "y";
  /** The pin (or start point) that lines up. */
  from: Point;
  to: Point;
}

export interface Snap {
  point: Point;
  pin?: WorldPin;
  wireId?: string;
  guides: Guide[];
}

const pinCache = new WeakMap<ComponentElement, { standard: StandardStyle; pins: WorldPin[] }>();

export function pinsOf(comp: ComponentElement, standard: StandardStyle): WorldPin[] {
  const hit = pinCache.get(comp);
  if (hit?.standard === standard) return hit.pins;
  const pins = getComponentPins(comp, standard);
  pinCache.set(comp, { standard, pins });
  return pins;
}

export function allPins(doc: SchematicDocument, exclude?: ReadonlySet<string>): WorldPin[] {
  const out: WorldPin[] = [];
  for (const el of doc.elements) {
    if (el.kind === "component" && !exclude?.has(el.id)) out.push(...pinsOf(el, doc.settings.standard));
  }
  return out;
}

/** Supply and bulk anchors are rarely wired: they snap on contact but never pull parts into line. */
const AUXILIARY = new Set(["up", "down", "bulk"]);
const mainPins = (pins: readonly WorldPin[]) => pins.filter((p) => !AUXILIARY.has(p.pin));

/** Off-grid pins (an op-amp input sits at 0.49) still attract the cursor within this distance. */
const alignReach = () => Math.min(0.14, 9 / pxPerCm());

export interface CursorSnapOptions {
  /** Alt held: exact position, no snapping of any kind. */
  free?: boolean;
  pins?: boolean;
  wires?: boolean;
  align?: boolean;
  grid?: number;
  excludeComponents?: ReadonlySet<string>;
  excludeWire?: string;
  /** Extra alignment sources, such as the start of the wire being drawn. */
  sources?: readonly Point[];
}

export function snapCursor(doc: SchematicDocument, p: Point, o: CursorSnapOptions = {}): Snap {
  if (o.free) return { point: { x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000 }, guides: [] };
  const k = pxPerCm();
  const { snapToGrid, snapToPins } = doc.settings;
  const grid = o.grid ?? doc.settings.gridSize;
  const pins = (o.pins || o.align) && snapToPins ? allPins(doc, o.excludeComponents) : [];

  if (o.pins && snapToPins) {
    let best: WorldPin | undefined;
    let bestD = Math.min(0.45, 13 / k);
    for (const pin of pins) {
      const d = dist(pin, p);
      if (d < bestD) {
        best = pin;
        bestD = d;
      }
    }
    if (best) return { point: { x: best.x, y: best.y }, pin: best, guides: [] };
  }

  const gridded = snapToGrid ? snapPoint(p, grid) : { ...p };

  if (o.wires && snapToPins) {
    const hit = findNearestWirePoint(doc, p, Math.min(0.3, 9 / k), o.excludeWire);
    if (hit) {
      // Slide along the wire in grid steps instead of landing on an arbitrary decimal.
      const g = findNearestWirePoint(doc, gridded, 0.0001, o.excludeWire);
      if (g && g.wireId === hit.wireId) return { point: gridded, wireId: hit.wireId, guides: [] };
      const slid = { ...hit.point };
      const near = findNearestWirePoint(doc, { x: gridded.x, y: hit.point.y }, 0.002, o.excludeWire);
      const nearY = findNearestWirePoint(doc, { x: hit.point.x, y: gridded.y }, 0.002, o.excludeWire);
      if (snapToGrid && near?.wireId === hit.wireId) slid.x = gridded.x;
      else if (snapToGrid && nearY?.wireId === hit.wireId) slid.y = gridded.y;
      return { point: slid, wireId: hit.wireId, guides: [] };
    }
  }

  if (!o.align) return { point: gridded, guides: [] };

  const sources: Point[] = [...(o.sources ?? []), ...mainPins(pins)];
  const reach = alignReach();
  const out = { ...gridded };
  for (const axis of ["x", "y"] as const) {
    let bestD = reach;
    for (const s of sources) {
      const d = Math.abs(s[axis] - p[axis]);
      if (d < bestD) {
        bestD = d;
        out[axis] = s[axis];
      }
    }
  }
  return { point: out, guides: guidesFor([out], sources) };
}

/** One guide per axis, to the nearest pin that lines up exactly. */
export function guidesFor(moving: readonly Point[], fixed: readonly Point[]): Guide[] {
  const guides: Guide[] = [];
  for (const axis of ["x", "y"] as const) {
    const other = axis === "x" ? "y" : "x";
    let best: Guide | undefined;
    let bestD = 14;
    for (const m of moving) {
      for (const f of fixed) {
        if (Math.abs(m[axis] - f[axis]) > 0.0015) continue;
        const d = Math.abs(m[other] - f[other]);
        if (d > 0.02 && d < bestD) {
          bestD = d;
          best = { axis, from: { x: f.x, y: f.y }, to: { x: m.x, y: m.y } };
        }
      }
    }
    if (best) guides.push(best);
  }
  return guides;
}

export interface RigidSnap {
  /** Correction to add to the raw position. */
  dx: number;
  dy: number;
  guides: Guide[];
  pin?: WorldPin;
}

/**
 * Snaps a rigid group. `anchor` and `moving` are given at the raw pointer position.
 * Order of preference: pin on pin, then grid, then a small nudge to line up with an off-grid pin.
 */
export function snapRigid(
  doc: SchematicDocument,
  anchor: Point,
  moving: readonly (Point & { pin?: string })[],
  exclude: ReadonlySet<string>,
  free: boolean,
): RigidSnap {
  if (free) return { dx: 0, dy: 0, guides: [] };
  const { snapToGrid, snapToPins, gridSize } = doc.settings;
  const fixed = snapToPins ? allPins(doc, exclude) : [];
  const probes = moving.slice(0, 32);

  let bestD = Math.min(0.32, 11 / pxPerCm());
  let hit: RigidSnap | undefined;
  for (const m of probes) {
    for (const f of fixed) {
      const d = dist(m, f);
      if (d < bestD) {
        bestD = d;
        hit = { dx: f.x - m.x, dy: f.y - m.y, guides: [], pin: f };
      }
    }
  }
  if (hit) return hit;

  let dx = snapToGrid ? snapValue(anchor.x, gridSize) - anchor.x : 0;
  let dy = snapToGrid ? snapValue(anchor.y, gridSize) - anchor.y : 0;
  if (!fixed.length) return { dx, dy, guides: [] };

  const reach = alignReach();
  const targets = mainPins(fixed);
  const movers = probes.filter((m) => !m.pin || !AUXILIARY.has(m.pin));
  const nudge = (axis: "x" | "y", d: number) => {
    let best = reach;
    let shift = 0;
    for (const m of movers) {
      for (const f of targets) {
        const gap = f[axis] - (m[axis] + d);
        if (Math.abs(gap) < best) {
          best = Math.abs(gap);
          shift = gap;
        }
      }
    }
    return shift;
  };
  dx += nudge("x", dx);
  dy += nudge("y", dy);
  return { dx, dy, guides: guidesFor(movers.map((m) => ({ x: m.x + dx, y: m.y + dy })), targets) };
}
