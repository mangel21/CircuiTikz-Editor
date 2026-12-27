/** Pure document edits. Nothing here touches the store or the DOM. */
import {
  findNearestWirePoint,
  generateId,
  getComponentPins,
  getElementBounds,
  getSymbol,
  moveComponentWithRubberBand,
  nextDesignator,
  projectSegment,
  resolvePinRef,
  resolveWireVertices,
  rotatePoint,
  roundCoord,
  routeOrthogonalWire,
  simplifyPolyline,
  snapPoint,
  splitWireAtComponent,
  type ComponentElement,
  type CurveArrowElement,
  type PinRef,
  type Point,
  type SchematicDocument,
  type SchematicElement,
  type SymbolDefinition,
  type WireElement,
  type WireVertex,
} from "@circuitikz-editor/core";

export const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
export const dist = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
export const round = (p: Point): Point => ({ x: roundCoord(p.x), y: roundCoord(p.y) });
const same = (a: Point, b: Point, eps = 0.012) => dist(a, b) <= eps;

export function getElement(doc: SchematicDocument, id: string): SchematicElement | undefined {
  return doc.elements.find((e) => e.id === id);
}

export function replaceElement(doc: SchematicDocument, el: SchematicElement): SchematicDocument {
  return { ...doc, elements: doc.elements.map((e) => (e.id === el.id ? el : e)) };
}

export function patchElement<T extends SchematicElement>(
  doc: SchematicDocument,
  id: string,
  patch: Partial<T>,
): SchematicDocument {
  return { ...doc, elements: doc.elements.map((e) => (e.id === id ? ({ ...e, ...patch } as SchematicElement) : e)) };
}

export function isBipole(comp: ComponentElement): boolean {
  return getSymbol(comp.symbolId)?.placement === "bipole";
}

/** pinRef.componentId may hold an id or a designator (the MCP server accepts both). */
function refOwner(doc: SchematicDocument, ref: PinRef | undefined): string | undefined {
  return ref ? resolvePinRef(doc, ref)?.componentId : undefined;
}

/** Copies `points`, keeping the pin references of the original two ends. */
export function withEnds(points: Point[], start?: PinRef, end?: PinRef): WireVertex[] {
  const out: WireVertex[] = points.map((p) => round(p));
  if (out.length === 1) out.push({ ...out[0]! });
  if (start) out[0] = { ...out[0]!, pinRef: start };
  if (end) out[out.length - 1] = { ...out[out.length - 1]!, pinRef: end };
  return out;
}

// Wires ----------------------------------------------------------------------

/** Moves one end of a polyline, sliding its neighbour so the segments stay orthogonal. */
function slideEnd(points: Point[], to: Point, atStart: boolean, grid: number): Point[] {
  const pts = (atStart ? [...points] : [...points].reverse()).map((p) => ({ ...p }));
  const a = pts[0]!;
  const b = pts[1];
  if (!b) return [to];
  const horizontal = Math.abs(a.y - b.y) < 1e-6;
  const vertical = Math.abs(a.x - b.x) < 1e-6;
  if (pts.length === 2) {
    if ((horizontal && Math.abs(to.y - b.y) > 1e-6) || (vertical && Math.abs(to.x - b.x) > 1e-6)) {
      const routed = routeOrthogonalWire(to, b, undefined, undefined, { gridSize: grid });
      return atStart ? routed : routed.reverse();
    }
    pts[0] = to;
  } else {
    if (horizontal) b.y = to.y;
    else if (vertical) b.x = to.x;
    pts[0] = to;
  }
  const simple = simplifyPolyline(pts);
  return atStart ? simple : simple.reverse();
}

export function moveWireEnd(
  doc: SchematicDocument,
  wire: WireElement,
  which: "start" | "end",
  to: Point,
  ref?: PinRef,
): WireElement {
  const pts = slideEnd(resolveWireVertices(doc, wire), to, which === "start", doc.settings.gridSize);
  const start = which === "start" ? ref : wire.points[0]?.pinRef;
  const end = which === "end" ? ref : wire.points.at(-1)?.pinRef;
  return { ...wire, points: withEnds(pts, start, end) };
}

