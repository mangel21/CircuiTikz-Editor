import type { Point, SchematicDocument, SchematicElement } from "@circuitikz-editor/core";
import { getElementBounds, resolveWireVertices } from "@circuitikz-editor/core";
import { useEffect, useRef, useState } from "react";
import { useT } from "../i18n";
import { camera, toScreen } from "../store/camera";
import { useStore } from "../store/createStore";
import { cancelGesture, editor, endGesture, setDoc, type EditField } from "../store/editor";
import { patchElement } from "../store/ops";
import { componentLabels, curveLabelPoint, pointAlong, shapeLabels } from "./labelLayout";

function valueOf(el: SchematicElement, field: EditField): string {
  if (el.kind === "text") return el.text;
  if (el.kind === "wire") return el.label?.text ?? "";
  if (el.kind === "component") return (field === "value" ? el.value : el.label) ?? "";
  if (el.kind === "curve" || el.kind === "shape") return el.label ?? "";
  return "";
}

function withValue(doc: SchematicDocument, el: SchematicElement, field: EditField, value: string): SchematicDocument {
  const v = value.trim();
  if (el.kind === "text") return patchElement(doc, el.id, { text: v });
  if (el.kind === "wire") return patchElement(doc, el.id, { label: v ? { ...el.label, text: v } : undefined });
  return patchElement(doc, el.id, { [field === "value" ? "value" : "label"]: v || undefined });
}

function anchor(doc: SchematicDocument, el: SchematicElement, field: EditField): Point {
  switch (el.kind) {
    case "component": {
      const probe = { ...el, label: el.label || "x", value: el.value || "x" };
      return componentLabels(probe, doc.settings.standard).find((s) => s.field === field)?.at ?? el;
    }
    case "wire":
      return pointAlong(resolveWireVertices(doc, el), el.label?.t ?? 0.5);
    case "curve":
      return curveLabelPoint(el);
    case "shape":
      return shapeLabels({ ...el, label: "x" })[0]?.at ?? el;
    default: {
      const b = getElementBounds(doc, el);
      return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
    }
  }
}

export function InlineEditor() {
  const editing = useStore(editor, (s) => s.editing);
  return editing ? <Field key={`${editing.id}:${editing.field}`} {...editing} /> : null;
}

function Field({ id, field, isNew }: { id: string; field: EditField; isNew: boolean }) {
  const t = useT();
  const doc = useStore(editor, (s) => s.doc);
  const cam = useStore(camera, (s) => s);
  const el = doc.elements.find((e) => e.id === id);
  const [draft, setDraft] = useState(() => (el ? valueOf(el, field) : ""));
  const input = useRef<HTMLInputElement>(null);
  const done = useRef(false);

  useEffect(() => {
    // The pointerdown that opened the editor would otherwise steal the focus back.
    const id = requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.select();
    });
    return () => cancelAnimationFrame(id);
  }, []);

  if (!el) return null;

  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    const now = editor.get().doc;
    const target = now.elements.find((e) => e.id === id);
    if (isNew) {
      if (save && draft.trim() && target) {
        setDoc(withValue(now, target, field, draft));
        endGesture();
      } else cancelGesture();
    } else if (save && target && draft.trim() !== valueOf(target, field)) {
      setDoc(withValue(now, target, field, draft));
    }
    editor.set({ editing: null });
  };

  const at = toScreen(anchor(doc, el, field), cam);
  return (
    <input
      ref={input}
      data-ui
      className="inline-editor"
      style={{ left: at.x, top: at.y, width: `${Math.max(10, draft.length + 3)}ch` }}
      value={draft}
      spellCheck={false}
      autoComplete="off"
      aria-label={t(field === "value" ? "field.value" : field === "text" ? "field.text" : "field.label")}
      placeholder={field === "text" ? "$V_{out}$" : field === "value" ? "10\\,\\mathrm{k}\\Omega" : "R_1"}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(true);
        else if (e.key === "Escape") finish(false);
      }}
    />
  );
}
