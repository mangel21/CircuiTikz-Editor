import type {
  BoundingBox,
  ComponentElement,
  LineStyle,
  PinRef,
  Point,
  RouteOptions,
  SchematicDocument,
  WireElement,
  WireLabel,
  WireVertex,
} from "./types.js";
import {
  distance,
  generateId,
  getComponentPins,
  getElementBounds,
  projectSegment,
  resolvePinRef,
  resolveWireVertices,
  roundCoord,
  snapValue,
} from "./geometry.js";
import { getSymbol } from "./symbols/catalog.js";

export function simplifyPolyline(points: Point[], eps = 1e-4): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    if (out.length && distance(out.at(-1)!, p) <= eps) continue;
    while (out.length >= 2 && projectSegment(out.at(-1)!, out.at(-2)!, p).distance <= eps) out.pop();
    out.push(p);
  }
  return out;
}

function intersects(a: Point, b: Point, box: BoundingBox) {
  return (
    Math.max(a.x, b.x) > box.minX + 0.05 &&
    Math.min(a.x, b.x) < box.maxX - 0.05 &&
    Math.max(a.y, b.y) > box.minY + 0.05 &&
    Math.min(a.y, b.y) < box.maxY - 0.05
  );
}

function axisDirection(dir?: Point) {
  if (!dir || (!dir.x && !dir.y)) return;
  return Math.abs(dir.x) >= Math.abs(dir.y) ? { x: Math.sign(dir.x), y: 0 } : { x: 0, y: Math.sign(dir.y) };
}

function forward(a: Point, b: Point, dir: Point) {
  return (b.x - a.x) * dir.x + (b.y - a.y) * dir.y;
}

