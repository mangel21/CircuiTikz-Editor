import { exportToLatex, renderSchematicToSvg, type SchematicDocument } from "@circuitikz-editor/core";
import type { Theme } from "../store/prefs";

const svgTheme = { dark: "dark", paper: "light", cream: "cream" } as const;

export function fileBase(doc: SchematicDocument): string {
  const slug = doc.name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  return slug || "schematic";
}

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function downloadTex(doc: SchematicDocument, standalone: boolean): void {
  download(new Blob([exportToLatex(doc, { standalone })], { type: "application/x-tex" }), `${fileBase(doc)}.tex`);
}

export function downloadSvg(doc: SchematicDocument, theme: Theme): void {
  const svg = renderSchematicToSvg(doc, { theme: svgTheme[theme], showGrid: false });
  download(new Blob([svg], { type: "image/svg+xml" }), `${fileBase(doc)}.svg`);
}

export async function downloadPng(doc: SchematicDocument, theme: Theme): Promise<void> {
  const svg = renderSchematicToSvg(doc, { theme: svgTheme[theme], showGrid: false });
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement("canvas");
    // Twice the nominal size, held under the limit browsers accept for a canvas side.
    const scale = Math.min(2, 8000 / Math.max(img.naturalWidth, img.naturalHeight, 1));
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
    if (!blob) throw new Error("png");
    download(blob, `${fileBase(doc)}.png`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function downloadJson(doc: SchematicDocument): void {
  download(new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" }), `${fileBase(doc)}.ctz.json`);
}

export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Insecure origins and denied permissions: fall back to a hidden selection.
    const area = document.createElement("textarea");
    area.value = text;
    area.style.cssText = "position:fixed;opacity:0";
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}
