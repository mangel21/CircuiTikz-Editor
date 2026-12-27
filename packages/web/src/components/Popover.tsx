import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type Ref, type RefObject } from "react";
import { createPortal } from "react-dom";

export interface TriggerProps {
  ref: Ref<HTMLButtonElement>;
  onClick: () => void;
  "aria-expanded": boolean;
  "aria-haspopup": "dialog" | "listbox" | "menu";
}

export interface FloatingOptions {
  side?: "bottom" | "top";
  align?: "start" | "end";
}

/** Keeps a fixed panel next to its trigger and inside the window. */
export function useFloating(open: boolean, { side = "bottom", align = "start" }: FloatingOptions) {
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const place = useCallback(() => {
    const t = trigger.current?.getBoundingClientRect();
    const p = panel.current;
    if (!t || !p) return;
    const { offsetWidth: w, offsetHeight: h } = p;
    const gap = 6;
    const edge = 8;
    const left = align === "end" ? t.right - w : t.left;
    let top = side === "top" ? t.top - h - gap : t.bottom + gap;
    if (side === "bottom" && top + h > window.innerHeight - edge && t.top - h - gap > edge) top = t.top - h - gap;
    if (side === "top" && top < edge) top = t.bottom + gap;
    p.style.left = `${Math.max(edge, Math.min(left, window.innerWidth - w - edge))}px`;
    p.style.top = `${Math.max(edge, Math.min(top, window.innerHeight - h - edge))}px`;
  }, [side, align]);
  useLayoutEffect(() => {
    if (!open) return;
    place();
    const ro = new ResizeObserver(place);
    if (panel.current) ro.observe(panel.current);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, place]);
  return { trigger, panel };
}

/** Closes on outside press or Escape, and hands the focus back to the trigger. */
export function useDismiss(
  open: boolean,
  refs: { trigger: RefObject<HTMLElement | null>; panel: RefObject<HTMLElement | null> },
  close: () => void,
) {
  const latest = useRef(close);
  latest.current = close;
  const { trigger, panel } = refs;
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const node = e.target as Element;
      if (panel.current?.contains(node) || trigger.current?.contains(node)) return;
      // A select inside this panel opens its list in another portal; pressing it still counts as inside.
      const other = node.closest?.<HTMLElement>("[data-floating]");
      if (other && Number(other.dataset.depth) > Number(panel.current?.dataset.depth ?? 0)) return;
      latest.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      e.preventDefault();
      latest.current();
      trigger.current?.focus();
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open, panel, trigger]);
}

export function Popover({
  trigger,
  children,
  label,
  className = "",
  side,
  align,
}: FloatingOptions & {
  trigger: (props: TriggerProps) => ReactNode;
  children: (close: () => void) => ReactNode;
  label: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const refs = useFloating(open, { ...(side ? { side } : {}), ...(align ? { align } : {}) });
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, refs, close);
  return (
    <>
      {trigger({
        ref: refs.trigger,
        onClick: () => setOpen((o) => !o),
        "aria-expanded": open,
        "aria-haspopup": "dialog",
      })}
      {open &&
        createPortal(
          <div ref={refs.panel} className={`popover ${className}`} role="dialog" aria-label={label} data-floating data-ui data-depth="1">
            {children(close)}
          </div>,
          document.body,
        )}
    </>
  );
}