export function routeOrthogonalWire(
  start: Point,
  end: Point,
  startDir?: Point,
  endDir?: Point,
  options: RouteOptions = {},
): Point[] {
  const { mode = "auto", waypoints = [], obstacles = [], gridSize: grid = 0.5, stubLength = 0.5 } = options;
  const stops = [start, ...waypoints, end];
  if (mode === "straight") return simplifyPolyline(stops);
  if (waypoints.length) {
    const path = stops
      .slice(1)
      .flatMap((b, i) =>
        routeOrthogonalWire(
          stops[i]!,
          b,
          i === 0 ? startDir : undefined,
          i === waypoints.length ? endDir : undefined,
          { ...options, waypoints: [] },
        ),
      );
    return simplifyPolyline(path);
  }
  if (mode === "h") return simplifyPolyline([start, { x: end.x, y: start.y }, end]);
  if (mode === "v") return simplifyPolyline([start, { x: start.x, y: end.y }, end]);
  if (distance(start, end) < 1e-4) return [start];

  const s = axisDirection(startDir),
    e = axisDirection(endDir);
  const step = Math.max(0.001, stubLength);
  const snapOut = (n: number, sign: number) =>
    grid > 0 ? roundCoord(sign * Math.ceil((sign * n) / grid - 1e-9) * grid, 8) : n;
  const stub = (p: Point, d?: Point) =>
    d
      ? {
          x: d.x ? snapOut(p.x + d.x * step, d.x) : p.x,
          y: d.y ? snapOut(p.y + d.y * step, d.y) : p.y,
        }
      : p;
  const a = stub(start, s),
    b = stub(end, e);
  // Two nearby, parallel exits can snap to exactly the same corner. Give
  // them separate lanes instead of forcing the detour to double back.
  if (s && e && s.x === e.x && s.y === e.y && a.x === b.x && a.y === b.y) {
    const outer = forward(start, end, s) > 0 ? b : a;
    Object.assign(outer, stub(outer, s));
  }
  const midX = roundCoord((start.x + end.x) / 2, 8);
  const midY = roundCoord((start.y + end.y) / 2, 8);
  const xs = new Set([snapValue(midX, grid), midX, a.x, b.x]);
  const ys = new Set([snapValue(midY, grid), midY, a.y, b.y]);
  for (const box of obstacles) {
    xs.add(snapOut(box.minX - 0.05, -1));
    xs.add(snapOut(box.maxX + 0.05, 1));
    ys.add(snapOut(box.minY - 0.05, -1));
    ys.add(snapOut(box.maxY + 0.05, 1));
  }
  xs.add(snapOut(Math.min(a.x, b.x) - step, -1));
  xs.add(snapOut(Math.max(a.x, b.x) + step, 1));
  ys.add(snapOut(Math.min(a.y, b.y) - step, -1));
  ys.add(snapOut(Math.max(a.y, b.y) + step, 1));
  let best: Point[] = [],
    score = Infinity;
  // Enumerate elbows and doglegs with and without forced outward stubs.
  function consider(path: Point[]) {
    const pts = simplifyPolyline(path, 1e-9);
    if (pts.length < 2) return;
    let cost = (pts.length - 2) * 0.3;
    if (grid > 0 && pts.length >= 4) {
      const m = pts[1]!;
      const offX = Math.abs(m.x / grid - Math.round(m.x / grid)) > 1e-4;
      const offY = Math.abs(m.y / grid - Math.round(m.y / grid)) > 1e-4;
      if (offX && offY) cost += 0.02;
      else if (offX || offY) cost += 0.01;
    }
    function exitCost(pin: Point, adjacent: Point, other: Point, dir?: Point) {
      if (!dir) return 0;
      const length = forward(pin, adjacent, dir);
      if (length <= 0) return 1e5;
      return forward(pin, other, dir) <= 0 && length + 1e-8 < step ? 1e4 : 0;
    }
    cost += exitCost(start, pts[1]!, end, s) + exitCost(end, pts.at(-2)!, start, e);
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1]!,
        q = pts[i]!;
      if (i > 1) {
        const prev = pts[i - 2]!;
        if ((p.x - prev.x) * (q.x - p.x) + (p.y - prev.y) * (q.y - p.y) < 0) return;
      }
      cost += distance(p, q);
      for (const box of obstacles) if (intersects(p, q, box)) cost += 1e4;
    }
    if (cost < score - 1e-8) {
      score = cost;
      best = pts;
    }
  }
  for (const p of s ? [start, a] : [start])
    for (const q of e ? [end, b] : [end]) {
      consider([start, p, { x: q.x, y: p.y }, q, end]);
      consider([start, p, { x: p.x, y: q.y }, q, end]);
      for (const x of xs) consider([start, p, { x, y: p.y }, { x, y: q.y }, q, end]);
      for (const y of ys) consider([start, p, { x: p.x, y }, { x: q.x, y }, q, end]);
    }
  return best;
}

export function splitWireAtComponent(
  doc: SchematicDocument,
  wireId: string,
  comp: ComponentElement,
): { removedWireId: string; newWires: WireElement[] } | null {
  const wire = doc.elements.find((e) => e.id === wireId);
  if (wire?.kind !== "wire" || getSymbol(comp.symbolId)?.placement !== "bipole") return null;
  const pins = getComponentPins(comp, doc.settings.standard);
  if (pins.length !== 2 || !pins.some((p) => p.pin === "a") || !pins.some((p) => p.pin === "b")) return null;
  const pts = resolveWireVertices(doc, wire);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!,
      b = pts[i]!;
    const matches = pins.map((pin) => ({ pin, ...projectSegment(pin, a, b) })).sort((l, r) => l.t - r.t);
    if (matches.some((m) => m.distance > 0.15) || matches[0]!.t === matches[1]!.t) continue;
    const newWires: WireElement[] = [];
    for (const side of [0, 1]) {
      const { pin, t } = matches[side]!;
      const v = { x: pin.x, y: pin.y, pinRef: { componentId: comp.id, pin: pin.pin } };
      const points =
        side === 0
          ? [...wire.points.slice(0, t === 0 ? i - 1 : i), v]
          : [v, ...wire.points.slice(t === 1 ? i + 1 : i)];
      if (points.length < 2) continue;
      newWires.push({
        ...wire,
        id: generateId("wire"),
        points,
        startPole: side ? undefined : wire.startPole,
        endPole: side ? wire.endPole : undefined,
        label: newWires.length ? undefined : wire.label,
        currentArrow: newWires.length ? undefined : wire.currentArrow,
      });
    }
    return { removedWireId: wireId, newWires };
  }
  return null;
}

