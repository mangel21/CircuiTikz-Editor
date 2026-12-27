/**
 * Pointer state machine of the canvas. Runs outside React: it reads and writes the stores,
 * at most once per frame, and the view follows.
 */
import {
  generateId,
  getComponentPins,
  getElementBounds,
  getSymbol,
  getSymbolGraphic,
  resolveWireVertices,
  rotatePoint,
  roundCoord,
  routeOrthogonalWire,
  type BoundingBox,
  type ComponentElement,
  type CurveArrowElement,
  type PinRef,
  type Point,
  type SchematicDocument,
  type SchematicElement,
  type ShapeElement,
  type TextElement,
  type WireElement,
  type WorldPin,
} from "@circuitikz-editor/core";
import { camera, panBy, pxPerCm, toWorld, zoomWheel } from "../store/camera";
import {
  beginGesture,
  cancelGesture,
  clearSelection,
  editor,
  endGesture,
  rememberSymbol,
  select,
  setDoc,
  setTool,
  type EditField,
} from "../store/editor";
import {
  bindLooseEnds,
  defaultControls,
  dist,
  findWireHost,
  getElement,
  isBipole,
  keepTees,
  makeComponent,
  moveCurvePoint,
  moveElements,
  moveWireEnd,
  moveWireSegment,
  patchComponent,
  replaceElement,
  round,
  seatComponent,
  sub,
  withEnds,
  type WireHost,
} from "../store/ops";
import { ui } from "../store/ui";
import { live } from "./live";
import { pinsOf, snapCursor, snapRigid } from "./snapping";

type CurveKey = "start" | "end" | "c1" | "c2";

type Drag =
  | { type: "pan"; x: number; y: number }
  | { type: "marquee"; start: Point; additive: boolean; base: ReadonlySet<string> }
  | { type: "move"; ids: ReadonlySet<string>; start: Point; base: SchematicDocument; collapseTo: string | null; host: string | null }
  | { type: "segment"; id: string; index: number; start: Point; base: SchematicDocument }
  | { type: "wireEnd"; id: string; which: "start" | "end"; base: SchematicDocument }
  | { type: "bipole"; id: string; pin: "a" | "b"; base: SchematicDocument }
  | { type: "curvePoint"; id: string; key: CurveKey; base: SchematicDocument }
  | { type: "corner"; id: string; sx: 1 | -1; sy: 1 | -1; base: SchematicDocument }
  | { type: "drawShape"; start: Point }
  | { type: "drawCurve" }
  | { type: "drawWire" };

let root: HTMLElement | null = null;
let drag: Drag | null = null;
/** Screen distance travelled since pointerdown; separates clicks from drags. */
let travelled = 0;
let downAt = { x: 0, y: 0 };
let pointer = { x: 0, y: 0, alt: false, shift: false, inside: false };
let frame = 0;

const world = (): Point => toWorld(pointer.x, pointer.y);
const quietLive = { snap: null, guides: [], marquee: null, hostWire: null } as const;

// Wire drafting ---------------------------------------------------------------

const obstacleCache = new WeakMap<SchematicDocument, { id: string; box: BoundingBox }[]>();

function obstacles(doc: SchematicDocument, skip: (string | undefined)[]): BoundingBox[] {
  let all = obstacleCache.get(doc);
  if (!all) {
    all = doc.elements.flatMap((e) => (e.kind === "component" ? [{ id: e.id, box: getElementBounds(doc, e) }] : []));
    obstacleCache.set(doc, all);
  }
  return all.filter((o) => !skip.includes(o.id)).map((o) => o.box);
}

function previewWire(): Point[] | null {
  const { wire, snap } = live.get();
  if (!wire || !snap) return null;
  const { doc, bend } = editor.get();
  if (dist(wire.waypoints.at(-1) ?? wire.start, snap.point) < 1e-6) {
    if (!wire.waypoints.length) return null;
    const stops = wire.waypoints.slice(0, -1);
    return routeOrthogonalWire(wire.start, wire.waypoints.at(-1)!, wire.startDir, undefined, {
      mode: bend,
      gridSize: doc.settings.gridSize,
      waypoints: stops,
    });
  }
  return routeOrthogonalWire(
    wire.start,
    snap.point,
    wire.startDir,
    snap.pin ? { x: snap.pin.dx, y: snap.pin.dy } : undefined,
    {
      mode: bend,
      gridSize: doc.settings.gridSize,
      waypoints: wire.waypoints,
      obstacles: bend === "auto" ? obstacles(doc, [wire.startRef?.componentId, snap.pin?.componentId]) : [],
    },
  );
}

