import {
  getEffectiveStandard,
  getElementBounds,
  getSymbol,
  getSymbolGraphic,
  resolveWireVertices,
  rotatePoint,
  type Point,
  type SchematicDocument,
  type SchematicElement,
} from "@circuitikz-editor/core";
import { curveGeometry } from "../lib/arrows";
import { PX_PER_CM } from "../lib/units";
import { camera, toScreen, type Camera } from "../store/camera";
import { useStore } from "../store/createStore";
import { editor } from "../store/editor";
import { bipoleFrame } from "./labelLayout";
import { live } from "./live";

/** Selection, handles, guides and previews. Lives in screen space: constant size at any zoom. */
export function Overlay() {
  const cam = useStore(camera, (s) => s);
  const doc = useStore(editor, (s) => s.doc);
  const selected = useStore(editor, (s) => s.selectedIds);
  const editing = useStore(editor, (s) => s.editing);
  const s = useStore(live, (x) => x);
  const picked = selected.size ? doc.elements.filter((e) => selected.has(e.id)) : [];
  const only = picked.length === 1 && !editing ? picked[0] : undefined;
  const line = (pts: readonly Point[]) =>
    pts
      .map((p) => toScreen(p, cam))
      .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(" ");
  const host = s.hostWire ? doc.elements.find((e) => e.id === s.hostWire) : undefined;
  const mark = s.marquee && { a: toScreen(s.marquee.a, cam), b: toScreen(s.marquee.b, cam) };

  return (
    <g className="overlay">
      {!editing && picked.map((el) => (
        <Outline key={el.id} el={el} doc={doc} cam={cam} />
      ))}
      {host?.kind === "wire" && <polyline className="ov-host" points={line(resolveWireVertices(doc, host))} />}

      {s.guides.map((g) => {
        const a = toScreen(g.from, cam);
        const b = toScreen(g.to, cam);
        const pad = 14;
        return g.axis === "x" ? (
          <line key="x" className="ov-guide" x1={a.x} x2={a.x} y1={Math.min(a.y, b.y) - pad} y2={Math.max(a.y, b.y) + pad} />
        ) : (
          <line key="y" className="ov-guide" y1={a.y} y2={a.y} x1={Math.min(a.x, b.x) - pad} x2={Math.max(a.x, b.x) + pad} />
        );
      })}

      {s.wire && s.wirePreview && <polyline className="ov-wire" points={line(s.wirePreview)} />}
      {s.wire && [s.wire.start, ...s.wire.waypoints].map((p, i) => {
        const q = toScreen(p, cam);
        return <rect key={i} className="ov-node" x={q.x - 2.5} y={q.y - 2.5} width={5} height={5} />;
      })}

      {only && !s.dragging && <Handles el={only} doc={doc} cam={cam} />}
      {only && s.dragging === "other" && <Handles el={only} doc={doc} cam={cam} />}

      {s.snap && (s.snap.pin || s.snap.wireId) && <SnapMark at={toScreen(s.snap.point, cam)} pin={!!s.snap.pin} />}
      {mark && (
        <rect
          className="ov-marquee"
          x={Math.min(mark.a.x, mark.b.x)}
          y={Math.min(mark.a.y, mark.b.y)}
          width={Math.abs(mark.a.x - mark.b.x)}
          height={Math.abs(mark.a.y - mark.b.y)}
        />
      )}
    </g>
  );
}

/** Cross at the snapped position for the drawing tools, so the grid step is visible before clicking. */
export function DrawCursor() {
  const cam = useStore(camera, (s) => s);
  const tool = useStore(editor, (s) => s.tool);
  const cursor = useStore(live, (s) => s.cursor);
  const snap = useStore(live, (s) => s.snap);
  const hidden = tool === "select" || tool === "pan" || tool === "place" || !cursor || !!snap?.pin || !!snap?.wireId;
  if (hidden) return null;
  const p = toScreen(cursor, cam);
  return <path className="ov-cross" d={`M${p.x - 5} ${p.y}H${p.x + 5}M${p.x} ${p.y - 5}V${p.y + 5}`} />;
}

function SnapMark({ at, pin }: { at: Point; pin: boolean }) {
  return (
    <g className="ov-snap">
      <circle cx={at.x} cy={at.y} r={pin ? 6.5 : 4.5} />
      <circle className="ov-snap-core" cx={at.x} cy={at.y} r={1.75} />
    </g>
  );
}

