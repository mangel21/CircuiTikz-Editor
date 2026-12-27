import type {
  ArrowTip,
  ComponentElement,
  CurveArrowElement,
  Diagnostic,
  JunctionElement,
  LabelPlacement,
  LineStyle,
  PoleSpec,
  SchematicDocument,
  SchematicElement,
  ShapeElement,
  StandardStyle,
  TextElement,
  WireElement,
  WireVertex,
} from "./types.js";
import {
  createEmptyDocument,
  distance,
  findNearestWirePoint,
  generateId,
  getComponentPins,
  resolvePinRef,
  resolveWireVertices,
} from "./geometry.js";
import { getSymbol } from "./symbols/catalog.js";
import { lintLayoutGeometry } from "./layout.js";

const STANDARDS = new Set<StandardStyle>(["american", "european"]);
const LINE_STYLES = new Set<LineStyle>(["solid", "dashed", "dotted"]);
const SHAPE_STROKES = new Set<LineStyle | "none">(["solid", "dashed", "dotted", "none"]);
const ARROW_TIPS = new Set<ArrowTip>(["none", "stealth", "latex", "open", "bar", "dot"]);
const SHAPES = new Set<ShapeElement["shape"]>(["rect", "circle", "ellipse", "polygon"]);
const LABEL_POS = new Set<LabelPlacement>(["auto", "top", "bottom", "left", "right", "center"]);
const WIRE_POS = new Set<"above" | "below" | "left" | "right">(["above", "below", "left", "right"]);
const SHAPE_LABEL_POS = new Set<"top-left" | "top" | "center" | "bottom">(["top-left", "top", "center", "bottom"]);
const POLES = new Set<PoleSpec>(["", "o-o", "*-*", "o-*", "*-o", "-o", "o-", "-*", "*-"]);
const WIRE_POLES = new Set<"none" | "circ" | "ocirc">(["none", "circ", "ocirc"]);
const FONT_SIZES = new Set<NonNullable<TextElement["fontSize"]>>(["xs", "sm", "md", "lg", "xl"]);
const ALIGNS = new Set<NonNullable<TextElement["align"]>>(["left", "center", "right"]);
const TEXT_ANCHORS = new Set<NonNullable<TextElement["anchor"]>>(["left", "center", "right", "top", "bottom"]);

function finite(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function positive(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined;
}

function safeColor(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const s = v.trim();
  if (!s) return undefined;
  if (/^#[0-9a-fA-F]{3,8}$/.test(s) || /^[a-zA-Z]{2,20}$/.test(s)) return s;
  return undefined;
}

function safePoint(v: unknown): { x: number; y: number } | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.x !== "number" || !Number.isFinite(o.x)) return null;
  if (typeof o.y !== "number" || !Number.isFinite(o.y)) return null;
  return { x: o.x, y: o.y };
}

function safeAnnotation(v: unknown): { label: string; direction?: ">" | "<"; position?: "above" | "below" } | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  if (typeof o.label !== "string" || !o.label.trim()) return undefined;
  const direction: ">" | "<" | undefined = o.direction === ">" || o.direction === "<" ? o.direction : undefined;
  const position: "above" | "below" | undefined =
    o.position === "above" || o.position === "below" ? o.position : undefined;
  return {
    label: o.label,
    ...(direction ? { direction } : {}),
    ...(position ? { position } : {}),
  };
}

/**
 * Validates and repairs an untrusted SchematicDocument payload (from MCP, HTTP bridge,
 * WebSocket, or disk) so malformed inputs cannot produce NaN LaTeX or unsafe SVG attributes.
 */