function startWire(oneShot: boolean): void {
  const { snap } = live.get();
  if (!snap) return;
  live.set({
    wire: {
      start: snap.point,
      ...(snap.pin
        ? {
            startRef: { componentId: snap.pin.componentId, pin: snap.pin.pin },
            startDir: { x: snap.pin.dx, y: snap.pin.dy },
          }
        : {}),
      waypoints: [],
      oneShot,
    },
    wirePreview: null,
  });
}

export function finishWire(): void {
  const { wire, snap } = live.get();
  if (!wire) return;
  const points = previewWire();
  const atWaypoint = snap && wire.waypoints.length > 0 && dist(wire.waypoints.at(-1)!, snap.point) < 1e-6;
  const endRef: PinRef | undefined =
    snap?.pin && !atWaypoint ? { componentId: snap.pin.componentId, pin: snap.pin.pin } : undefined;
  live.set({ wire: null, wirePreview: null, guides: [] });
  if (points && points.length >= 2) {
    const el: WireElement = { id: generateId("wire"), kind: "wire", points: withEnds(points, wire.startRef, endRef) };
    const { doc } = editor.get();
    setDoc(bindLooseEnds({ ...doc, elements: [...doc.elements, el] }));
  }
  if (wire.oneShot) setTool("select");
}

function clickWire(double: boolean): void {
  const { wire, snap } = live.get();
  if (!snap) return;
  if (!wire) {
    startWire(false);
    return;
  }
  const last = wire.waypoints.at(-1) ?? wire.start;
  const repeated = dist(last, snap.point) < 1e-6;
  if (repeated) {
    if (wire.waypoints.length && double) finishWire();
    return;
  }
  if (snap.pin || snap.wireId) finishWire();
  else live.set({ wire: { ...wire, waypoints: [...wire.waypoints, snap.point] } });
}

/** Backspace while routing: drop the last corner. */
export function popWaypoint(): boolean {
  const { wire } = live.get();
  if (!wire) return false;
  live.set({ wire: { ...wire, waypoints: wire.waypoints.slice(0, -1) } });
  refresh();
  return true;
}

export function cycleBend(): void {
  const order = ["auto", "h", "v", "straight"] as const;
  const { bend } = editor.get();
  editor.set({ bend: order[(order.indexOf(bend) + 1) % order.length]! });
  refresh();
}

// Placement --------------------------------------------------------------------

function placementAt(p: Point): { comp: ComponentElement; host?: WireHost; pin: boolean } | null {
  const { doc, placing } = editor.get();
  const sym = placing && getSymbol(placing.symbolId);
  if (!placing || !sym) return null;
  const free = pointer.alt;
  const raw = makeComponent(doc, sym, p, placing);
  if (sym.placement === "bipole" && !free && doc.settings.snapToPins) {
    const at = snapCursor(doc, p, {}).point;
    const span = raw.span ?? 2;
    const reach = Math.min(0.4, 16 / pxPerCm());
    const near = findWireHost(doc, p, span, reach);
    // Only the coordinate along the wire comes from the grid; across, the wire decides.
    const host = near && findWireHost(doc, near.vertical ? { x: near.center.x, y: at.y } : { x: at.x, y: near.center.y }, span, 0.01);
    const seat = host ?? near;
    if (seat) {
      const upright = Math.abs(raw.rotation % 180) === 90;
      return {
        comp: { ...raw, ...seat.center, rotation: seat.vertical === upright ? raw.rotation : (raw.rotation + 90) % 360 },
        host: seat,
        pin: false,
      };
    }
  }
  const pins = getComponentPins(raw, doc.settings.standard);
  const s = snapRigid(doc, p, pins, new Set(), free);
  live.set({ guides: s.guides, snap: s.pin ? { point: { x: s.pin.x, y: s.pin.y }, pin: s.pin, guides: [] } : null });
  return { comp: { ...raw, x: roundCoord(p.x + s.dx), y: roundCoord(p.y + s.dy) }, pin: !!s.pin };
}

function dropGhost(): void {
  const { ghost, hostWire } = live.get();
  const { doc, placing } = editor.get();
  if (!ghost || !placing) return;
  const twin = doc.elements.some(
    (e) => e.kind === "component" && e.symbolId === ghost.symbolId && dist(e, ghost) < 1e-6 && e.rotation === ghost.rotation,
  );
  // The second press of a double click would stack an identical part on top.
  if (!twin) {
    setDoc(seatComponent(doc, ghost, hostWire ?? undefined));
    rememberSymbol(ghost.symbolId);
  }
  if (placing.drag) {
    setTool("select");
    if (!twin) select([ghost.id]);
    live.set({ ghost: null, ...quietLive });
  } else {
    refresh();
  }
}

