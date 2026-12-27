import type { Diagnostic } from "@circuitikz-editor/core";
import { getElementBounds } from "@circuitikz-editor/core";
import { CircleAlert, Magnet, Maximize, Minus, Plus, TriangleAlert } from "lucide-react";
import { useMemo } from "react";
import { Popover } from "../components/Popover";
import { Segmented } from "../components/controls";
import { useT } from "../i18n";
import { diagnosticText } from "../i18n/diagnostics";
import { useSettledDoc } from "../lib/hooks";
import { validate } from "../lib/validate";
import { camera, centerOn, fitView, zoomTo } from "../store/camera";
import { useStore } from "../store/createStore";
import { patchSettings } from "../store/actions";
import { editor, select } from "../store/editor";
import { live } from "./live";

const GRIDS = [0.1, 0.25, 0.5, 1] as const;

export function CanvasHud() {
  return (
    <>
      <div className="hud hud-left" data-ui>
        <Coordinates />
        <GridControls />
      </div>
      <div className="hud hud-right" data-ui>
        <Issues />
        <ZoomControls />
      </div>
    </>
  );
}

function Coordinates() {
  const c = useStore(live, (s) => s.cursor);
  const f = (v: number) => (Math.abs(v) < 0.005 ? 0 : v).toFixed(2).padStart(6, " ");
  return (
    <span className="hud-coords" data-idle={!c || undefined}>
      {c ? `${f(c.x)}, ${f(c.y)}` : "  0.00,   0.00"} <i>cm</i>
    </span>
  );
}

function GridControls() {
  const t = useT();
  const s = useStore(editor, (x) => x.doc.settings);
  return (
    <>
      <Segmented
        size="sm"
        label={t("grid.step")}
        value={s.snapToGrid ? String(s.gridSize) : ""}
        onChange={(v) => {
          // Pressing the active step again releases the grid.
          const size = Number(v);
          patchSettings(s.snapToGrid && size === s.gridSize ? { snapToGrid: false } : { gridSize: size, snapToGrid: true });
        }}
        options={GRIDS.map((g) => ({ value: String(g), label: String(g), tip: t("grid.snapTo", { n: g }) }))}
      />
      <button
        type="button"
        className="icon-btn sm"
        aria-pressed={s.snapToPins}
        aria-label={t("grid.pins")}
        data-tip={t("grid.pins")}
        onClick={() => patchSettings({ snapToPins: !s.snapToPins })}
      >
        <Magnet size={14} strokeWidth={1.6} />
      </button>
    </>
  );
}

function ZoomControls() {
  const t = useT();
  const zoom = useStore(camera, (c) => c.zoom);
  return (
    <>
      <button type="button" className="icon-btn sm" aria-label={t("view.zoomOut")} data-tip={t("view.zoomOut")} data-key="−" onClick={() => zoomTo(zoom / 1.25)}>
        <Minus size={14} strokeWidth={1.6} />
      </button>
      <button type="button" className="hud-zoom" aria-label={t("view.reset")} data-tip={t("view.reset")} data-key="0" onClick={() => zoomTo(1)}>
        {Math.round(zoom * 100)}%
      </button>
      <button type="button" className="icon-btn sm" aria-label={t("view.zoomIn")} data-tip={t("view.zoomIn")} data-key="+" onClick={() => zoomTo(zoom * 1.25)}>
        <Plus size={14} strokeWidth={1.6} />
      </button>
      <button type="button" className="icon-btn sm" aria-label={t("view.fit")} data-tip={t("view.fit")} data-key="F" onClick={() => fitView()}>
        <Maximize size={14} strokeWidth={1.6} />
      </button>
    </>
  );
}

function Issues() {
  const t = useT();
  const doc = useSettledDoc();
  const list = useMemo(() => validate(doc), [doc]);
  if (!list.length) return null;
  const errors = list.filter((d) => d.severity === "error").length;
  const open = (d: Diagnostic) => {
    const ids = (d.elementIds ?? []).filter((id) => doc.elements.some((e) => e.id === id));
    editor.set({ tool: "select", placing: null });
    select(ids);
    const el = doc.elements.find((e) => e.id === ids[0]);
    const b = el && getElementBounds(doc, el);
    const at = d.point ?? (b && { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 });
    if (at) centerOn(at);
  };
  return (
    <Popover
      side="top"
      align="end"
      label={t("issues.title")}
      trigger={(p) => (
        <button type="button" className="hud-issues" data-tone={errors ? "err" : "warn"} data-tip={t("issues.title")} {...p}>
          {errors ? <CircleAlert size={14} strokeWidth={1.6} /> : <TriangleAlert size={14} strokeWidth={1.6} />}
          {list.length}
        </button>
      )}
    >
      {(close) => (
        <ul className="issues">
          {list.map((d, i) => (
            <li key={i}>
              <button
                type="button"
                onClick={() => {
                  open(d);
                  close();
                }}
              >
                {d.severity === "error" ? (
                  <CircleAlert size={14} strokeWidth={1.6} className="tone-err" />
                ) : (
                  <TriangleAlert size={14} strokeWidth={1.6} className="tone-warn" />
                )}
                <span>{diagnosticText(d, doc, t)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Popover>
  );
}
