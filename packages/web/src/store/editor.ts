import {
  createEmptyDocument,
  getSymbol,
  getTemplate,
  type SchematicDocument,
  type SchematicElement,
} from "@circuitikz-editor/core";
import { repairElements } from "../lib/repair";
import { createStore } from "./createStore";
import { KEYS, readJson, writeJson } from "./storage";

export type Tool = "select" | "wire" | "curve" | "rect" | "circle" | "ellipse" | "text" | "pan" | "place";
export type BendMode = "auto" | "h" | "v" | "straight";
export type BoxPreset = "solid" | "rounded" | "dashed";

export interface Placing {
  symbolId: string;
  rotation: number;
  mirrorX: boolean;
  mirrorY: boolean;
  /** Started by dragging a tile: the drop ends placement instead of repeating it. */
  drag: boolean;
}

export type EditField = "text" | "label" | "value";

export interface EditorState {
  doc: SchematicDocument;
  past: SchematicDocument[];
  future: SchematicDocument[];
  selectedIds: ReadonlySet<string>;
  tool: Tool;
  placing: Placing | null;
  bend: BendMode;
  boxPreset: BoxPreset;
  curvedArrows: boolean;
  recent: string[];
  clipboard: SchematicElement[] | null;
  editing: { id: string; field: EditField; isNew: boolean } | null;
  /** True while a pointer drag is rewriting the document. */
  busy: boolean;
}

const HISTORY_LIMIT = 60;
const EMPTY: ReadonlySet<string> = new Set();

/** Structural check for documents that come from disk, storage or the bridge. */
export function isSchematicDocument(value: unknown): value is SchematicDocument {
  const d = value as SchematicDocument | null;
  return (
    !!d &&
    typeof d === "object" &&
    d.version === 2 &&
    Array.isArray(d.elements) &&
    d.elements.every((e) => !!e && typeof e === "object" && typeof e.id === "string" && typeof e.kind === "string") &&
    !!d.settings &&
    typeof d.settings === "object"
  );
}

/** Fills in missing settings and mends elements from older, hand-written or agent-made documents. */
export function normalizeDocument(d: SchematicDocument): { doc: SchematicDocument; skipped: number } {
  const base = createEmptyDocument();
  const settings = { ...base.settings, ...d.settings };
  if (!(settings.gridSize > 0)) settings.gridSize = base.settings.gridSize;
  if (!(settings.scale > 0)) settings.scale = base.settings.scale;
  if (settings.standard !== "european") settings.standard = "american";
  const { elements, skipped } = repairElements(d);
  const name = typeof d.name === "string" && d.name ? d.name : base.name;
  return { doc: { ...d, name, settings, elements }, skipped };
}

function initialDocument(): SchematicDocument {
  const saved = readJson<unknown>(KEYS.doc);
  if (isSchematicDocument(saved)) return normalizeDocument(saved).doc;
  const showcase = getTemplate("inverting-opamp")?.document;
  return showcase ? structuredClone(showcase) : createEmptyDocument();
}

export const editor = createStore<EditorState>({
  doc: initialDocument(),
  past: [],
  future: [],
  selectedIds: EMPTY,
  tool: "select",
  placing: null,
  bend: "auto",
  boxPreset: "solid",
  curvedArrows: true,
  recent: (readJson<string[]>(KEYS.recent) ?? []).filter((id) => typeof id === "string" && !!getSymbol(id)),
  clipboard: null,
  editing: null,
  busy: false,
});

// History -------------------------------------------------------------------

let txBase: SchematicDocument | null = null;
let lastKey = "";
let lastAt = 0;

function pruned(doc: SchematicDocument, ids: ReadonlySet<string>): ReadonlySet<string> {
  if (ids.size === 0) return ids;
  const alive = new Set(doc.elements.map((e) => e.id));
  const next = [...ids].filter((id) => alive.has(id));
  return next.length === ids.size ? ids : new Set(next);
}

function push(past: SchematicDocument[], doc: SchematicDocument): SchematicDocument[] {
  return [...past, doc].slice(-HISTORY_LIMIT);
}

/**
 * Replaces the document. `coalesce` merges consecutive edits with the same key
 * (typing in a field, nudging) into one undo step.
 */
