import {
  resolveWireVertices,
  type ComponentElement,
  type CurveArrowElement,
  type Point,
  type SchematicDocument,
  type ShapeElement,
  type StandardStyle,
  type TextElement,
  type WireElement,
} from "@circuitikz-editor/core";
import { memo, type CSSProperties } from "react";
import { inkColor } from "../lib/colors";
import { texToHtml } from "../lib/math";
import { PX_PER_CM } from "../lib/units";
import type { EditorState } from "../store/editor";
import { componentLabels, curveLabels, shapeLabels, wireLabels, type LabelSpot } from "./labelLayout";

type Editing = EditorState["editing"];

const px = (v: number) => `${(v * PX_PER_CM).toFixed(2)}px`;

function place(at: Point, grow: Point): CSSProperties {
  return {
    left: px(at.x),
    top: px(-at.y),
    transform: `translate(${-50 + 50 * grow.x}%, ${-50 - 50 * grow.y}%)`,
  };
}

function Spots({ id, spots, color, editing }: { id: string; spots: LabelSpot[]; color: string | undefined; editing: Editing }) {
  return spots.map((s) =>
    editing && editing.field === s.field ? null : (
      <div
        key={s.key}
        className="lbl"
        data-id={id}
        data-field={s.field}
        style={{ ...place(s.at, s.grow), color: inkColor(color) }}
        dangerouslySetInnerHTML={{ __html: texToHtml(s.text) }}
      />
    ),
  );
}

const ComponentLabels = memo(function ComponentLabels(p: { el: ComponentElement; standard: StandardStyle; editing: Editing }) {
  return <Spots id={p.el.id} spots={componentLabels(p.el, p.standard)} color={p.el.color} editing={p.editing} />;
});
const WireLabels = memo(function WireLabels(p: { el: WireElement; route: string; editing: Editing }) {
  return <Spots id={p.el.id} spots={wireLabels(p.el, JSON.parse(p.route) as Point[])} color={p.el.color} editing={p.editing} />;
});
const CurveLabels = memo(function CurveLabels(p: { el: CurveArrowElement; editing: Editing }) {
  return <Spots id={p.el.id} spots={curveLabels(p.el)} color={p.el.color} editing={p.editing} />;
});
const ShapeLabels = memo(function ShapeLabels(p: { el: ShapeElement; editing: Editing }) {
  return <Spots id={p.el.id} spots={shapeLabels(p.el)} color={p.el.color} editing={p.editing} />;
});

const TextLabel = memo(function TextLabel({ el, editing }: { el: TextElement; editing: Editing }) {
  if (editing) return null;
  const tx = el.anchor === "left" ? "0%" : el.anchor === "right" ? "-100%" : "-50%";
  const ty = el.anchor === "top" ? "0%" : el.anchor === "bottom" ? "-100%" : "-50%";
  return (
    <div
      className="lbl lbl-text"
      data-id={el.id}
      data-field="text"
      data-size={el.fontSize ?? "md"}
      data-framed={el.framed || undefined}
      style={{
        left: px(el.x),
        top: px(-el.y),
        transform: `translate(${tx}, ${ty}) rotate(${-(el.rotation ?? 0)}deg)`,
        textAlign: el.align ?? (el.anchor === "left" || el.anchor === "right" ? el.anchor : "center"),
        color: inkColor(el.color),
      }}
      dangerouslySetInnerHTML={{ __html: texToHtml(el.text) }}
    />
  );
});

/** Math lives in HTML above the SVG; KaTeX output re-rasterises at every zoom level. */
export const Labels = memo(function Labels({ doc, editing }: { doc: SchematicDocument; editing: Editing }) {
  return doc.elements.map((el) => {
    const mine = editing?.id === el.id ? editing : null;
    switch (el.kind) {
      case "component":
        return el.label || el.value || el.voltage || el.current ? (
          <ComponentLabels key={el.id} el={el} standard={doc.settings.standard} editing={mine} />
        ) : null;
      case "wire":
        return el.label || el.currentArrow ? (
          <WireLabels key={el.id} el={el} route={JSON.stringify(resolveWireVertices(doc, el))} editing={mine} />
        ) : null;
      case "curve":
        return el.label ? <CurveLabels key={el.id} el={el} editing={mine} /> : null;
      case "shape":
        return el.label ? <ShapeLabels key={el.id} el={el} editing={mine} /> : null;
      case "text":
        return <TextLabel key={el.id} el={el} editing={mine} />;
      default:
        return null;
    }
  });
});
