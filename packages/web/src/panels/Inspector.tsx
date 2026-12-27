import {
  getSymbol,
  getSymbolTikzToken,
  searchSymbols,
  TEMPLATES,
  type ArrowTip,
  type ComponentElement,
  type CurrentAnnotation,
  type CurveArrowElement,
  type JunctionElement,
  type LineStyle,
  type PoleSpec,
  type SchematicElement,
  type ShapeElement,
  type TextElement,
  type VoltageAnnotation,
  type WireElement,
} from "@circuitikz-editor/core";
import { ArrowLeftRight, ChevronRight, CopyPlus, FlipHorizontal2, FlipVertical2, RotateCcw, RotateCw, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { CommitInput, Field, NumberInput, Segmented, Select, Slider, Switch, TextInput } from "../components/controls";
import { MathText } from "../components/MathText";
import { Popover } from "../components/Popover";
import { SymbolIcon } from "../components/SymbolIcon";
import { symbolName, useLang, useT, type Translate } from "../i18n";
import type { MessageKey } from "../i18n/messages";
import { SWATCHES } from "../lib/colors";
import { DEFAULT_LINE_PT } from "../lib/units";
import { deleteSelection, duplicateSelection, loadTemplate, patchSettings, renameDocument, transform } from "../store/actions";
import { useStore } from "../store/createStore";
import { editor, setDoc } from "../store/editor";
import { patchComponent, patchElement, replaceElement, setCurved, swapSymbol } from "../store/ops";

/** Writes a patch to one element; a burst on the same field is one undo step. */
function edit<T extends SchematicElement>(el: T, patch: Partial<T>): void {
  setDoc(patchElement<T>(editor.get().doc, el.id, patch), { coalesce: `${el.id}:${Object.keys(patch).join()}` });
}

function editComponent(el: ComponentElement, patch: Partial<ComponentElement>): void {
  setDoc(patchComponent(editor.get().doc, el.id, patch), { coalesce: `${el.id}:${Object.keys(patch).join()}` });
}

const orNone = (s: string) => (s.trim() ? s : undefined);

export function Inspector() {
  const t = useT();
  const doc = useStore(editor, (s) => s.doc);
  const selected = useStore(editor, (s) => s.selectedIds);
  const picked = doc.elements.filter((e) => selected.has(e.id));
  const only = picked.length === 1 ? picked[0]! : null;

  return (
    <aside className="inspector" aria-label={t("tool.inspector")}>
      {picked.length === 0 && <DocumentPanel />}
      {picked.length > 1 && <ManyPanel items={picked} />}
      {only?.kind === "component" && <ComponentPanel key={only.id} el={only} />}
      {only?.kind === "wire" && <WirePanel key={only.id} el={only} />}
      {only?.kind === "curve" && <CurvePanel key={only.id} el={only} />}
      {only?.kind === "shape" && <ShapePanel key={only.id} el={only} />}
      {only?.kind === "text" && <TextPanel key={only.id} el={only} />}
      {only?.kind === "junction" && <JunctionPanel key={only.id} el={only} />}
    </aside>
  );
}

// Shared pieces --------------------------------------------------------------------

function Section({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <section className="insp-section">
      {title && <h3>{title}</h3>}
      {children}
    </section>
  );
}

function Disclosure({ title, open: initial, children }: { title: string; open: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(initial);
  return (
    <section className="insp-section">
      <button type="button" className="disclosure" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronRight size={13} strokeWidth={1.6} />
        {title}
      </button>
      {open && <div className="disclosure-body">{children}</div>}
    </section>
  );
}

function Header({ title }: { title: string }) {
  const t = useT();
  return (
    <header className="insp-head">
      <h2>{title}</h2>
      <button type="button" className="icon-btn sm" onClick={duplicateSelection} aria-label={t("edit.duplicate")} data-tip={t("edit.duplicate")} data-key="Ctrl D">
        <CopyPlus size={15} strokeWidth={1.6} />
      </button>
      <button type="button" className="icon-btn sm danger" onClick={deleteSelection} aria-label={t("edit.delete")} data-tip={t("edit.delete")} data-key="Del">
        <Trash2 size={15} strokeWidth={1.6} />
      </button>
    </header>
  );
}

function ColorField({ value, onChange }: { value: string | undefined; onChange: (color: string | undefined) => void }) {
  const t = useT();
  const norm = (value ?? "").toLowerCase();
  const matched = SWATCHES.some((s) => (s.value ?? "") === norm);
  return (
    <Field label={t("field.color")}>
      <div className="swatches" role="group" aria-label={t("field.color")}>
        {SWATCHES.map((s) => (
          <button
            key={s.key}
            type="button"
            className="swatch"
            style={{ color: s.value ?? "var(--fg)" }}
            aria-pressed={norm === (s.value ?? "")}
            aria-label={t(s.key)}
            data-tip={t(s.key)}
            onClick={() => onChange(s.value)}
          />
        ))}
        {value && !matched && (
          <button
            type="button"
            className="swatch"
            style={{ color: value }}
            aria-pressed="true"
            aria-label={value}
            data-tip={value}
            onClick={() => onChange(undefined)}
          />
        )}
      </div>
    </Field>
  );
}

function TransformRow() {
  const t = useT();
  const b = (label: MessageKey, key: string, icon: ReactNode, run: () => void) => (
    <button type="button" className="icon-btn boxed" aria-label={t(label)} data-tip={t(label)} data-key={key} onClick={run}>
      {icon}
    </button>
  );
  const i = { size: 15, strokeWidth: 1.6 } as const;
  return (
    <div className="transform-row">
      {b("edit.rotateLeft", "R", <RotateCcw {...i} />, () => transform({ rotate: 90 }))}
      {b("edit.rotateRight", "E", <RotateCw {...i} />, () => transform({ rotate: -90 }))}
      {b("edit.mirrorH", "X", <FlipHorizontal2 {...i} />, () => transform({ mirror: "h" }))}
      {b("edit.mirrorV", "Y", <FlipVertical2 {...i} />, () => transform({ mirror: "v" }))}
    </div>
  );
}

const DASHES: Record<LineStyle | "none", string | null> = { solid: "", dashed: "5 3.5", dotted: "1.2 3", none: null };

function LineSample({ style }: { style: LineStyle | "none" }) {
  if (DASHES[style] === null) return <span aria-hidden="true">–</span>;
  return (
    <svg width={26} height={8} aria-hidden="true">
      <path d="M1 4H25" stroke="currentColor" strokeWidth={1.6} strokeDasharray={DASHES[style] || undefined} />
    </svg>
  );
}

const styleOptions = <T extends LineStyle | "none">(t: Translate, list: readonly T[]) =>
  list.map((v) => ({ value: v, label: <LineSample style={v} />, name: t(`line.${v}`), tip: t(`line.${v}`) }));

function StrokeWidth({ value, onChange }: { value: number | undefined; onChange: (pt: number | undefined) => void }) {
  const t = useT();
  return (
    <Field label={t("field.stroke")} inline>
      <NumberInput
        label={t("field.stroke")}
        value={value ?? DEFAULT_LINE_PT}
        unit="pt"
        step={0.2}
        min={0.1}
        max={6}
        digits={2}
        onChange={(v) => onChange(v === DEFAULT_LINE_PT ? undefined : v)}
      />
    </Field>
  );
}

/** Label, direction and side of a `v=` or `i=` annotation. */
function Annotation({
  value,
  onChange,
  symbol,
  defaultSide,
}: {
  value: VoltageAnnotation | CurrentAnnotation | undefined;
  onChange: (value: VoltageAnnotation | undefined) => void;
  symbol: "v" | "i";
  defaultSide: "above" | "below";
}) {
  const t = useT();
  const title = t(symbol === "v" ? "field.voltage" : "field.current");
  return (
    <>
      <Field label={title}>
        <TextInput
          mono
          label={title}
          value={value?.label ?? ""}
          placeholder={symbol === "v" ? "v_o" : "i_1"}
          onChange={(v) => onChange(v ? { ...value, label: v } : undefined)}
        />
      </Field>
      {value && (
        <div className="pair">
          <Segmented
            size="sm"
            label={t("field.direction")}
            value={value.direction ?? ">"}
            onChange={(v) => onChange({ ...value, direction: v === ">" ? undefined : v })}
            options={[
              { value: ">", label: "a → b" },
              { value: "<", label: "b → a" },
            ]}
          />
          <Segmented
            size="sm"
            label={t("field.side")}
            value={value.position ?? defaultSide}
            onChange={(v) => onChange({ ...value, position: v === defaultSide ? undefined : v })}
            options={[
              { value: "above", label: t("pos.above") },
              { value: "below", label: t("pos.below") },
            ]}
          />
        </div>
      )}
    </>
  );
}

// Component --------------------------------------------------------------------------

const UNITS: readonly { label: string; tex: string }[] = [
  { label: "Ω", tex: "\\Omega" },
  { label: "kΩ", tex: "\\mathrm{k}\\Omega" },
  { label: "MΩ", tex: "\\mathrm{M}\\Omega" },
  { label: "pF", tex: "\\mathrm{pF}" },
  { label: "nF", tex: "\\mathrm{nF}" },
  { label: "µF", tex: "\\mu\\mathrm{F}" },
  { label: "µH", tex: "\\mu\\mathrm{H}" },
  { label: "mH", tex: "\\mathrm{mH}" },
  { label: "V", tex: "\\mathrm{V}" },
  { label: "mA", tex: "\\mathrm{mA}" },
];

/** Keeps the number already typed and swaps the unit after it. */
function withUnit(value: string | undefined, tex: string): string {
  const amount = /-?\d+(?:[.,]\d+)?/.exec(value ?? "")?.[0] ?? "1";
  return `${amount.replace(",", ".")}\\,${tex}`;
}

const POLES: readonly { value: PoleSpec; label: string }[] = [
  { value: "o-o", label: "o-o" },
  { value: "*-*", label: "*-*" },
  { value: "o-*", label: "o-*" },
  { value: "*-o", label: "*-o" },
  { value: "o-", label: "o-" },
  { value: "-o", label: "-o" },
  { value: "*-", label: "*-" },
  { value: "-*", label: "-*" },
];

const OPTION_KEYS: Record<string, MessageKey> = {
  bulk: "option.bulk",
  solderdot: "option.solderdot",
  emptycircle: "option.emptycircle",
  nocircle: "option.nocircle",
  bodydiode: "option.bodydiode",
  photo: "option.photo",
};

const VALUE_CATEGORIES = new Set(["resistors", "capacitors", "inductors", "sources", "meters", "transformers", "rf"]);

function ComponentPanel({ el }: { el: ComponentElement }) {
  const t = useT();
  const lang = useLang();
  const standard = useStore(editor, (s) => s.doc.settings.standard);
  const sym = getSymbol(el.symbolId);
  const bipole = sym?.placement === "bipole";
  const showUnits = sym ? VALUE_CATEGORIES.has(sym.category) : false;
  const set = (patch: Partial<ComponentElement>) => editComponent(el, patch);

  return (
    <>
      <Header title={el.designator} />
      <Section>
        <div className="symbol-row">
          <span className="symbol-preview">{sym && <SymbolIcon sym={sym} standard={standard} />}</span>
          <span className="symbol-name">
            <b>{sym ? symbolName(sym, lang) : el.symbolId}</b>
            {sym && <code>{getSymbolTikzToken(sym, standard).split(",")[0]?.trim()}</code>}
          </span>
          {sym && <SwapButton el={el} category={sym.category} />}
        </div>
      </Section>

      <Section>
        <Field label={t("field.designator")} inline>
          <CommitInput mono label={t("field.designator")} value={el.designator} onCommit={(designator) => set({ designator })} />
        </Field>
        <Field label={t("field.label")} inline>
          <TextInput mono label={t("field.label")} value={el.label ?? ""} placeholder={sym?.prefix ? `${sym.prefix}_1` : "R_1"} onChange={(v) => set({ label: orNone(v) })} />
        </Field>
        <Field label={t("field.value")} inline>
          <TextInput mono label={t("field.value")} value={el.value ?? ""} placeholder={showUnits ? "10\\,k\\Omega" : "—"} onChange={(v) => set({ value: orNone(v) })} />
        </Field>
        {showUnits && (
          <div className="units" role="group" aria-label={t("field.units")}>
            {UNITS.map((u) => (
              <button key={u.label} type="button" onClick={() => set({ value: withUnit(el.value, u.tex) })}>
                {u.label}
              </button>
            ))}
          </div>
        )}
        <Field label={t("field.labelPos")} inline>
          <Select
            label={t("field.labelPos")}
            value={el.labelPos ?? "auto"}
            onChange={(v) => set({ labelPos: v === "auto" ? undefined : v })}
            options={(["auto", "top", "bottom", "left", "right"] as const).map((v) => ({ value: v, label: t(`pos.${v}`) }))}
          />
        </Field>
      </Section>

      <Section>
        <TransformRow />
        <Field label={t("field.angle")} inline>
          <NumberInput label={t("field.angle")} value={el.rotation} unit="°" step={15} digits={1} onChange={(v) => set({ rotation: ((v % 360) + 360) % 360 })} />
        </Field>
        {bipole && (
          <Field label={t("field.span")} inline>
            <NumberInput label={t("field.span")} value={el.span ?? sym?.defaultSpan ?? 2} unit="cm" step={0.5} min={0.4} max={40} onChange={(span) => set({ span })} />
          </Field>
        )}
        {bipole && (
          <Field label={t("field.poles")} inline>
            <Select<PoleSpec | "none">
              label={t("field.poles")}
              value={el.poles || "none"}
              onChange={(v) => set({ poles: v === "none" ? undefined : v })}
              options={[
                { value: "none", label: t("common.none") },
                ...POLES.map((p) => ({ value: p.value, label: <PoleSample spec={p.value} /> })),
              ]}
            />
          </Field>
        )}
      </Section>

      {bipole && (
        <Disclosure title={t("field.vi")} open={!!el.voltage || !!el.current}>
          <Annotation symbol="v" defaultSide="below" value={el.voltage} onChange={(voltage) => set({ voltage })} />
          <Annotation symbol="i" defaultSide="above" value={el.current} onChange={(current) => set({ current })} />
        </Disclosure>
      )}

      {!!sym?.options?.length && (
        <Section title={t("field.options")}>
          {sym.options.map((o) => {
            const key = OPTION_KEYS[o.key];
            return o.type === "boolean" ? (
              <Switch
                key={o.key}
                label={key ? t(key) : o.label}
                checked={(el.options?.[o.key] ?? o.defaultValue) === true}
                onChange={(on) => set({ options: { ...el.options, [o.key]: on } })}
              />
            ) : null;
          })}
          <p className="field-hint">{t("field.optionsHint")}</p>
        </Section>
      )}

      <Section>
        <Field label={t("field.style")}>
          <Segmented
            size="sm"
            label={t("field.style")}
            value={el.styleVariant ?? "inherit"}
            onChange={(v) => set({ styleVariant: v })}
            options={[
              { value: "inherit", label: t("standard.inherit") },
              { value: "american", label: t("standard.american") },
              { value: "european", label: t("standard.european") },
            ]}
          />
        </Field>
        <ColorField value={el.color} onChange={(color) => set({ color })} />
      </Section>
    </>
  );
}

function PoleSample({ spec }: { spec: PoleSpec }) {
  const [a, b] = spec.split("-");
  const end = (mark: string | undefined, x: number) =>
    mark ? <circle cx={x} cy={6} r={2.6} fill={mark === "*" ? "currentColor" : "var(--panel)"} stroke="currentColor" strokeWidth={1.2} /> : null;
  return (
    <svg width={44} height={12} aria-label={spec} role="img">
      <path d="M4 6H40" stroke="currentColor" strokeWidth={1.2} />
      {end(a, 4)}
      {end(b, 40)}
    </svg>
  );
}

function SwapButton({ el, category }: { el: ComponentElement; category: Parameters<typeof searchSymbols>[1] }) {
  const t = useT();
  return (
    <Popover
      align="end"
      label={t("swap.title")}
      className="swap"
      trigger={(p) => (
        <button type="button" className="icon-btn boxed" aria-label={t("swap.title")} data-tip={t("swap.title")} {...p}>
          <ArrowLeftRight size={15} strokeWidth={1.6} />
        </button>
      )}
    >
      {(close) => (
        <SwapList
          category={category}
          current={el.symbolId}
          onPick={(id) => {
            setDoc(swapSymbol(editor.get().doc, el.id, id));
            close();
          }}
        />
      )}
    </Popover>
  );
}

function SwapList({ category, current, onPick }: { category: Parameters<typeof searchSymbols>[1]; current: string; onPick: (id: string) => void }) {
  const t = useT();
  const lang = useLang();
  const standard = useStore(editor, (s) => s.doc.settings.standard);
  const [query, setQuery] = useState("");
  // Without a query, the likely swaps: other parts of the same family.
  const list = query.trim() ? searchSymbols(query) : searchSymbols("", category);
  return (
    <>
      <TextInput autoFocus label={t("palette.search")} placeholder={t("palette.search")} value={query} onChange={setQuery} />
      <div className="swap-list">
        {list.map((s) => (
          <button key={s.id} type="button" aria-pressed={s.id === current} onClick={() => onPick(s.id)}>
            <SymbolIcon sym={s} standard={standard} />
            <span>{symbolName(s, lang)}</span>
          </button>
        ))}
        {!list.length && <p className="palette-none">{t("palette.none", { q: query.trim() })}</p>}
      </div>
    </>
  );
}

// Wire ---------------------------------------------------------------------------------

type Pole = "none" | "circ" | "ocirc";

function WirePanel({ el }: { el: WireElement }) {
  const t = useT();
  const set = (patch: Partial<WireElement>) => edit(el, patch);
  const pole = (label: string, value: Pole | undefined, onChange: (v: Pole) => void) => (
    <Field label={label} inline>
      <Segmented
        size="sm"
        label={label}
        value={value ?? "none"}
        onChange={onChange}
        options={(["none", "circ", "ocirc"] as const).map((v) => ({
          value: v,
          name: t(`pole.${v}`),
          tip: t(`pole.${v}`),
          label:
            v === "none" ? (
              <span aria-hidden="true">–</span>
            ) : (
              <svg width={10} height={10} aria-hidden="true">
                <circle cx={5} cy={5} r={3.2} fill={v === "circ" ? "currentColor" : "none"} stroke="currentColor" strokeWidth={1.3} />
              </svg>
            ),
        }))}
      />
    </Field>
  );
  return (
    <>
      <Header title={t("kind.wire")} />
      <Section>
        <Field label={t("field.line")} inline>
          <Segmented size="sm" label={t("field.line")} value={el.style ?? "solid"} onChange={(style) => set({ style })} options={styleOptions(t, ["solid", "dashed", "dotted"] as const)} />
        </Field>
        <StrokeWidth value={el.strokeWidth} onChange={(strokeWidth) => set({ strokeWidth })} />
        {pole(t("field.startPole"), el.startPole, (startPole) => set({ startPole }))}
        {pole(t("field.endPole"), el.endPole, (endPole) => set({ endPole }))}
      </Section>
      <Section>
        <Field label={t("field.net")}>
          <TextInput mono label={t("field.net")} value={el.label?.text ?? ""} placeholder="V_{in}" onChange={(v) => set({ label: v ? { ...el.label, text: v } : undefined })} />
        </Field>
        {el.label && (
          <>
            <SideSelect value={el.label.position ?? "above"} onChange={(position) => set({ label: { ...el.label!, position } })} />
            <Field label={t("field.along")} inline>
              <Slider label={t("field.along")} min={0.05} max={0.95} step={0.05} value={el.label.t ?? 0.5} onChange={(v) => set({ label: { ...el.label!, t: v } })} />
            </Field>
          </>
        )}
        <Annotation symbol="i" defaultSide="above" value={el.currentArrow} onChange={(currentArrow) => set({ currentArrow })} />
      </Section>
      <Section>
        <ColorField value={el.color} onChange={(color) => set({ color })} />
      </Section>
    </>
  );
}

function SideSelect({ value, onChange }: { value: "above" | "below" | "left" | "right"; onChange: (v: "above" | "below" | "left" | "right") => void }) {
  const t = useT();
  return (
    <Field label={t("field.labelPos")} inline>
      <Select
        label={t("field.labelPos")}
        value={value}
        onChange={onChange}
        options={(["above", "below", "left", "right"] as const).map((v) => ({ value: v, label: t(`pos.${v}`) }))}
      />
    </Field>
  );
}

// Arrow --------------------------------------------------------------------------------

const TIPS: readonly ArrowTip[] = ["none", "stealth", "latex", "open", "bar", "dot"];

function CurvePanel({ el }: { el: CurveArrowElement }) {
  const t = useT();
  const set = (patch: Partial<CurveArrowElement>) => edit(el, patch);
  const tip = (label: string, value: ArrowTip, onChange: (v: ArrowTip) => void) => (
    <Field label={label} inline>
      <Select label={label} value={value} onChange={onChange} options={TIPS.map((v) => ({ value: v, label: t(`tip.${v}`) }))} />
    </Field>
  );
  return (
    <>
      <Header title={t("kind.arrow")} />
      <Section>
        <Segmented
          size="sm"
          label={t("arrow.mode")}
          value={el.curved ? "curved" : "straight"}
          onChange={(v) => setDoc(replaceElement(editor.get().doc, setCurved(el, v === "curved")))}
          options={[
            { value: "curved", label: t("arrow.curved") },
            { value: "straight", label: t("arrow.straight") },
          ]}
        />
        {tip(t("field.startTip"), el.startArrow, (startArrow) => set({ startArrow }))}
        {tip(t("field.endTip"), el.endArrow, (endArrow) => set({ endArrow }))}
        <Field label={t("field.line")} inline>
          <Segmented size="sm" label={t("field.line")} value={el.style} onChange={(style) => set({ style })} options={styleOptions(t, ["solid", "dashed", "dotted"] as const)} />
        </Field>
        <StrokeWidth value={el.strokeWidth} onChange={(strokeWidth) => set({ strokeWidth })} />
      </Section>
      <Section>
        <Field label={t("field.label")}>
          <TextInput mono label={t("field.label")} value={el.label ?? ""} placeholder="$A_v = -R_f/R_1$" onChange={(v) => set({ label: orNone(v) })} />
        </Field>
        <SideSelect value={el.labelPos ?? "above"} onChange={(labelPos) => set({ labelPos })} />
        <Field label={t("field.along")} inline>
          <Slider label={t("field.along")} min={0.1} max={0.9} step={0.05} value={el.labelT ?? 0.5} onChange={(labelT) => set({ labelT })} />
        </Field>
      </Section>
      <Section>
        <ColorField value={el.color} onChange={(color) => set({ color })} />
      </Section>
    </>
  );
}

// Shape --------------------------------------------------------------------------------

function ShapePanel({ el }: { el: ShapeElement }) {
  const t = useT();
  const set = (patch: Partial<ShapeElement>) => edit(el, patch);
  const filled = !!el.fill && el.fill !== "none";
  const size = (label: MessageKey, key: "width" | "height") => (
    <Field label={t(label)} inline>
      <NumberInput
        label={t(label)}
        value={el[key]}
        unit="cm"
        step={0.5}
        min={0.1}
        max={100}
        onChange={(v) => set(el.shape === "circle" ? { width: v, height: v } : { [key]: v })}
      />
    </Field>
  );
  return (
    <>
      <Header title={t(el.shape === "polygon" ? "shape.polygon" : el.shape === "rect" ? "shape.box" : `shape.${el.shape}`)} />
      <Section>
        {el.shape !== "polygon" && (
          <>
            <Segmented
              size="sm"
              label={t("shape.type")}
              value={el.shape}
              onChange={(shape) => set({ shape, ...(shape === "circle" ? { height: el.width } : {}) })}
              options={[
                { value: "rect", label: t("shape.box") },
                { value: "circle", label: t("shape.circle") },
                { value: "ellipse", label: t("shape.ellipse") },
              ]}
            />
            {el.shape === "circle" ? size("field.diameter", "width") : (
              <>
                {size("field.width", "width")}
                {size("field.height", "height")}
              </>
            )}
          </>
        )}
        {el.shape === "rect" && (
          <Field label={t("field.radius")} inline>
            <NumberInput label={t("field.radius")} value={el.cornerRadius ?? 0} unit="cm" step={0.05} min={0} max={Math.min(el.width, el.height) / 2} onChange={(v) => set({ cornerRadius: v || undefined })} />
          </Field>
        )}
      </Section>
      <Section>
        <Field label={t("field.line")} inline>
          <Segmented size="sm" label={t("field.line")} value={el.stroke} onChange={(stroke) => set({ stroke })} options={styleOptions(t, ["solid", "dashed", "dotted", "none"] as const)} />
        </Field>
        <StrokeWidth value={el.strokeWidth} onChange={(strokeWidth) => set({ strokeWidth })} />
        <Switch label={t("field.fill")} checked={filled} onChange={(on) => set(on ? { fill: el.color ?? "#808080", fillOpacity: el.fillOpacity ?? 0.1 } : { fill: undefined, fillOpacity: undefined })} />
        {filled && (
          <Field label={t("field.opacity")} inline>
            <Slider label={t("field.opacity")} min={0.05} max={1} step={0.05} value={el.fillOpacity ?? 1} onChange={(fillOpacity) => set({ fillOpacity })} />
          </Field>
        )}
      </Section>
      <Section>
        <Field label={t("field.label")}>
          <TextInput label={t("field.label")} value={el.label ?? ""} placeholder={t("shape.labelHint")} onChange={(v) => set({ label: orNone(v) })} />
        </Field>
        <Field label={t("field.labelPos")} inline>
          <Select
            label={t("field.labelPos")}
            value={el.labelPos ?? "center"}
            onChange={(labelPos) => set({ labelPos })}
            options={(["top-left", "top", "center", "bottom"] as const).map((v) => ({ value: v, label: t(`pos.${v}`) }))}
          />
        </Field>
        <ColorField value={el.color} onChange={(color) => set({ color, ...(filled ? { fill: color ?? "#808080" } : {}) })} />
      </Section>
    </>
  );
}

// Text ---------------------------------------------------------------------------------

function TextPanel({ el }: { el: TextElement }) {
  const t = useT();
  const set = (patch: Partial<TextElement>) => edit(el, patch);
  return (
    <>
      <Header title={t("kind.text")} />
      <Section>
        <Field label={t("field.text")}>
          <TextInput multiline mono label={t("field.text")} value={el.text} onChange={(text) => set({ text })} />
        </Field>
        <div className="math-preview">
          <MathText>{el.text}</MathText>
        </div>
        <Field label={t("field.size")} inline>
          <Segmented
            size="sm"
            label={t("field.size")}
            value={el.fontSize ?? "md"}
            onChange={(fontSize) => set({ fontSize })}
            options={(["xs", "sm", "md", "lg", "xl"] as const).map((v) => ({ value: v, label: v.toUpperCase() }))}
          />
        </Field>
        <Field label={t("field.align")} inline>
          <Segmented
            size="sm"
            label={t("field.align")}
            value={el.align ?? "center"}
            onChange={(align) => set({ align })}
            options={[
              { value: "left", label: t("pos.left") },
              { value: "center", label: t("pos.center") },
              { value: "right", label: t("pos.right") },
            ]}
          />
        </Field>
        <Field label={t("field.angle")} inline>
          <NumberInput label={t("field.angle")} value={el.rotation ?? 0} unit="°" step={15} digits={1} onChange={(v) => set({ rotation: v % 360 || undefined })} />
        </Field>
        <Switch label={t("field.framed")} checked={!!el.framed} onChange={(framed) => set({ framed: framed || undefined })} />
      </Section>
      <Section>
        <ColorField value={el.color} onChange={(color) => set({ color })} />
      </Section>
    </>
  );
}

function JunctionPanel({ el }: { el: JunctionElement }) {
  const t = useT();
  return (
    <>
      <Header title={t("kind.junction")} />
      <Section>
        <Switch label={t("field.filled")} checked={el.filled !== false} onChange={(filled) => edit(el, { filled })} />
      </Section>
    </>
  );
}

// Several, none ---------------------------------------------------------------------------

function ManyPanel({ items }: { items: SchematicElement[] }) {
  const t = useT();
  const colors = new Set(items.map((e) => ("color" in e ? e.color : undefined)));
  return (
    <>
      <Header title={t("many.title", { n: items.length })} />
      <Section>
        <TransformRow />
        <ColorField
          value={colors.size === 1 ? [...colors][0] : "mixed"}
          onChange={(color) => {
            const ids = new Set(items.map((e) => e.id));
            const { doc } = editor.get();
            setDoc({ ...doc, elements: doc.elements.map((e) => (ids.has(e.id) && e.kind !== "junction" ? { ...e, color } : e)) });
          }}
        />
      </Section>
    </>
  );
}

function DocumentPanel() {
  const t = useT();
  const lang = useLang();
  const doc = useStore(editor, (s) => s.doc);
  const s = doc.settings;
  const parts = doc.elements.filter((e) => e.kind === "component").length;
  const wires = doc.elements.filter((e) => e.kind === "wire").length;
  return (
    <>
      <header className="insp-head">
        <h2>{t("doc.settings")}</h2>
      </header>
      <Section>
        <Field label={t("doc.name")}>
          <CommitInput label={t("doc.name")} value={doc.name} onCommit={renameDocument} />
        </Field>
        <Field label={t("doc.standard")}>
          <Segmented
            size="sm"
            label={t("doc.standard")}
            value={s.standard}
            onChange={(standard) => patchSettings({ standard })}
            options={[
              { value: "american", label: t("standard.american") },
              { value: "european", label: t("standard.european") },
            ]}
          />
        </Field>
        <Field label={t("grid.step")} inline>
          <NumberInput label={t("grid.step")} value={s.gridSize} unit="cm" step={0.05} min={0.05} max={2} onChange={(gridSize) => patchSettings({ gridSize }, "grid")} />
        </Field>
        <Field label={t("doc.scale")} inline>
          <NumberInput label={t("doc.scale")} value={s.scale} unit="×" step={0.1} min={0.1} max={5} onChange={(scale) => patchSettings({ scale }, "scale")} />
        </Field>
        <Switch label={t("grid.show")} checked={s.showGrid} onChange={(showGrid) => patchSettings({ showGrid })} />
      </Section>
      <Section>
        <Field label={t("doc.preamble")} hint={t("doc.preambleHint")}>
          <TextInput
            multiline
            mono
            label={t("doc.preamble")}
            value={s.preambleExtra ?? ""}
            placeholder="\usepackage{siunitx}"
            onChange={(v) => patchSettings({ preambleExtra: orNone(v) }, "preamble")}
          />
        </Field>
      </Section>
      <Section>
        <dl className="facts">
          <div>
            <dt>{t("doc.parts")}</dt>
            <dd>{parts}</dd>
          </div>
          <div>
            <dt>{t("doc.wires")}</dt>
            <dd>{wires}</dd>
          </div>
        </dl>
      </Section>
      <Section title={t("templates.title")}>
        <div className="template-quick">
          {TEMPLATES.map((tpl) => (
            <button key={tpl.id} type="button" onClick={() => loadTemplate(tpl)}>
              {lang === "es" ? tpl.nameEs : tpl.name}
            </button>
          ))}
        </div>
      </Section>
    </>
  );
}
