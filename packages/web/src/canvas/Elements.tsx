import {
  componentOptionOverlaySvg,
  getEffectiveStandard,
  getSymbol,
  getSymbolGraphic,
  resolveWireVertices,
  type ComponentElement,
  type CurveArrowElement,
  type LineStyle,
  type Point,
  type SchematicDocument,
  type ShapeElement,
  type StandardStyle,
  type WireElement,
} from "@circuitikz-editor/core";
import { autoJunctions } from "../lib/junctions";
import { pinsOf } from "./snapping";
import { memo, type CSSProperties } from "react";
import { curveGeometry, tipPath, type TipPath } from "../lib/arrows";
import { inkColor } from "../lib/colors";
import { DEFAULT_LINE_PT, strokeCm } from "../lib/units";
import { bipoleFrame, voltageOffset, voltageSide, wireCurrentMark, type BipoleFrame } from "./labelLayout";

const n = (v: number) => Number(v.toFixed(4));
const xy = (p: Point) => `${n(p.x)} ${n(-p.y)}`;

const dash = (style: LineStyle | "none" | undefined) =>
  style === "dashed" ? "0.105 0.105" : style === "dotted" ? "0.0141 0.07" : undefined;

const ink = (color: string | undefined): CSSProperties | undefined => {
  const c = inkColor(color);
  return c ? { color: c } : undefined;
};

function Tip({ tip, width }: { tip: TipPath | null; width: number }) {
  if (!tip) return null;
  return tip.filled ? (
    <path d={tip.d} fill="currentColor" />
  ) : (
    <path d={tip.d} fill="var(--canvas-bg)" stroke="currentColor" strokeWidth={width} strokeLinejoin="miter" />
  );
}

export function Terminal({ at, kind }: { at: Point; kind: "circ" | "ocirc" }) {
  return (
    <circle
      cx={n(at.x)}
      cy={n(-at.y)}
      r={0.056}
      fill={kind === "circ" ? "currentColor" : "var(--canvas-bg)"}
      stroke="currentColor"
      strokeWidth={0.0141}
    />
  );
}

const pole = (mark: string | undefined): "circ" | "ocirc" | null => (mark === "*" ? "circ" : mark === "o" ? "ocirc" : null);

function CurrentArrow({ at, u, reverse }: { at: Point; u: Point; reverse: boolean }) {
  const s = reverse ? -1 : 1;
  const tip = tipPath("latex", { x: at.x + u.x * 0.1 * s, y: -(at.y + u.y * 0.1 * s) }, Math.atan2(-u.y * s, u.x * s), DEFAULT_LINE_PT);
  return <Tip tip={tip} width={0.0141} />;
}

function Voltage({ comp, frame, standard }: { comp: ComponentElement; frame: BipoleFrame; standard: StandardStyle }) {
  const side = voltageSide(comp);
  const off = voltageOffset(comp, frame) * side;
  const reverse = comp.voltage?.direction === "<";
  const reach = Math.max(frame.body + 0.12, Math.min(frame.half * 0.72, frame.body + 0.35));
  const at = (along: number, across: number): Point => ({
    x: frame.mid.x + frame.u.x * along + frame.n.x * across,
    y: frame.mid.y + frame.u.y * along + frame.n.y * across,
  });
  if (standard === "american") {
    // Polarity signs stay upright whatever the rotation of the part.
    const plus = at(reverse ? reach : -reach, off * 0.8);
    const minus = at(reverse ? -reach : reach, off * 0.8);
    const s = 0.075;
    return (
      <path
        d={`M${n(plus.x - s)} ${n(-plus.y)}h${s * 2}M${n(plus.x)} ${n(-plus.y - s)}v${s * 2}M${n(minus.x - s)} ${n(-minus.y)}h${s * 2}`}
        fill="none"
        stroke="currentColor"
        strokeWidth={0.0141}
      />
    );
  }
  const near = off * 0.55;
  const from = at(reverse ? reach : -reach, near);
  const to = at(reverse ? -reach : reach, near);
  const bend = at(0, off * 1.02);
  const angle = Math.atan2(-(to.y - bend.y), to.x - bend.x);
  return (
    <>
      <path d={`M${xy(from)}Q${xy(bend)} ${xy(to)}`} fill="none" stroke="currentColor" strokeWidth={0.0141} />
      <Tip tip={tipPath("latex", { x: to.x, y: -to.y }, angle, DEFAULT_LINE_PT)} width={0.0141} />
    </>
  );
}