/**
 * Drags one segment perpendicular to itself. Ends that hang from a pin or another wire
 * stay put and grow a short stub instead of tearing off.
 */
export function moveWireSegment(
  doc: SchematicDocument,
  wire: WireElement,
  index: number,
  target: Point,
  delta: Point,
): WireElement {
  const pts = resolveWireVertices(doc, wire).map((p) => ({ ...p }));
  const a = pts[index];
  const b = pts[index + 1];
  if (!a || !b) return wire;
  const horizontal = Math.abs(a.y - b.y) < 1e-6;
  const vertical = Math.abs(a.x - b.x) < 1e-6;
  // An end resting on another wire may slide along it; only leaving that wire counts as tearing off.
  const anchored = (i: number) => {
    if (wire.points[i]?.pinRef) return true;
    if (!findNearestWirePoint(doc, pts[i]!, 0.02, wire.id)) return false;
    const next = horizontal ? { x: pts[i]!.x, y: target.y } : { x: target.x, y: pts[i]!.y };
    return !findNearestWirePoint(doc, next, 0.02, wire.id);
  };
  const firstFixed = index === 0 && anchored(0);
  const lastFixed = index === pts.length - 2 && anchored(pts.length - 1);

  let moved: Point[];
  if (horizontal || vertical) {
    const shift = (p: Point): Point => (horizontal ? { x: p.x, y: target.y } : { x: target.x, y: p.y });
    const len = dist(a, b);
    const stub = Math.min(0.5, len / 3);
    const u = { x: (b.x - a.x) / (len || 1), y: (b.y - a.y) / (len || 1) };
    const head: Point[] = firstFixed
      ? [a, { x: a.x + u.x * stub, y: a.y + u.y * stub }].flatMap((p, i) => (i ? [p, shift(p)] : [p]))
      : [shift(a)];
    const tail: Point[] = lastFixed
      ? [{ x: b.x - u.x * stub, y: b.y - u.y * stub }, b].flatMap((p, i) => (i ? [p] : [shift(p), p]))
      : [shift(b)];
    moved = [...pts.slice(0, index), ...head, ...tail, ...pts.slice(index + 2)];
  } else {
    if (!firstFixed) pts[index] = add(a, delta);
    if (!lastFixed) pts[index + 1] = add(b, delta);
    moved = pts;
  }
  return { ...wire, points: withEnds(simplifyPolyline(moved), wire.points[0]?.pinRef, wire.points.at(-1)?.pinRef) };
}

/**
 * After components change shape or orientation, their wires must follow.
 * "slide" keeps the existing route; "reroute" draws it again from the pin exits.
 */
export function followWires(
  before: SchematicDocument,
  after: SchematicDocument,
  componentIds: ReadonlySet<string>,
  mode: "slide" | "reroute",
  skip: ReadonlySet<string> = new Set(),
): SchematicDocument {
  const elements = after.elements.map((el) => {
    if (el.kind !== "wire" || skip.has(el.id)) return el;
    const first = el.points[0];
    const last = el.points.at(-1);
    const startHit = componentIds.has(refOwner(before, first?.pinRef) ?? "");
    const endHit = componentIds.has(refOwner(before, last?.pinRef) ?? "");
    if (!startHit && !endHit) return el;
    const startPin = first?.pinRef && resolvePinRef(after, first.pinRef);
    const endPin = last?.pinRef && resolvePinRef(after, last.pinRef);
    const startRef = startPin ? first?.pinRef : undefined;
    const endRef = endPin ? last?.pinRef : undefined;
    let pts = resolveWireVertices(before, el);
    const from = startHit && startPin ? { x: startPin.x, y: startPin.y } : pts[0]!;
    const to = endHit && endPin ? { x: endPin.x, y: endPin.y } : pts.at(-1)!;
    if (same(from, pts[0]!, 1e-6) && same(to, pts.at(-1)!, 1e-6)) return { ...el, points: withEnds(pts, startRef, endRef) };
    if (mode === "reroute") {
      const dir = (p: typeof startPin) => (p ? { x: p.dx, y: p.dy } : undefined);
      pts = routeOrthogonalWire(from, to, dir(startPin), dir(endPin), { gridSize: after.settings.gridSize });
    } else {
      if (startHit) pts = slideEnd(pts, from, true, after.settings.gridSize);
      if (endHit) pts = slideEnd(pts, to, false, after.settings.gridSize);
    }
    return { ...el, points: withEnds(pts, startRef, endRef) };
  });
  return { ...after, elements };
}

