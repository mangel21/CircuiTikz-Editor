import { getSymbolGraphic, type StandardStyle, type SymbolDefinition } from "@circuitikz-editor/core";
import { memo } from "react";

/** The real CircuiTikZ drawing, cropped to its body with short leads. */
export const SymbolIcon = memo(function SymbolIcon({ sym, standard }: { sym: SymbolDefinition; standard: StandardStyle }) {
  const g = getSymbolGraphic(sym, standard);
  let [x, y, w, h] = g.viewBox;
  let leads: string | null = null;
  if (sym.placement === "bipole") {
    const body = g.bodyHalfWidth ?? 0.5;
    const reach = body + 0.26;
    leads = `M${-reach} 0H${-body}M${body} 0H${reach}`;
    x = -reach - 0.04;
    w = (reach + 0.04) * 2;
  }
  // Small symbols keep their size relative to large ones instead of filling the tile.
  const minW = 1.5;
  const minH = 1;
  if (w < minW) {
    x -= (minW - w) / 2;
    w = minW;
  }
  if (h < minH) {
    y -= (minH - h) / 2;
    h = minH;
  }
  return (
    <svg className="sym-icon" viewBox={`${x} ${y} ${w} ${h}`} aria-hidden="true">
      {leads && <path d={leads} fill="none" stroke="currentColor" />}
      <g className="sym" dangerouslySetInnerHTML={{ __html: g.svg }} />
    </svg>
  );
});