export function normalizeSchematicDocument(
  raw: unknown,
): { ok: true; document: SchematicDocument; dropped: number } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") {
    return { ok: false, error: "Schematic payload must be an object." };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.version !== undefined && obj.version !== 2) {
    return { ok: false, error: `Unsupported document version: ${String(obj.version)}` };
  }
  if (!Array.isArray(obj.elements)) {
    return { ok: false, error: "Schematic document must include an elements array." };
  }

  const s = (obj.settings && typeof obj.settings === "object" ? obj.settings : {}) as Record<string, unknown>;
  const standard: StandardStyle = STANDARDS.has(s.standard as StandardStyle)
    ? (s.standard as StandardStyle)
    : "american";
  const base = createEmptyDocument(
    typeof obj.name === "string" && obj.name.trim() ? obj.name.trim().slice(0, 140) : "Untitled Schematic",
    standard,
  );
  base.settings = {
    standard,
    gridSize: positive(s.gridSize) ?? 0.5,
    showGrid: typeof s.showGrid === "boolean" ? s.showGrid : true,
    snapToGrid: typeof s.snapToGrid === "boolean" ? s.snapToGrid : true,
    snapToPins: typeof s.snapToPins === "boolean" ? s.snapToPins : true,
    scale: positive(s.scale) ?? 1,
    ...(typeof s.preambleExtra === "string" ? { preambleExtra: s.preambleExtra } : {}),
  };

  const elements: SchematicElement[] = [];
  const usedIds = new Set<string>();
  let dropped = 0;

  const allocId = (preferred: unknown, prefix: string) => {
    let id = typeof preferred === "string" && preferred.trim() ? preferred.trim() : generateId(prefix);
    while (usedIds.has(id)) id = generateId(prefix);
    usedIds.add(id);
    return id;
  };

  for (const item of obj.elements) {
    if (!item || typeof item !== "object") {
      dropped++;
      continue;
    }
    const e = item as Record<string, unknown>;
    switch (e.kind) {
      case "component": {
        if (typeof e.symbolId !== "string" || !e.symbolId.trim()) {
          dropped++;
          continue;
        }
        const pt = safePoint(e);
        if (!pt) {
          dropped++;
          continue;
        }
        const comp: ComponentElement = {
          kind: "component",
          id: allocId(e.id, "c"),
          symbolId: e.symbolId.trim(),
          designator:
            typeof e.designator === "string" && e.designator.trim()
              ? e.designator.trim()
              : "X",
          x: pt.x,
          y: pt.y,
          rotation: finite(e.rotation, 0),
          ...(e.mirrorX === true ? { mirrorX: true } : {}),
          ...(e.mirrorY === true ? { mirrorY: true } : {}),
          ...(positive(e.scale) !== undefined ? { scale: positive(e.scale) } : {}),
          ...(positive(e.span) !== undefined ? { span: positive(e.span) } : {}),
          ...(e.styleVariant === "inherit" || STANDARDS.has(e.styleVariant as StandardStyle)
            ? { styleVariant: e.styleVariant as ComponentElement["styleVariant"] }
            : {}),
          ...(typeof e.label === "string" && e.label.trim() ? { label: e.label } : {}),
          ...(typeof e.value === "string" && e.value.trim() ? { value: e.value } : {}),
          ...(LABEL_POS.has(e.labelPos as LabelPlacement) ? { labelPos: e.labelPos as LabelPlacement } : {}),
          ...(safeAnnotation(e.voltage) ? { voltage: safeAnnotation(e.voltage) } : {}),
          ...(safeAnnotation(e.current) ? { current: safeAnnotation(e.current) } : {}),
          ...(POLES.has(e.poles as PoleSpec) && e.poles !== "" ? { poles: e.poles as PoleSpec } : {}),
          ...(e.options && typeof e.options === "object" && !Array.isArray(e.options)
            ? { options: e.options as ComponentElement["options"] }
            : {}),
          ...(safeColor(e.color) ? { color: safeColor(e.color) } : {}),
          ...(positive(e.strokeWidth) !== undefined ? { strokeWidth: positive(e.strokeWidth) } : {}),
        };
        elements.push(comp);
        break;
      }
      case "wire": {
        if (!Array.isArray(e.points) || e.points.length < 2) {
          dropped++;
          continue;
        }
        const pts: WireVertex[] = [];
        for (const rawV of e.points) {
          const p = safePoint(rawV);
          if (!p) continue;
          const rv = rawV as Record<string, unknown>;
          const ref = rv.pinRef && typeof rv.pinRef === "object" ? (rv.pinRef as Record<string, unknown>) : null;
          pts.push({
            x: p.x,
            y: p.y,
            ...(ref && typeof ref.componentId === "string" && typeof ref.pin === "string"
              ? { pinRef: { componentId: ref.componentId, pin: ref.pin } }
              : {}),
          });
        }
        if (pts.length < 2) {
          dropped++;
          continue;
        }
        const rawLbl = e.label && typeof e.label === "object" ? (e.label as Record<string, unknown>) : null;
        const wire: WireElement = {
          kind: "wire",
          id: allocId(e.id, "w"),
          points: pts,
          ...(LINE_STYLES.has(e.style as LineStyle) ? { style: e.style as LineStyle } : {}),
          ...(positive(e.strokeWidth) !== undefined ? { strokeWidth: positive(e.strokeWidth) } : {}),
          ...(safeColor(e.color) ? { color: safeColor(e.color) } : {}),
          ...(WIRE_POLES.has(e.startPole as "none" | "circ" | "ocirc")
            ? { startPole: e.startPole as WireElement["startPole"] }
            : {}),
          ...(WIRE_POLES.has(e.endPole as "none" | "circ" | "ocirc")
            ? { endPole: e.endPole as WireElement["endPole"] }
            : {}),
          ...(safeAnnotation(e.currentArrow) ? { currentArrow: safeAnnotation(e.currentArrow) } : {}),
          ...(rawLbl && typeof rawLbl.text === "string" && rawLbl.text.trim()
            ? {
                label: {
                  text: rawLbl.text,
                  ...(WIRE_POS.has(rawLbl.position as "above" | "below" | "left" | "right")
                    ? { position: rawLbl.position as "above" | "below" | "left" | "right" }
                    : {}),
                  ...(typeof rawLbl.t === "number" && Number.isFinite(rawLbl.t)
                    ? { t: Math.min(1, Math.max(0, rawLbl.t)) }
                    : {}),
                },
              }
            : {}),
        };
        elements.push(wire);
        break;
      }
      case "curve": {
        const start = safePoint(e.start);
        const end = safePoint(e.end);
        if (!start || !end) {
          dropped++;
          continue;
        }
        const c1 = safePoint(e.c1) ?? {
          x: start.x + (end.x - start.x) / 3,
          y: start.y + (end.y - start.y) / 3,
        };
        const c2 = safePoint(e.c2) ?? {
          x: start.x + ((end.x - start.x) * 2) / 3,
          y: start.y + ((end.y - start.y) * 2) / 3,
        };
        const curve: CurveArrowElement = {
          kind: "curve",
          id: allocId(e.id, "arr"),
          start,
          end,
          c1,
          c2,
          curved: typeof e.curved === "boolean" ? e.curved : true,
          startArrow: ARROW_TIPS.has(e.startArrow as ArrowTip) ? (e.startArrow as ArrowTip) : "none",
          endArrow: ARROW_TIPS.has(e.endArrow as ArrowTip) ? (e.endArrow as ArrowTip) : "stealth",
          style: LINE_STYLES.has(e.style as LineStyle) ? (e.style as LineStyle) : "solid",
          ...(positive(e.strokeWidth) !== undefined ? { strokeWidth: positive(e.strokeWidth) } : {}),
          ...(safeColor(e.color) ? { color: safeColor(e.color) } : {}),
          ...(typeof e.label === "string" && e.label.trim() ? { label: e.label } : {}),
          ...(WIRE_POS.has(e.labelPos as "above" | "below" | "left" | "right")
            ? { labelPos: e.labelPos as CurveArrowElement["labelPos"] }
            : {}),
          ...(typeof e.labelT === "number" && Number.isFinite(e.labelT)
            ? { labelT: Math.min(1, Math.max(0, e.labelT)) }
            : {}),
        };
        elements.push(curve);
        break;
      }
      case "shape": {
        const pt = safePoint(e);
        const w = positive(e.width);
        const h = positive(e.height);
        if (!pt || !w || !h) {
          dropped++;
          continue;
        }
        const rawPts = Array.isArray(e.points)
          ? e.points.map(safePoint).filter((p): p is { x: number; y: number } => p !== null)
          : undefined;
        const opacity =
          typeof e.fillOpacity === "number" && Number.isFinite(e.fillOpacity)
            ? Math.min(1, Math.max(0, e.fillOpacity))
            : undefined;
        const shape: ShapeElement = {
          kind: "shape",
          id: allocId(e.id, "shp"),
          shape: SHAPES.has(e.shape as ShapeElement["shape"]) ? (e.shape as ShapeElement["shape"]) : "rect",
          x: pt.x,
          y: pt.y,
          width: w,
          height: h,
          ...(typeof e.rotation === "number" && Number.isFinite(e.rotation) ? { rotation: e.rotation } : {}),
          ...(typeof e.cornerRadius === "number" && Number.isFinite(e.cornerRadius) && e.cornerRadius >= 0
            ? { cornerRadius: e.cornerRadius }
            : {}),
          ...(rawPts && rawPts.length >= 3 ? { points: rawPts } : {}),
          stroke: SHAPE_STROKES.has(e.stroke as LineStyle | "none")
            ? (e.stroke as ShapeElement["stroke"])
            : "solid",
          ...(positive(e.strokeWidth) !== undefined ? { strokeWidth: positive(e.strokeWidth) } : {}),
          ...(safeColor(e.color) ? { color: safeColor(e.color) } : {}),
          ...(safeColor(e.fill) ? { fill: safeColor(e.fill) } : {}),
          ...(opacity !== undefined ? { fillOpacity: opacity } : {}),
          ...(typeof e.label === "string" && e.label.trim() ? { label: e.label } : {}),
          ...(SHAPE_LABEL_POS.has(e.labelPos as NonNullable<ShapeElement["labelPos"]>)
            ? { labelPos: e.labelPos as ShapeElement["labelPos"] }
            : {}),
        };
        elements.push(shape);
        break;
      }
      case "text": {
        const pt = safePoint(e);
        if (!pt || typeof e.text !== "string") {
          dropped++;
          continue;
        }
        const txt: TextElement = {
          kind: "text",
          id: allocId(e.id, "txt"),
          x: pt.x,
          y: pt.y,
          text: e.text,
          ...(FONT_SIZES.has(e.fontSize as NonNullable<TextElement["fontSize"]>)
            ? { fontSize: e.fontSize as TextElement["fontSize"] }
            : {}),
          ...(ALIGNS.has(e.align as NonNullable<TextElement["align"]>)
            ? { align: e.align as TextElement["align"] }
            : {}),
          ...(TEXT_ANCHORS.has(e.anchor as NonNullable<TextElement["anchor"]>)
            ? { anchor: e.anchor as TextElement["anchor"] }
            : {}),
          ...(typeof e.rotation === "number" && Number.isFinite(e.rotation) ? { rotation: e.rotation } : {}),
          ...(safeColor(e.color) ? { color: safeColor(e.color) } : {}),
          ...(e.framed === true ? { framed: true } : {}),
        };
        elements.push(txt);
        break;
      }
      case "junction": {
        const pt = safePoint(e);
        if (!pt) {
          dropped++;
          continue;
        }
        const junc: JunctionElement = {
          kind: "junction",
          id: allocId(e.id, "j"),
          x: pt.x,
          y: pt.y,
          ...(typeof e.filled === "boolean" ? { filled: e.filled } : {}),
        };
        elements.push(junc);
        break;
      }
      default:
        dropped++;
        break;
    }
  }

  base.elements = elements;
  return { ok: true, document: base, dropped };
}