/**
 * Keeps T-junctions together: a wire end that rested on another wire follows it when that wire
 * is rerouted. `skip` lists wires the user is moving on purpose.
 */
export function keepTees(before: SchematicDocument, after: SchematicDocument, skip: ReadonlySet<string>): SchematicDocument {
  const joints = teesOf(before).filter((j) => !skip.has(j.id));
  if (!joints.length) return after;

  let doc = after;
  // A moved end can carry a further joint with it; chains longer than this do not occur in practice.
  for (let pass = 0; pass < 3; pass++) {
    const now = wireRoutes(doc);
    let changed = false;
    for (const j of joints) {
      const pts = now.get(j.id);
      const hosts = j.hosts.filter((h) => now.has(h));
      if (!pts || !hosts.length) continue;
      const end = j.which === "start" ? pts[0]! : pts.at(-1)!;
      if (hosts.some((h) => restsOn(end, now.get(h)))) continue;
      const best = hosts.map((h) => nearestOn(j.at, now.get(h)!)).sort((a, b) => a.d - b.d)[0]!;
      const wire = getElement(doc, j.id) as WireElement;
      if ((j.which === "start" ? wire.points[0] : wire.points.at(-1))?.pinRef) continue;
      const next = moveWireEnd(doc, wire, j.which, round(best.p));
      doc = replaceElement(doc, next);
      now.set(j.id, resolveWireVertices(doc, next));
      changed = true;
    }
    if (!changed) break;
  }
  return doc;
}

interface Tee {
  id: string;
  which: "start" | "end";
  hosts: string[];
  at: Point;
}

/** A drag asks about the same original drawing on every frame, so its joints are worked out once. */
const teeCache = new WeakMap<SchematicDocument, Tee[]>();

function teesOf(doc: SchematicDocument): Tee[] {
  const hit = teeCache.get(doc);
  if (hit) return hit;
  const routes = wireRoutes(doc);
  const tees: Tee[] = [];
  for (const w of doc.elements) {
    if (w.kind !== "wire") continue;
    const pts = routes.get(w.id)!;
    if (pts.length < 2) continue;
    for (const which of ["start", "end"] as const) {
      if ((which === "start" ? w.points[0] : w.points.at(-1))?.pinRef) continue;
      const at = which === "start" ? pts[0]! : pts.at(-1)!;
      const hosts = [...routes].filter(([id, route]) => id !== w.id && restsOn(at, route)).map(([id]) => id);
      if (hosts.length) tees.push({ id: w.id, which, hosts, at });
    }
  }
  teeCache.set(doc, tees);
  return tees;
}

function wireRoutes(doc: SchematicDocument): Map<string, Point[]> {
  const routes = new Map<string, Point[]>();
  for (const e of doc.elements) if (e.kind === "wire") routes.set(e.id, resolveWireVertices(doc, e));
  return routes;
}

const restsOn = (p: Point, pts: readonly Point[] | undefined) => !!pts && pts.length > 1 && nearestOn(p, pts).d < 0.02;

function nearestOn(p: Point, pts: readonly Point[]): { p: Point; d: number } {
  let best = { p: pts[0]!, d: Infinity };
  for (let i = 1; i < pts.length; i++) {
    const hit = projectSegment(p, pts[i - 1]!, pts[i]!);
    if (hit.distance < best.d) best = { p: hit.point, d: hit.distance };
  }
  return best;
}