export function setDoc(next: SchematicDocument, options: { coalesce?: string; remote?: boolean } = {}): void {
  const s = editor.get();
  if (next === s.doc) return;
  if (!options.remote) markEdited();
  if (txBase) {
    editor.set({ doc: next });
    return;
  }
  const now = Date.now();
  const merge = !!options.coalesce && options.coalesce === lastKey && now - lastAt < 1200 && s.past.length > 0;
  lastKey = options.coalesce ?? "";
  lastAt = now;
  editor.set({
    doc: next,
    past: merge ? s.past : push(s.past, s.doc),
    future: [],
    selectedIds: pruned(next, s.selectedIds),
  });
}

/** Everything between begin and end becomes a single history step. */
export function beginGesture(): void {
  txBase = editor.get().doc;
  editor.set({ busy: true });
}

export function endGesture(): void {
  const base = txBase;
  txBase = null;
  lastKey = "";
  const s = editor.get();
  if (base && base !== s.doc) editor.set({ busy: false, past: push(s.past, base), future: [] });
  else editor.set({ busy: false });
}

export function cancelGesture(): void {
  const base = txBase;
  txBase = null;
  editor.set(base ? { doc: base, busy: false } : { busy: false });
}

export function undo(): void {
  const s = editor.get();
  const prev = s.past.at(-1);
  if (!prev || txBase) return;
  lastKey = "";
  editor.set({
    doc: prev,
    past: s.past.slice(0, -1),
    future: [s.doc, ...s.future].slice(0, HISTORY_LIMIT),
    selectedIds: pruned(prev, s.selectedIds),
    editing: null,
  });
}

export function redo(): void {
  const s = editor.get();
  const next = s.future[0];
  if (!next || txBase) return;
  lastKey = "";
  editor.set({
    doc: next,
    past: push(s.past, s.doc),
    future: s.future.slice(1),
    selectedIds: pruned(next, s.selectedIds),
    editing: null,
  });
}

// Selection and tools --------------------------------------------------------

export function select(ids: Iterable<string>): void {
  const next = new Set(ids);
  const cur = editor.get().selectedIds;
  if (next.size === cur.size && [...next].every((id) => cur.has(id))) return;
  editor.set({ selectedIds: next });
}

export function clearSelection(): void {
  if (editor.get().selectedIds.size) editor.set({ selectedIds: EMPTY });
}

export function setTool(tool: Exclude<Tool, "place">): void {
  editor.set({ tool, placing: null, ...(tool === "select" || tool === "pan" ? {} : { selectedIds: EMPTY }) });
}

export function startPlacing(symbolId: string, drag = false): void {
  editor.set({
    tool: "place",
    placing: { symbolId, rotation: 0, mirrorX: false, mirrorY: false, drag },
    selectedIds: EMPTY,
    editing: null,
  });
}

export function rememberSymbol(symbolId: string): void {
  const recent = [symbolId, ...editor.get().recent.filter((id) => id !== symbolId)].slice(0, 10);
  editor.set({ recent });
  writeJson(KEYS.recent, recent);
}

// Persistence ----------------------------------------------------------------

let edited = readJson<boolean>(KEYS.edited) === true;

/** Whether the current document holds work the user did, as opposed to an untouched template. */
export function hasUserEdits(): boolean {
  return edited;
}

function markEdited(value = true): void {
  if (edited === value) return;
  edited = value;
  writeJson(KEYS.edited, value);
}

let saveTimer = 0;
let savedDoc = editor.get().doc;

function flush(): void {
  window.clearTimeout(saveTimer);
  const { doc } = editor.get();
  if (doc === savedDoc) return;
  savedDoc = doc;
  writeJson(KEYS.doc, doc);
}

editor.subscribe(() => {
  if (editor.get().doc === savedDoc) return;
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(flush, 300);
});
window.addEventListener("pagehide", flush);

/** Swaps in a whole document (template, file, import), undoable like any other edit. Returns how many elements were unusable. */
export function loadDocument(source: SchematicDocument, options: { pristine?: boolean } = {}): number {
  editor.set({ selectedIds: EMPTY, editing: null, placing: null, tool: "select" });
  const { doc, skipped } = normalizeDocument(structuredClone(source));
  setDoc(doc);
  markEdited(!options.pristine);
  return skipped;
}