export function turnGhost(change: { rotate?: number; mirror?: "h" | "v" }): boolean {
  const { placing } = editor.get();
  if (!placing) return false;
  editor.set({
    placing: {
      ...placing,
      rotation: (placing.rotation + (change.rotate ?? 0) + 360) % 360,
      mirrorX: change.mirror === "h" ? !placing.mirrorX : placing.mirrorX,
      mirrorY: change.mirror === "v" ? !placing.mirrorY : placing.mirrorY,
    },
  });
  refresh();
  return true;
}

// Shapes, arrows and text --------------------------------------------------------

const ARROW_GRID = 0.1;

function curveDraft(start: Point, end: Point): CurveArrowElement {
  const curved = editor.get().curvedArrows && !pointer.shift;
  return {
    id: "draft",
    kind: "curve",
    start,
    end,
    ...defaultControls(start, end, curved ? 0.24 : 0),
    curved,
    startArrow: "none",
    endArrow: "stealth",
    style: "solid",
  };
}

function finishCurve(): void {
  const { curve } = live.get();
  live.set({ curve: null });
  if (!curve || dist(curve.start, curve.end) < 0.05) return;
  const el = { ...curve, id: generateId("arr") };
  const { doc } = editor.get();
  setDoc({ ...doc, elements: [...doc.elements, el] });
  setTool("select");
  select([el.id]);
}

function shapeDraft(start: Point, end: Point): ShapeElement {
  const { tool, boxPreset } = editor.get();
  const shape = tool === "circle" ? "circle" : tool === "ellipse" ? "ellipse" : "rect";
  let w = end.x - start.x;
  let h = end.y - start.y;
  if (shape === "circle" || pointer.shift) {
    const side = Math.max(Math.abs(w), Math.abs(h));
    w = Math.sign(w || 1) * side;
    h = Math.sign(h || 1) * side;
  }
  return {
    id: "draft",
    kind: "shape",
    shape,
    x: roundCoord(start.x + w / 2),
    y: roundCoord(start.y + h / 2),
    width: roundCoord(Math.abs(w)),
    height: roundCoord(Math.abs(h)),
    stroke: shape === "rect" && boxPreset === "dashed" ? "dashed" : "solid",
    ...(shape === "rect" && boxPreset === "rounded" ? { cornerRadius: 0.2 } : {}),
    labelPos: shape === "rect" && boxPreset === "dashed" ? "top-left" : "center",
  };
}

function finishShape(start: Point): void {
  const { shape } = live.get();
  live.set({ shape: null });
  const tiny = !shape || shape.width < 0.12 || shape.height < 0.12;
  if (tiny && travelled > 6) return;
  // A plain click drops a sensible default instead of nothing.
  const el = {
    ...(tiny
      ? shapeDraft(start, { x: start.x + (editor.get().tool === "circle" ? 2 : 3), y: start.y - 2 })
      : shape),
    id: generateId("shp"),
  };
  const { doc } = editor.get();
  // Frames go behind the circuit they enclose.
  setDoc({ ...doc, elements: [el, ...doc.elements] });
  setTool("select");
  select([el.id]);
}

function createText(at: Point): void {
  const { doc } = editor.get();
  const el: TextElement = { id: generateId("txt"), kind: "text", x: at.x, y: at.y, text: "", align: "center" };
  beginGesture();
  setDoc({ ...doc, elements: [...doc.elements, el] });
  setTool("select");
  editor.set({ selectedIds: new Set([el.id]), editing: { id: el.id, field: "text", isNew: true } });
}

export function startEditing(id: string, field?: EditField): void {
  const el = getElement(editor.get().doc, id);
  if (!el || el.kind === "junction") return;
  editor.set({ selectedIds: new Set([id]), editing: { id, field: field ?? (el.kind === "text" ? "text" : "label"), isNew: false } });
}

// Marquee -----------------------------------------------------------------------

function segmentTouches(a: Point, b: Point, r: BoundingBox): boolean {
  let t0 = 0;
  let t1 = 1;
  const d = sub(b, a);
  for (const [p, q] of [
    [-d.x, a.x - r.minX],
    [d.x, r.maxX - a.x],
    [-d.y, a.y - r.minY],
    [d.y, r.maxY - a.y],
  ] as const) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const t = q / p;
      if (p < 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
      if (t0 > t1) return false;
    }
  }
  return true;
}

