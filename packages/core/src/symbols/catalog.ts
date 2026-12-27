import type {
  ComponentElement,
  StandardStyle,
  SymbolCategory,
  SymbolDefinition,
  SymbolGraphic,
} from "../types.js";
import { GENERATED_SYMBOLS } from "./generated.js";

export interface SymbolCategoryMeta {
  id: SymbolCategory;
  label: string;
  labelEs: string;
}

export const SYMBOL_CATEGORIES: readonly SymbolCategoryMeta[] = [
  { id: "resistors", label: "Resistors", labelEs: "Resistencias" },
  { id: "capacitors", label: "Capacitors", labelEs: "Condensadores" },
  { id: "inductors", label: "Inductors", labelEs: "Inductores" },
  { id: "diodes", label: "Diodes & Power", labelEs: "Diodos y potencia" },
  { id: "sources", label: "Sources", labelEs: "Fuentes" },
  { id: "transistors", label: "Transistors", labelEs: "Transistores" },
  { id: "amplifiers", label: "Op-Amps & Analog", labelEs: "Operacionales y analógica" },
  { id: "logic", label: "Logic & Digital", labelEs: "Lógica y digital" },
  { id: "grounds", label: "Grounds & Ports", labelEs: "Masas y terminales" },
  { id: "switches", label: "Switches & Protection", labelEs: "Interruptores y protección" },
  { id: "meters", label: "Meters & Electromech", labelEs: "Instrumentos y máquinas" },
  { id: "transformers", label: "Transformers & Lines", labelEs: "Transformadores y líneas" },
  { id: "rf", label: "RF & Signal Blocks", labelEs: "RF y bloques de señal" },
] as const;

export const SYMBOLS: readonly SymbolDefinition[] = GENERATED_SYMBOLS;

const BY_ID = new Map<string, SymbolDefinition>();
const BY_TIKZ = new Map<string, SymbolDefinition>();

for (const sym of SYMBOLS) {
  BY_ID.set(sym.id, sym);
  BY_TIKZ.set(sym.tikzAmerican.toLowerCase(), sym);
  if (sym.tikzEuropean) {
    BY_TIKZ.set(sym.tikzEuropean.toLowerCase(), sym);
  }
}

// Common CircuiTikZ shorthand aliases for LaTeX importer and agent queries
const TIKZ_ALIASES: Record<string, string> = {
  resistor: "resistor",
  "american resistor": "resistor",
  "european resistor": "resistor",
  r: "resistor",
  vr: "var_resistor",
  pr: "potentiometer",
  c: "capacitor",
  capacitor: "capacitor",
  ec: "polar_capacitor",
  pc: "polar_capacitor",
  cc: "curved_capacitor",
  vc: "var_capacitor",
  l: "inductor",
  inductor: "inductor",
  "american inductor": "inductor",
  "european inductor": "inductor",
  "cute inductor": "cute_inductor",
  d: "diode",
  "empty diode": "diode",
  "full diode": "full_diode",
  zd: "zener",
  sd: "schottky",
  led: "led",
  pd: "photodiode",
  v: "vsource",
  vsource: "vsource",
  "american voltage source": "vsource",
  "european voltage source": "vsource",
  i: "isource",
  isource: "isource",
  "american current source": "isource",
  "european current source": "isource",
  sv: "svsource",
  si: "sisource",
  cv: "cvsource",
  ci: "cisource",
  "op amp": "op_amp",
  opamp: "op_amp",
  "fd op amp": "fd_op_amp",
  "inst amp": "inst_amp",
  "gm amp": "gm_amp",
  "plain amp": "plain_amp",
  "and port": "and_port",
  "ieee and port": "and_port",
  "european and port": "and_port",
  "nand port": "nand_port",
  "or port": "or_port",
  "nor port": "nor_port",
  "xor port": "xor_port",
  "xnor port": "xnor_port",
  "not port": "not_port",
  "buffer port": "buffer_port",
  nos: "spst_open",
  ncs: "spst_closed",
  switch: "spst_open",
  gnd: "ground",
  vdd: "vcc",
  vss: "vee",
};

export function getSymbol(id: string): SymbolDefinition | undefined {
  const direct = BY_ID.get(id);
  if (direct) return direct;
  const alias = TIKZ_ALIASES[id.toLowerCase()];
  return alias ? BY_ID.get(alias) : undefined;
}

export function getSymbolByTikz(token: string): SymbolDefinition | undefined {
  const clean = token.trim().toLowerCase();
  const direct = BY_TIKZ.get(clean);
  if (direct) return direct;
  const alias = TIKZ_ALIASES[clean];
  return alias ? BY_ID.get(alias) : undefined;
}

export function getEffectiveStandard(
  comp: Pick<ComponentElement, "styleVariant">,
  docStandard: StandardStyle,
): StandardStyle {
  if (comp.styleVariant === "american" || comp.styleVariant === "european") {
    return comp.styleVariant;
  }
  return docStandard;
}

export function getSymbolGraphic(
  symbol: SymbolDefinition,
  standard: StandardStyle,
): SymbolGraphic {
  if (standard === "european" && symbol.graphicEuropean) {
    return symbol.graphicEuropean;
  }
  return symbol.graphicAmerican;
}

export function getSymbolTikzToken(
  symbol: SymbolDefinition,
  standard: StandardStyle,
): string {
  if (standard === "european" && symbol.tikzEuropean) {
    return symbol.tikzEuropean;
  }
  return symbol.tikzAmerican;
}

export function searchSymbols(
  query: string,
  category?: SymbolCategory,
): SymbolDefinition[] {
  const q = query.trim().toLowerCase();
  const terms = q ? q.split(/\s+/).filter(Boolean) : [];
  const scored: { sym: SymbolDefinition; score: number }[] = [];

  for (const sym of SYMBOLS) {
    if (category && sym.category !== category) continue;
    if (terms.length === 0) {
      scored.push({ sym, score: 1 });
      continue;
    }

    const haystack = [
      sym.id,
      sym.name,
      sym.nameEs,
      sym.tikzAmerican,
      sym.tikzEuropean ?? "",
      sym.category,
      ...sym.keywords,
    ]
      .join(" ")
      .toLowerCase();

    if (!terms.every((t) => haystack.includes(t))) continue;

    let score = 10;
    const idLower = sym.id.toLowerCase();
    const nameLower = sym.name.toLowerCase();
    const nameEsLower = sym.nameEs.toLowerCase();
    const tikzLower = sym.tikzAmerican.toLowerCase();
    if (idLower === q || tikzLower === q || nameLower === q || nameEsLower === q) {
      score = 100;
    } else if (nameLower.startsWith(q) || nameEsLower.startsWith(q) || idLower.startsWith(q)) {
      score = 60;
    } else if (sym.keywords.some((k) => k === q)) {
      score = 45;
    }
    scored.push({ sym, score });
  }

  scored.sort((a, b) => b.score - a.score || a.sym.name.localeCompare(b.sym.name));
  return scored.map((s) => s.sym);
}
