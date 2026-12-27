import { useEffect } from "react";
import { Canvas } from "./canvas/Canvas";
import { TooltipLayer } from "./components/TooltipLayer";
import { CodeDrawer } from "./panels/CodeDrawer";
import { CommandPalette } from "./panels/CommandPalette";
import { ContextMenu } from "./panels/ContextMenu";
import { Inspector } from "./panels/Inspector";
import { ShortcutsDialog } from "./panels/ShortcutsDialog";
import { SymbolPalette } from "./panels/SymbolPalette";
import { ToolRail } from "./panels/ToolRail";
import { TopBar } from "./panels/TopBar";
import { installShortcuts } from "./shortcuts";
import { startBridge } from "./store/bridge";
import { useStore } from "./store/createStore";
import { prefs } from "./store/prefs";
import { ui } from "./store/ui";

export function App() {
  const palette = useStore(prefs, (p) => p.paletteOpen);
  const inspector = useStore(prefs, (p) => p.inspectorOpen);
  useEffect(() => installShortcuts(), []);
  useEffect(() => startBridge(), []);
  return (
    <div className="app">
      <TopBar />
      <div className="workspace">
        <ToolRail />
        {palette && <SymbolPalette />}
        <main className="stage">
          <Canvas />
          <CodeDrawer />
        </main>
        {inspector && <Inspector />}
      </div>
      <CommandPalette />
      <ShortcutsDialog />
      <ContextMenu />
      <Toast />
      <TooltipLayer />
    </div>
  );
}

function Toast() {
  const t = useStore(ui, (s) => s.toast);
  return (
    <div className="toast-slot" role="status" aria-live="polite">
      {t && (
        <div key={t.id} className="toast" data-tone={t.tone}>
          {t.text}
        </div>
      )}
    </div>
  );
}
