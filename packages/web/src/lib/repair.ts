import type { SchematicDocument, SchematicElement } from "@circuitikz-editor/core";

type Raw = Record<string, unknown>;

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isPoint = (v: unknown): boolean => !!v && typeof v === "object" && num((v as Raw).x) && num((v as Raw).y);
const isPin = (v: unknown): boolean =>
  !!v && typeof v === "object" && typeof (v as Raw).componentId === "string" && typeof (v as Raw).pin === "string";

/** Optional fields by kind; a value of the wrong type is dropped so the default applies. */
const TEXTS = ["label", "value", "color", "fill", "labelPos", "designator", "text"];
const NUMBERS = ["rotation", "scale", "span", "strokeWidth", "cornerRadius", "fillOpacity", "labelT"];

function usable(e: Raw): boolean {
  switch (e.kind) {
    case "component":
      return typeof e.symbolId === "string" && isPoint(e);
    case "wire":
      return Array.isArray(e.points) && e.points.length > 1 && e.points.every(isPoint);
    case "curve":
      return [e.start, e.end, e.c1, e.c2].every(isPoint);
    case "shape":
      return isPoint(e) && num(e.width) && num(e.height) && (!e.points || (Array.isArray(e.points) && e.points.every(isPoint)));
    case "text":
    case "junction":
      return isPoint(e);
    default:
      return false;
  }
}

/** Agents and hand-written files often write `voltage: "V_1"` where an object is expected. */
function annotation(v: unknown, key: "label" | "text"): unknown {
  if (typeof v === "string" || typeof v === "number") return { [key]: String(v) };
  if (!v || typeof v !== "object") return undefined;
  const raw = v as Raw;
  if (typeof raw[key] === "string") return v;
  const other = raw.label ?? raw.text;
  return typeof other === "string" || typeof other === "number" ? { ...raw, [key]: String(other) } : undefined;
}

function repairElement(source: SchematicElement): SchematicElement | null {
  const e = source as unknown as Raw;
  if (!usable(e)) return null;
  const fix: Raw = {};
  const set = (key: string, value: unknown) => {
    if (value !== e[key]) fix[key] = value;
  };
  for (const key of TEXTS) {
    if (e[key] === undefined || (key === "label" && e.kind === "wire")) continue;
    set(key, typeof e[key] === "string" ? e[key] : num(e[key]) ? String(e[key]) : undefined);
  }
  for (const key of NUMBERS) if (e[key] !== undefined && !num(e[key])) set(key, undefined);
  if (e.kind === "component") {
    set("designator", fix.designator ?? e.designator ?? e.id);
    set("rotation", num(e.rotation) ? e.rotation : 0);
    if (e.voltage !== undefined) set("voltage", annotation(e.voltage, "label"));
    if (e.current !== undefined) set("current", annotation(e.current, "label"));
  }
  if (e.kind === "wire") {
    if (e.label !== undefined) set("label", annotation(e.label, "text"));
    if (e.currentArrow !== undefined) set("currentArrow", annotation(e.currentArrow, "label"));
    const points = e.points as Raw[];
    if (points.some((p) => p.pinRef !== undefined && !isPin(p.pinRef))) {
      set("points", points.map((p) => (p.pinRef === undefined || isPin(p.pinRef) ? p : { x: p.x, y: p.y })));
    }
  }
  if (e.kind === "text") set("text", fix.text ?? e.text ?? "");
  return Object.keys(fix).length ? ({ ...e, ...fix } as unknown as SchematicElement) : source;
}

/**
 * Makes a document from outside safe to draw and export: mends what has an obvious meaning and
 * leaves out elements without usable geometry. Healthy elements keep their identity.
 */
export function repairElements(doc: SchematicDocument): { elements: SchematicElement[]; skipped: number } {
  const elements: SchematicElement[] = [];
  const ids = new Set<string>();
  let skipped = 0;
  for (const source of doc.elements) {
    let el = repairElement(source);
    if (!el) {
      skipped++;
      continue;
    }
    if (ids.has(el.id)) {
      let i = 2;
      while (ids.has(`${el.id}_${i}`)) i++;
      el = { ...el, id: `${el.id}_${i}` };
    }
    ids.add(el.id);
    elements.push(el);
  }
  return { elements, skipped };
}
