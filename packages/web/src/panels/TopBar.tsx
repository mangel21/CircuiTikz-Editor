import { TEMPLATES } from "@circuitikz-editor/core";
import {
  ChevronDown,
  Copy,
  Download,
  FileCode2,
  FileInput,
  FilePlus2,
  FolderOpen,
  Image,
  Keyboard,
  LayoutTemplate,
  Redo2,
  Save,
  Search,
  Shapes,
  Undo2,
} from "lucide-react";
import type { ReactNode } from "react";
import { BrandMark } from "../components/BrandMark";
import { CommitInput, Segmented } from "../components/controls";
import { Popover } from "../components/Popover";
import { useLang, useT } from "../i18n";
import {
  copyLatex,
  loadTemplate,
  newDocument,
  openImport,
  openJson,
  patchSettings,
  renameDocument,
  saveJson,
  savePng,
  saveSvg,
  saveTex,
} from "../store/actions";
import { useStore } from "../store/createStore";
import { editor, redo, undo } from "../store/editor";
import { prefs, type Lang, type Theme } from "../store/prefs";
import { ui } from "../store/ui";

export function TopBar() {
  const t = useT();
  const name = useStore(editor, (s) => s.doc.name);
  const standard = useStore(editor, (s) => s.doc.settings.standard);
  const canUndo = useStore(editor, (s) => s.past.length > 0);
  const canRedo = useStore(editor, (s) => s.future.length > 0);
  const theme = useStore(prefs, (p) => p.theme);
  const lang = useLang();

  return (
    <header className="topbar">
      <div className="topbar-side">
        <div className="brand">
          <BrandMark />
          <span>CircuiTikZ</span>
        </div>
        <CommitInput className="doc-title" value={name} onCommit={renameDocument} label={t("doc.name")} />
        <TemplatesMenu />
      </div>

      <div className="topbar-mid">
        <Segmented
          size="sm"
          label={t("doc.standard")}
          value={standard}
          onChange={(v) => patchSettings({ standard: v })}
          options={[
            { value: "american", label: t("standard.american") },
            { value: "european", label: t("standard.european") },
          ]}
        />
        <button type="button" className="icon-btn" disabled={!canUndo} onClick={undo} aria-label={t("edit.undo")} data-tip={t("edit.undo")} data-key="Ctrl Z">
          <Undo2 size={16} strokeWidth={1.6} />
        </button>
        <button type="button" className="icon-btn" disabled={!canRedo} onClick={redo} aria-label={t("edit.redo")} data-tip={t("edit.redo")} data-key="Ctrl Shift Z">
          <Redo2 size={16} strokeWidth={1.6} />
        </button>
      </div>

      <div className="topbar-side topbar-end">
        <BridgeBadge />
        <button type="button" className="command-trigger" onClick={() => ui.set({ commandOpen: true })} aria-label={t("command.open")}>
          <Search size={14} strokeWidth={1.6} />
          <span>{t("command.trigger")}</span>
          <kbd>Ctrl K</kbd>
        </button>
        <button type="button" className="btn quiet" onClick={openImport} aria-label={t("import.open")} data-tip={t("import.open")}>
          <FileInput size={15} strokeWidth={1.6} />
          <span className="btn-text">{t("import.short")}</span>
        </button>
        <ExportMenu />
        <Segmented<Theme>
          size="sm"
          label={t("theme.title")}
          value={theme}
          onChange={(v) => prefs.set({ theme: v })}
          options={[
            { value: "dark", label: t("theme.dark") },
            { value: "paper", label: t("theme.paper") },
            { value: "cream", label: t("theme.cream") },
          ]}
        />
        <Segmented<Lang>
          size="sm"
          label={t("lang.title")}
          value={lang}
          onChange={(v) => prefs.set({ lang: v })}
          options={[
            { value: "en", label: "EN", tip: "English" },
            { value: "es", label: "ES", tip: "Español" },
          ]}
        />
        <button type="button" className="icon-btn" onClick={() => ui.set({ shortcutsOpen: true })} aria-label={t("shortcuts.title")} data-tip={t("shortcuts.title")} data-key="?">
          <Keyboard size={16} strokeWidth={1.6} />
        </button>
      </div>
    </header>
  );
}

