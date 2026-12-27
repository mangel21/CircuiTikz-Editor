/** localStorage can throw (private mode, quota); the editor keeps working without it. */
export function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Nothing useful to do: the document is still in memory and can be saved to a file.
  }
}

export const KEYS = {
  doc: "ctikz-v2-doc",
  edited: "ctikz-v2-edited",
  recent: "ctikz-v2-recent",
  prefs: "ctikz-v2-prefs",
} as const;
