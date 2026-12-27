import { exportToLatexWithMap, getElementBounds } from "@circuitikz-editor/core";
import { Check, ChevronDown, ChevronUp, Copy, Download } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { live, setCodeHover, setCodeLinked, triggerCodeFocus } from "../canvas/live";
import { Segmented } from "../components/controls";
import { useT } from "../i18n";
import { useSettledDoc } from "../lib/hooks";
import { highlightLine } from "../lib/latexHighlight";
import { copyLatex, importLatex, saveTex, type ImportOutcome } from "../store/actions";
import { centerOn, ensureVisible } from "../store/camera";
import { useStore } from "../store/createStore";
import { editor, select, setTool } from "../store/editor";
import { prefs } from "../store/prefs";

export function CodeDrawer() {
  const t = useT();
  const { drawerOpen: open, drawerHeight, drawerTab: tab, standalone } = useStore(prefs, (p) => p);
  const doc = useSettledDoc();
  const exported = useMemo(() => exportToLatexWithMap(doc, { standalone }), [doc, standalone]);
  const lines = useMemo(() => exported.latex.trimEnd().split("\n"), [exported.latex]);
  const showTab = (next: "export" | "import") => prefs.set({ drawerOpen: true, drawerTab: next });

  useEffect(() => {
    if (!open || tab !== "export") {
      setCodeHover(null);
      setCodeLinked(false);
    }
  }, [open, tab]);

  return (
    <section className="drawer" data-open={open || undefined} style={open ? { height: drawerHeight } : undefined} aria-label={t("code.title")}>
      {open && <ResizeHandle />}
      <div className="drawer-bar">
        <div className="drawer-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={open && tab === "export"} onClick={() => showTab("export")}>
            LaTeX
            <i>{t(lines.length === 1 ? "code.line" : "code.lines", { n: lines.length })}</i>
          </button>
          <button type="button" role="tab" aria-selected={open && tab === "import"} onClick={() => showTab("import")}>
            {t("import.open")}
          </button>
        </div>
        <span className="spacer" />
        {open && tab === "export" && (
          <Segmented
            size="sm"
            label={t("code.scope")}
            value={standalone ? "standalone" : "snippet"}
            onChange={(v) => prefs.set({ standalone: v === "standalone" })}
            options={[
              { value: "snippet", label: t("code.snippet"), tip: t("code.snippetTip") },
              { value: "standalone", label: t("code.standalone"), tip: t("code.standaloneTip") },
            ]}
          />
        )}
        {open && tab === "export" && (
          <button type="button" className="icon-btn sm" onClick={saveTex} aria-label={t("export.tex")} data-tip={t("export.tex")}>
            <Download size={14} strokeWidth={1.6} />
          </button>
        )}
        {(!open || tab === "export") && <CopyButton />}
        <button
          type="button"
          className="icon-btn sm"
          onClick={() => prefs.set({ drawerOpen: !open })}
          aria-expanded={open}
          aria-label={t(open ? "code.collapse" : "code.expand")}
          data-tip={t(open ? "code.collapse" : "code.expand")}
          data-key="Ctrl `"
        >
          {open ? <ChevronDown size={15} strokeWidth={1.6} /> : <ChevronUp size={15} strokeWidth={1.6} />}
        </button>
      </div>
      {open &&
        (tab === "export" ? (
          <CodeView
            lines={lines}
            lineToElementId={exported.lineToElementId}
            elementIdToLine={exported.elementIdToLine}
          />
        ) : (
          <ImportView />
        ))}
    </section>
  );
}

