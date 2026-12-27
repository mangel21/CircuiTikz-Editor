import { getDocumentBounds, type BoundingBox, type Point } from "@circuitikz-editor/core";
import { PX_PER_CM } from "../lib/units";
import { createStore } from "./createStore";
import { editor } from "./editor";

export interface Camera {
  /** Screen position of the world origin, in px relative to the canvas. */
  panX: number;
  panY: number;
  zoom: number;
}

export const ZOOM_MIN = 0.2;
export const ZOOM_MAX = 5;

export const camera = createStore<Camera>({ panX: 0, panY: 0, zoom: 1 });
export const viewport = createStore<{ width: number; height: number }>({ width: 0, height: 0 });

export const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
export const pxPerCm = (c: Camera = camera.get()) => PX_PER_CM * c.zoom;

export function toScreen(p: Point, c: Camera = camera.get()): Point {
  const k = pxPerCm(c);
  return { x: c.panX + p.x * k, y: c.panY - p.y * k };
}

export function toWorld(sx: number, sy: number, c: Camera = camera.get()): Point {
  const k = pxPerCm(c);
  return { x: (sx - c.panX) / k, y: (c.panY - sy) / k };
}

function zoomedAt(c: Camera, sx: number, sy: number, zoom: number): Camera {
  const ratio = zoom / c.zoom;
  return { zoom, panX: sx - (sx - c.panX) * ratio, panY: sy - (sy - c.panY) * ratio };
}

let frame = 0;
const stop = () => cancelAnimationFrame(frame);
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function panBy(dx: number, dy: number): void {
  stop();
  camera.set((c) => ({ panX: c.panX + dx, panY: c.panY + dy }));
}

let wheelTarget = 1;
let wheelRunning = false;

/** Eases towards the accumulated wheel target while the point under the cursor stays put. */
export function zoomWheel(sx: number, sy: number, factor: number): void {
  if (!wheelRunning) {
    stop();
    wheelTarget = camera.get().zoom;
  }
  wheelTarget = clampZoom(wheelTarget * factor);
  if (reducedMotion()) {
    camera.set((c) => zoomedAt(c, sx, sy, wheelTarget));
    return;
  }
  cancelAnimationFrame(frame);
  wheelRunning = true;
  const step = () => {
    const c = camera.get();
    const gap = Math.log(wheelTarget / c.zoom);
    const done = Math.abs(gap) < 0.002;
    camera.set(zoomedAt(c, sx, sy, done ? wheelTarget : c.zoom * Math.exp(gap * 0.38)));
    if (done) wheelRunning = false;
    else frame = requestAnimationFrame(step);
  };
  step();
}

function animateTo(target: Camera, ms = 220): void {
  stop();
  wheelRunning = false;
  if (reducedMotion() || ms === 0) {
    camera.set(target);
    return;
  }
  const from = camera.get();
  const t0 = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, Math.max(0, (now - t0) / ms));
    const e = 1 - (1 - t) ** 4;
    const zoom = from.zoom * (target.zoom / from.zoom) ** e;
    // Interpolating the world origin with the same progress as the scale keeps the path straight.
    const k = target.zoom === from.zoom ? e : (zoom - from.zoom) / (target.zoom - from.zoom);
    camera.set({ zoom, panX: from.panX + (target.panX - from.panX) * k, panY: from.panY + (target.panY - from.panY) * k });
    if (t < 1) frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
}

export function zoomTo(zoom: number): void {
  const { width, height } = viewport.get();
  animateTo(zoomedAt(camera.get(), width / 2, height / 2, clampZoom(zoom)), 160);
}

export function frameBounds(b: BoundingBox, animate = true, maxZoom = 2): void {
  const { width, height } = viewport.get();
  if (!width || !height || !Number.isFinite(b.width) || !Number.isFinite(b.height)) return;
  const pad = Math.min(88, width * 0.12, height * 0.16);
  const zoom = clampZoom(
    Math.min(
      maxZoom,
      (width - pad * 2) / (Math.max(b.width, 0.5) * PX_PER_CM),
      (height - pad * 2) / (Math.max(b.height, 0.5) * PX_PER_CM),
    ),
  );
  const k = PX_PER_CM * zoom;
  animateTo(
    {
      zoom,
      panX: width / 2 - ((b.minX + b.maxX) / 2) * k,
      panY: height / 2 + ((b.minY + b.maxY) / 2) * k,
    },
    animate ? 220 : 0,
  );
}

export function fitView(animate = true): void {
  const { doc } = editor.get();
  const { width, height } = viewport.get();
  if (!width || !height) return;
  if (doc.elements.length === 0) animateTo({ zoom: 1, panX: width / 2, panY: height / 2 }, animate ? 220 : 0);
  else frameBounds(getDocumentBounds(doc), animate);
}

/** Brings a point to the middle without changing the scale. */
export function centerOn(p: Point): void {
  const { width, height } = viewport.get();
  const c = camera.get();
  const zoom = Math.max(c.zoom, 0.8);
  const k = PX_PER_CM * zoom;
  animateTo({ zoom, panX: width / 2 - p.x * k, panY: height / 2 + p.y * k });
}
