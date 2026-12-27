import { memo, useLayoutEffect, useRef, type CSSProperties } from "react";
import { useT } from "../i18n";
import { PX_PER_CM } from "../lib/units";
import { camera, fitView, viewport } from "../store/camera";
import { useStore } from "../store/createStore";
import { editor } from "../store/editor";
import { attachController } from "./controller";
import { ComponentView, CurveView, Elements, ShapeView } from "./Elements";
import { Grid } from "./Grid";
import { CanvasHud } from "./Hud";
import { InlineEditor } from "./InlineEditor";
import { Labels } from "./Labels";
import { live } from "./live";
import { CodeTag, DrawCursor, Overlay, PinTag } from "./Overlay";
import { ToolHud } from "./ToolHud";

export function Canvas() {
  const ref = useRef<HTMLDivElement>(null);
  const t = useT();
  const tool = useStore(editor, (s) => s.tool);
  const space = useStore(live, (s) => s.spaceHeld);
  const dragging = useStore(live, (s) => s.dragging);
  const onPin = useStore(live, (s) => !!s.snap?.pin && !s.dragging);

  useLayoutEffect(() => {
    const el = ref.current!;
    let first = true;
    const measure = () => {
      const { width, height } = el.getBoundingClientRect();
      const prev = viewport.get();
      viewport.set({ width, height });
      if (first && width > 0) {
        first = false;
        fitView(false);
      } else if (!first && prev.width) {
        // Panels opening or closing should not make the drawing jump: keep the centre in place.
        camera.set((c) => ({ panX: c.panX + (width - prev.width) / 2, panY: c.panY + (height - prev.height) / 2 }));
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const detach = attachController(el);
    return () => {
      ro.disconnect();
      detach();
    };
  }, []);

  const mode = dragging === "pan" ? "panning" : space || tool === "pan" ? "pan" : tool === "select" ? (onPin ? "draw" : "select") : "draw";

  return (
    <div ref={ref} className="canvas" data-mode={mode} role="application" aria-label={t("canvas.label")}>
      <Scene />
      <PinTag />
      <CodeTag />
      <InlineEditor />
      <ToolHud />
      <EmptyHint />
      <CanvasHud />
    </div>
  );
}

function Scene() {
  const cam = useStore(camera, (s) => s);
  const size = useStore(editor, (s) => s.doc.settings.gridSize);
  const showGrid = useStore(editor, (s) => s.doc.settings.showGrid);
  const k = PX_PER_CM * cam.zoom;
  // TeX hairlines (0.4 pt) fall below one pixel at low zoom: hold them at a legible minimum.
  const hair = Math.max(0.0141, 1 / k);
  const body = Math.max(0.0281, 1.35 / k);
  return (
    <>
      <svg className="scene" style={{ "--hair": hair, "--body": body } as CSSProperties}>
        <Grid cam={cam} size={size} show={showGrid} />
        <g transform={`translate(${cam.panX} ${cam.panY}) scale(${k})`}>
          <SceneElements />
          <Drafts />
        </g>
        <Overlay />
        <DrawCursor />
      </svg>
      <div className="labels" style={{ transform: `translate(${cam.panX}px, ${cam.panY}px) scale(${cam.zoom})` }}>
        <SceneLabels />
      </div>
    </>
  );
}

const SceneElements = memo(function SceneElements() {
  return <Elements doc={useStore(editor, (s) => s.doc)} />;
});

const SceneLabels = memo(function SceneLabels() {
  return <Labels doc={useStore(editor, (s) => s.doc)} editing={useStore(editor, (s) => s.editing)} />;
});

const Drafts = memo(function Drafts() {
  const ghost = useStore(live, (s) => s.ghost);
  const curve = useStore(live, (s) => s.curve);
  const shape = useStore(live, (s) => s.shape);
  const standard = useStore(editor, (s) => s.doc.settings.standard);
  return (
    <g className="drafts">
      {ghost && <ComponentView comp={ghost} standard={standard} ghost />}
      {curve && <CurveView el={curve} ghost />}
      {shape && <ShapeView el={shape} ghost />}
    </g>
  );
});

function EmptyHint() {
  const t = useT();
  const empty = useStore(editor, (s) => s.doc.elements.length === 0 && s.tool === "select");
  if (!empty) return null;
  return (
    <div className="empty-hint">
      <p>{t("empty.title")}</p>
      <ul>
        <li>
          <kbd>/</kbd> {t("empty.search")}
        </li>
        <li>
          <kbd>W</kbd> {t("empty.wire")}
        </li>
        <li>
          <kbd>Ctrl K</kbd> {t("empty.command")}
        </li>
      </ul>
    </div>
  );
}
