import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TEMPLATES } from "../src/templates.js";
import { exportToLatex } from "../src/latex/exporter.js";
import { createEmptyDocument } from "../src/geometry.js";
import { SYMBOLS } from "../src/symbols/catalog.js";

const miktex = join(
  process.env.LOCALAPPDATA ?? "",
  "Programs",
  "MiKTeX",
  "miktex",
  "bin",
  "x64",
  "pdflatex.exe",
);
const binary = existsSync(miktex) ? miktex : "pdflatex";
const probe = spawnSync(binary, ["--version"]);
const missing = probe.error && "code" in probe.error && probe.error.code === "ENOENT";

function catalogSheet() {
  const doc = createEmptyDocument();
  for (const [i, s] of SYMBOLS.entries()) {
    doc.elements.push({
      kind: "component",
      id: "x" + i,
      designator: "T" + i,
      symbolId: s.id,
      x: (i % 10) * 5,
      y: Math.floor(i / 10) * 5,
      rotation: 0,
      styleVariant: "european",
      scale: 1.2,
      label: "X_1",
      color: "#5ac",
      ...(s.id === "resistor"
        ? {
            span: 4,
            voltage: { label: "V_R", direction: "<", position: "below" },
            current: { label: "I_1", direction: ">", position: "above" },
            labelPos: "bottom",
            mirrorX: true,
          }
        : {}),
    });
  }
  const tips = ["stealth", "latex", "open", "bar", "dot"] as const;
  for (const [i, tip] of tips.entries()) {
    const start = { x: 5 * i, y: -4 },
      end = { x: 5 * i + 3, y: -4 };
    doc.elements.push({
      kind: "curve",
      id: "a" + i,
      start,
      end,
      curved: false,
      c1: start,
      c2: end,
      startArrow: tip,
      endArrow: tip,
      style: "solid",
    });
  }
  return doc;
}

describe.skipIf(missing)("pdflatex", () => {
  for (const { id, document } of [...TEMPLATES, { id: "catalog and arrow tips", document: catalogSheet() }]) {
    it(
      "compiles " + id,
      () => {
        const cwd = mkdtempSync(join(tmpdir(), "ctikz-"));
        try {
          const tex = exportToLatex(document, { standalone: true });
          writeFileSync(join(cwd, "main.tex"), tex);
          const run = spawnSync(
            binary,
            ["-interaction=nonstopmode", "-halt-on-error", "-no-shell-escape", "main.tex"],
            { cwd, encoding: "utf8", timeout: 55000 },
          );
          expect(
            run.status,
            tex + "\n" + run.stdout?.slice(-1800) + run.stderr + String(run.error ?? ""),
          ).toBe(0);
          expect(existsSync(join(cwd, "main.pdf"))).toBe(true);
        } finally {
          rmSync(cwd, { recursive: true, force: true });
        }
      },
      60000,
    );
  }
});