const CodeView = memo(function CodeView({
  lines,
  lineToElementId,
  elementIdToLine,
}: {
  lines: string[];
  lineToElementId: Record<number, string>;
  elementIdToLine: Record<string, number>;
}) {
  const t = useT();
  const selectedIds = useStore(editor, (s) => s.selectedIds);
  const codeHoverId = useStore(live, (s) => s.codeHoverId);
  const codeRef = useRef<HTMLPreElement>(null);
  const fromCodeRef = useRef(false);
  const prevSelectedRef = useRef<ReadonlySet<string> | null>(null);

  useEffect(() => () => {
    setCodeHover(null);
    setCodeLinked(false);
  }, []);

  useEffect(() => {
    if (selectedIds === prevSelectedRef.current) return;
    prevSelectedRef.current = selectedIds;
    if (fromCodeRef.current) {
      fromCodeRef.current = false;
      if (!selectedIds.size) setCodeLinked(false);
      return;
    }
    setCodeLinked(false);
    if (!selectedIds.size || !codeRef.current) return;
    let firstLine: number | undefined;
    for (const id of selectedIds) {
      const idx = elementIdToLine[id];
      if (idx !== undefined && (firstLine === undefined || idx < firstLine)) firstLine = idx;
    }
    if (firstLine === undefined) return;
    const row = codeRef.current.querySelector<HTMLElement>(`code > div[data-line="${firstLine}"]`);
    if (!row) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
  }, [selectedIds, elementIdToLine]);

  const onLineClick = (elId: string, e: MouseEvent) => {
    const multi = e.shiftKey || e.ctrlKey || e.metaKey;
    if (!multi && window.getSelection()?.toString()) return;
    const state = editor.get();
    const el = state.doc.elements.find((item) => item.id === elId);
    if (!el) return;

    const alreadySole = !multi && state.selectedIds.size === 1 && state.selectedIds.has(elId);
    if (state.tool !== "select" && state.tool !== "pan") setTool("select");

    if (multi) {
      const next = new Set(state.selectedIds);
      if (next.has(elId)) next.delete(elId);
      else next.add(elId);
      fromCodeRef.current = true;
      select(next);
      setCodeLinked(next.size > 0);
      if (!next.has(elId)) return;
    } else {
      if (!alreadySole) {
        fromCodeRef.current = true;
        select([elId]);
      }
      setCodeLinked(true);
    }

    triggerCodeFocus(elId);
    const bounds = getElementBounds(state.doc, el);
    if (alreadySole) {
      centerOn({ x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 });
    } else {
      ensureVisible(bounds);
    }
  };

  return (
    <pre
      ref={codeRef}
      className="code"
      tabIndex={0}
      aria-label={t("code.title")}
      onMouseLeave={() => setCodeHover(null)}
    >
      <code>
        {lines.map((line, i) => {
          const elId = lineToElementId[i];
          if (!elId) return <div key={i} data-line={i}>{highlightLine(line)}</div>;
          const isSelected = selectedIds.has(elId);
          const isHovered = codeHoverId === elId;
          return (
            <div
              key={i}
              data-line={i}
              data-el={elId}
              data-selected={isSelected || undefined}
              data-hovered={isHovered || undefined}
              onMouseDown={(e) => {
                if (e.shiftKey || e.ctrlKey || e.metaKey) e.preventDefault();
              }}
              onMouseEnter={() => setCodeHover(elId)}
              onMouseLeave={() => {
                if (live.get().codeHoverId === elId) setCodeHover(null);
              }}
              onClick={(e) => onLineClick(elId, e)}
            >
              {highlightLine(line)}
            </div>
          );
        })}
      </code>
    </pre>
  );
});

function CopyButton() {
  const t = useT();
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const id = window.setTimeout(() => setDone(false), 1600);
    return () => window.clearTimeout(id);
  }, [done]);
  return (
    <button type="button" className="btn sm copy-btn" data-done={done || undefined} onClick={async () => setDone(await copyLatex())}>
      {done ? <Check size={14} strokeWidth={1.8} /> : <Copy size={14} strokeWidth={1.6} />}
      {t("export.copy")}
    </button>
  );
}

function ResizeHandle() {
  const t = useT();
  const start = useRef<{ y: number; h: number } | null>(null);
  const clamp = (h: number) => Math.round(Math.max(140, Math.min(h, window.innerHeight * 0.7)));
  const onMove = (e: PointerEvent) => {
    if (start.current) prefs.set({ drawerHeight: clamp(start.current.h + start.current.y - e.clientY) });
  };
  return (
    <div
      className="drawer-grip"
      role="separator"
      aria-orientation="horizontal"
      aria-label={t("code.resize")}
      tabIndex={0}
      onPointerDown={(e) => {
        start.current = { y: e.clientY, h: prefs.get().drawerHeight };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={onMove}
      onPointerUp={() => (start.current = null)}
      onPointerCancel={() => (start.current = null)}
      onKeyDown={(e) => {
        const d = e.key === "ArrowUp" ? 24 : e.key === "ArrowDown" ? -24 : 0;
        if (!d) return;
        e.preventDefault();
        e.stopPropagation();
        prefs.set({ drawerHeight: clamp(prefs.get().drawerHeight + d) });
      }}
    />
  );
}

const PLACEHOLDER = `\\begin{circuitikz}
  \\draw (0,0) to[R, l=$R_1$] (2,0)
        to[C, l=$C_1$] (2,-2) node[ground] {};
\\end{circuitikz}`;

function ImportView() {
  const t = useT();
  const [code, setCode] = useState("");
  const [result, setResult] = useState<ImportOutcome | { error: true } | null>(null);
  const run = () => {
    try {
      setResult(importLatex(code));
    } catch {
      setResult({ error: true });
    }
  };
  return (
    <div className="import">
      <textarea
        className="code-input"
        value={code}
        spellCheck={false}
        placeholder={PLACEHOLDER}
        aria-label={t("import.open")}
        onChange={(e) => {
          setCode(e.target.value);
          setResult(null);
        }}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && code.trim()) run();
        }}
      />
      <div className="import-side">
        <button type="button" className="btn primary" disabled={!code.trim()} onClick={run}>
          {t("import.run")}
        </button>
        <div className="import-result" aria-live="polite">
          {!result && <p>{t("import.hint")}</p>}
          {result && "error" in result && <p className="tone-err">{t("import.failed")}</p>}
          {result && "count" in result && (
            <>
              <p className={result.count ? "tone-ok" : "tone-err"}>
                {result.count ? t(result.count === 1 ? "import.one" : "import.many", { n: result.count }) : t("import.nothing")}
              </p>
              {result.warnings.length > 0 && (
                <ul>
                  {result.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