/** Binds loose wire ends that touch a pin, so later moves carry them along. */
export function bindLooseEnds(doc: SchematicDocument): SchematicDocument {
  const pins = doc.elements.flatMap((e) => (e.kind === "component" ? getComponentPins(e, doc.settings.standard) : []));
  if (!pins.length) return doc;
  let changed = false;
  const elements = doc.elements.map((el) => {
    if (el.kind !== "wire" || el.points.length < 2) return el;
    const bind = (v: WireVertex): WireVertex => {
      if (v.pinRef) return v;
      const pin = pins.find((p) => same(p, v));
      return pin ? { x: pin.x, y: pin.y, pinRef: { componentId: pin.componentId, pin: pin.pin } } : v;
    };
    const first = bind(el.points[0]!);
    const last = bind(el.points.at(-1)!);
    if (first === el.points[0] && last === el.points.at(-1)) return el;
    changed = true;
    return { ...el, points: [first, ...el.points.slice(1, -1), last] };
  });
  return changed ? { ...doc, elements } : doc;
}

// Components -----------------------------------------------------------------

const TEXTLESS = new Set(["grounds", "logic", "amplifiers", "transistors", "transformers", "rf"]);

/** "R12" becomes the label R_{12}; the exporter and the canvas both read it as math. */
export function labelFor(designator: string): string {
  const m = /^([A-Za-z]+)(\d+)$/.exec(designator);
  if (!m) return designator;
  return `${m[1]}_${m[2]!.length > 1 ? `{${m[2]}}` : m[2]}`;
}

const plainLabel = (label: string) => label.replace(/[${}_\s]/g, "");

export function makeComponent(
  doc: SchematicDocument,
  sym: SymbolDefinition,
  at: Point,
  orientation: { rotation: number; mirrorX: boolean; mirrorY: boolean },
): ComponentElement {
  const designator = nextDesignator(doc, sym.prefix);
  return {
    id: generateId("cmp"),
    kind: "component",
    symbolId: sym.id,
    designator,
    x: at.x,
    y: at.y,
    rotation: orientation.rotation,
    ...(orientation.mirrorX ? { mirrorX: true } : {}),
    ...(orientation.mirrorY ? { mirrorY: true } : {}),
    ...(sym.placement === "bipole" ? { span: sym.defaultSpan ?? 2 } : {}),
    ...(sym.placement === "bipole" && !TEXTLESS.has(sym.category) ? { label: labelFor(designator) } : {}),
  };
}

export interface WireHost {
  wireId: string;
  center: Point;
  vertical: boolean;
}

/** Finds the wire segment a two-terminal part would sit on if dropped at `center`. */
export function findWireHost(
  doc: SchematicDocument,
  center: Point,
  span: number,
  tolerance: number,
  excludeWires: ReadonlySet<string> = new Set(),
): WireHost | undefined {
  let best: (WireHost & { d: number }) | undefined;
  for (const el of doc.elements) {
    if (el.kind !== "wire" || excludeWires.has(el.id)) continue;
    const pts = resolveWireVertices(doc, el);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      const vertical = Math.abs(a.x - b.x) < 1e-6;
      if (!vertical && Math.abs(a.y - b.y) > 1e-6) continue;
      const along = vertical ? "y" : "x";
      const across = vertical ? "x" : "y";
      const lo = Math.min(a[along], b[along]);
      const hi = Math.max(a[along], b[along]);
      const d = Math.abs(center[across] - a[across]);
      if (d > tolerance || center[along] - span / 2 < lo - 0.01 || center[along] + span / 2 > hi + 0.01) continue;
      if (best && best.d <= d) continue;
      best = { wireId: el.id, vertical, d, center: vertical ? { x: a.x, y: center.y } : { x: center.x, y: a.y } };
    }
  }
  return best;
}

/** Inserts (or re-seats) a component, splitting the wire it lands on when there is one. */
export function seatComponent(doc: SchematicDocument, comp: ComponentElement, hostWireId?: string): SchematicDocument {
  const present = doc.elements.some((e) => e.id === comp.id);
  let next: SchematicDocument = present ? replaceElement(doc, comp) : { ...doc, elements: [...doc.elements, comp] };
  if (hostWireId) {
    const split = splitWireAtComponent(next, hostWireId, comp);
    if (split) {
      next = {
        ...next,
        elements: next.elements.flatMap((e) => (e.id === split.removedWireId ? split.newWires : [e])),
      };
    }
  }
  return bindLooseEnds(next);
}

