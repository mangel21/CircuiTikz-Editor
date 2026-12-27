import { Circle, Code, Hand, Library, MousePointer2, PanelRight, Spline, Square, Type, type LucideIcon } from "lucide-react";
import { useT } from "../i18n";
import type { MessageKey } from "../i18n/messages";
import { useStore } from "../store/createStore";
import { editor, setTool, type Tool } from "../store/editor";
import { prefs } from "../store/prefs";

/** Wire: an orthogonal run with its two terminals. Lucide has no equivalent. */
function WireIcon() {
  return (
    <svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="4.5" cy="18" r="2" />
      <circle cx="19.5" cy="6" r="2" />
      <path d="M6.5 18H12V6h5.5" />
    </svg>
  );
}

const TOOLS: { tool: Exclude<Tool, "place">; key: string; label: MessageKey; icon: LucideIcon | typeof WireIcon }[] = [
  { tool: "select", key: "V", label: "tool.select", icon: MousePointer2 },
  { tool: "wire", key: "W", label: "tool.wire", icon: WireIcon },
  { tool: "curve", key: "A", label: "tool.arrow", icon: Spline },
  { tool: "rect", key: "S", label: "tool.rect", icon: Square },
  { tool: "circle", key: "O", label: "tool.circle", icon: Circle },
  { tool: "text", key: "T", label: "tool.text", icon: Type },
  { tool: "pan", key: "H", label: "tool.pan", icon: Hand },
];

export function ToolRail() {
  const t = useT();
  const tool = useStore(editor, (s) => s.tool);
  const palette = useStore(prefs, (p) => p.paletteOpen);
  const drawer = useStore(prefs, (p) => p.drawerOpen);
  const inspector = useStore(prefs, (p) => p.inspectorOpen);
  const active = tool === "ellipse" ? "circle" : tool;

  return (
    <nav className="tool-rail" aria-label={t("tool.bar")}>
      {TOOLS.map(({ tool: id, key, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          className="rail-btn"
          aria-pressed={active === id}
          aria-label={t(label)}
          data-tip={t(label)}
          data-key={key}
          data-side="right"
          onClick={() => setTool(id)}
        >
          <Icon size={17} strokeWidth={1.6} />
        </button>
      ))}
      <span className="rail-gap" />
      <button
        type="button"
        className="rail-btn toggle"
        aria-pressed={palette}
        aria-label={t("tool.library")}
        data-tip={t("tool.library")}
        data-key="B"
        data-side="right"
        onClick={() => prefs.set({ paletteOpen: !palette })}
      >
        <Library size={17} strokeWidth={1.6} />
      </button>
      <button
        type="button"
        className="rail-btn toggle"
        aria-pressed={drawer}
        aria-label={t("tool.code")}
        data-tip={t("tool.code")}
        data-key="Ctrl `"
        data-side="right"
        onClick={() => prefs.set({ drawerOpen: !drawer })}
      >
        <Code size={17} strokeWidth={1.6} />
      </button>
      <button
        type="button"
        className="rail-btn toggle"
        aria-pressed={inspector}
        aria-label={t("tool.inspector")}
        data-tip={t("tool.inspector")}
        data-key="I"
        data-side="right"
        onClick={() => prefs.set({ inspectorOpen: !inspector })}
      >
        <PanelRight size={17} strokeWidth={1.6} />
      </button>
    </nav>
  );
}