export const ComponentView = memo(function ComponentView({
  comp,
  standard,
  ghost,
}: {
  comp: ComponentElement;
  standard: StandardStyle;
  ghost?: boolean;
}) {
  const sym = getSymbol(comp.symbolId);
  const id = ghost ? undefined : comp.id;
  if (!sym) {
    return (
      <g data-id={id} className="el">
        <rect className="el-hit" x={comp.x - 0.4} y={-comp.y - 0.4} width={0.8} height={0.8} />
        <rect x={comp.x - 0.35} y={-comp.y - 0.35} width={0.7} height={0.7} fill="none" stroke="var(--err)" strokeWidth={0.02} strokeDasharray="0.08 0.06" />
      </g>
    );
  }
  const effective = getEffectiveStandard(comp, standard);
  const g = getSymbolGraphic(sym, effective);
  const s = comp.scale ?? 1;
  const frame = bipoleFrame(comp, standard);
  const [vx, vy, vw, vh] = g.viewBox;
  const half = frame ? frame.half / s : 0;
  const hit = frame ? { x: -half, y: vy, w: half * 2, h: vh } : { x: vx, y: vy, w: vw, h: vh };
  const [pa, pb] = (comp.poles ?? "").split("-");
  const startPole = pole(pa);
  const endPole = pole(pb);
  const curU = frame && comp.current ? frame.u : null;
  return (
    <g data-id={id} className="el" style={ink(comp.color)}>
      <g transform={`translate(${n(comp.x)} ${n(-comp.y)}) rotate(${n(-comp.rotation)}) scale(${(comp.mirrorX ? -1 : 1) * s} ${(comp.mirrorY ? -1 : 1) * s})`}>
        <rect className="el-hit" x={hit.x} y={hit.y} width={hit.w} height={hit.h} />
        {frame && half > frame.body / s && (
          <path
            d={`M${n(-half)} 0H${n(-frame.body / s)}M${n(frame.body / s)} 0H${n(half)}`}
            fill="none"
            stroke="currentColor"
            strokeWidth={0.0141}
            strokeLinecap="square"
          />
        )}
        <g
          className="sym"
          {...(comp.strokeWidth ? { style: { "--sym-scale": comp.strokeWidth / DEFAULT_LINE_PT } as CSSProperties, "data-heavy": "" } : {})}
          dangerouslySetInnerHTML={{
            __html: frame ? g.svg : g.svg + componentOptionOverlaySvg(comp),
          }}
        />
      </g>
      {frame && comp.voltage && <Voltage comp={comp} frame={frame} standard={effective} />}
      {frame && curU && (
        <CurrentArrow
          at={{ x: frame.mid.x + (curU.x * (frame.half + frame.body)) / 2, y: frame.mid.y + (curU.y * (frame.half + frame.body)) / 2 }}
          u={curU}
          reverse={comp.current?.direction === "<"}
        />
      )}
      {frame && startPole && <Terminal at={frame.a} kind={startPole} />}
      {frame && endPole && <Terminal at={frame.b} kind={endPole} />}
    </g>
  );
});

/** `route` carries the resolved vertices, so a wire re-renders only when its own path changes. */
const WireView = memo(function WireView({ wire, route }: { wire: WireElement; route: string }) {
  const pts = JSON.parse(route) as Point[];
  if (pts.length < 2) return null;
  const d = `M${pts.map(xy).join("L")}`;
  const mark = wire.currentArrow ? wireCurrentMark(pts) : null;
  return (
    <g data-id={wire.id} className="el el-wire" style={ink(wire.color)}>
      <path className="el-hit-line" d={d} />
      <path
        className={wire.strokeWidth ? undefined : "hair"}
        d={d}
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeCm(wire.strokeWidth)}
        strokeDasharray={dash(wire.style)}
        strokeLinejoin="round"
        strokeLinecap={wire.style === "dotted" ? "round" : "square"}
      />
      {mark && <CurrentArrow at={mark.at} u={mark.u} reverse={wire.currentArrow?.direction === "<"} />}
      {wire.startPole && wire.startPole !== "none" && <Terminal at={pts[0]!} kind={wire.startPole} />}
      {wire.endPole && wire.endPole !== "none" && <Terminal at={pts.at(-1)!} kind={wire.endPole} />}
    </g>
  );
});