const GEOMETRY: readonly (keyof ComponentElement)[] = ["x", "y", "rotation", "mirrorX", "mirrorY", "scale", "span", "styleVariant"];

export function patchComponent(
  doc: SchematicDocument,
  id: string,
  patch: Partial<ComponentElement>,
  mode: "slide" | "reroute" = "reroute",
): SchematicDocument {
  const cur = getElement(doc, id);
  if (cur?.kind !== "component") return doc;
  let base = doc;
  if (patch.designator && patch.designator !== cur.designator) {
    // References written by designator would dangle after the rename: pin them to the id.
    base = {
      ...doc,
      elements: doc.elements.map((e) =>
        e.kind === "wire" && e.points.some((p) => p.pinRef?.componentId === cur.designator)
          ? {
              ...e,
              points: e.points.map((p) =>
                p.pinRef?.componentId === cur.designator ? { ...p, pinRef: { ...p.pinRef, componentId: cur.id } } : p,
              ),
            }
          : e,
      ),
    };
    if (cur.label && plainLabel(cur.label) === cur.designator && patch.label === undefined) {
      patch = { ...patch, label: labelFor(patch.designator) };
    }
  }
  const next = patchElement<ComponentElement>(base, id, patch);
  return GEOMETRY.some((k) => k in patch) ? keepTees(base, followWires(base, next, new Set([id]), mode), new Set()) : next;
}

/** Changes the symbol, keeping wires on pins with the same name (or the same position in the list). */
export function swapSymbol(doc: SchematicDocument, id: string, symbolId: string): SchematicDocument {
  const cur = getElement(doc, id);
  const sym = getSymbol(symbolId);
  if (cur?.kind !== "component" || !sym || sym.id === cur.symbolId) return doc;
  const oldPins = getComponentPins(cur, doc.settings.standard);
  const prev = getSymbol(cur.symbolId);
  const comp: ComponentElement = { ...cur, symbolId: sym.id, options: undefined };
  if (sym.placement === "bipole") comp.span = cur.span ?? sym.defaultSpan ?? 2;
  else delete comp.span;
  if (prev && prev.prefix !== sym.prefix) {
    comp.designator = nextDesignator(doc, sym.prefix);
    if (cur.label && plainLabel(cur.label) === cur.designator) comp.label = labelFor(comp.designator);
  }
  const newPins = getComponentPins(comp, doc.settings.standard);
  const renamed = new Map<string, string>();
  oldPins.forEach((p, i) => {
    const match = newPins.find((q) => q.pin === p.pin) ?? newPins[i];
    if (match) renamed.set(p.pin, match.pin);
  });
  const elements = doc.elements.map((e) => {
    if (e.id === id) return comp;
    if (e.kind !== "wire") return e;
    if (!e.points.some((p) => refOwner(doc, p.pinRef) === id)) return e;
    return {
      ...e,
      points: resolveWireVertices(doc, e).map((p, i): WireVertex => {
        const ref = e.points[i]!.pinRef;
        if (!ref) return p;
        if (refOwner(doc, ref) !== id) return { ...p, pinRef: ref };
        const pin = renamed.get(resolvePinRef(doc, ref)?.pin ?? ref.pin);
        return pin ? { ...p, pinRef: { componentId: id, pin } } : p;
      }),
    };
  });
  // Vertices hold the old positions, so rerouting must compare raw points instead of resolved ones.
  const next = { ...doc, elements };
  const rerouted = next.elements.map((e) => {
    if (e.kind !== "wire" || !e.points.some((p) => p.pinRef?.componentId === id)) return e;
    const s = e.points[0]!;
    const t = e.points.at(-1)!;
    const sp = s.pinRef && resolvePinRef(next, s.pinRef);
    const tp = t.pinRef && resolvePinRef(next, t.pinRef);
    if ((!sp || same(sp, s)) && (!tp || same(tp, t))) return e;
    const pts = routeOrthogonalWire(
      sp ? { x: sp.x, y: sp.y } : { x: s.x, y: s.y },
      tp ? { x: tp.x, y: tp.y } : { x: t.x, y: t.y },
      sp && { x: sp.dx, y: sp.dy },
      tp && { x: tp.dx, y: tp.dy },
      { gridSize: next.settings.gridSize },
    );
    return { ...e, points: withEnds(pts, s.pinRef, t.pinRef) };
  });
  return { ...next, elements: rerouted };
}

