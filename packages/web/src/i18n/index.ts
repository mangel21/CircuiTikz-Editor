import type { SymbolDefinition } from "@circuitikz-editor/core";
import { useStore } from "../store/createStore";
import { prefs, type Lang } from "../store/prefs";
import { messages, type MessageKey } from "./messages";

export type Vars = Record<string, string | number>;
export type Translate = (key: MessageKey, vars?: Vars) => string;

export function translate(lang: Lang, key: MessageKey, vars?: Vars): string {
  let text: string = messages[lang][key];
  if (vars) {
    for (const [name, value] of Object.entries(vars)) text = text.replaceAll(`{${name}}`, String(value));
  }
  return text;
}

/** For code outside React (toasts, bridge, file helpers). */
export const tr: Translate = (key, vars) => translate(prefs.get().lang, key, vars);

const translators: Record<Lang, Translate> = {
  en: (key, vars) => translate("en", key, vars),
  es: (key, vars) => translate("es", key, vars),
};

export function useT(): Translate {
  return translators[useStore(prefs, (p) => p.lang)];
}

export function useLang(): Lang {
  return useStore(prefs, (p) => p.lang);
}

export function symbolName(sym: SymbolDefinition, lang: Lang): string {
  return lang === "es" ? sym.nameEs : sym.name;
}
