import type { ComponentElement, CurveArrowElement, PinRef, Point, ShapeElement } from "@circuitikz-editor/core";
import { createStore } from "../store/createStore";
import type { Guide, Snap } from "./snapping";

export interface WireDraft {
  start: Point;
  startRef?: PinRef;
  startDir?: Point;
  waypoints: Point[];
  /** Began from the select tool on a pin: go back to selecting when done. */
  oneShot: boolean;
}

/** Everything that only exists while the pointer is doing something. Never saved, never undone. */
export interface LiveState {
  cursor: Point | null;
  snap: Snap | null;
  guides: readonly Guide[];
  marquee: { a: Point; b: Point } | null;
  wire: WireDraft | null;
  wirePreview: readonly Point[] | null;
  curve: CurveArrowElement | null;
  shape: ShapeElement | null;
  ghost: ComponentElement | null;
  hostWire: string | null;
  spaceHeld: boolean;
  dragging: "pan" | "move" | "other" | null;
  cursorHint: "resize" | null;
  /** Element hovered in the LaTeX code drawer. */
  codeHoverId: string | null;
  /** True while the active selection was picked from the LaTeX code drawer. */
  codeLinked: boolean;
  /** Transient focus highlight triggered by clicking a line in the LaTeX code drawer. */
  codeFocus: { id: string; seq: number } | null;
}

export const live = createStore<LiveState>({
  cursor: null,
  snap: null,
  guides: [],
  marquee: null,
  wire: null,
  wirePreview: null,
  curve: null,
  shape: null,
  ghost: null,
  hostWire: null,
  spaceHeld: false,
  dragging: null,
  cursorHint: null,
  codeHoverId: null,
  codeLinked: false,
  codeFocus: null,
});

let codeFocusSeq = 0;
let codeFocusTimer = 0;

export function setCodeHover(id: string | null): void {
  if (live.get().codeHoverId === id) return;
  live.set({ codeHoverId: id });
}

export function setCodeLinked(linked: boolean): void {
  if (live.get().codeLinked === linked) return;
  live.set({ codeLinked: linked });
}

export function triggerCodeFocus(id: string): void {
  window.clearTimeout(codeFocusTimer);
  const seq = ++codeFocusSeq;
  live.set({ codeFocus: { id, seq } });
  codeFocusTimer = window.setTimeout(() => {
    if (live.get().codeFocus?.seq === seq) live.set({ codeFocus: null });
  }, 950);
}