function touched(doc: SchematicDocument, el: SchematicElement, r: BoundingBox): boolean {
  if (el.kind === "wire") {
    const pts = resolveWireVertices(doc, el);
    return pts.some((p, i) => i > 0 && segmentTouches(pts[i - 1]!, p, r));
  }
  const b = getElementBounds(doc, el);
  if (b.maxX < r.minX || b.minX > r.maxX || b.maxY < r.minY || b.minY > r.maxY) return false;
  // Working inside a frame must not grab the frame itself.
  return !(el.kind === "shape" && b.minX < r.minX && b.maxX > r.maxX && b.minY < r.minY && b.maxY > r.maxY);
}

function applyMarquee(d: Extract<Drag, { type: "marquee" }>, end: Point): void {
  const { doc } = editor.get();
  const r: BoundingBox = {
    minX: Math.min(d.start.x, end.x),
    maxX: Math.max(d.start.x, end.x),
    minY: Math.min(d.start.y, end.y),
    maxY: Math.max(d.start.y, end.y),
    width: 0,
    height: 0,
  };
  const hit = doc.elements.filter((e) => touched(doc, e, r)).map((e) => e.id);
  select(d.additive ? [...d.base, ...hit] : hit);
}

// Moving --------------------------------------------------------------------------

function anchorsOf(doc: SchematicDocument, ids: ReadonlySet<string>): { anchor: Point; pins: WorldPin[] } {
  const chosen = doc.elements.filter((e) => ids.has(e.id));
  const comps = chosen.filter((e): e is ComponentElement => e.kind === "component");
  const lead = comps[0] ?? chosen[0];
  let anchor: Point = { x: 0, y: 0 };
  if (lead) {
    if (lead.kind === "wire") anchor = lead.points[0] ?? anchor;
    else if (lead.kind === "curve") anchor = lead.start;
    else if (lead.kind === "shape") {
      // Boxes read better when their edges, not their centres, sit on the grid.
      anchor = { x: lead.x - lead.width / 2, y: lead.y - lead.height / 2 };
    } else anchor = lead;
  }
  return { anchor, pins: comps.flatMap((c) => pinsOf(c, doc.settings.standard)) };
}

function moveTick(d: Extract<Drag, { type: "move" }>): void {
  const p = world();
  const raw = sub(p, d.start);
  const { anchor, pins } = anchorsOf(d.base, d.ids);
  const at = <P extends Point>(q: P): P => ({ ...q, x: q.x + raw.x, y: q.y + raw.y });

  const only = d.ids.size === 1 ? getElement(d.base, [...d.ids][0]!) : undefined;
  d.host = null;
  if (only?.kind === "component" && isBipole(only) && !pointer.alt && !isWired(d.base, only)) {
    const upright = Math.abs(only.rotation % 180) === 90;
    const target = at(only);
    const seat = findWireHost(d.base, target, only.span ?? 2, Math.min(0.35, 14 / pxPerCm()));
    if (seat && seat.vertical === upright) {
      const g = snapCursor(d.base, target, {}).point;
      const center = seat.vertical ? { x: seat.center.x, y: g.y } : { x: g.x, y: seat.center.y };
      const ok = findWireHost(d.base, center, only.span ?? 2, 0.01);
      const c = ok ? center : seat.center;
      d.host = seat.wireId;
      setDoc(moveElements(d.base, d.ids, c.x - only.x, c.y - only.y));
      live.set({ ...quietLive, hostWire: seat.wireId });
      return;
    }
  }

  const s = snapRigid(d.base, at(anchor), pins.map(at), d.ids, pointer.alt);
  setDoc(moveElements(d.base, d.ids, roundCoord(raw.x + s.dx, 6), roundCoord(raw.y + s.dy, 6)));
  live.set({
    guides: s.guides,
    hostWire: null,
    snap: s.pin ? { point: { x: s.pin.x, y: s.pin.y }, pin: s.pin, guides: [] } : null,
  });
}

function isWired(doc: SchematicDocument, comp: ComponentElement): boolean {
  return doc.elements.some(
    (e) =>
      e.kind === "wire" &&
      e.points.some((p) => p.pinRef?.componentId === comp.id || p.pinRef?.componentId === comp.designator),
  );
}

