import { createStore } from "./createStore";

export interface UiState {
  commandOpen: boolean;
  shortcutsOpen: boolean;
  toast: { id: number; text: string; tone: "plain" | "error" } | null;
  contextMenu: { x: number; y: number } | null;
  bridgeStatus: "connected" | "offline";
  bridgeUrl: string | null;
}

export const ui = createStore<UiState>({
  commandOpen: false,
  shortcutsOpen: false,
  toast: null,
  contextMenu: null,
  bridgeStatus: "offline",
  bridgeUrl: null,
});

let toastTimer = 0;
let toastId = 0;

export function toast(text: string, tone: "plain" | "error" = "plain"): void {
  window.clearTimeout(toastTimer);
  ui.set({ toast: { id: ++toastId, text, tone } });
  toastTimer = window.setTimeout(() => ui.set({ toast: null }), tone === "error" ? 5000 : 2200);
}
