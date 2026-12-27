import type { MessageKey } from "../i18n/messages";

export interface Swatch {
  key: MessageKey;
  /** undefined = follow the ink of the document. */
  value: string | undefined;
}

/** Semantic inks. Mid-tones that hold on black, white and cream, and export as real colours. */
export const SWATCHES: readonly Swatch[] = [
  { key: "color.ink", value: undefined },
  { key: "color.muted", value: "#808080" },
  { key: "color.red", value: "#d1483c" },
  { key: "color.blue", value: "#3f86cf" },
  { key: "color.teal", value: "#287d91" },
  { key: "color.green", value: "#3a9a5f" },
  { key: "color.amber", value: "#c08a1e" },
];

/** Black in a document means "ink", so it must flip with the dark theme. */
export function inkColor(color: string | undefined): string | undefined {
  if (!color) return undefined;
  const c = color.trim().toLowerCase();
  return c === "black" || c === "#000" || c === "#000000" ? undefined : color;
}