function TemplatesMenu() {
  const t = useT();
  const lang = useLang();
  return (
    <Popover
      label={t("templates.title")}
      className="templates"
      trigger={(p) => (
        <button type="button" className="btn quiet" data-tip={t("templates.title")} aria-label={t("templates.title")} {...p}>
          <LayoutTemplate size={15} strokeWidth={1.6} />
          <span className="btn-text">{t("templates.short")}</span>
          <ChevronDown size={13} strokeWidth={1.6} />
        </button>
      )}
    >
      {(close) => (
        <>
          <MenuItem
            icon={<FilePlus2 size={15} strokeWidth={1.6} />}
            label={t("doc.new")}
            onClick={() => {
              newDocument();
              close();
            }}
          />
          <hr />
          {TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              className="template-item"
              onClick={() => {
                loadTemplate(tpl);
                close();
              }}
            >
              <b>{lang === "es" ? tpl.nameEs : tpl.name}</b>
              <span>{lang === "es" ? tpl.descriptionEs : tpl.description}</span>
            </button>
          ))}
        </>
      )}
    </Popover>
  );
}

function ExportMenu() {
  const t = useT();
  const items: { icon: ReactNode; label: string; run: () => unknown; rule?: boolean }[] = [
    { icon: <Copy size={15} strokeWidth={1.6} />, label: t("export.copy"), run: copyLatex },
    { icon: <FileCode2 size={15} strokeWidth={1.6} />, label: t("export.tex"), run: saveTex },
    { icon: <Shapes size={15} strokeWidth={1.6} />, label: t("export.svg"), run: saveSvg, rule: true },
    { icon: <Image size={15} strokeWidth={1.6} />, label: t("export.png"), run: savePng },
    { icon: <Save size={15} strokeWidth={1.6} />, label: t("export.json"), run: saveJson, rule: true },
    { icon: <FolderOpen size={15} strokeWidth={1.6} />, label: t("export.open"), run: openJson },
  ];
  return (
    <Popover
      align="end"
      label={t("export.title")}
      className="menu"
      trigger={(p) => (
        <button type="button" className="btn primary" aria-label={t("export.title")} {...p}>
          <Download size={14} strokeWidth={1.6} />
          <span className="btn-text">{t("export.title")}</span>
        </button>
      )}
    >
      {(close) =>
        items.map((it) => (
          <div key={it.label}>
            {it.rule && <hr />}
            <MenuItem
              icon={it.icon}
              label={it.label}
              onClick={() => {
                void it.run();
                close();
              }}
            />
          </div>
        ))
      }
    </Popover>
  );
}

export function MenuItem({
  icon,
  label,
  onClick,
  shortcut,
  danger,
  disabled,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button type="button" className={`menu-item${danger ? " danger" : ""}`} onClick={onClick} disabled={disabled}>
      {icon}
      <span>{label}</span>
      {shortcut && <kbd>{shortcut}</kbd>}
    </button>
  );
}

function BridgeBadge() {
  const t = useT();
  const status = useStore(ui, (s) => s.bridgeStatus);
  const url = useStore(ui, (s) => s.bridgeUrl);
  if (status !== "connected") return null;
  return (
    <Popover
      align="end"
      label={t("mcp.title")}
      className="mcp-info"
      trigger={(p) => (
        <button type="button" className="mcp-badge" data-tip={t("mcp.title")} {...p}>
          <i />
          MCP
        </button>
      )}
    >
      {() => (
        <>
          <b>{t("mcp.title")}</b>
          <p>{t("mcp.body")}</p>
          <code>{url}</code>
        </>
      )}
    </Popover>
  );
}