export function validateSchematic(doc: SchematicDocument): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const components = doc.elements.filter((e): e is ComponentElement => e.kind === "component");
  const pins = components.flatMap((c) => getComponentPins(c, doc.settings.standard));
  const names = new Map<string, string>();
  for (const [i, c] of components.entries()) {
    const prior = names.get(c.designator);
    if (prior !== undefined) {
      diagnostics.push({
        severity: "warning",
        code: "DUPLICATE_DESIGNATOR",
        message: `Duplicate designator ${c.designator}.`,
        elementIds: [prior, c.id],
      });
    } else {
      names.set(c.designator, c.id);
    }
    if (!getSymbol(c.symbolId)) {
      diagnostics.push({
        severity: "error",
        code: "UNKNOWN_SYMBOL",
        message: `Unknown symbol ${c.symbolId}.`,
        elementIds: [c.id],
      });
    }
    for (const other of components.slice(0, i)) {
      if (distance(c, other) < 0.35) {
        diagnostics.push({
          severity: "warning",
          code: "OVERLAPPING_COMPONENTS",
          message: `${other.designator} overlaps ${c.designator}.`,
          elementIds: [other.id, c.id],
          point: { x: c.x, y: c.y },
        });
      }
    }
  }
  for (const w of doc.elements) {
    if (w.kind !== "wire") continue;
    for (const v of w.points) {
      const ref = v.pinRef;
      if (ref && !resolvePinRef(doc, ref)) {
        diagnostics.push({
          severity: "error",
          code: "BROKEN_PIN_REF",
          message: `Cannot resolve ${ref.componentId}.${ref.pin}.`,
          elementIds: [w.id],
          point: { x: v.x, y: v.y },
        });
      }
    }
    const pts = resolveWireVertices(doc, w);
    if (pts.length < 2 || pts.every((p) => distance(p, pts[0]!) < 1e-6)) {
      diagnostics.push({
        severity: "warning",
        code: "ZERO_LENGTH_WIRE",
        message: "Wire has no length.",
        elementIds: [w.id],
        point: pts[0],
      });
    }
  }
  const photoCompIds = new Set(
    components.filter((c) => c.options?.photo === true).map((c) => c.id),
  );
  for (const p of pins) {
    if (["bulk", "up", "down"].includes(p.pin)) continue;
    if (p.pin === "B" && photoCompIds.has(p.componentId)) continue;
    if (
      pins.some((q) => q.componentId !== p.componentId && distance(p, q) <= 0.05) ||
      findNearestWirePoint(doc, p, 0.05)
    ) {
      continue;
    }
    diagnostics.push({
      severity: "info",
      code: "UNCONNECTED_PIN",
      message: `${p.designator}.${p.pin} is unconnected.`,
      elementIds: [p.componentId],
      point: { x: p.x, y: p.y },
    });
  }
  diagnostics.push(...lintLayoutGeometry(doc));
  return diagnostics;
}
