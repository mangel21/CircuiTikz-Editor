import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { Resvg } from "@resvg/resvg-js";

const execFileAsync = promisify(execFile);

const UNSAFE_TEX_PATTERN =
  /\\(?:write18|immediate|openin|openout|read|write|input|include|catcode|csname|endcsname|directlua|luadirect|ShellEscape|verbatiminput|lstinputlisting|includegraphics|newwrite|newread)(?![a-zA-Z])|\^\^[0-9a-f]{2}/i;

export function findTexBinary(exeBase: string): string | null {
  const exe = process.platform === "win32" ? `${exeBase}.exe` : exeBase;
  const candidates = [
    path.join(os.homedir(), "AppData/Local/Programs/MiKTeX/miktex/bin/x64", exe),
    path.join("C:/Program Files/MiKTeX/miktex/bin/x64", exe),
    `/Library/TeX/texbin/${exeBase}`,
    `/usr/local/bin/${exeBase}`,
    `/usr/bin/${exeBase}`,
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return exe;
}

export function svgToPngBuffer(svg: string, widthPx?: number): Buffer {
  const resvg = new Resvg(svg, {
    fitTo: widthPx ? { mode: "width", value: widthPx } : { mode: "original" },
    font: {
      loadSystemFonts: true,
    },
  });
  const rendered = resvg.render();
  return Buffer.from(rendered.asPng());
}

export interface LatexCompileResult {
  ok: boolean;
  svg?: string;
  png?: Buffer;
  errors: string[];
  log?: string;
  elapsedMs: number;
}

/**
 * Compiles standalone LaTeX/CircuiTikZ with local pdflatex + dvisvgm,
 * with shell-escape disabled, restricted TeX I/O, and dangerous primitive filtering,
 * then rasterizes the compiled SVG to PNG via @resvg/resvg-js.
 */
export async function compileLatexPreview(
  standaloneTex: string,
  options: { background?: string; widthPx?: number; timeoutMs?: number } = {},
): Promise<LatexCompileResult> {
  const pdflatex = findTexBinary("pdflatex");
  const dvisvgm = findTexBinary("dvisvgm");
  const t0 = Date.now();

  const unsafeMatch = standaloneTex.match(UNSAFE_TEX_PATTERN);
  if (unsafeMatch) {
    return {
      ok: false,
      errors: [`Blocked unsafe LaTeX primitive in preview input: ${unsafeMatch[0]}`],
      elapsedMs: Date.now() - t0,
    };
  }

  if (!pdflatex || !dvisvgm) {
    return {
      ok: false,
      errors: ["Local pdflatex or dvisvgm binary not found."],
      elapsedMs: Date.now() - t0,
    };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctikz-mcp-"));
  const texPath = path.join(tmpDir, "schematic.tex");
  fs.writeFileSync(texPath, standaloneTex, "utf8");

  try {
    let stdout = "";
    try {
      const res = await execFileAsync(
        pdflatex,
        ["-no-shell-escape", "-interaction=nonstopmode", "-output-format=dvi", "schematic.tex"],
        {
          cwd: tmpDir,
          timeout: options.timeoutMs ?? 20000,
          maxBuffer: 16 * 1024 * 1024,
          env: {
            ...process.env,
            openin_any: "p",
            openout_any: "p",
          },
        },
      );
      stdout = res.stdout;
    } catch (err: unknown) {
      const e = err as { stdout?: string; stderr?: string; message?: string };
      const combined = `${e.stdout ?? ""}\n${e.stderr ?? ""}`;
      const errors = combined
        .split(/\r?\n/)
        .filter((l) => l.startsWith("!") || l.includes("Error:"))
        .slice(0, 20);
      return {
        ok: false,
        errors: errors.length > 0 ? errors : [e.message ?? "pdflatex failed"],
        log: combined.slice(-3000),
        elapsedMs: Date.now() - t0,
      };
    }

    const dviPath = path.join(tmpDir, "schematic.dvi");
    if (!fs.existsSync(dviPath)) {
      return {
        ok: false,
        errors: ["pdflatex completed without producing schematic.dvi"],
        log: stdout.slice(-2000),
        elapsedMs: Date.now() - t0,
      };
    }

    const dviRes = await execFileAsync(
      dvisvgm,
      ["--no-fonts", "--exact-bbox", "--stdout", "schematic.dvi"],
      { cwd: tmpDir, timeout: 15000, maxBuffer: 32 * 1024 * 1024 },
    );

    let svg = dviRes.stdout.trim();
    const bg = options.background ?? "#ffffff";
    if (bg && bg !== "transparent") {
      svg = svg.replace(
        /<svg\b([^>]*)>/,
        `<svg$1><rect x="-10000" y="-10000" width="20000" height="20000" fill="${bg}"/>`,
      );
    }

    const png = svgToPngBuffer(svg, options.widthPx ?? 1200);
    return {
      ok: true,
      svg,
      png,
      errors: [],
      elapsedMs: Date.now() - t0,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
