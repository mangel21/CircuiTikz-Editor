import { useEffect, useLayoutEffect, useRef, useState } from "react";

interface Tip {
  text: string;
  shortcut: string | undefined;
  side: string;
  rect: DOMRect;
}

/**
 * One tooltip for the whole app. Any element with `data-tip` gets it, on hover or keyboard focus,
 * with no delay and no clipping by scrolling panels. `data-key` adds the shortcut.
 */
export function TooltipLayer() {
  const [tip, setTip] = useState<Tip | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let current: Element | null = null;
    const show = (el: HTMLElement | null) => {
      if (el === current) return;
      current = el;
      setTip(
        el
          ? { text: el.dataset.tip!, shortcut: el.dataset.key, side: el.dataset.side ?? "bottom", rect: el.getBoundingClientRect() }
          : null,
      );
    };
    const find = (node: EventTarget | null) =>
      node instanceof Element ? node.closest<HTMLElement>('[data-tip]:not([aria-expanded="true"])') : null;
    const over = (e: PointerEvent) => {
      if (e.pointerType !== "touch" && !e.buttons) show(find(e.target));
    };
    const focus = (e: FocusEvent) => {
      const el = find(e.target);
      if (el?.matches(":focus-visible")) show(el);
    };
    const hide = () => show(null);
    window.addEventListener("pointerover", over);
    window.addEventListener("pointerdown", hide, true);
    window.addEventListener("focusin", focus);
    window.addEventListener("focusout", hide);
    window.addEventListener("wheel", hide, { passive: true });
    window.addEventListener("keydown", hide, true);
    document.documentElement.addEventListener("pointerleave", hide);
    return () => {
      window.removeEventListener("pointerover", over);
      window.removeEventListener("pointerdown", hide, true);
      window.removeEventListener("focusin", focus);
      window.removeEventListener("focusout", hide);
      window.removeEventListener("wheel", hide);
      window.removeEventListener("keydown", hide, true);
      document.documentElement.removeEventListener("pointerleave", hide);
    };
  }, []);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !tip) return;
    const { offsetWidth: w, offsetHeight: h } = el;
    const r = tip.rect;
    const gap = 7;
    let x = r.left + r.width / 2 - w / 2;
    let y = r.bottom + gap;
    if (tip.side === "right") {
      x = r.right + gap;
      y = r.top + r.height / 2 - h / 2;
    } else if (tip.side === "top" || y + h > window.innerHeight - 4) y = r.top - h - gap;
    el.style.left = `${Math.max(6, Math.min(x, window.innerWidth - w - 6))}px`;
    el.style.top = `${Math.max(6, y)}px`;
  }, [tip]);

  if (!tip) return null;
  return (
    <div ref={ref} className="tooltip" role="presentation">
      {tip.text}
      {tip.shortcut && <kbd>{tip.shortcut}</kbd>}
    </div>
  );
}