// Moving and transforming ----------------------------------------------------

export function translateElement(el: SchematicElement, dx: number, dy: number): SchematicElement {
  const t = <P extends Point>(p: P): P => ({ ...p, x: roundCoord(p.x + dx, 6), y: roundCoord(p.y + dy, 6) });
  switch (el.kind) {
    case "wire":
      return { ...el, points: el.points.map(t) };
    case "curve":
      return { ...el, start: t(el.start), end: t(el.end), c1: t(el.c1), c2: t(el.c2) };
    case "shape":
      return { ...t(el), ...(el.points ? { points: el.points.map(t) } : {}) };
    default:
      return t(el);
  }
}

/** Wires that travel rigidly with a selection: both ends move with it, or are free and the wire is selected. */
function rigidWires(doc: SchematicDocument, ids: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  for (const el of doc.elements) {
    if (el.kind !== "wire") continue;
    const ends = [el.points[0]?.pinRef, el.points.at(-1)?.pinRef].map((r) => refOwner(doc, r));
    const selected = ids.has(el.id);
    if (ends.every((o) => (o ? ids.has(o) : selected))) out.add(el.id);
  }
  return out;
}

export function moveElements(base: SchematicDocument, ids: ReadonlySet<string>, dx: number, dy: number): SchematicDocument {
  if (!dx && !dy) return base;
  const rigid = rigidWires(base, ids);
  let doc = base;
  for (const el of base.elements) {
    if (el.kind === "component" && ids.has(el.id)) doc = moveComponentWithRubberBand(doc, el.id, dx, dy);
  }
  const original = new Map(base.elements.map((e) => [e.id, e]));
  const moved: SchematicDocument = {
    ...doc,
    elements: doc.elements.map((el) => {
      const src = original.get(el.id) ?? el;
      if (el.kind === "wire") {
        if (rigid.has(el.id)) {
          return translateElement({ ...(src as WireElement), points: resolvedVertices(base, src as WireElement) }, dx, dy);
        }
        if (!ids.has(el.id) || el !== src) return el;
        // Selected on its own while wired to parts that stay: slide the middle, keep the ends.
        const pts = resolveWireVertices(base, el);
        if (pts.length < 4) return el;
        const inner = pts.slice(1, -1).map((p) => ({ x: p.x + dx, y: p.y + dy }));
        const [a, z] = [pts[0]!, pts.at(-1)!];
        const h = (p: Point, q: Point) => Math.abs(p.y - q.y) < 1e-6;
        if (h(pts[0]!, pts[1]!)) inner[0]!.y = a.y;
        else inner[0]!.x = a.x;
        if (h(pts.at(-2)!, z)) inner.at(-1)!.y = z.y;
        else inner.at(-1)!.x = z.x;
        return { ...el, points: withEnds([a, ...inner, z], el.points[0]?.pinRef, el.points.at(-1)?.pinRef) };
      }
      if (el.kind !== "component" && ids.has(el.id)) return translateElement(src, dx, dy);
      return el;
    }),
  };
  return keepTees(base, moved, ids);
}

function resolvedVertices(doc: SchematicDocument, wire: WireElement): WireVertex[] {
  return resolveWireVertices(doc, wire).map((p, i) => {
    const ref = wire.points[i]?.pinRef;
    return ref ? { ...p, pinRef: ref } : p;
  });
}

