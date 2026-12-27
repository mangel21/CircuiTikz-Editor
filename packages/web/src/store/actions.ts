/** What the user can do, shared by buttons, shortcuts, the command palette and the context menu. */
import {
  createEmptyDocument,
  exportToLatex,
  getDocumentBounds,
  importFromLatex,
  type DocumentSettings,
  type SchematicTemplate,
} from "@circuitikz-editor/core";
import { pointerWorld, turnGhost } from "../canvas/controller";
import { tr } from "../i18n";
import { copyText, downloadJson, downloadPng, downloadSvg, downloadTex, pickFile } from "../lib/files";
import { fitView } from "./camera";
import { clearSelection, editor, isSchematicDocument, loadDocument, select, setDoc } from "./editor";
import {
  copyElements,
  moveElements,
  pasteElements,
  patchComponent,
  removeElements,
  reorderElements,
  transformElements,
  type Transform,
} from "./ops";
import { prefs, type Theme } from "./prefs";
import { toast } from "./ui";

const sel = () => editor.get().selectedIds;

export function patchSettings(patch: Partial<DocumentSettings>, coalesce?: string): void {
  const { doc } = editor.get();
  setDoc({ ...doc, settings: { ...doc.settings, ...patch } }, coalesce ? { coalesce } : {});
}

export function renameDocument(name: string): void {
  setDoc({ ...editor.get().doc, name });
}

export function toggleStandard(): void {
  patchSettings({ standard: editor.get().doc.settings.standard === "american" ? "european" : "american" });
}

export function toggleGrid(): void {
  patchSettings({ showGrid: !editor.get().doc.settings.showGrid });
}

export function setTheme(theme: Theme): void {
  prefs.set({ theme });
}

// Selection -----------------------------------------------------------------------

export function selectAll(): void {
  select(editor.get().doc.elements.map((e) => e.id));
}

export function deleteSelection(): void {
  if (!sel().size) return;
  setDoc(removeElements(editor.get().doc, sel()));
  clearSelection();
}

export function transform(tf: Transform): void {
  if (turnGhost("rotate" in tf ? { rotate: tf.rotate } : { mirror: tf.mirror })) return;
  if (sel().size) setDoc(transformElements(editor.get().doc, sel(), tf));
}

export function nudge(dx: number, dy: number): void {
  if (!sel().size) return;
  setDoc(moveElements(editor.get().doc, sel(), dx, dy), { coalesce: "nudge" });
}

export function reorder(to: "front" | "back"): void {
  if (sel().size) setDoc(reorderElements(editor.get().doc, sel(), to));
}

/** Flips the drawing style of the selected parts, independently of the document standard. */
export function toggleSelectionStyle(): void {
  let { doc } = editor.get();
  for (const el of doc.elements) {
    if (el.kind !== "component" || !sel().has(el.id)) continue;
    const now = el.styleVariant && el.styleVariant !== "inherit" ? el.styleVariant : doc.settings.standard;
    doc = patchComponent(doc, el.id, { styleVariant: now === "american" ? "european" : "american" });
  }
  setDoc(doc);
}

let pasteCount = 0;

export function copySelection(): boolean {
  if (!sel().size) return false;
  editor.set({ clipboard: copyElements(editor.get().doc, sel()) });
  pasteCount = 0;
  return true;
}

export function cutSelection(): void {
  if (copySelection()) deleteSelection();
}

export function pasteClipboard(atPointer = false): void {
  const { clipboard, doc } = editor.get();
  if (!clipboard?.length) return;
  pasteCount += 1;
  const step = Math.max(doc.settings.gridSize, 0.5);
  let offset = { x: step * pasteCount, y: -step * pasteCount };
  const target = atPointer ? pointerWorld() : null;
  if (target) {
    const b = getDocumentBounds({ ...doc, elements: clipboard });
    const g = doc.settings.gridSize;
    const snap = (v: number) => Math.round(v / g) * g;
    offset = { x: snap(target.x - (b.minX + b.maxX) / 2), y: snap(target.y - (b.minY + b.maxY) / 2) };
  }
  const r = pasteElements(doc, clipboard, offset);
  setDoc(r.doc);
  select(r.ids);
}

export function duplicateSelection(): void {
  if (!sel().size) return;
  const { doc } = editor.get();
  const step = Math.max(doc.settings.gridSize, 0.5);
  const r = pasteElements(doc, copyElements(doc, sel()), { x: step, y: -step });
  setDoc(r.doc);
  select(r.ids);
}

// Documents -------------------------------------------------------------------------

export function newDocument(): void {
  const { settings } = editor.get().doc;
  loadDocument(createEmptyDocument(tr("doc.untitled"), settings.standard));
  fitView();
}

export function loadTemplate(template: SchematicTemplate): void {
  const name = prefs.get().lang === "es" ? template.nameEs : template.name;
  loadDocument({ ...template.document, name }, { pristine: true });
  fitView();
}

export interface ImportOutcome {
  count: number;
  warnings: string[];
}

export function importLatex(code: string): ImportOutcome {
  const result = importFromLatex(code);
  if (result.importedCount > 0) {
    loadDocument(result.document);
    fitView();
  }
  return { count: result.importedCount, warnings: result.warnings };
}

export async function openJson(): Promise<void> {
  const file = await pickFile(".json,application/json");
  if (!file) return;
  try {
    const data: unknown = JSON.parse(await file.text());
    if (!isSchematicDocument(data)) throw new Error("shape");
    const skipped = loadDocument(data);
    fitView();
    if (skipped) toast(tr("toast.skipped", { n: skipped }), "error");
    else toast(tr("toast.opened", { name: file.name }));
  } catch {
    toast(tr("toast.badFile", { name: file.name }), "error");
  }
}

// Export ------------------------------------------------------------------------------

export async function copyLatex(): Promise<boolean> {
  const ok = await copyText(exportToLatex(editor.get().doc, { standalone: prefs.get().standalone }));
  toast(tr(ok ? "toast.copied" : "toast.copyFailed"), ok ? "plain" : "error");
  return ok;
}

export const saveTex = (): void => downloadTex(editor.get().doc, prefs.get().standalone);
export const saveJson = (): void => downloadJson(editor.get().doc);
export const saveSvg = (): void => downloadSvg(editor.get().doc, prefs.get().theme);

export async function savePng(): Promise<void> {
  try {
    await downloadPng(editor.get().doc, prefs.get().theme);
  } catch {
    toast(tr("toast.pngFailed"), "error");
  }
}

export function openImport(): void {
  prefs.set({ drawerOpen: true, drawerTab: "import" });
}