function bipoleTick(d: Extract<Drag, { type: "bipole" }>): void {
  const comp = getElement(d.base, d.id);
  if (comp?.kind !== "component") return;
  const pins = pinsOf(comp, d.base.settings.standard);
  const fixed = pins.find((p) => p.pin === (d.pin === "a" ? "b" : "a"));
  const sym = getSymbol(comp.symbolId);
  if (!fixed || !sym) return;
  const snap = snapCursor(d.base, world(), {
    free: pointer.alt,
    pins: true,
    wires: true,
    align: true,
    excludeComponents: new Set([comp.id]),
    sources: [fixed],
  });
  const body = (getSymbolGraphic(sym, d.base.settings.standard).bodyHalfWidth ?? 0.5) * 2 * (comp.scale ?? 1);
  const v = sub(snap.point, fixed);
  const len = Math.hypot(v.x, v.y);
  if (len < 0.05) return;
  const span = Math.max(len, body + 0.1);
  const end = { x: fixed.x + (v.x / len) * span, y: fixed.y + (v.y / len) * span };
  const dir = d.pin === "b" ? v : { x: -v.x, y: -v.y };
  // Mirrored on X, terminal "a" sits on the local right-hand side.
  const flip = comp.mirrorX ? 180 : 0;
  const rotation = roundCoord((Math.atan2(dir.y, dir.x) * 180) / Math.PI + flip, 3);
  setDoc(
    patchComponent(
      d.base,
      comp.id,
      {
        x: roundCoord((fixed.x + end.x) / 2, 6),
        y: roundCoord((fixed.y + end.y) / 2, 6),
        rotation: (rotation + 360) % 360,
        span: roundCoord(span, 4),
      },
      "slide",
    ),
  );
  live.set({ snap: snap.pin || snap.wireId ? snap : null, guides: snap.guides });
}

function cornerTick(d: Extract<Drag, { type: "corner" }>): void {
  const el = getElement(d.base, d.id);
  if (el?.kind !== "shape") return;
  const rot = el.rotation ?? 0;
  const half = rotatePoint({ x: (d.sx * el.width) / 2, y: (d.sy * el.height) / 2 }, rot);
  const fixed = { x: el.x - half.x, y: el.y - half.y };
  const snap = snapCursor(d.base, world(), { free: pointer.alt });
  const local = rotatePoint(sub(snap.point, fixed), -rot);
  let w = Math.max(0.1, local.x * d.sx);
  let h = Math.max(0.1, local.y * d.sy);
  if (el.shape === "circle" || pointer.shift) w = h = Math.max(w, h);
  const c = rotatePoint({ x: (d.sx * w) / 2, y: (d.sy * h) / 2 }, rot);
  setDoc(
    replaceElement(d.base, {
      ...el,
      ...round({ x: fixed.x + c.x, y: fixed.y + c.y }),
      width: roundCoord(w),
      height: roundCoord(h),
    }),
  );
}

// Frame loop -----------------------------------------------------------------------

function tick(): void {
  frame = 0;
  const p = world();
  const { doc, tool, placing } = editor.get();

  if (drag && travelled <= 3 && drag.type !== "drawWire") return;

  switch (drag?.type) {
    case "pan":
      return;
    case "marquee":
      live.set({ cursor: p, marquee: { a: drag.start, b: p } });
      applyMarquee(drag, p);
      return;
    case "move":
      moveTick(drag);
      live.set({ cursor: p, dragging: "move" });
      return;
    case "segment": {
      const wire = getElement(drag.base, drag.id);
      if (wire?.kind !== "wire") return;
      const snap = snapCursor(drag.base, p, { free: pointer.alt, align: true });
      const delta = sub(snap.point, snapCursor(drag.base, drag.start, { free: pointer.alt }).point);
      const next = replaceElement(drag.base, moveWireSegment(drag.base, wire, drag.index, snap.point, delta));
      setDoc(keepTees(drag.base, next, new Set([wire.id])));
      live.set({ cursor: snap.point, dragging: "move" });
      return;
    }
    case "wireEnd": {
      const wire = getElement(drag.base, drag.id);
      if (wire?.kind !== "wire") return;
      const snap = snapCursor(drag.base, p, { free: pointer.alt, pins: true, wires: true, align: true, excludeWire: wire.id });
      const ref = snap.pin && { componentId: snap.pin.componentId, pin: snap.pin.pin };
      setDoc(replaceElement(drag.base, moveWireEnd(drag.base, wire, drag.which, snap.point, ref)));
      live.set({ cursor: snap.point, snap, guides: snap.guides, dragging: "other" });
      return;
    }
    case "bipole":
      bipoleTick(drag);
      live.set({ cursor: p, dragging: "other" });
      return;
    case "corner":
      cornerTick(drag);
      live.set({ cursor: p, dragging: "other" });
      return;
    case "curvePoint": {
      const el = getElement(drag.base, drag.id);
      if (el?.kind !== "curve") return;
      const { point } = snapCursor(drag.base, p, { free: pointer.alt, grid: ARROW_GRID });
      setDoc(replaceElement(drag.base, moveCurvePoint(el, drag.key, point)));
      live.set({ cursor: point, dragging: "other" });
      return;
    }
    case "drawShape":
      live.set({ cursor: p, shape: shapeDraft(drag.start, snapCursor(doc, p, { free: pointer.alt }).point) });
      return;
  }

  if (placing) {
    if (!pointer.inside) {
      live.set({ ghost: null, ...quietLive });
      return;
    }
    const r = placementAt(p);
    if (r) {
      live.set({
        cursor: { x: r.comp.x, y: r.comp.y },
        ghost: r.comp,
        hostWire: r.host?.wireId ?? null,
        ...(r.host ? { snap: null, guides: [] } : {}),
      });
    }
    return;
  }

  if (!pointer.inside) {
    live.set({ cursor: null, snap: null, guides: [] });
    return;
  }

  const { curve, wire } = live.get();
  if (tool === "wire" || wire) {
    const snap = snapCursor(doc, p, {
      free: pointer.alt,
      pins: true,
      wires: true,
      align: !!wire,
      ...(wire ? { sources: [wire.start, ...wire.waypoints] } : {}),
    });
    live.set({ cursor: snap.point, snap, guides: snap.guides });
    if (wire) live.set({ wirePreview: previewWire() });
    return;
  }
  if (tool === "curve") {
    const { point } = snapCursor(doc, p, { free: pointer.alt, grid: ARROW_GRID });
    live.set({ cursor: point, snap: null, curve: curve ? curveDraft(curve.start, point) : null });
    return;
  }
  if (tool === "rect" || tool === "circle" || tool === "ellipse" || tool === "text") {
    live.set({ cursor: snapCursor(doc, p, { free: pointer.alt }).point, snap: null });
    return;
  }
  // Selecting: a pin close to the pointer lights up, because pressing it starts a wire.
  live.set({ cursor: p, snap: tool === "select" && !drag ? pinUnder(p) : null });
}