export type Transform = { rotate: 90 | -90 } | { mirror: "h" | "v" };

const normalizeAngle = (deg: number) => {
  const r = roundCoord(((deg % 360) + 360) % 360, 2);
  return r === 360 ? 0 : r;
};

/** Rotates or mirrors a selection as a rigid group around its centre. */
export function transformElements(doc: SchematicDocument, ids: ReadonlySet<string>, tf: Transform): SchematicDocument {
  const chosen = doc.elements.filter((e) => ids.has(e.id));
  if (!chosen.length) return doc;
  const only = chosen.length === 1 ? chosen[0]! : null;
  let center: Point;
  if (only && (only.kind === "component" || only.kind === "shape" || only.kind === "text")) {
    center = { x: only.x, y: only.y };
  } else {
    const bs = chosen.map((e) => getElementBounds(doc, e));
    center = snapPoint(
      {
        x: (Math.min(...bs.map((b) => b.minX)) + Math.max(...bs.map((b) => b.maxX))) / 2,
        y: (Math.min(...bs.map((b) => b.minY)) + Math.max(...bs.map((b) => b.maxY))) / 2,
      },
      doc.settings.gridSize,
    );
  }
  const map = (p: Point): Point => {
    const d = sub(p, center);
    const q = "rotate" in tf ? rotatePoint(d, tf.rotate) : tf.mirror === "h" ? { x: -d.x, y: d.y } : { x: d.x, y: -d.y };
    return { x: roundCoord(center.x + q.x, 6), y: roundCoord(center.y + q.y, 6) };
  };
  const angle = (deg: number) => normalizeAngle("rotate" in tf ? deg + tf.rotate : -deg);
  const rigid = rigidWires(doc, ids);

  const next: SchematicDocument = {
    ...doc,
    elements: doc.elements.map((el): SchematicElement => {
      if (el.kind === "wire") {
        return rigid.has(el.id)
          ? { ...el, points: resolvedVertices(doc, el).map((p) => ({ ...p, ...map(p) })) }
          : el;
      }
      if (!ids.has(el.id)) return el;
      switch (el.kind) {
        case "component":
          return {
            ...el,
            ...map(el),
            rotation: angle(el.rotation),
            ...("mirror" in tf
              ? tf.mirror === "h"
                ? { mirrorX: !el.mirrorX || undefined }
                : { mirrorY: !el.mirrorY || undefined }
              : {}),
          };
        case "curve":
          return { ...el, start: map(el.start), end: map(el.end), c1: map(el.c1), c2: map(el.c2) };
        case "shape":
          return {
            ...el,
            ...map(el),
            ...(el.points ? { points: el.points.map(map) } : {}),
            ...(el.rotation
              ? { rotation: angle(el.rotation) }
              : "rotate" in tf
                ? { width: el.height, height: el.width }
                : {}),
          };
        case "text":
          return { ...el, ...map(el), ...("rotate" in tf ? { rotation: angle(el.rotation ?? 0) } : {}) };
        default:
          return { ...el, ...map(el) };
      }
    }),
  };
  const comps = new Set(chosen.filter((e) => e.kind === "component").map((e) => e.id));
  return bindLooseEnds(keepTees(doc, followWires(doc, next, comps, "reroute", rigid), ids));
}

// Clipboard, order, removal ---------------------------------------------------

export function removeElements(doc: SchematicDocument, ids: ReadonlySet<string>): SchematicDocument {
  const elements = doc.elements
    .filter((e) => !ids.has(e.id))
    .map((e) => {
      if (e.kind !== "wire" || !e.points.some((p) => ids.has(refOwner(doc, p.pinRef) ?? ""))) return e;
      // The part is gone but its wires stay where they were, now with free ends.
      return {
        ...e,
        points: resolveWireVertices(doc, e).map((p, i): WireVertex => {
          const ref = e.points[i]!.pinRef;
          return ref && !ids.has(refOwner(doc, ref) ?? "") ? { ...p, pinRef: ref } : p;
        }),
      };
    });
  return elements.length === doc.elements.length ? doc : { ...doc, elements };
}

