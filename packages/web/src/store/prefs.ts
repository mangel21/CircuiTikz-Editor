import { createStore } from "./createStore";
import { KEYS, readJson, writeJson } from "./storage";

export type Theme = "dark" | "paper" | "cream";
export type Lang = "en" | "es";

export interface Prefs {
  lang: Lang;
  theme: Theme;
  paletteOpen: boolean;
  inspectorOpen: boolean;
  drawerOpen: boolean;
  drawerHeight: number;
  drawerTab: "export" | "import";
  standalone: boolean;
}

const wide = typeof window === "undefined" || window.innerWidth >= 1080;

const defaults: Prefs = {
  lang: "en",
  theme: "dark",
  paletteOpen: wide,
  inspectorOpen: wide,
  drawerOpen: false,
  drawerHeight: 240,
  drawerTab: "export",
  standalone: false,
};

function load(): Prefs {
  const saved = readJson<Partial<Prefs>>(KEYS.prefs) ?? {};
  const merged = { ...defaults, ...saved };
  if (!["dark", "paper", "cream"].includes(merged.theme)) merged.theme = "dark";
  if (merged.lang !== "es") merged.lang = "en";
  if (!wide) {
    merged.paletteOpen = false;
    merged.inspectorOpen = false;
  }
  return merged;
}

export const prefs = createStore<Prefs>(load());

function apply(p: Prefs) {
  document.documentElement.dataset.theme = p.theme;
  document.documentElement.lang = p.lang;
}
apply(prefs.get());

prefs.subscribe(() => {
  const p = prefs.get();
  apply(p);
  writeJson(KEYS.prefs, p);
});