function pinUnder(p: Point): ReturnType<typeof snapCursor> | null {
  const { doc, selectedIds } = editor.get();
  const snap = snapCursor(doc, p, { pins: true });
  if (!snap.pin || dist(snap.point, p) > Math.min(0.22, 8 / pxPerCm()) || selectedIds.has(snap.pin.componentId)) return null;
  const comp = getElement(doc, snap.pin.componentId);
  const sym = comp?.kind === "component" ? getSymbol(comp.symbolId) : undefined;
  if (!sym) return null;
  // Terminals such as a plain dot are all pin: they must stay grabbable.
  const [, , w, h] = sym.graphicAmerican.viewBox;
  return w < 0.5 && h < 0.5 ? null : snap;
}

/** Recomputes previews after a key press changes the tool state without moving the pointer. */
export function refresh(): void {
  cancelAnimationFrame(frame);
  tick();
}

function schedule(): void {
  if (!frame) frame = requestAnimationFrame(tick);
}

function readPointer(e: PointerEvent | MouseEvent): void {
  if (!root) return;
  const r = root.getBoundingClientRect();
  const x = e.clientX - r.left;
  const y = e.clientY - r.top;
  const inside =
    x >= 0 && y >= 0 && x <= r.width && y <= r.height && (!!drag || root.contains(e.target as Node) || dragOver(e));
  pointer = { x, y, alt: e.altKey, shift: e.shiftKey, inside };
}

/** While a tile is dragged from the library the event target is the tile, not the canvas. */
function dragOver(e: PointerEvent | MouseEvent): boolean {
  return !!editor.get().placing?.drag && !!root?.contains(document.elementFromPoint(e.clientX, e.clientY));
}

// Events -----------------------------------------------------------------------------

function begin(d: Drag, e: PointerEvent): void {
  drag = d;
  root?.setPointerCapture(e.pointerId);
}

