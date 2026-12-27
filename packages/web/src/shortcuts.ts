import { cancelActive, cycleBend, finishWire, popWaypoint } from "./canvas/controller";
import { live } from "./canvas/live";
import { SEARCH_INPUT_ID } from "./panels/SymbolPalette";
import {
  copySelection,
  cutSelection,
  deleteSelection,
  duplicateSelection,
  nudge,
  openJson,
  pasteClipboard,
  saveJson,
  selectAll,
  toggleGrid,
  transform,
} from "./store/actions";
import { camera, fitView, zoomTo } from "./store/camera";
import { editor, redo, setTool, undo } from "./store/editor";
import { prefs } from "./store/prefs";
import { ui } from "./store/ui";

const typing = (node: EventTarget | null) =>
  node instanceof HTMLElement && (node.isContentEditable || node.matches("input:not([type=range]):not([type=checkbox]), textarea"));

/** Controls that use the key themselves (Space on a button, arrows on a slider). */
const usesKey = (node: EventTarget | null) => node instanceof HTMLElement && !!node.closest("button, input, select, [role=listbox], [role=separator]");

function focusSearch(): void {
  prefs.set({ paletteOpen: true });
  // The panel may be mounting in this same frame.
  requestAnimationFrame(() => {
    const input = document.getElementById(SEARCH_INPUT_ID) as HTMLInputElement | null;
    input?.focus();
    input?.select();
  });
}

function withCommand(e: KeyboardEvent): boolean {
  // Text selected in the code drawer: the browser's own copy wins.
  const textSelected = !!window.getSelection()?.toString();
  switch (e.key.toLowerCase()) {
    case "k":
      ui.set({ commandOpen: true });
      return true;
    case "`":
      prefs.set((p) => ({ drawerOpen: !p.drawerOpen }));
      return true;
    case "s":
      saveJson();
      return true;
    case "o":
      void openJson();
      return true;
    case "z":
      if (e.shiftKey) redo();
      else undo();
      return true;
    case "y":
      redo();
      return true;
    case "a":
      selectAll();
      return true;
    case "c":
      return !textSelected && copySelection();
    case "x":
      if (textSelected || !editor.get().selectedIds.size) return false;
      cutSelection();
      return true;
    case "v":
      pasteClipboard();
      return true;
    case "d":
      duplicateSelection();
      return true;
    default:
      // On Spanish layouts the backtick is a dead key: fall back to its physical position.
      if (e.code === "Backquote") {
        prefs.set((p) => ({ drawerOpen: !p.drawerOpen }));
        return true;
      }
      return false;
  }
}

function plain(e: KeyboardEvent): boolean {
  const routing = !!live.get().wire;
  const step = e.shiftKey ? 1 : editor.get().doc.settings.gridSize;
  switch (e.key) {
    case " ":
      if (usesKey(e.target) && !routing) return false;
      if (routing) {
        if (!e.repeat) cycleBend();
      } else if (!live.get().spaceHeld) live.set({ spaceHeld: true });
      return true;
    case "Tab":
      if (!routing) return false;
      cycleBend();
      return true;
    case "Enter":
      if (!routing) return false;
      finishWire();
      return true;
    case "Escape":
      cancelActive();
      return true;
    case "Backspace":
    case "Delete":
      if (!popWaypoint()) deleteSelection();
      return true;
    case "ArrowLeft":
    case "ArrowRight":
    case "ArrowUp":
    case "ArrowDown":
      if (usesKey(e.target) || !editor.get().selectedIds.size) return false;
      nudge(
        e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0,
        e.key === "ArrowDown" ? -step : e.key === "ArrowUp" ? step : 0,
      );
      return true;
    case "/":
      focusSearch();
      return true;
    case "?":
      ui.set({ shortcutsOpen: true });
      return true;
    case "+":
    case "=":
      zoomTo(camera.get().zoom * 1.25);
      return true;
    case "-":
      zoomTo(camera.get().zoom / 1.25);
      return true;
    case "0":
      zoomTo(1);
      return true;
  }
  switch (e.key.toLowerCase()) {
    case "v":
      setTool("select");
      return true;
    case "w":
      setTool("wire");
      return true;
    case "a":
      setTool("curve");
      return true;
    case "s":
      setTool("rect");
      return true;
    case "o":
      setTool(editor.get().tool === "circle" ? "ellipse" : "circle");
      return true;
    case "t":
      setTool("text");
      return true;
    case "h":
      setTool("pan");
      return true;
    case "r":
      transform({ rotate: e.shiftKey ? -90 : 90 });
      return true;
    case "q":
      transform({ rotate: 90 });
      return true;
    case "e":
      transform({ rotate: -90 });
      return true;
    case "x":
      transform({ mirror: "h" });
      return true;
    case "y":
      transform({ mirror: "v" });
      return true;
    case "f":
      fitView();
      return true;
    case "g":
      toggleGrid();
      return true;
    case "b":
      prefs.set((p) => ({ paletteOpen: !p.paletteOpen }));
      return true;
    case "i":
      prefs.set((p) => ({ inspectorOpen: !p.inspectorOpen }));
      return true;
    default:
      return false;
  }
}

export function installShortcuts(): () => void {
  const down = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing) return;
    const command = e.ctrlKey || e.metaKey;
    if (typing(e.target)) {
      // Inside a field only the global commands apply; the rest belongs to the text.
      if (command && ["k", "s", "o"].includes(e.key.toLowerCase()) && withCommand(e)) e.preventDefault();
      return;
    }
    // A document rewrite in the middle of a drag would fight with the pointer.
    if (editor.get().busy && e.key !== "Escape" && e.key !== " ") return;
    if (command ? !e.altKey && withCommand(e) : !e.altKey && plain(e)) e.preventDefault();
  };
  const up = (e: KeyboardEvent) => {
    if (e.key === " ") live.set({ spaceHeld: false });
  };
  const blur = () => live.set({ spaceHeld: false });
  window.addEventListener("keydown", down);
  window.addEventListener("keyup", up);
  window.addEventListener("blur", blur);
  return () => {
    window.removeEventListener("keydown", down);
    window.removeEventListener("keyup", up);
    window.removeEventListener("blur", blur);
  };
}