/** Elements to put on the clipboard: the selection plus wires fully inside it, detached from the rest. */
export function copyElements(doc: SchematicDocument, ids: ReadonlySet<string>): SchematicElement[] {
  const rigid = rigidWires(doc, ids);
  return doc.elements
    .filter((e) => ids.has(e.id) || rigid.has(e.id))
    .map((e): SchematicElement => {
      if (e.kind !== "wire") return structuredClone(e);
      return {
        ...e,
        points: resolveWireVertices(doc, e).map((p, i): WireVertex => {
          const ref = e.points[i]!.pinRef;
          const owner = refOwner(doc, ref);
          return ref && owner && ids.has(owner) ? { ...p, pinRef: { componentId: owner, pin: ref.pin } } : p;
        }),
      };
    });
}

export function pasteElements(
  doc: SchematicDocument,
  items: SchematicElement[],
  offset: Point,
): { doc: SchematicDocument; ids: string[] } {
  const idMap = new Map(items.map((e) => [e.id, generateId(e.kind.slice(0, 3))]));
  let next = doc;
  const ids: string[] = [];
  for (const item of items) {
    const moved = { ...translateElement(structuredClone(item), offset.x, offset.y), id: idMap.get(item.id)! };
    if (moved.kind === "component") {
      const prefix = getSymbol(moved.symbolId)?.prefix ?? (moved.designator.replace(/\d+$/, "") || "X");
      const taken = next.elements.some((e) => e.kind === "component" && e.designator === moved.designator);
      if (taken) {
        const designator = nextDesignator(next, prefix);
        if (moved.label && plainLabel(moved.label) === moved.designator) moved.label = labelFor(designator);
        moved.designator = designator;
      }
    } else if (moved.kind === "wire") {
      moved.points = moved.points.map((p) =>
        p.pinRef ? { ...p, pinRef: { ...p.pinRef, componentId: idMap.get(p.pinRef.componentId) ?? p.pinRef.componentId } } : p,
      );
    }
    ids.push(moved.id);
    next = { ...next, elements: [...next.elements, moved] };
  }
  return { doc: next, ids };
}

export function reorderElements(doc: SchematicDocument, ids: ReadonlySet<string>, to: "front" | "back"): SchematicDocument {
  const picked = doc.elements.filter((e) => ids.has(e.id));
  const rest = doc.elements.filter((e) => !ids.has(e.id));
  return { ...doc, elements: to === "front" ? [...rest, ...picked] : [...picked, ...rest] };
}

// Arrows ----------------------------------------------------------------------

/** Control points for a gentle arc to the left of start → end. */
export function defaultControls(start: Point, end: Point, bow = 0.24): { c1: Point; c2: Point } {
  const d = sub(end, start);
  const n = { x: -d.y * bow, y: d.x * bow };
  return {
    c1: round({ x: start.x + d.x * 0.28 + n.x, y: start.y + d.y * 0.28 + n.y }),
    c2: round({ x: start.x + d.x * 0.72 + n.x, y: start.y + d.y * 0.72 + n.y }),
  };
}

export function setCurved(el: CurveArrowElement, curved: boolean): CurveArrowElement {
  if (!curved) return { ...el, curved };
  const d = sub(el.end, el.start);
  const len = Math.hypot(d.x, d.y) || 1;
  const off = (p: Point) => Math.abs((p.x - el.start.x) * d.y - (p.y - el.start.y) * d.x) / len;
  // A flat pair of handles would look identical to the straight arrow: give it a visible bow.
  return off(el.c1) + off(el.c2) < 0.05 ? { ...el, curved, ...defaultControls(el.start, el.end) } : { ...el, curved };
}

export function moveCurvePoint(el: CurveArrowElement, key: "start" | "end" | "c1" | "c2", to: Point): CurveArrowElement {
  if (key === "start") return { ...el, start: to, c1: round(add(el.c1, sub(to, el.start))) };
  if (key === "end") return { ...el, end: to, c2: round(add(el.c2, sub(to, el.end))) };
  return { ...el, [key]: to };
}