function onPointerDown(e: PointerEvent): void {
  const target = e.target as Element;
  if (target.closest("[data-ui]")) return;
  if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body && !target.closest("[data-ui]")) {
    document.activeElement.blur();
  }
  ui.set({ contextMenu: null });
  readPointer(e);
  travelled = 0;
  downAt = { x: e.clientX, y: e.clientY };
  const { tool, doc, selectedIds, placing } = editor.get();

  if (e.button === 1 || (e.button === 0 && (tool === "pan" || live.get().spaceHeld))) {
    e.preventDefault();
    begin({ type: "pan", x: e.clientX, y: e.clientY }, e);
    live.set({ dragging: "pan" });
    return;
  }
  if (e.button !== 0) return;
  refresh();
  const p = world();

  if (placing) {
    if (!placing.drag) dropGhost();
    return;
  }
  if (tool === "wire" || live.get().wire) {
    const starting = !live.get().wire;
    clickWire(e.detail >= 2);
    if (starting && live.get().wire) begin({ type: "drawWire" }, e);
    return;
  }
  if (tool === "curve") {
    const { curve, cursor } = live.get();
    if (curve) finishCurve();
    else if (cursor) {
      live.set({ curve: curveDraft(cursor, cursor) });
      begin({ type: "drawCurve" }, e);
    }
    return;
  }
  if (tool === "rect" || tool === "circle" || tool === "ellipse") {
    begin({ type: "drawShape", start: live.get().cursor ?? p }, e);
    return;
  }
  if (tool === "text") {
    e.preventDefault();
    createText(live.get().cursor ?? p);
    return;
  }

  // Select tool
  const handle = target.closest<SVGElement>("[data-handle]")?.dataset.handle;
  const only = selectedIds.size === 1 ? getElement(doc, [...selectedIds][0]!) : undefined;
  if (handle && only) {
    const id = only.id;
    beginGesture();
    if (handle === "a" || handle === "b") begin({ type: "bipole", id, pin: handle, base: doc }, e);
    else if (handle === "wire-start") begin({ type: "wireEnd", id, which: "start", base: doc }, e);
    else if (handle === "wire-end") begin({ type: "wireEnd", id, which: "end", base: doc }, e);
    else if (handle.startsWith("corner")) {
      const [, sx, sy] = handle.split(":");
      begin({ type: "corner", id, sx: Number(sx) as 1 | -1, sy: Number(sy) as 1 | -1, base: doc }, e);
    } else begin({ type: "curvePoint", id, key: handle as CurveKey, base: doc }, e);
    return;
  }

  const { snap } = live.get();
  if (snap?.pin && !e.shiftKey) {
    clearSelection();
    startWire(true);
    begin({ type: "drawWire" }, e);
    return;
  }

  const hit = target.closest<Element>("[data-id]")?.getAttribute("data-id");
  if (!hit) {
    if (!e.shiftKey) clearSelection();
    begin({ type: "marquee", start: p, additive: e.shiftKey, base: selectedIds }, e);
    return;
  }
  if (e.shiftKey) {
    const next = new Set(selectedIds);
    if (!next.delete(hit)) next.add(hit);
    select(next);
    return;
  }
  const el = getElement(doc, hit);
  const alone = !selectedIds.has(hit) || selectedIds.size === 1;
  if (alone) select([hit]);
  beginGesture();
  if (el?.kind === "wire" && alone) {
    const pts = resolveWireVertices(doc, el);
    let index = 0;
    let best = Infinity;
    for (let i = 1; i < pts.length; i++) {
      const d = distToSegment(p, pts[i - 1]!, pts[i]!);
      if (d < best) {
        best = d;
        index = i - 1;
      }
    }
    begin({ type: "segment", id: hit, index, start: p, base: doc }, e);
    return;
  }
  begin(
    { type: "move", ids: alone ? new Set([hit]) : selectedIds, start: p, base: doc, collapseTo: alone ? null : hit, host: null },
    e,
  );
}

function distToSegment(p: Point, a: Point, b: Point): number {
  const d = sub(b, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / (d.x * d.x + d.y * d.y || 1)));
  return dist(p, { x: a.x + d.x * t, y: a.y + d.y * t });
}

function onPointerMove(e: PointerEvent): void {
  readPointer(e);
  if (drag) {
    travelled = Math.max(travelled, Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y));
    if (drag.type === "pan") {
      panBy(e.clientX - drag.x, e.clientY - drag.y);
      drag.x = e.clientX;
      drag.y = e.clientY;
      return;
    }
  }
  schedule();
}

function onPointerUp(e: PointerEvent): void {
  readPointer(e);
  const { placing } = editor.get();
  if (placing?.drag) {
    refresh();
    if (pointer.inside && live.get().ghost) dropGhost();
    else setTool("select");
    live.set({ ghost: null, ...quietLive });
    return;
  }
  if (!drag) return;
  if (drag.type !== "pan") refresh();
  const d = drag;
  drag = null;
  if (root?.hasPointerCapture(e.pointerId)) root.releasePointerCapture(e.pointerId);
  const moved = travelled > 3;

  switch (d.type) {
    case "pan":
    case "marquee":
      break;
    case "drawWire":
      // Press on a pin, drag to another one and release: done in a single gesture.
      if (travelled > 8 && (live.get().snap?.pin || live.get().snap?.wireId)) finishWire();
      live.set({ dragging: null });
      schedule();
      return;
    case "drawCurve":
      if (travelled > 6) finishCurve();
      break;
    case "drawShape":
      finishShape(d.start);
      break;
    case "move": {
      if (moved) {
        const { doc } = editor.get();
        const id = [...d.ids][0]!;
        const comp = getElement(doc, id);
        if (d.host && comp?.kind === "component") setDoc(seatComponent(doc, comp, d.host));
        else setDoc(bindLooseEnds(doc));
      } else if (d.collapseTo) select([d.collapseTo]);
      endGesture();
      break;
    }
    default:
      if (moved) setDoc(bindLooseEnds(editor.get().doc));
      endGesture();
  }
  live.set({ ...quietLive, dragging: null });
  schedule();
}

