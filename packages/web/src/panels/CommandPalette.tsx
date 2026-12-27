import {
  getSymbol,
  getSymbolTikzToken,
  searchSymbols,
  SYMBOL_CATEGORIES,
  TEMPLATES,
  type SymbolDefinition,
} from "@circuitikz-editor/core";
import { Clipboard, Contrast, FileCode2, FileInput, FilePlus2, FolderOpen, Grid2x2, Image, Languages, LayoutTemplate, Maximize, Save, Search, Shapes, Zap } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { SymbolIcon } from "../components/SymbolIcon";
import { symbolName, useLang, useT, type Translate } from "../i18n";
import {
  copyLatex,
  loadTemplate,
  newDocument,
  openImport,
  openJson,
  saveJson,
  savePng,
  saveSvg,
  saveTex,
  setTheme,
  toggleGrid,
  toggleStandard,
} from "../store/actions";
import { fitView } from "../store/camera";
import { useStore } from "../store/createStore";
import { editor, startPlacing } from "../store/editor";
import { prefs } from "../store/prefs";
import { ui } from "../store/ui";

interface Entry {
  id: string;
  icon: ReactNode;
  label: string;
  detail?: string;
  token?: string;
  run: () => unknown;
}

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

function actionEntries(t: Translate): (Entry & { words: string })[] {
  const i = { size: 16, strokeWidth: 1.6 } as const;
  const list: [string, ReactNode, string, () => unknown][] = [
    ["copy", <Clipboard {...i} />, t("export.copy"), copyLatex],
    ["standard", <Zap {...i} />, t("command.standard"), toggleStandard],
    ["fit", <Maximize {...i} />, t("view.fit"), () => fitView()],
    ["import", <FileInput {...i} />, t("import.open"), openImport],
    ["new", <FilePlus2 {...i} />, t("doc.new"), newDocument],
    ["grid", <Grid2x2 {...i} />, t("grid.toggle"), toggleGrid],
    ["tex", <FileCode2 {...i} />, t("export.tex"), saveTex],
    ["svg", <Shapes {...i} />, t("export.svg"), saveSvg],
    ["png", <Image {...i} />, t("export.png"), savePng],
    ["json", <Save {...i} />, t("export.json"), saveJson],
    ["open", <FolderOpen {...i} />, t("export.open"), openJson],
    ["dark", <Contrast {...i} />, t("command.theme", { name: t("theme.dark") }), () => setTheme("dark")],
    ["paper", <Contrast {...i} />, t("command.theme", { name: t("theme.paper") }), () => setTheme("paper")],
    ["cream", <Contrast {...i} />, t("command.theme", { name: t("theme.cream") }), () => setTheme("cream")],
    ["lang", <Languages {...i} />, t("command.lang"), () => prefs.set({ lang: prefs.get().lang === "es" ? "en" : "es" })],
  ];
  return list.map(([id, icon, label, run]) => ({ id: `do:${id}`, icon, label, run, words: fold(`${label} ${id}`) }));
}

export function CommandPalette() {
  const open = useStore(ui, (s) => s.commandOpen);
  return open ? <Palette /> : null;
}

const LIMIT = 60;
const DEFAULT_SUGGESTED = ["resistor", "capacitor", "inductor", "op_amp", "nmos", "ground"];

