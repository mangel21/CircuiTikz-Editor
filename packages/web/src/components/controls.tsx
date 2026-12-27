import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useDismiss, useFloating } from "./Popover";

// Segmented --------------------------------------------------------------------

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  /** Accessible name when the label is an icon or a symbol. */
  name?: string;
  tip?: string;
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  size = "md",
}: {
  options: readonly SegmentOption<T>[];
  value: T | "";
  onChange: (value: T) => void;
  label: string;
  size?: "sm" | "md";
}) {
  return (
    <div className={`segmented ${size}`} role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          aria-label={o.name ?? o.tip}
          data-tip={o.tip}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// Select -----------------------------------------------------------------------

export function Select<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly { value: T; label: ReactNode }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const id = useId();
  const refs = useFloating(open, {});
  useDismiss(open, refs, () => setOpen(false));
  const current = options.find((o) => o.value === value);

  useEffect(() => {
    if (open) refs.panel.current?.focus();
  }, [open, refs.panel]);

  const show = () => {
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };
  const pick = (i: number) => {
    const o = options[i];
    if (o) onChange(o.value);
    setOpen(false);
    refs.trigger.current?.focus();
  };
  const onKey = (e: KeyboardEvent) => {
    const last = options.length - 1;
    const to = { ArrowDown: Math.min(last, active + 1), ArrowUp: Math.max(0, active - 1), Home: 0, End: last }[e.key];
    if (to !== undefined) setActive(to);
    else if (e.key === "Enter" || e.key === " ") pick(active);
    else if (e.key === "Tab") setOpen(false);
    else return;
    if (e.key !== "Tab") e.preventDefault();
    e.stopPropagation();
  };

  return (
    <>
      <button
        ref={refs.trigger}
        type="button"
        className="select"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? id : undefined}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            show();
          }
        }}
      >
        <span>{current?.label}</span>
        <ChevronDown size={14} strokeWidth={1.6} />
      </button>
      {open &&
        createPortal(
          <div
            ref={refs.panel}
            id={id}
            role="listbox"
            tabIndex={-1}
            aria-label={label}
            aria-activedescendant={`${id}-${active}`}
            className="popover listbox"
            data-floating
            data-ui
            data-depth="2"
            style={{ minWidth: refs.trigger.current?.offsetWidth }}
            onKeyDown={onKey}
          >
            {options.map((o, i) => (
              <div
                key={o.value}
                id={`${id}-${i}`}
                role="option"
                aria-selected={o.value === value}
                data-active={i === active || undefined}
                onPointerEnter={() => setActive(i)}
                onClick={() => pick(i)}
              >
                <span>{o.label}</span>
                {o.value === value && <Check size={14} strokeWidth={1.6} />}
              </div>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}

// Fields -----------------------------------------------------------------------

export function Field({ label, children, hint, inline }: { label: string; children: ReactNode; hint?: string; inline?: boolean }) {
  return (
    <div className={inline ? "field field-inline" : "field"}>
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </div>
  );
}

/** Text that writes through on every keystroke; the store folds the burst into one undo step. */
export function TextInput({
  value,
  onChange,
  label,
  mono,
  placeholder,
  multiline,
  autoFocus,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  mono?: boolean;
  placeholder?: string;
  multiline?: boolean;
  autoFocus?: boolean;
}) {
  const shared = {
    className: `input${mono ? " mono" : ""}`,
    value,
    placeholder,
    autoFocus,
    "aria-label": label,
    spellCheck: false,
    autoComplete: "off",
  };
  return multiline ? (
    <textarea {...shared} rows={3} onChange={(e) => onChange(e.target.value)} />
  ) : (
    <input {...shared} onChange={(e) => onChange(e.target.value)} />
  );
}

/** Text that must stay valid (a name that cannot be empty): applies on Enter or blur, reverts on Escape. */
export function CommitInput({
  value,
  onCommit,
  label,
  mono,
  className = "input",
}: {
  value: string;
  onCommit: (value: string) => void;
  label: string;
  mono?: boolean;
  className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const cancel = useRef(false);
  return (
    <input
      className={`${className}${mono ? " mono" : ""}`}
      aria-label={label}
      spellCheck={false}
      autoComplete="off"
      value={draft ?? value}
      onFocus={() => setDraft(value)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        const next = draft?.trim();
        if (!cancel.current && next && next !== value) onCommit(next);
        cancel.current = false;
        setDraft(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") cancel.current = true;
        if (e.key === "Enter" || e.key === "Escape") {
          e.stopPropagation();
          e.currentTarget.blur();
        }
      }}
    />
  );
}

const trim = (v: number, digits: number) => String(Number(v.toFixed(digits)));

export function NumberInput({
  value,
  onChange,
  label,
  unit,
  step = 0.5,
  min = -Infinity,
  max = Infinity,
  digits = 3,
}: {
  value: number;
  onChange: (value: number) => void;
  label: string;
  unit?: string;
  step?: number;
  min?: number;
  max?: number;
  digits?: number;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const cancel = useRef(false);
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  const commit = () => {
    const v = Number((draft ?? "").replace(",", "."));
    if (!cancel.current && draft?.trim() && Number.isFinite(v) && clamp(v) !== value) onChange(clamp(v));
    cancel.current = false;
    setDraft(null);
  };
  return (
    <span className="number">
      <input
        className="input mono"
        inputMode="decimal"
        aria-label={label}
        value={draft ?? trim(value, digits)}
        onFocus={(e) => {
          setDraft(trim(value, digits));
          e.currentTarget.select();
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const base = Number((draft ?? "").replace(",", "."));
            const next = clamp((Number.isFinite(base) ? base : value) + (e.key === "ArrowUp" ? step : -step));
            setDraft(trim(next, digits));
            onChange(Number(next.toFixed(digits)));
          } else if (e.key === "Enter" || e.key === "Escape") {
            if (e.key === "Escape") cancel.current = true;
            e.stopPropagation();
            e.currentTarget.blur();
          }
        }}
      />
      {unit && <i>{unit}</i>}
    </span>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (checked: boolean) => void; label: string }) {
  return (
    <label className="switch">
      <span>{label}</span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export function Slider({
  value,
  onChange,
  label,
  min,
  max,
  step,
}: {
  value: number;
  onChange: (value: number) => void;
  label: string;
  min: number;
  max: number;
  step: number;
}) {
  return (
    <span className="slider">
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ "--fill": `${((value - min) / (max - min)) * 100}%` } as CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <output>{value.toFixed(2)}</output>
    </span>
  );
}