export const CurveView = memo(function CurveView({ el, ghost }: { el: CurveArrowElement; ghost?: boolean }) {
  const g = curveGeometry(el);
  const w = strokeCm(el.strokeWidth);
  return (
    <g data-id={ghost ? undefined : el.id} className="el el-wire" style={ink(el.color)}>
      <path className="el-hit-line" d={g.hit} />
      <path className={el.strokeWidth ? undefined : "hair"} d={g.shaft} fill="none" stroke="currentColor" strokeWidth={w} strokeDasharray={dash(el.style)} />
      <Tip tip={g.startTip} width={w} />
      <Tip tip={g.endTip} width={w} />
    </g>
  );
});

export const ShapeView = memo(function ShapeView({ el, ghost }: { el: ShapeElement; ghost?: boolean }) {
  const { width: w, height: h } = el;
  const filled = !!el.fill && el.fill !== "none";
  const paint = {
    fill: filled ? (inkColor(el.fill) ?? "currentColor") : "none",
    fillOpacity: el.fillOpacity,
    stroke: el.stroke === "none" ? "none" : "currentColor",
    strokeWidth: strokeCm(el.strokeWidth),
    strokeDasharray: dash(el.stroke),
    strokeLinejoin: "round" as const,
  };
  const geometry = (props: object) => {
    if (el.shape === "polygon") {
      return <polygon points={(el.points ?? []).map((p) => `${n(p.x - el.x)},${n(el.y - p.y)}`).join(" ")} {...props} />;
    }
    if (el.shape === "rect") return <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={el.cornerRadius ?? 0} {...props} />;
    return <ellipse rx={w / 2} ry={h / 2} {...props} />;
  };
  return (
    <g
      data-id={ghost ? undefined : el.id}
      className="el"
      style={ink(el.color)}
      transform={`translate(${n(el.x)} ${n(-el.y)}) rotate(${n(-(el.rotation ?? 0))})`}
    >
      {/* Without a fill only the outline is clickable, so parts inside a frame stay reachable. */}
      {geometry({ className: filled ? "el-hit" : "el-hit-line" })}
      {geometry({ ...paint, className: el.strokeWidth ? undefined : "hair" })}
    </g>
  );
});

export const Elements = memo(function Elements({ doc }: { doc: SchematicDocument }) {
  const standard = doc.settings.standard;
  return (
    <>
      {doc.elements.map((el) => {
        switch (el.kind) {
          case "component":
            return <ComponentView key={el.id} comp={el} standard={standard} />;
          case "wire":
            return <WireView key={el.id} wire={el} route={JSON.stringify(resolveWireVertices(doc, el))} />;
          case "curve":
            return <CurveView key={el.id} el={el} />;
          case "shape":
            return <ShapeView key={el.id} el={el} />;
          case "junction":
            return (
              <g key={el.id} data-id={el.id} className="el">
                <circle className="el-hit" cx={el.x} cy={-el.y} r={0.14} />
                <Terminal at={el} kind={el.filled === false ? "ocirc" : "circ"} />
              </g>
            );
          default:
            return null;
        }
      })}
      <Junctions doc={doc} />
    </>
  );
});

const Junctions = memo(function Junctions({ doc }: { doc: SchematicDocument }) {
  const marked: Point[] = [];
  for (const el of doc.elements) {
    if (el.kind === "junction") marked.push(el);
    if (el.kind === "wire") {
      const pts = resolveWireVertices(doc, el);
      if (el.startPole && el.startPole !== "none") marked.push(pts[0]!);
      if (el.endPole && el.endPole !== "none") marked.push(pts.at(-1)!);
    }
  }
  const dots = autoJunctions(doc, (c) => pinsOf(c, doc.settings.standard)).filter((p) => !marked.some((m) => Math.hypot(m.x - p.x, m.y - p.y) < 0.02));
  return (
    <g className="junctions">
      {dots.map((p) => (
        <Terminal key={`${p.x},${p.y}`} at={p} kind="circ" />
      ))}
    </g>
  );
});
