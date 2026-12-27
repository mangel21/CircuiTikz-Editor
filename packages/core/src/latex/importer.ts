import type {
  ArrowTip,
  ComponentElement,
  CurrentAnnotation,
  LatexImportResult,
  LineStyle,
  Point,
  PoleSpec,
  ShapeElement,
  StandardStyle,
  TextElement,
  WireElement,
  WireVertex,
} from "../types.js";
import {
  boundsOf,
  createEmptyDocument,
  distance,
  generateId,
  getComponentPins,
  nextDesignator,
  projectSegment,
  resolvePinRef,
  roundCoord,
} from "../geometry.js";
import { getSymbol, getSymbolByTikz, SYMBOLS } from "../symbols/catalog.js";

// CircuiTikZ has distinct case-sensitive names such as VCo (varactor) and vco.
const exactTokens = new Map(SYMBOLS.map((symbol) => [symbol.tikzAmerican, symbol]));
function lookupToken(token: string) {
  return exactTokens.get(token) ?? getSymbolByTikz(token);
}

// Balanced groups keep commas in math, coordinates and arrow options intact.
function splitTop(s: string, separator = ",") {
  const parts: string[] = [];
  let depth = 0,
    start = 0,
    math = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (ch === "\\") {
      i++;
      continue;
    }
    if (ch === "$") math = !math;
    if (math) continue;
    if ("[{(".includes(ch)) depth++;
    else if ("]})".includes(ch)) depth--;
    else if (!depth && ch === separator) {
      parts.push(s.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(s.slice(start).trim());
  return parts.filter(Boolean);
}

class Cursor {
  constructor(public rest: string) {
    this.rest = rest.trim();
  }
  take(pattern: RegExp) {
    const m = pattern.exec(this.rest);
    if (!m || m.index !== 0) return "";
    this.rest = this.rest.slice(m[0].length).trimStart();
    return m[0];
  }
  group(open: string, required = true) {
    if (!this.rest.startsWith(open)) {
      if (required) throw new Error("Expected " + open + " near " + this.rest.slice(0, 40));
      return "";
    }
    const close = "]})"["[{(".indexOf(open)];
    let depth = 1,
      braces = 0;
    for (let i = 1; i < this.rest.length; i++) {
      const ch = this.rest[i];
      if (ch === "\\") {
        i++;
        continue;
      }
      if (open !== "{") {
        if (ch === "{") braces++;
        if (ch === "}") braces--;
        if (braces) continue;
      }
      if (ch === open) depth++;
      if (ch === close && --depth === 0) {
        const body = this.rest.slice(1, i).trim();
        this.rest = this.rest.slice(i + 1).trimStart();
        return body;
      }
    }
    throw new Error("Unclosed " + open + " group");
  }
  options() {
    return splitTop(this.group("[", false));
  }
}

function unbrace(s: string) {
  return s.startsWith("{") && s.endsWith("}") ? s.slice(1, -1) : s;
}
function value(opts: string[], key: string) {
  const pair = opts.find((o) => o.split("=")[0]!.trim() === key && o.includes("="));
  return pair === undefined ? undefined : unbrace(pair.slice(pair.indexOf("=") + 1).trim());
}
function num(s?: string, fallback = 0) {
  if (!s) return fallback;
  const n = Number.parseFloat(s);
  return Number.isFinite(n) ? n : fallback;
}
function length(s: string) {
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?\s*(cm|mm|pt)?$/i.test(s.trim()))
    throw new Error("Unsupported length " + s);
  return parseFloat(s) * (s.endsWith("mm") ? 0.1 : s.endsWith("pt") ? 2.54 / 72.27 : 1);
}
function style(o: string[]): LineStyle {
  return o.includes("dashed") ? "dashed" : o.includes("dotted") ? "dotted" : "solid";
}
function measure(o: string[], key: string) {
  const entry = o.find((s) => new RegExp("^" + key + "[<>^_]*\\s*=").test(s));
  if (!entry) return;
  const k = entry.split("=")[0]!;
  return {
    label: unbrace(entry.slice(entry.indexOf("=") + 1).trim()),
    position: k.includes("^") ? "above" : k.includes("_") ? "below" : undefined,
    direction: k.includes(">") ? ">" : k.includes("<") ? "<" : undefined,
  } as CurrentAnnotation;
}
function standard(o: string[]): StandardStyle | undefined {
  return o.includes("european") ? "european" : o.includes("american") ? "american" : undefined;
}
function arrow(o: string[]) {
  const tip = (s: string): ArrowTip => {
    if (s === "|") return "bar";
    if (/open/i.test(s)) return "open";
    if (/latex/i.test(s)) return "latex";
    if (/circle/i.test(s)) return "dot";
    return s ? "stealth" : "none";
  };
  const entry = o.find((s) =>
    /^(?:[<>|]|\{?(?:Stealth|Latex|Circle)(?:\[open\])?\}?)?-(?:[<>|]|\{?(?:Stealth|Latex|Circle)(?:\[open\])?\}?)?$/i.test(
      s,
    ),
  );
  const [a = "", b = ""] = (entry ?? "-").split("-");
  return { startArrow: tip(a), endArrow: tip(b) };
}

export function importFromLatex(tex: string): LatexImportResult {
  const warnings: string[] = [],
    colors = new Map<string, string>();
  const cleaned = tex
    .replace(/(?<!\\)%[^\n]*/g, "")
    .replace(/\\definecolor\{([^}]+)\}\{HTML\}\{([0-9a-f]{6})\}/gi, (_, name, hex) => {
      colors.set(name, "#" + hex);
      return "";
    });
  const env = cleaned.match(/\\begin\s*\{circuitikz\}([\s\S]*?)\\end\s*\{circuitikz\}/);
  const body = new Cursor(env?.[1] ?? cleaned);
  const settings = body.options();
  const doc = createEmptyDocument("Imported schematic", standard(settings) ?? "american");
  doc.settings.scale = num(value(settings, "scale"), 1);
  function paint(s?: string) {
    return s ? (colors.get(s) ?? s) : undefined;
  }
  function line(o: string[]) {
    const color = paint(
      value(o, "color") ?? o.find((s) => /^(red|blue|green|black|white|gray|orange|purple|teal)$/.test(s)),
    );
    const strokeWidth = num(value(o, "line width")) || undefined;
    return { color, strokeWidth };
  }
  function coord(c: Cursor, base: Point = { x: 0, y: 0 }): WireVertex {
    const rel = c.take(/^\+\+?/);
    const token = c.group("(");
    const parts = token.split(",");
    if (parts.length === 2) {
      return {
        x: roundCoord(length(parts[0]!) + (rel ? base.x : 0), 9),
        y: roundCoord(length(parts[1]!) + (rel ? base.y : 0), 9),
      };
    }
    const [componentId, pin = ""] = token.split(".");
    const p = resolvePinRef(doc, { componentId: componentId!, pin });
    if (!p) throw new Error("Unknown anchor (" + token + ")");
    return { x: p.x, y: p.y, pinRef: { componentId: p.componentId, pin: p.pin } };
  }
  function parseNode(c: Cursor) {
    const o = c.options(),
      name = c.group("(", false);
    if (!c.take(/^at\b/)) throw new Error("Missing node position");
    const { x, y } = coord(c);
    const text = c.group("{", false),
      rotation = num(value(o, "rotate"));
    if (o.includes("circ") || o.includes("ocirc")) {
      doc.elements.push({ kind: "junction", id: generateId("j"), x, y, filled: !o.includes("ocirc") });
      return;
    }
    const sym =
      o.includes("op amp") && o.includes("noinv input up")
        ? getSymbol("op_amp_pos_up")
        : o.includes("elmech")
          ? getSymbol(text === "M" ? "motor" : "generator")
          : o.includes("muxdemux")
            ? getSymbol("mux2")
            : o.map(getSymbolByTikz).find((s) => s?.placement === "node");
    if (sym) {
      const options: ComponentElement["options"] = {};
      for (const k of [
        "bulk",
        "bodydiode",
        "solderdot",
        "emptycircle",
        "nocircle",
        "photo",
        "noinv input up",
      ])
        if (o.includes(k)) options[k] = true;
      const labels = o.filter((s) => /^label\s*=/.test(s)).map((s) => value([s], "label")!);
      let mainLabel = labels[0]?.replace(/^[^:]+:/, "");
      let mainValue = labels[1]?.replace(/^[^:]+:/, "");
      let side = labels[0]?.split(":")[0];
      // Consume trailing caption nodes emitted by exportToLatex: `node[below] at (x,y) {$U_1$}`
      while (c.take(/^node\b/)) {
        const co = c.options();
        if (c.take(/^at\b/)) coord(c);
        const ct = c.group("{", false);
        if (!ct) continue;
        const cside = co.includes("above")
          ? "above"
          : co.includes("below")
            ? "below"
            : co.includes("left")
              ? "left"
              : co.includes("right")
                ? "right"
                : co.includes("anchor=center")
                  ? "center"
                  : undefined;
        const cleanVal = (s: string) =>
          s.replace(/^\{?\\footnotesize\s+([\s\S]*?)\}?$/, "$1").trim();
        if (!mainLabel) {
          const splitLines = ct.split("\\\\");
          if (splitLines.length >= 2) {
            mainLabel = splitLines[0]!.trim();
            mainValue = cleanVal(splitLines.slice(1).join("\\\\"));
          } else {
            mainLabel = ct;
          }
          if (cside) side = cside;
        } else if (!mainValue) {
          mainValue = cleanVal(ct);
        }
      }
      if (c.rest) warnings.push("Ignored trailing node tokens: " + c.rest.slice(0, 60));
      const designator = name || nextDesignator(doc, sym.prefix);
      doc.elements.push({
        kind: "component",
        id: generateId("c"),
        designator,
        symbolId: sym.id,
        x,
        y,
        rotation,
        options,
        mirrorX: num(value(o, "xscale")) === -1,
        mirrorY: num(value(o, "yscale")) === -1,
        scale: num(value(o, "scale"), 1),
        styleVariant: standard(o),
        ...line(o),
        label: mainLabel,
        value: mainValue,
        labelPos:
          side === "above"
            ? "top"
            : side === "below"
              ? "bottom"
              : side === "right" || side === "left" || side === "center"
                ? side
                : "auto",
      });
    } else {
      const sizes: Record<string, TextElement["fontSize"]> = {
        "\\scriptsize": "xs",
        "\\small": "sm",
        "\\normalsize": "md",
        "\\large": "lg",
        "\\Large": "xl",
      };
      const align = value(o, "align");
      const rawAnchor = value(o, "anchor");
      const anchor =
        rawAnchor === "west"
          ? "left"
          : rawAnchor === "east"
            ? "right"
            : rawAnchor === "north"
              ? "top"
              : rawAnchor === "south"
                ? "bottom"
                : undefined;
      doc.elements.push({
        kind: "text",
        id: generateId("text"),
        text: text.replace(/\\\\/g, "\n"),
        x,
        y,
        rotation,
        align: align === "left" || align === "right" ? align : "center",
        ...(anchor ? { anchor } : {}),
        fontSize: sizes[value(o, "font") ?? ""] ?? "md",
        framed: o.includes("draw"),
        color: line(o).color,
      });
    }
  }

  function parseDraw(c: Cursor) {
    const o = c.options(),
      tips = arrow(o),
      stroke = style(o);
    const isArrow = tips.startArrow !== "none" || tips.endArrow !== "none";
    let p = coord(c),
      base = p,
      wire: WireElement | undefined;
    const advance = () => {
      const single = /^\+(?!\+)/.test(c.rest);
      const q = coord(c, base);
      if (!single) base = q;
      return q;
    };
    function inline() {
      // A component or junction attached to a path is not a wire label.
      if (/^node\b/.test(c.rest)) {
        const probe = new Cursor(c.rest);
        probe.take(/^node\b/);
        if (probe.options().some((k) => getSymbolByTikz(k)?.placement === "node")) return;
      }
      if (!c.take(/^node\b/)) return;
      const opts = c.options();
      const at = c.take(/^at\b/) ? coord(c) : undefined;
      const text = c.group("{"),
        t = num(value(opts, "pos"), 0.5);
      const position = opts.includes("below")
        ? "below"
        : opts.includes("left")
          ? "left"
          : opts.includes("right")
            ? "right"
            : "above";
      return { text, t, at, position, anchor: value(opts, "anchor") } as const;
    }
    function shape(
      kind: ShapeElement["shape"],
      center: Point,
      width: number,
      height: number,
      points?: Point[],
    ) {
      const label = inline(),
        anchor = label?.anchor;
      doc.elements.push({
        kind: "shape",
        id: generateId("shape"),
        shape: kind,
        x: center.x,
        y: center.y,
        width,
        height,
        points,
        label: label?.text,
        labelPos:
          anchor === "north west"
            ? "top-left"
            : anchor === "north"
              ? "top"
              : anchor === "south"
                ? "bottom"
                : "center",
        rotation: num(value(o, "rotate around") ?? value(o, "rotate")),
        cornerRadius: num(value(o, "rounded corners")),
        stroke: value(o, "draw") === "none" ? "none" : stroke,
        ...line(o),
        fill: paint(value(o, "fill")),
        fillOpacity: value(o, "fill opacity") !== undefined ? num(value(o, "fill opacity")) : undefined,
      });
    }
    function consumePathNodes(atPt: Point) {
      while (c.take(/^node\b/)) {
        const no = c.options(),
          nname = c.group("(", false);
        const npos = c.take(/^at\b/) ? coord(c, base) : atPt;
        const ntext = c.group("{", false);
        if (no.includes("circ") || no.includes("ocirc")) {
          doc.elements.push({
            kind: "junction",
            id: generateId("j"),
            x: npos.x,
            y: npos.y,
            filled: !no.includes("ocirc"),
          });
          continue;
        }
        const nsym =
          no.includes("op amp") && no.includes("noinv input up")
            ? getSymbol("op_amp_pos_up")
            : no.includes("elmech")
              ? getSymbol(ntext === "M" ? "motor" : "generator")
              : no.includes("muxdemux")
                ? getSymbol("mux2")
                : no.map(getSymbolByTikz).find((s) => s?.placement === "node");
        if (nsym) {
          const designator = nname || nextDesignator(doc, nsym.prefix);
          doc.elements.push({
            kind: "component",
            id: generateId("c"),
            designator,
            symbolId: nsym.id,
            x: npos.x,
            y: npos.y,
            rotation: num(value(no, "rotate")),
            mirrorX: num(value(no, "xscale")) === -1,
            mirrorY: num(value(no, "yscale")) === -1,
            scale: num(value(no, "scale"), 1),
            styleVariant: standard(no),
            ...line(no),
            ...(ntext ? { label: ntext } : {}),
          });
        } else if (ntext) {
          doc.elements.push({
            kind: "text",
            id: generateId("text"),
            text: ntext.replace(/\\\\/g, "\n"),
            x: npos.x,
            y: npos.y,
            align: "center",
            fontSize: "md",
            framed: no.includes("draw"),
            color: line(no).color,
          });
        }
      }
    }
    consumePathNodes(p);
    if (!c.rest) return;
    if (c.take(/^rectangle\b/)) {
      const q = advance();
      shape("rect", { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, Math.abs(q.x - p.x), Math.abs(q.y - p.y));
      return;
    }
    const ellipse = c.take(/^(?:circle|ellipse)\b/);
    if (ellipse) {
      const sizes = c.options();
      const radii = sizes.length
        ? [value(sizes, "x radius") ?? value(sizes, "radius"), value(sizes, "y radius")]
        : c.group("(").split(/\s+and\s+/);
      const rx = length(radii[0] ?? "0"),
        ry = radii[1] ? length(radii[1]) : rx;
      shape(rx === ry ? "circle" : "ellipse", p, rx * 2, ry * 2);
      return;
    }
    if (/--\s*cycle\b/.test(c.rest)) {
      const pts = [p];
      while (c.take(/^--/)) {
        if (c.take(/^cycle\b/)) break;
        pts.push(advance());
      }
      const b = boundsOf(pts);
      shape("polygon", { x: b.minX + b.width / 2, y: b.minY + b.height / 2 }, b.width, b.height, pts);
      return;
    }
    while (c.rest) {
      const op = c.take(/^(?:to\b|--|\|-|-\||\.\.\s*controls\b)/);
      if (!op) throw new Error("Unsupported path near " + c.rest.slice(0, 45));
      const extra = op === "to" ? c.options() : [];
      const curved = op.startsWith("..");
      let c1 = p,
        c2: WireVertex | undefined;
      if (curved) {
        c1 = coord(c, p);
        if (c.take(/^and\b/)) c2 = coord(c, p);
        if (!c.take(/^\.\./)) throw new Error("Missing end of Bézier controls");
      }
      const before = inline();
      const q = advance();
      const poles = extra.find((t) => /^[o*]?-[o*]?$/.test(t)) as PoleSpec | undefined;
      // Support both `to[R, l=$R_1$]` and shorthand `to[R=$R_1$]` (skipping `short` & lowercase annotation keys `l/a/v/i/f/n/t`)
      let shorthandLabel: string | undefined;
      let sym = extra.includes("short")
        ? undefined
        : extra.map(lookupToken).find((s) => s?.placement === "bipole");
      if (!sym && !extra.includes("short")) {
        for (const tok of extra) {
          const eq = tok.indexOf("=");
          if (eq <= 0) continue;
          const key = tok.slice(0, eq).trim();
          if (/^[lavifnt][<>^_]*$/.test(key)) continue;
          const cand = lookupToken(key);
          if (cand?.placement === "bipole") {
            sym = cand;
            shorthandLabel = unbrace(tok.slice(eq + 1).trim());
            break;
          }
        }
      }
      const tag = before ?? (sym ? undefined : inline());
      if (sym) {
        const designator = value(extra, "n") ?? value(extra, "name") ?? nextDesignator(doc, sym.prefix);
        const l = measure(extra, "l");
        const rotation = roundCoord((Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI, 8);
        const vertical = Math.abs(q.y - p.y) > Math.abs(q.x - p.x);
        const positive = vertical ? q.y > p.y : q.x > p.x;
        const above = (l?.position === "above") === positive;
        doc.elements.push({
          kind: "component",
          id: generateId("c"),
          designator,
          symbolId: sym.id,
          x: (p.x + q.x) / 2,
          y: (p.y + q.y) / 2,
          rotation,
          span: distance(p, q),
          mirrorY: extra.includes("mirror"),
          styleVariant: standard(extra) ?? standard(o),
          scale: num(value(extra, "bipoles/length"), 1.4) / 1.4,
          label: l?.label ?? shorthandLabel,
          value: measure(extra, "a")?.label,
          labelPos: l?.position ? (vertical ? (above ? "left" : "right") : above ? "top" : "bottom") : "auto",
          voltage: measure(extra, "v"),
          current: measure(extra, "i"),
          poles,
          ...line([...extra, ...o]),
        });
        wire = undefined;
        consumePathNodes(q);
      } else if (curved || isArrow) {
        doc.elements.push({
          kind: "curve",
          id: generateId("curve"),
          start: p,
          end: q,
          c1,
          c2: c2 ?? (curved ? c1 : q),
          curved,
          ...tips,
          style: stroke,
          ...line(o),
          label: tag?.text,
          labelT: tag?.t,
          labelPos: tag?.position,
        });
        wire = undefined;
        consumePathNodes(q);
      } else {
        if (op === "to" && extra.length && !extra.includes("short"))
          throw new Error("Unknown bipole " + extra[0]);
        if (!wire) {
          wire = { kind: "wire", id: generateId("wire"), style: stroke, ...line(o), points: [p] };
          doc.elements.push(wire);
        }
        if (op === "|-" || op === "-|")
          wire.points.push(op === "|-" ? { x: p.x, y: q.y } : { x: q.x, y: p.y });
        wire.points.push(q);
        const [left, right] = (poles ?? "").split("-");
        if (left) wire.startPole = left === "o" ? "ocirc" : "circ";
        if (right) wire.endPole = right === "o" ? "ocirc" : "circ";
        const current = measure(extra, "i");
        if (current) wire.currentArrow = current;
        if (tag) {
          let t = tag.t;
          if (tag.at) {
            // Recover distance along the entire polyline, even for a label on an earlier leg.
            let total = 0,
              best = Infinity,
              offset = 0;
            for (let i = 1; i < wire.points.length; i++) {
              const a = wire.points[i - 1]!,
                b = wire.points[i]!,
                len = distance(a, b);
              const hit = projectSegment(tag.at, a, b);
              if (hit.distance < best) {
                best = hit.distance;
                offset = total + hit.t * len;
              }
              total += len;
            }
            if (total > 0) t = offset / total;
          }
          wire.label = { text: tag.text, position: tag.position, t };
        }
        consumePathNodes(q);
      }
      p = q;
    }
  }
  const statements = splitTop(body.rest, ";");
  // Define nodes first so references work even in fragments assembled out of order.
  for (const nodePass of [true, false]) {
    for (const stmt of statements) {
      const c = new Cursor(stmt);
      const isNode = !!c.take(/^\\node\b/);
      if (isNode !== nodePass) continue;
      try {
        if (isNode) parseNode(c);
        else if (c.take(/^\\draw\b/)) parseDraw(c);
        else warnings.push("Skipped unsupported statement: " + stmt.slice(0, 75));
      } catch (err) {
        warnings.push(
          (err instanceof Error ? err.message : "Invalid statement") + " in " + stmt.slice(0, 75),
        );
      }
    }
  }
  // Exported bipole endpoints are coordinates. Rebind only unambiguous exact matches.
  const terminals = doc.elements.flatMap((e) =>
    e.kind === "component" && getSymbol(e.symbolId)?.placement === "bipole"
      ? getComponentPins(e, doc.settings.standard).filter((p) => p.pin === "a" || p.pin === "b")
      : [],
  );
  for (const w of doc.elements) {
    if (w.kind !== "wire") continue;
    for (const v of w.points) {
      if (v.pinRef) continue;
      const matching = terminals.filter((p) => distance(p, v) < 1e-6);
      if (matching.length === 1) v.pinRef = { componentId: matching[0]!.componentId, pin: matching[0]!.pin };
    }
  }
  return { document: doc, warnings, importedCount: doc.elements.length };
}