function boxCorners(doc: SchematicDocument, el: SchematicElement): Point[] {
  if (el.kind === "component") {
    const sym = getSymbol(el.symbolId);
    if (sym) {
      const g = getSymbolGraphic(sym, getEffectiveStandard(el, doc.settings.standard));
      const f = bipoleFrame(el, doc.settings.standard);
      const s = el.scale ?? 1;
      let [x, y, w, h] = g.viewBox;
      if (f) {
        x = -f.half / s;
        w = (f.half * 2) / s;
      }
      return [
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h },
      ].map((p) => {
        const q = rotatePoint({ x: p.x * s * (el.mirrorX ? -1 : 1), y: -p.y * s * (el.mirrorY ? -1 : 1) }, el.rotation);
        return { x: el.x + q.x, y: el.y + q.y };
      });
    }
  }
  if (el.kind === "shape" && el.shape !== "polygon") {
    return [
      [-1, 1],
      [1, 1],
      [1, -1],
      [-1, -1],
    ].map(([sx, sy]) => {
      const q = rotatePoint({ x: (sx! * el.width) / 2, y: (sy! * el.height) / 2 }, el.rotation ?? 0);
      return { x: el.x + q.x, y: el.y + q.y };
    });
  }
  const b = getElementBounds(doc, el);
  return [
    { x: b.minX, y: b.maxY },
    { x: b.maxX, y: b.maxY },
    { x: b.maxX, y: b.minY },
    { x: b.minX, y: b.minY },
  ];
}

function Outline({ el, doc, cam }: { el: SchematicElement; doc: SchematicDocument; cam: Camera }) {
  if (el.kind === "wire") {
    const pts = resolveWireVertices(doc, el).map((p) => toScreen(p, cam));
    return <polyline className="ov-line" points={pts.map((p) => `${p.x},${p.y}`).join(" ")} />;
  }
  if (el.kind === "curve") {
    const k = PX_PER_CM * cam.zoom;
    return (
      <path
        className="ov-line"
        d={curveGeometry(el).hit}
        transform={`translate(${cam.panX} ${cam.panY}) scale(${k})`}
        vectorEffect="non-scaling-stroke"
      />
    );
  }
  const pts = boxCorners(doc, el).map((p) => toScreen(p, cam));
  return <polygon className="ov-box" points={pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")} />;
}

function Dot({ at, handle, shape = "square" }: { at: Point; handle: string; shape?: "square" | "round" }) {
  return (
    <g data-handle={handle} className={`handle handle-${shape}`}>
      <circle className="handle-hit" cx={at.x} cy={at.y} r={11} />
      {shape === "round" ? (
        <circle className="handle-dot" cx={at.x} cy={at.y} r={5} />
      ) : (
        <rect className="handle-dot" x={at.x - 3.5} y={at.y - 3.5} width={7} height={7} />
      )}
    </g>
  );
}

function Handles({ el, doc, cam }: { el: SchematicElement; doc: SchematicDocument; cam: Camera }) {
  const at = (p: Point) => toScreen(p, cam);
  switch (el.kind) {
    case "component": {
      const f = bipoleFrame(el, doc.settings.standard);
      return f ? (
        <>
          <Dot at={at(f.a)} handle="a" />
          <Dot at={at(f.b)} handle="b" />
        </>
      ) : null;
    }
    case "wire": {
      const pts = resolveWireVertices(doc, el);
      return pts.length > 1 ? (
        <>
          <Dot at={at(pts[0]!)} handle="wire-start" />
          <Dot at={at(pts.at(-1)!)} handle="wire-end" />
        </>
      ) : null;
    }
    case "shape": {
      if (el.shape === "polygon") return null;
      const c = boxCorners(doc, el);
      return (
        <>
          <Dot at={at(c[0]!)} handle="corner:-1:1" />
          <Dot at={at(c[1]!)} handle="corner:1:1" />
          <Dot at={at(c[2]!)} handle="corner:1:-1" />
          <Dot at={at(c[3]!)} handle="corner:-1:-1" />
        </>
      );
    }
    case "curve": {
      const [s, e, c1, c2] = [at(el.start), at(el.end), at(el.c1), at(el.c2)];
      return (
        <>
          {el.curved && (
            <>
              <line className="ov-tangent" x1={s.x} y1={s.y} x2={c1.x} y2={c1.y} />
              <line className="ov-tangent" x1={e.x} y1={e.y} x2={c2.x} y2={c2.y} />
              <Dot at={c1} handle="c1" shape="round" />
              <Dot at={c2} handle="c2" shape="round" />
            </>
          )}
          <Dot at={s} handle="start" />
          <Dot at={e} handle="end" />
        </>
      );
    }
    default:
      return null;
  }
}

/** Name of the pin under the cursor, e.g. `U1.-`. */
export function PinTag() {
  const cam = useStore(camera, (s) => s);
  const pin = useStore(live, (s) => s.snap?.pin ?? null);
  if (!pin) return null;
  const p = toScreen(pin, cam);
  return (
    <div className="pin-tag" style={{ transform: `translate(${Math.round(p.x + 12)}px, ${Math.round(p.y - 28)}px)` }}>
      {pin.designator}.{pin.pin}
    </div>
  );
}
