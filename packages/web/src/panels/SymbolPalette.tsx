import {
  getSymbol,
  getSymbolTikzToken,
  searchSymbols,
  SYMBOL_CATEGORIES,
  SYMBOLS,
  type StandardStyle,
  type SymbolCategory,
  type SymbolDefinition,
} from "@circuitikz-editor/core";
import { ChevronRight, Search, X } from "lucide-react";
import { memo, useMemo, useState, type PointerEvent } from "react";
import { SymbolIcon } from "../components/SymbolIcon";
import { symbolName, useLang, useT } from "../i18n";
import { useStore } from "../store/createStore";
import { editor, setTool, startPlacing } from "../store/editor";
import type { Lang } from "../store/prefs";

export const SEARCH_INPUT_ID = "symbol-search";

const byCategory = new Map<SymbolCategory, SymbolDefinition[]>(
  SYMBOL_CATEGORIES.map((c) => [c.id, SYMBOLS.filter((s) => s.category === c.id)]),
);

export function SymbolPalette() {
  const t = useT();
  const lang = useLang();
  const standard = useStore(editor, (s) => s.doc.settings.standard);
  const recent = useStore(editor, (s) => s.recent);
  const placing = useStore(editor, (s) => s.placing?.symbolId ?? null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<ReadonlySet<SymbolCategory>>(() => new Set(["resistors", "capacitors", "sources"]));
  const results = useMemo(() => (query.trim() ? searchSymbols(query) : null), [query]);
  const recentSymbols = recent.map((id) => getSymbol(id)).filter((s): s is SymbolDefinition => !!s);
  const grid = (list: readonly SymbolDefinition[]) => (
    <div className="tiles">
      {list.map((s) => (
        <Tile key={s.id} sym={s} standard={standard} lang={lang} active={placing === s.id} />
      ))}
    </div>
  );

  return (
    <aside className="palette" aria-label={t("palette.title")}>
      <div className="palette-search">
        <Search size={14} strokeWidth={1.6} />
        <input
          id={SEARCH_INPUT_ID}
          value={query}
          placeholder={t("palette.search")}
          aria-label={t("palette.search")}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              if (query) setQuery("");
              else e.currentTarget.blur();
            } else if (e.key === "Enter" && results?.[0]) {
              startPlacing(results[0].id);
              e.currentTarget.blur();
            }
          }}
        />
        {query ? (
          <button type="button" className="icon-btn sm" aria-label={t("palette.clear")} onClick={() => setQuery("")}>
            <X size={13} strokeWidth={1.6} />
          </button>
        ) : (
          <kbd>/</kbd>
        )}
      </div>
      <div className="palette-body">
        {results ? (
          results.length ? (
            grid(results)
          ) : (
            <p className="palette-none">{t("palette.none", { q: query.trim() })}</p>
          )
        ) : (
          <>
            {recentSymbols.length > 0 && (
              <section className="palette-recent">
                <h3>{t("palette.recent")}</h3>
                {grid(recentSymbols.slice(0, 8))}
              </section>
            )}
            {SYMBOL_CATEGORIES.map((c) => {
              const on = open.has(c.id);
              const list = byCategory.get(c.id) ?? [];
              return (
                <section key={c.id} className="palette-cat">
                  <h3>
                    <button
                      type="button"
                      aria-expanded={on}
                      onClick={() => {
                        const next = new Set(open);
                        if (!next.delete(c.id)) next.add(c.id);
                        setOpen(next);
                      }}
                    >
                      <ChevronRight size={13} strokeWidth={1.6} />
                      <span>{lang === "es" ? c.labelEs : c.label}</span>
                      <i>{list.length}</i>
                    </button>
                  </h3>
                  {on && grid(list)}
                </section>
              );
            })}
          </>
        )}
      </div>
    </aside>
  );
}

/** A drag that ends back on its own tile also fires a click, which must not start another placement. */
let dragged = false;

const Tile = memo(function Tile({
  sym,
  standard,
  lang,
  active,
}: {
  sym: SymbolDefinition;
  standard: StandardStyle;
  lang: Lang;
  active: boolean;
}) {
  const name = symbolName(sym, lang);

  /** A press that travels becomes a drag onto the canvas; one that does not is a click. */
  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    const { clientX: x, clientY: y, currentTarget, pointerId } = e;
    if (currentTarget.hasPointerCapture(pointerId)) currentTarget.releasePointerCapture(pointerId);
    dragged = false;
    const move = (ev: globalThis.PointerEvent) => {
      if (dragged || Math.hypot(ev.clientX - x, ev.clientY - y) < 5) return;
      dragged = true;
      startPlacing(sym.id, true);
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  };

  return (
    <button
      type="button"
      className="tile"
      aria-pressed={active}
      aria-label={name}
      data-tip={name}
      data-key={getSymbolTikzToken(sym, standard)}
      onPointerDown={onPointerDown}
      onDragStart={(e) => e.preventDefault()}
      onClick={() => {
        if (dragged) dragged = false;
        else if (active) setTool("select");
        else startPlacing(sym.id);
      }}
    >
      <SymbolIcon sym={sym} standard={standard} />
      <span>{name}</span>
    </button>
  );
});