function Palette() {
  const t = useT();
  const lang = useLang();
  const standard = useStore(editor, (s) => s.doc.settings.standard);
  const recent = useStore(editor, (s) => s.recent);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const close = () => ui.set({ commandOpen: false });

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const groups = useMemo(() => {
    const terms = fold(query).split(/\s+/).filter(Boolean);
    const matches = (text: string) => {
      const words = text.split(/[^a-z0-9]+/).filter(Boolean);
      return terms.every((w) => words.some((tok) => tok.startsWith(w)) || (w.length >= 4 && text.includes(w)));
    };
    const category = (s: SymbolDefinition) => {
      const c = SYMBOL_CATEGORIES.find((x) => x.id === s.category);
      return (lang === "es" ? c?.labelEs : c?.label) ?? "";
    };
    const symbols = terms.length
      ? searchSymbols(query)
      : [
          ...recent.map((id) => getSymbol(id)).filter((s): s is SymbolDefinition => !!s),
          ...DEFAULT_SUGGESTED.map((id) => getSymbol(id)).filter((s): s is SymbolDefinition => !!s),
          ...searchSymbols(""),
        ].filter((s, i, all) => all.indexOf(s) === i);
    const symbolEntries: Entry[] = symbols.map((s) => ({
      id: `sym:${s.id}`,
      icon: <SymbolIcon sym={s} standard={standard} />,
      label: symbolName(s, lang),
      detail: category(s),
      token: getSymbolTikzToken(s, standard).split(",")[0]?.trim(),
      run: () => startPlacing(s.id),
    }));
    const templates: Entry[] = TEMPLATES.filter((x) => matches(fold(`${x.name} ${x.nameEs} ${x.category} ${x.description} ${x.descriptionEs}`))).map((x) => ({
      id: `tpl:${x.id}`,
      icon: <LayoutTemplate size={16} strokeWidth={1.6} />,
      label: lang === "es" ? x.nameEs : x.name,
      detail: lang === "es" ? x.descriptionEs : x.description,
      run: () => loadTemplate(x),
    }));
    const actions: Entry[] = actionEntries(t).filter((a) => matches(a.words));
    return [
      { title: t("command.symbols"), entries: symbolEntries.slice(0, terms.length ? LIMIT : 6) },
      { title: t("command.actions"), entries: actions },
      { title: t("command.templates"), entries: templates },
    ].filter((g) => g.entries.length);
  }, [query, lang, standard, recent, t]);

  const flat = groups.flatMap((g) => g.entries);
  const index = Math.min(active, Math.max(0, flat.length - 1));

  useEffect(() => {
    list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [index, flat.length]);

  const run = (e: Entry | undefined) => {
    if (!e) return;
    dialog.current?.close();
    void e.run();
  };

  let n = -1;
  return (
    <dialog
      ref={dialog}
      className="command"
      aria-label={t("command.open")}
      onClose={close}
      onPointerDown={(e) => {
        if (e.target === dialog.current) close();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          if (flat.length) setActive((index + (e.key === "ArrowDown" ? 1 : -1) + flat.length) % flat.length);
        } else if (e.key === "Enter") {
          e.preventDefault();
          run(flat[index]);
        } else if (e.key === "Escape") {
          e.preventDefault();
          close();
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
          e.preventDefault();
          close();
        }
      }}
    >
      <div className="command-body">
        <div className="command-input">
          <Search size={16} strokeWidth={1.6} />
          <input
            autoFocus
            value={query}
            placeholder={t("command.placeholder")}
            aria-label={t("command.placeholder")}
            role="combobox"
            aria-expanded="true"
            aria-controls="command-list"
            aria-activedescendant={flat[index] ? `cmd-${index}` : undefined}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
          />
        </div>
        <div ref={list} id="command-list" className="command-list" role="listbox" aria-label={t("command.open")}>
          {!flat.length && <p className="command-none">{t("palette.none", { q: query.trim() })}</p>}
          {groups.map((g) => (
            <div key={g.title} role="group" aria-label={g.title}>
              <h3>{g.title}</h3>
              {g.entries.map((e) => {
                n += 1;
                const i = n;
                return (
                  <div
                    key={e.id}
                    id={`cmd-${i}`}
                    role="option"
                    aria-selected={i === index}
                    data-active={i === index}
                    className="command-item"
                    onPointerMove={() => i !== index && setActive(i)}
                    onClick={() => run(e)}
                  >
                    <span className="command-icon">{e.icon}</span>
                    <span className="command-label">{e.label}</span>
                    {e.detail && <span className="command-detail">{e.detail}</span>}
                    {e.token && <code>{e.token}</code>}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </dialog>
  );
}