function onWheel(e: WheelEvent): void {
  if ((e.target as Element).closest("[data-ui]")) return;
  e.preventDefault();
  readPointer(e);
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
  if (e.shiftKey && !e.ctrlKey) {
    panBy(-(e.deltaY || e.deltaX) * unit, 0);
    return;
  }
  // Pinch gestures arrive as ctrl+wheel with small deltas.
  zoomWheel(pointer.x, pointer.y, Math.exp(-e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.0016)));
}

function onDoubleClick(e: MouseEvent): void {
  if ((e.target as Element).closest("[data-ui]") || editor.get().tool !== "select" || live.get().wire) return;
  // The first press captured the pointer, which retargets this event to the canvas itself.
  const target = document.elementFromPoint(e.clientX, e.clientY);
  if (!target) return;
  const hit = target.closest("[data-id]");
  const id = hit?.getAttribute("data-id");
  if (!id) return;
  startEditing(id, (target.closest("[data-field]")?.getAttribute("data-field") as EditField | null) ?? undefined);
}

function onContextMenu(e: MouseEvent): void {
  if ((e.target as Element).closest("[data-ui]")) return;
  e.preventDefault();
  if (editor.get().placing || live.get().wire || live.get().curve) {
    cancelActive();
    return;
  }
  readPointer(e);
  const id = (e.target as Element).closest("[data-id]")?.getAttribute("data-id");
  const { selectedIds } = editor.get();
  if (id && !selectedIds.has(id)) select([id]);
  else if (!id) clearSelection();
  ui.set({ contextMenu: { x: e.clientX, y: e.clientY } });
}

/** Escape: undoes the innermost thing in progress. */
export function cancelActive(): void {
  const s = live.get();
  if (drag && drag.type !== "pan") {
    const wasDrawing = drag.type.startsWith("draw");
    drag = null;
    if (!wasDrawing) cancelGesture();
    live.set({ ...quietLive, shape: null, dragging: null, curve: null });
    if (!s.wire) return;
  }
  if (s.wire) {
    live.set({ wire: null, wirePreview: null, ...quietLive });
    if (s.wire.oneShot) setTool("select");
    return;
  }
  if (s.curve) {
    live.set({ curve: null });
    return;
  }
  const { tool } = editor.get();
  if (tool !== "select") {
    setTool("select");
    live.set({ ghost: null, ...quietLive });
    return;
  }
  clearSelection();
}

/** World position under the pointer, for pasting where the user is looking. */
export function pointerWorld(): Point | null {
  return pointer.inside ? world() : null;
}

export function attachController(el: HTMLElement): () => void {
  root = el;
  // Changing tool by any route (keyboard, rail, palette) must drop half-finished drafts.
  let lastTool = editor.get().tool;
  const unsubscribe = editor.subscribe(() => {
    const { tool } = editor.get();
    if (tool === lastTool) return;
    lastTool = tool;
    const { wire, curve, ghost } = live.get();
    if (wire && !wire.oneShot) live.set({ wire: null, wirePreview: null });
    if (curve) live.set({ curve: null });
    if (ghost && tool !== "place") live.set({ ghost: null });
    live.set({ guides: [], hostWire: null, snap: null });
    schedule();
  });
  const unwatch = camera.subscribe(() => {
    if (!drag) schedule();
  });
  el.addEventListener("pointerdown", onPointerDown);
  el.addEventListener("wheel", onWheel, { passive: false });
  el.addEventListener("dblclick", onDoubleClick);
  el.addEventListener("contextmenu", onContextMenu);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", onPointerUp);
  return () => {
    unsubscribe();
    unwatch();
    cancelAnimationFrame(frame);
    frame = 0;
    el.removeEventListener("pointerdown", onPointerDown);
    el.removeEventListener("wheel", onWheel);
    el.removeEventListener("dblclick", onDoubleClick);
    el.removeEventListener("contextmenu", onContextMenu);
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerUp);
    root = null;
    drag = null;
  };
}
