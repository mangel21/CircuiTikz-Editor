import { BringToFront, ClipboardPaste, Copy, CopyPlus, FlipHorizontal2, FlipVertical2, Maximize, RotateCcw, RotateCw, Scissors, SendToBack, SquareDashedMousePointer, Trash2, Zap } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { useT } from "../i18n";
import {
  copySelection,
  cutSelection,
  deleteSelection,
  duplicateSelection,
  pasteClipboard,
  reorder,
  selectAll,
  toggleSelectionStyle,
  transform,
} from "../store/actions";
import { fitView } from "../store/camera";
import { useStore } from "../store/createStore";
import { editor } from "../store/editor";
import { ui } from "../store/ui";
import { MenuItem } from "./TopBar";

export function ContextMenu() {
  const at = useStore(ui, (s) => s.contextMenu);
  return at ? <Menu key={`${at.x},${at.y}`} {...at} /> : null;
}

const close = () => ui.set({ contextMenu: null });

function Menu({ x, y }: { x: number; y: number }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const selected = useStore(editor, (s) => s.selectedIds);
  const hasParts = useStore(editor, (s) => s.doc.elements.some((e) => e.kind === "component" && s.selectedIds.has(e.id)));
  const clipboard = useStore(editor, (s) => !!s.clipboard?.length);

  useLayoutEffect(() => {
    const el = ref.current!;
    el.style.left = `${Math.max(6, Math.min(x, window.innerWidth - el.offsetWidth - 6))}px`;
    el.style.top = `${Math.max(6, Math.min(y, window.innerHeight - el.offsetHeight - 6))}px`;
    el.focus();
  }, [x, y]);

  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("blur", close);
    };
  }, []);

  const item = (icon: ReactNode, label: string, run: () => void, extra: { shortcut?: string; danger?: boolean; disabled?: boolean } = {}) => (
    <MenuItem
      icon={icon}
      label={label}
      onClick={() => {
        close();
        run();
      }}
      {...extra}
    />
  );
  const i = { size: 15, strokeWidth: 1.6 } as const;

  return (
    <div
      ref={ref}
      className="popover menu context-menu"
      role="menu"
      tabIndex={-1}
      data-floating
      data-ui
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") return close();
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        e.preventDefault();
        const all = [...ref.current!.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
        const now = all.indexOf(document.activeElement as HTMLButtonElement);
        all[(now + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length]?.focus();
      }}
    >
      {selected.size > 0 ? (
        <>
          {item(<RotateCcw {...i} />, t("edit.rotateLeft"), () => transform({ rotate: 90 }), { shortcut: "R" })}
          {item(<RotateCw {...i} />, t("edit.rotateRight"), () => transform({ rotate: -90 }), { shortcut: "E" })}
          {item(<FlipHorizontal2 {...i} />, t("edit.mirrorH"), () => transform({ mirror: "h" }), { shortcut: "X" })}
          {item(<FlipVertical2 {...i} />, t("edit.mirrorV"), () => transform({ mirror: "v" }), { shortcut: "Y" })}
          {hasParts && item(<Zap {...i} />, t("edit.toggleStyle"), toggleSelectionStyle)}
          <hr />
          {item(<CopyPlus {...i} />, t("edit.duplicate"), duplicateSelection, { shortcut: "Ctrl D" })}
          {item(<Copy {...i} />, t("edit.copy"), copySelection, { shortcut: "Ctrl C" })}
          {item(<Scissors {...i} />, t("edit.cut"), cutSelection, { shortcut: "Ctrl X" })}
          {item(<ClipboardPaste {...i} />, t("edit.paste"), () => pasteClipboard(true), { shortcut: "Ctrl V", disabled: !clipboard })}
          <hr />
          {item(<BringToFront {...i} />, t("edit.front"), () => reorder("front"))}
          {item(<SendToBack {...i} />, t("edit.back"), () => reorder("back"))}
          <hr />
          {item(<Trash2 {...i} />, t("edit.delete"), deleteSelection, { shortcut: "Del", danger: true })}
        </>
      ) : (
        <>
          {item(<ClipboardPaste {...i} />, t("edit.paste"), () => pasteClipboard(true), { shortcut: "Ctrl V", disabled: !clipboard })}
          {item(<SquareDashedMousePointer {...i} />, t("edit.selectAll"), selectAll, { shortcut: "Ctrl A" })}
          {item(<Maximize {...i} />, t("view.fit"), () => fitView(), { shortcut: "F" })}
        </>
      )}
    </div>
  );
}
