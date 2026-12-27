import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { useT } from "../i18n";
import type { MessageKey } from "../i18n/messages";
import { useStore } from "../store/createStore";
import { ui } from "../store/ui";

const GROUPS: { title: MessageKey; rows: [string[], MessageKey][] }[] = [
  {
    title: "keys.tools",
    rows: [
      [["V"], "tool.select"],
      [["W"], "tool.wire"],
      [["A"], "tool.arrow"],
      [["S"], "tool.rect"],
      [["O"], "tool.circle"],
      [["T"], "tool.text"],
      [["H"], "tool.pan"],
      [["/"], "keys.search"],
      [["Ctrl K"], "command.open"],
    ],
  },
  {
    title: "keys.edit",
    rows: [
      [["R", "Q"], "edit.rotateLeft"],
      [["E"], "edit.rotateRight"],
      [["X"], "edit.mirrorH"],
      [["Y"], "edit.mirrorV"],
      [["Ctrl D"], "edit.duplicate"],
      [["Ctrl C", "Ctrl X", "Ctrl V"], "keys.clipboard"],
      [["Ctrl Z", "Ctrl Shift Z"], "keys.history"],
      [["←", "→", "↑", "↓"], "keys.nudge"],
      [["Del"], "edit.delete"],
    ],
  },
  {
    title: "keys.wires",
    rows: [
      [["Space", "Tab"], "keys.bend"],
      [["Backspace"], "keys.popWaypoint"],
      [["Enter"], "keys.finishWire"],
      [["Alt"], "keys.free"],
      [["Shift"], "keys.shift"],
      [["Esc"], "keys.cancel"],
    ],
  },
  {
    title: "keys.view",
    rows: [
      [["Space"], "keys.pan"],
      [["F"], "view.fit"],
      [["+", "−", "0"], "keys.zoom"],
      [["G"], "grid.toggle"],
      [["B"], "tool.library"],
      [["I"], "tool.inspector"],
      [["Ctrl `"], "tool.code"],
      [["Ctrl S"], "export.json"],
      [["Ctrl O"], "export.open"],
    ],
  },
];

export function ShortcutsDialog() {
  const open = useStore(ui, (s) => s.shortcutsOpen);
  return open ? <Dialog /> : null;
}

function Dialog() {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const close = () => ui.set({ shortcutsOpen: false });
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby="keys-title"
      onClose={close}
      onPointerDown={(e) => {
        if (e.target === ref.current) close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="dialog-body">
        <header>
          <h2 id="keys-title">{t("shortcuts.title")}</h2>
          <button type="button" className="icon-btn" onClick={close} aria-label={t("dialog.close")}>
            <X size={16} strokeWidth={1.6} />
          </button>
        </header>
        <div className="keys">
          {GROUPS.map((g) => (
            <section key={g.title}>
              <h3>{t(g.title)}</h3>
              <dl>
                {g.rows.map(([keys, label]) => (
                  <div key={label}>
                    <dt>{t(label)}</dt>
                    <dd>
                      {keys.map((k) => (
                        <kbd key={k}>{k}</kbd>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </dialog>
  );
}