export function moveComponentWithRubberBand(
  doc: SchematicDocument,
  componentId: string,
  dx: number,
  dy: number,
): SchematicDocument {
  const c = doc.elements.find((e) => e.id === componentId);
  if (c?.kind !== "component") return doc;
  const moved = { ...c, x: roundCoord(c.x + dx, 8), y: roundCoord(c.y + dy, 8) };
  const result = { ...doc, elements: doc.elements.map((e) => (e === c ? moved : e)) };
  result.elements = result.elements.map((w) => {
    if (w.kind !== "wire") return w;
    const bound = w.points.map((v) => v.pinRef && resolvePinRef(doc, v.pinRef)?.componentId === c.id);
    if (!bound.some(Boolean)) return w;
    const old = resolveWireVertices(doc, w);
    const pts: WireVertex[] = resolveWireVertices(result, w).map((p, i) => ({
      ...p,
      pinRef: w.points[i]!.pinRef,
    }));
    // Free elbows can slide. Preserve remote terminals and insert doglegs between fixed ends.
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i]!;
      if (p.pinRef) continue;
      for (const j of [i - 1, i + 1]) {
        if (!bound[j]) continue;
        if (old[i]!.x === old[j]!.x) p.x = pts[j]!.x;
        if (old[i]!.y === old[j]!.y) p.y = pts[j]!.y;
      }
    }
    const points: WireVertex[] = [];
    pts.forEach((p, i) => {
      if (i) {
        const q = pts[i - 1]!,
          a = old[i - 1]!,
          b = old[i]!;
        if (q.x !== p.x && q.y !== p.y && (a.x === b.x || a.y === b.y)) {
          const dir = (v: WireVertex) => {
            const pin = v.pinRef && resolvePinRef(result, v.pinRef);
            return pin ? { x: pin.dx, y: pin.dy } : undefined;
          };
          const axis = { x: Math.sign(b.x - a.x), y: Math.sign(b.y - a.y) };
          points.push(
            ...routeOrthogonalWire(q, p, dir(q) ?? axis, dir(p) ?? { x: -axis.x, y: -axis.y }, {
              gridSize: doc.settings.gridSize,
            }).slice(1, -1),
          );
        }
      }
      if (!p.pinRef && points.length && distance(points.at(-1)!, p) < 1e-8) return;
      points.push(p);
    });
    return { ...w, points };
  });
  return result;
}

export function connectPinsInDocument(
  doc: SchematicDocument,
  from: PinRef | Point,
  to: PinRef | Point,
  options: RouteOptions & { id?: string; style?: LineStyle; color?: string; label?: WireLabel } = {},
): { document: SchematicDocument; wire: WireElement } {
  function terminal(ref: PinRef | Point) {
    if (!("componentId" in ref)) return { point: ref };
    const p = resolvePinRef(doc, ref);
    if (!p) throw new Error(`Unknown pin ${ref.componentId}.${ref.pin}`);
    return {
      point: { x: p.x, y: p.y },
      dir: { x: p.dx, y: p.dy },
      ref: { componentId: p.componentId, pin: p.pin },
    };
  }
  const a = terminal(from),
    b = terminal(to);
  const obstacles =
    options.obstacles ??
    doc.elements
      .filter((e) => e.kind === "component" && e.id !== a.ref?.componentId && e.id !== b.ref?.componentId)
      .map((e) => getElementBounds(doc, e));
  const points: WireVertex[] = routeOrthogonalWire(a.point, b.point, a.dir, b.dir, {
    gridSize: doc.settings.gridSize,
    ...options,
    obstacles,
  }).map((p) => ({ ...p }));
  if (points.length === 1) points.push({ ...b.point });
  if (a.ref) points[0]!.pinRef = a.ref;
  if (b.ref) points.at(-1)!.pinRef = b.ref;
  const wire: WireElement = {
    kind: "wire",
    id: options.id ?? generateId("wire"),
    points,
    style: options.style,
    color: options.color,
    label: options.label,
  };
  return { document: { ...doc, elements: [...doc.elements, wire] }, wire };
}
