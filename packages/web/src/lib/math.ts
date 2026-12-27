import katex from "katex";

const cache = new Map<string, string>();

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const tex = (source: string) =>
  katex.renderToString(source, { throwOnError: false, strict: "ignore", output: "html", errorColor: "currentColor" });

/** Mirrors the exporter's rule for bare text: `R_1` or `10k` is math, "Bias network" or "Load" is prose. */
function looksLikeMath(s: string): boolean {
  if (/[_^\\]/.test(s)) return true;
  if (/^[A-Za-z]{2,}$/.test(s) || /^[A-Za-z]+(?:-[A-Za-z]{2,})+$/.test(s)) return false;
  return /^[\w.+\-=/()]+$/.test(s);
}

/** LaTeX-ish text to HTML: `$...$` runs become math, the rest stays as text. */
export function texToHtml(source: string): string {
  const key = source.trim();
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const html = key
    .split(/\n|\\\\/)
    .map((line) => {
      if (!line.includes("$")) return looksLikeMath(line.trim()) ? tex(line) : escapeHtml(line);
      return line
        .split(/(\$[^$]*\$)/)
        .map((part) =>
          part.length > 1 && part.startsWith("$") && part.endsWith("$") ? tex(part.slice(1, -1)) : escapeHtml(part.replaceAll("$", "")),
        )
        .join("");
    })
    .join("<br>");
  if (cache.size > 800) cache.clear();
  cache.set(key, html);
  return html;
}
