import fs from "node:fs";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  buildPerpendicularCallout,
  computeFrameForElements,
  connectPinsInDocument,
  createEmptyDocument,
  exportToLatex,
  generateId,
  getComponentPins,
  getDocumentBounds,
  getEffectiveStandard,
  getElementVisualBounds,
  getSymbol,
  getSymbolGraphic,
  getTemplate,
  importFromLatex,
  moveComponentWithRubberBand,
  nextDesignator,
  normalizeSchematicDocument,
  renderSchematicToSvg,
  resolvePinRef,
  roundCoord,
  searchSymbols,
  SYMBOL_CATEGORIES,
  TEMPLATES,
  validateSchematic,
  type BoxEdge,
  type ComponentElement,
  type CurveArrowElement,
  type PinRef,
  type Point,
  type SchematicDocument,
  type SchematicElement,
  type ShapeElement,
  type SymbolCategory,
  type TextElement,
  type WireElement,
} from "@circuitikz-editor/core";
import { compileLatexPreview, svgToPngBuffer } from "./latexCompile.js";
import { SchematicSession, type SessionOptions } from "./session.js";

const PointSchema = z.object({
  x: z.number(),
  y: z.number(),
});

const PinRefSchema = z.object({
  componentId: z.string().describe("Component id or designator, e.g. 'U1', 'R1', 'M1'"),
  pin: z.string().describe("Pin id from get_symbol_info, e.g. 'a', 'b', '-', '+', 'out', 'G', 'D', 'S'"),
});

const EndpointSchema = z.union([PinRefSchema, PointSchema]);

const ArrowTipSchema = z.enum(["none", "stealth", "latex", "open", "bar", "dot"]);
const LineStyleSchema = z.enum(["solid", "dashed", "dotted"]);

const ALLOWED_SAVE_EXT: Record<"json" | "tex" | "svg" | "png", string[]> = {
  json: [".json", ".ctz.json"],
  tex: [".tex"],
  svg: [".svg"],
  png: [".png"],
};

function hasMatchingExt(filePath: string, allowed: string[]): boolean {
  const lower = filePath.toLowerCase();
  return allowed.some((ext) => lower.endsWith(ext));
}

function textJson(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

function findElementIndex(doc: SchematicDocument, idOrDesignator: string): number {
  const byId = doc.elements.findIndex((el) => el.id === idOrDesignator);
  if (byId >= 0) return byId;
  return doc.elements.findIndex(
    (el) => el.kind === "component" && el.designator === idOrDesignator,
  );
}

function uniqueElementId(doc: SchematicDocument, preferred: string): string {
  const used = new Set(doc.elements.map((e) => e.id));
  if (!used.has(preferred)) return preferred;
  let i = 2;
  while (used.has(`${preferred}_${i}`)) i++;
  return `${preferred}_${i}`;
}

function translateElementBy(el: SchematicElement, dx: number, dy: number): SchematicElement {
  const shiftPt = (p: Point): Point => ({ x: roundCoord(p.x + dx), y: roundCoord(p.y + dy) });
  switch (el.kind) {
    case "wire":
      return {
        ...el,
        points: el.points.map((v) => ({
          x: roundCoord(v.x + dx),
          y: roundCoord(v.y + dy),
        })),
      };
    case "curve":
      return {
        ...el,
        start: shiftPt(el.start),
        end: shiftPt(el.end),
        c1: shiftPt(el.c1),
        c2: shiftPt(el.c2),
      };
    case "shape":
      return {
        ...el,
        x: roundCoord(el.x + dx),
        y: roundCoord(el.y + dy),
        ...(el.points ? { points: el.points.map(shiftPt) } : {}),
      };
    default:
      return {
        ...el,
        x: roundCoord(el.x + dx),
        y: roundCoord(el.y + dy),
      };
  }
}

function computeBendControlPoints(
  start: Point,
  end: Point,
  bendCm: number,
): { c1: Point; c2: Point } {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  return {
    c1: {
      x: roundCoord(start.x + dx * 0.33 + nx * bendCm),
      y: roundCoord(start.y + dy * 0.33 + ny * bendCm),
    },
    c2: {
      x: roundCoord(start.x + dx * 0.67 + nx * bendCm),
      y: roundCoord(start.y + dy * 0.67 + ny * bendCm),
    },
  };
}

export function createCircuitikzMcpServer(options: SessionOptions = {}) {
  const session = new SchematicSession(options);
  const server = new McpServer({
    name: "circuitikz-editor",
    version: "2.0.0",
  });

  // 1. list_symbols
  server.tool(
    "list_symbols",
    "Search the 146 authentic LaTeX CircuiTikZ 1.8.2 symbols by keyword or category. Returns symbol ids, placement type, TikZ tokens, and pin names.",
    {
      query: z.string().optional().describe("Search text (English, Spanish, or TikZ token like 'op amp', 'nmos', 'zener', 'flipflop')"),
      category: z
        .enum(SYMBOL_CATEGORIES.map((c) => c.id) as [SymbolCategory, ...SymbolCategory[]])
        .optional(),
      limit: z.number().int().min(1).max(200).optional().default(40),
    },
    async ({ query, category, limit }) => {
      const matches = searchSymbols(query ?? "", category).slice(0, limit);
      return textJson({
        totalMatches: matches.length,
        categories: SYMBOL_CATEGORIES.map((c) => c.id),
        symbols: matches.map((s) => ({
          id: s.id,
          name: s.name,
          category: s.category,
          placement: s.placement,
          prefix: s.prefix,
          tikz: s.tikzAmerican,
          pins: s.graphicAmerican.pins.map((p) => p.id),
          hasEuropeanVariant: Boolean(s.graphicEuropean),
        })),
      });
    },
  );

  // 2. get_symbol_info
  server.tool(
    "get_symbol_info",
    "Get exact pin coordinates (in TikZ cm, y-up), outward pin exit directions, bounding box, options, and LaTeX syntax for a symbol.",
    {
      symbolId: z.string().describe("Symbol id or alias, e.g. 'op_amp', 'nmos', 'resistor', 'and_port'"),
      standard: z.enum(["american", "european"]).optional().default("american"),
    },
    async ({ symbolId, standard }) => {
      const sym = getSymbol(symbolId);
      if (!sym) {
        return textJson({ error: `Unknown symbol '${symbolId}'. Use list_symbols to search.` });
      }
      const g = getSymbolGraphic(sym, standard);
      return textJson({
        id: sym.id,
        name: sym.name,
        category: sym.category,
        placement: sym.placement,
        prefix: sym.prefix,
        tikz: standard === "european" && sym.tikzEuropean ? sym.tikzEuropean : sym.tikzAmerican,
        defaultSpan: sym.defaultSpan,
        bodyHalfWidth: g.bodyHalfWidth,
        viewBoxCm: g.viewBox,
        pins: g.pins,
        options: sym.options ?? [],
      });
    },
  );

  // 3. list_templates & load_template
  server.tool(
    "list_templates",
    "List built-in verified CircuiTikZ reference schematic templates (inverting op-amp, Sallen-Key filter, common-source NMOS, differential pair, RC low-pass, buck converter).",
    {},
    async () => {
      return textJson({
        templates: TEMPLATES.map((t) => ({
          id: t.id,
          name: t.name,
          category: t.category,
          description: t.description,
          elementCount: t.document.elements.length,
        })),
      });
    },
  );

  server.tool(
    "load_template",
    "Load a built-in verified schematic template into the active session (and live browser canvas if connected).",
    {
      templateId: z.string(),
    },
    async ({ templateId }) => {
      const tpl = getTemplate(templateId);
      if (!tpl) {
        return textJson({
          error: `Unknown template '${templateId}'. Available: ${TEMPLATES.map((t) => t.id).join(", ")}`,
        });
      }
      const { document, syncedWithBridge } = await session.setDocument(
        structuredClone(tpl.document),
      );
      return textJson({
        loaded: tpl.id,
        name: document.name,
        elements: document.elements.length,
        syncedWithBridge,
      });
    },
  );

  // 4. get_schematic
  server.tool(
    "get_schematic",
    "Read the active schematic document, bounding box, validation diagnostics, and optionally all resolved world pin coordinates and generated LaTeX.",
    {
      includePins: z.boolean().optional().default(true),
      includeLatex: z.boolean().optional().default(false),
    },
    async ({ includePins, includeLatex }) => {
      const { document, syncedWithBridge } = await session.getDocument();
      const pins = includePins
        ? document.elements
            .filter((el): el is ComponentElement => el.kind === "component")
            .map((comp) => ({
              componentId: comp.id,
              designator: comp.designator,
              symbolId: comp.symbolId,
              pins: getComponentPins(comp, document.settings.standard),
            }))
        : undefined;
      return textJson({
        syncedWithBridge,
        bounds: getDocumentBounds(document),
        diagnostics: validateSchematic(document),
        document,
        ...(pins ? { resolvedPins: pins } : {}),
        ...(includeLatex ? { latex: exportToLatex(document) } : {}),
      });
    },
  );

  // 5. new_schematic
  server.tool(
    "new_schematic",
    "Start a fresh empty schematic document.",
    {
      name: z.string().optional().default("Untitled Schematic"),
      standard: z.enum(["american", "european"]).optional().default("american"),
      gridSize: z.number().positive().optional().default(0.5),
    },
    async ({ name, standard, gridSize }) => {
      const doc = createEmptyDocument(name, standard);
      doc.settings.gridSize = gridSize;
      const { syncedWithBridge } = await session.setDocument(doc);
      return textJson({ ok: true, name, standard, gridSize, syncedWithBridge });
    },
  );

  // 6. set_schematic
  server.tool(
    "set_schematic",
    "Replace the entire active schematic with a declarative SchematicDocument JSON in one atomic call.",
    {
      document: z.record(z.unknown()),
    },
    async ({ document: rawDoc }) => {
      const normalized = normalizeSchematicDocument(rawDoc);
      if (!normalized.ok) {
        return textJson({ error: normalized.error });
      }
      const { syncedWithBridge } = await session.setDocument(normalized.document);
      return textJson({
        ok: true,
        elementCount: normalized.document.elements.length,
        droppedInvalidElements: normalized.dropped,
        diagnostics: validateSchematic(normalized.document),
        syncedWithBridge,
      });
    },
  );

  // 7. add_component
  server.tool(
    "add_component",
    "Place a CircuiTikZ component at (x, y) in TikZ cm (x right, y up), OR align one of its pins directly to a target coordinate or existing component pin via `placePin` (with optional `autoConnect: true`). Returns exact resolved world pin coordinates for immediate wiring.",
    {
      symbolId: z.string().describe("Symbol id from list_symbols (e.g. 'resistor', 'capacitor', 'op_amp', 'nmos', 'ground', 'vcc')"),
      x: z.number().optional().describe("Center X coordinate in TikZ cm (required unless placePin is given)"),
      y: z.number().optional().describe("Center Y coordinate in TikZ cm, positive is UP (required unless placePin is given)"),
      placePin: z
        .object({
          pin: z.string().describe("Pin id on the NEW component to position (e.g. 'in', 'a', 'b', 'G', 'S', '-')"),
          at: EndpointSchema.describe("Target coordinate {x, y} or existing pin {componentId, pin}"),
          dx: z.number().optional().default(0).describe("Optional horizontal offset in cm from `at`"),
          dy: z.number().optional().default(0).describe("Optional vertical offset in cm from `at`"),
          autoConnect: z
            .boolean()
            .optional()
            .default(false)
            .describe("When true and offset is non-zero, automatically route a wire from `at` to the new component's `pin`"),
        })
        .optional()
        .describe("Exact pin-based placement (computes center x,y automatically to sub-mm precision)"),
      id: z.string().optional(),
      designator: z.string().optional().describe("Reference designator / TikZ node name (e.g. 'R1', 'U1'). Auto-generated if omitted."),
      rotation: z.number().optional().default(0).describe("CCW rotation in degrees (0, 90, 180, 270, etc.)"),
      mirrorX: z.boolean().optional().default(false),
      mirrorY: z.boolean().optional().default(false),
      scale: z.number().positive().optional(),
      span: z.number().positive().optional().describe("Total pin-to-pin span in cm for bipoles (default 2.0)"),
      styleVariant: z.enum(["inherit", "american", "european"]).optional().default("inherit"),
      label: z.string().optional().describe("Primary label, e.g. 'R_1' or '$R_1$'"),
      value: z.string().optional().describe("Component value annotation, e.g. '10\\,\\mathrm{k}\\Omega'"),
      labelPos: z.enum(["auto", "top", "bottom", "left", "right", "center"]).optional(),
      voltage: z
        .object({
          label: z.string(),
          direction: z.enum([">", "<"]).optional(),
          position: z.enum(["above", "below"]).optional(),
        })
        .optional(),
      current: z
        .object({
          label: z.string(),
          direction: z.enum([">", "<"]).optional(),
          position: z.enum(["above", "below"]).optional(),
        })
        .optional(),
      poles: z.enum(["", "o-o", "*-*", "o-*", "*-o", "-o", "o-", "-*", "*-"]).optional(),
      options: z.record(z.union([z.boolean(), z.string(), z.number()])).optional(),
      color: z.string().optional(),
    },
    async (args) => {
      const sym = getSymbol(args.symbolId);
      if (!sym) {
        return textJson({ error: `Unknown symbol '${args.symbolId}'. Call list_symbols first.` });
      }
      if (!args.placePin && (args.x === undefined || args.y === undefined)) {
        return textJson({ error: "Provide either (x, y) coordinates or placePin." });
      }
      const { result, document, syncedWithBridge } = await session.mutate<
        { error: string } | { comp: ComponentElement; autoWire?: WireElement }
      >((doc) => {
        const designator = args.designator ?? nextDesignator(doc, sym.prefix);
        const id = uniqueElementId(doc, args.id ?? designator);
        const baseComp: ComponentElement = {
          id,
          kind: "component",
          symbolId: sym.id,
          designator,
          x: roundCoord(args.x ?? 0, 4),
          y: roundCoord(args.y ?? 0, 4),
          rotation: args.rotation,
          ...(args.mirrorX ? { mirrorX: true } : {}),
          ...(args.mirrorY ? { mirrorY: true } : {}),
          ...(args.scale !== undefined ? { scale: args.scale } : {}),
          ...(args.span !== undefined
            ? { span: args.span }
            : sym.placement === "bipole"
              ? { span: sym.defaultSpan ?? 2 }
              : {}),
          styleVariant: args.styleVariant,
          ...(args.label !== undefined ? { label: args.label } : {}),
          ...(args.value !== undefined ? { value: args.value } : {}),
          ...(args.labelPos !== undefined ? { labelPos: args.labelPos } : {}),
          ...(args.voltage !== undefined ? { voltage: args.voltage } : {}),
          ...(args.current !== undefined ? { current: args.current } : {}),
          ...(args.poles !== undefined ? { poles: args.poles } : {}),
          ...(args.options !== undefined ? { options: args.options } : {}),
          ...(args.color !== undefined ? { color: args.color } : {}),
        };

        if (args.placePin) {
          const protoPins = getComponentPins({ ...baseComp, x: 0, y: 0 }, doc.settings.standard);
          const myPin =
            protoPins.find((p) => p.pin === args.placePin!.pin) ??
            protoPins.find((p) => p.tikzAnchor === args.placePin!.pin);
          if (!myPin) {
            return {
              document: doc,
              result: {
                error: `Unknown pin '${args.placePin.pin}' on '${sym.id}'. Available pins: ${protoPins.map((p) => p.pin).join(", ")}`,
              },
            };
          }
          let targetPt: Point;
          if ("componentId" in args.placePin.at) {
            const resolved = resolvePinRef(doc, args.placePin.at);
            if (!resolved) {
              return {
                document: doc,
                result: {
                  error: `Cannot resolve target pin ${args.placePin.at.componentId}.${args.placePin.at.pin}.`,
                },
              };
            }
            targetPt = { x: resolved.x, y: resolved.y };
          } else {
            targetPt = args.placePin.at;
          }
          baseComp.x = roundCoord(targetPt.x + (args.placePin.dx ?? 0) - myPin.x, 4);
          baseComp.y = roundCoord(targetPt.y + (args.placePin.dy ?? 0) - myPin.y, 4);
        }

        let nextDoc: SchematicDocument = { ...doc, elements: [...doc.elements, baseComp] };
        let autoWire: WireElement | undefined;
        if (args.placePin?.autoConnect) {
          const placedPin = getComponentPins(baseComp, nextDoc.settings.standard).find(
            (p) => p.pin === args.placePin!.pin || p.tikzAnchor === args.placePin!.pin,
          );
          const targetPt =
            "componentId" in args.placePin.at
              ? resolvePinRef(nextDoc, args.placePin.at)
              : args.placePin.at;
          if (
            placedPin &&
            targetPt &&
            Math.hypot(placedPin.x - targetPt.x, placedPin.y - targetPt.y) > 1e-3
          ) {
            const conn = connectPinsInDocument(
              nextDoc,
              args.placePin.at as PinRef | Point,
              { componentId: baseComp.id, pin: placedPin.pin },
              { gridSize: nextDoc.settings.gridSize },
            );
            nextDoc = conn.document;
            autoWire = conn.wire;
          }
        }
        return {
          document: nextDoc,
          result: { comp: baseComp, ...(autoWire ? { autoWire } : {}) },
        };
      });
      if ("error" in result) return textJson(result);
      const pins = getComponentPins(result.comp, document.settings.standard);
      return textJson({
        added: result.comp,
        effectiveStandard: getEffectiveStandard(result.comp, document.settings.standard),
        pins,
        ...(result.autoWire ? { autoWire: result.autoWire } : {}),
        syncedWithBridge,
      });
    },
  );

  // 8. connect_pins
  server.tool(
    "connect_pins",
    "Route a clean pin-direction-aware orthogonal wire between two component pins or coordinates, automatically avoiding component bodies and preserving TikZ node anchor references. If both endpoints are already coincident (distance < 0.001 cm), skips creating a redundant zero-length wire.",
    {
      from: EndpointSchema.describe("Start pinRef {componentId, pin} or coordinate {x, y}"),
      to: EndpointSchema.describe("End pinRef {componentId, pin} or coordinate {x, y}"),
      mode: z.enum(["auto", "h", "v", "straight"]).optional().default("auto"),
      waypoints: z.array(PointSchema).optional(),
      stubLength: z.number().positive().optional(),
      style: LineStyleSchema.optional(),
      color: z.string().optional(),
      startPole: z.enum(["none", "circ", "ocirc"]).optional(),
      endPole: z.enum(["none", "circ", "ocirc"]).optional(),
      currentArrow: z
        .object({
          label: z.string(),
          direction: z.enum([">", "<"]).optional(),
          position: z.enum(["above", "below"]).optional(),
        })
        .optional(),
      label: z
        .object({
          text: z.string(),
          position: z.enum(["above", "below", "left", "right"]).optional(),
          t: z.number().min(0).max(1).optional(),
        })
        .optional(),
    },
    async (args) => {
      const { result, syncedWithBridge } = await session.mutate<
        { error: string } | { alreadyConnected: true; point: Point } | { wire: WireElement }
      >((doc) => {
        const resolveEnd = (ep: PinRef | Point): { point: Point } | { error: string } => {
          if (!("componentId" in ep)) return { point: ep };
          const p = resolvePinRef(doc, ep);
          if (p) return { point: { x: p.x, y: p.y } };
          const comp = doc.elements.find(
            (e): e is ComponentElement =>
              e.kind === "component" && (e.id === ep.componentId || e.designator === ep.componentId),
          );
          if (!comp) return { error: `Unknown component '${ep.componentId}'.` };
          const available = getComponentPins(comp, doc.settings.standard)
            .map((pin) => pin.pin)
            .join(", ");
          return {
            error: `Unknown pin '${ep.pin}' on '${comp.designator}'. Available pins: ${available}`,
          };
        };
        const a = resolveEnd(args.from as PinRef | Point);
        if ("error" in a) return { document: doc, result: a };
        const b = resolveEnd(args.to as PinRef | Point);
        if ("error" in b) return { document: doc, result: b };

        if (
          (!args.waypoints || args.waypoints.length === 0) &&
          Math.hypot(a.point.x - b.point.x, a.point.y - b.point.y) < 1e-3
        ) {
          return {
            document: doc,
            result: { alreadyConnected: true as const, point: a.point },
          };
        }

        const { document: nextDoc, wire: created } = connectPinsInDocument(
          doc,
          args.from as PinRef | Point,
          args.to as PinRef | Point,
          {
            mode: args.mode,
            waypoints: args.waypoints,
            stubLength: args.stubLength,
            gridSize: doc.settings.gridSize,
            style: args.style,
            color: args.color,
            label: args.label,
          },
        );
        if (args.startPole) created.startPole = args.startPole;
        if (args.endPole) created.endPole = args.endPole;
        if (args.currentArrow) created.currentArrow = args.currentArrow;
        return { document: nextDoc, result: { wire: created } };
      });
      return textJson({ ...result, syncedWithBridge });
    },
  );

  // 9. add_wire
  server.tool(
    "add_wire",
    "Add an explicit polyline wire with custom vertices (each vertex can optionally bind a pinRef).",
    {
      points: z
        .array(
          z.object({
            x: z.number(),
            y: z.number(),
            pinRef: PinRefSchema.optional(),
          }),
        )
        .min(2),
      style: LineStyleSchema.optional(),
      color: z.string().optional(),
      startPole: z.enum(["none", "circ", "ocirc"]).optional(),
      endPole: z.enum(["none", "circ", "ocirc"]).optional(),
      label: z
        .object({
          text: z.string(),
          position: z.enum(["above", "below", "left", "right"]).optional(),
          t: z.number().min(0).max(1).optional(),
        })
        .optional(),
    },
    async (args) => {
      const { result: wire, syncedWithBridge } = await session.mutate((doc) => {
        const created: WireElement = {
          id: uniqueElementId(doc, generateId("w")),
          kind: "wire",
          points: args.points,
          ...(args.style ? { style: args.style } : {}),
          ...(args.color ? { color: args.color } : {}),
          ...(args.startPole ? { startPole: args.startPole } : {}),
          ...(args.endPole ? { endPole: args.endPole } : {}),
          ...(args.label ? { label: args.label } : {}),
        };
        return {
          document: { ...doc, elements: [...doc.elements, created] },
          result: created,
        };
      });
      return textJson({ wire, syncedWithBridge });
    },
  );

  // 10. add_curved_arrow
  server.tool(
    "add_curved_arrow",
    "Add a precision curved (cubic Bezier) or straight arrow with customizable tips, line style, and LaTeX label. `start` and `end` accept either {x, y} coordinates or a component pinRef {componentId, pin}. Pass exact c1/c2 control points OR simply specify `bend` (cm perpendicular bow).",
    {
      start: EndpointSchema.describe("Start coordinate {x, y} or pinRef {componentId, pin}"),
      end: EndpointSchema.describe("End coordinate {x, y} or pinRef {componentId, pin}"),
      c1: PointSchema.optional(),
      c2: PointSchema.optional(),
      bend: z.number().optional().describe("Shorthand perpendicular bow in cm (+ bows left of start->end, - bows right)"),
      curved: z.boolean().optional(),
      startArrow: ArrowTipSchema.optional().default("none"),
      endArrow: ArrowTipSchema.optional().default("stealth"),
      style: LineStyleSchema.optional().default("solid"),
      strokeWidth: z.number().positive().optional(),
      color: z.string().optional(),
      label: z.string().optional(),
      labelPos: z.enum(["above", "below", "left", "right"]).optional().default("above"),
      labelT: z.number().min(0).max(1).optional().default(0.5),
    },
    async (args) => {
      const { result, syncedWithBridge } = await session.mutate<
        { error: string } | { curve: CurveArrowElement }
      >((doc) => {
        const resolvePt = (ep: PinRef | Point): Point | null => {
          if (!("componentId" in ep)) return ep;
          const p = resolvePinRef(doc, ep);
          return p ? { x: p.x, y: p.y } : null;
        };
        const startPt = resolvePt(args.start as PinRef | Point);
        const endPt = resolvePt(args.end as PinRef | Point);
        if (!startPt || !endPt) {
          return {
            document: doc,
            result: { error: "Could not resolve start or end pinRef for add_curved_arrow." },
          };
        }
        const isCurved =
          args.curved ?? Boolean(args.c1 || args.c2 || (args.bend !== undefined && args.bend !== 0));
        const computed = computeBendControlPoints(
          startPt,
          endPt,
          args.bend ?? (isCurved ? 0.6 : 0),
        );
        const created: CurveArrowElement = {
          id: uniqueElementId(doc, generateId("arr")),
          kind: "curve",
          start: startPt,
          end: endPt,
          c1: args.c1 ?? computed.c1,
          c2: args.c2 ?? computed.c2,
          curved: isCurved,
          startArrow: args.startArrow,
          endArrow: args.endArrow,
          style: args.style,
          ...(args.strokeWidth !== undefined ? { strokeWidth: args.strokeWidth } : {}),
          ...(args.color !== undefined ? { color: args.color } : {}),
          ...(args.label !== undefined ? { label: args.label } : {}),
          labelPos: args.labelPos,
          labelT: args.labelT,
        };
        return {
          document: { ...doc, elements: [...doc.elements, created] },
          result: { curve: created },
        };
      });
      return textJson({ ...result, syncedWithBridge });
    },
  );

  // 10b. add_callout (bounding-box-aware perpendicular-exit callout arrow + optional text)
  server.tool(
    "add_callout",
    "Create a crisp technical callout: places a positioned label (or uses an existing element via `fromElementId`) and draws a smooth curved arrow that attaches FLUSH (0 gap when framed: true) and exits STRICTLY PERPENDICULAR from the exact edge of the text box toward an unobstructed body edge (or pin) of the target component.",
    {
      text: z.string().optional().describe("Callout text / LaTeX label to create (omit if using fromElementId)"),
      at: PointSchema.optional().describe("Anchor position (x, y) in TikZ cm for the new callout text; its exiting edge locks mathematically to this coordinate in LaTeX, SVG, and Web"),
      fromElementId: z.string().optional().describe("Existing text, component, or shape id/designator to start the arrow from instead of creating new text"),
      target: z
        .union([
          z.object({
            componentId: z.string().describe("Target element id or component designator, e.g. 'M1', 'RG', 'Resr'"),
            pin: z.string().optional().describe("Optional specific pin id; omit to point cleanly at the component body"),
          }),
          PointSchema,
        ])
        .describe("Target component/element (or pin or coordinate) that the callout arrow points to"),
      exitEdge: z.enum(["auto", "left", "right", "top", "bottom"]).optional().default("auto").describe("Which edge of the text box the arrow exits perpendicularly from"),
      entryEdge: z.enum(["auto", "left", "right", "top", "bottom"]).optional().default("auto").describe("Which edge of the target body the arrow approaches perpendicularly"),
      gap: z.number().min(0).max(1).optional().default(0.14).describe("Clean standoff gap in cm from text box and target body"),
      curvature: z.number().min(0.2).max(1.0).optional().default(0.55).describe("Bezier handle tension (0.2 subtle, 0.55 smooth quarter-arc/S-curve, 0.9 dramatic)"),
      fontSize: z.enum(["xs", "sm", "md", "lg", "xl"]).optional().default("sm"),
      framed: z.boolean().optional().default(false).describe("Draw a crisp box around the callout text"),
      style: LineStyleSchema.optional().default("dashed"),
      startArrow: ArrowTipSchema.optional().default("none"),
      endArrow: ArrowTipSchema.optional().default("stealth"),
      color: z.string().optional(),
      strokeWidth: z.number().positive().optional(),
    },
    async (args) => {
      const { result, syncedWithBridge } = await session.mutate<
        { error: string } | { text?: TextElement; curve: CurveArrowElement }
      >((doc) => {
        const built = buildPerpendicularCallout(doc, {
          text: args.text,
          at: args.at,
          fromElementId: args.fromElementId,
          target: args.target as { componentId: string; pin?: string } | Point,
          exitEdge: args.exitEdge as "auto" | BoxEdge,
          entryEdge: args.entryEdge as "auto" | BoxEdge,
          gap: args.gap,
          curvature: args.curvature,
          fontSize: args.fontSize,
          framed: args.framed,
          style: args.style,
          startArrow: args.startArrow,
          endArrow: args.endArrow,
          color: args.color,
          strokeWidth: args.strokeWidth,
        });
        if ("error" in built) return { document: doc, result: built };
        const added: SchematicElement[] = [];
        if (built.textElement) {
          built.textElement.id = uniqueElementId(doc, built.textElement.id);
          added.push(built.textElement);
        }
        built.curveElement.id = uniqueElementId(doc, built.curveElement.id);
        added.push(built.curveElement);
        return {
          document: { ...doc, elements: [...doc.elements, ...added] },
          result: {
            ...(built.textElement ? { text: built.textElement } : {}),
            curve: built.curveElement,
          },
        };
      });
      return textJson({ ...result, syncedWithBridge });
    },
  );

  // 11. add_shape & frame_elements
  server.tool(
    "frame_elements",
    "Auto-wrap a group of components (by id or designator), their labels, special modifiers (bodydiode/photo/gate sticks), and internal wires with a sleek, cleanly padded dashed/solid stage frame. Automatically avoids coinciding with nearby parallel wires and reserves top header clearance for the frame title.",
    {
      elementIds: z.array(z.string()).min(1).describe("Component designators or element IDs to enclose, e.g. ['M1'] or ['U1', 'U2', 'R1a', 'RG', 'R1b']"),
      label: z.string().optional().describe("Stage / subsystem title shown inside the frame header"),
      labelPos: z.enum(["top-left", "top", "center", "bottom"]).optional().default("top-left"),
      padding: z.number().min(0.1).max(3).optional().default(0.34).describe("Uniform inner margin in cm around all enclosed bodies, labels, and internal wires"),
      topPadding: z.number().min(0.1).max(3).optional().describe("Optional explicit top margin in cm (defaults to padding + 0.42 when label is at top)"),
      includeInternalWires: z.boolean().optional().default(true).describe("Include wires whose endpoints are both inside the enclosed group"),
      cornerRadius: z.number().min(0).optional().default(0.15),
      stroke: z.enum(["solid", "dashed", "dotted", "none"]).optional().default("dashed"),
      strokeWidth: z.number().positive().optional(),
      color: z.string().optional().default("#6b7280"),
      fill: z.string().optional(),
      fillOpacity: z.number().min(0).max(1).optional().default(0.04),
    },
    async (args) => {
      const { result, syncedWithBridge } = await session.mutate<
        { error: string } | { shape: ShapeElement; enclosedCount: number; bounds: { x: number; y: number; width: number; height: number } }
      >((doc) => {
        const computed = computeFrameForElements(doc, args.elementIds, {
          padding: args.padding,
          topPadding: args.topPadding,
          includeInternalWires: args.includeInternalWires,
          label: args.label,
          labelPos: args.labelPos,
        });
        if (!computed) {
          return {
            document: doc,
            result: { error: `None of the requested elements were found: ${args.elementIds.join(", ")}` },
          };
        }
        const shape: ShapeElement = {
          id: uniqueElementId(doc, generateId("frame")),
          kind: "shape",
          shape: "rect",
          x: computed.x,
          y: computed.y,
          width: computed.width,
          height: computed.height,
          cornerRadius: args.cornerRadius,
          stroke: args.stroke,
          ...(args.strokeWidth !== undefined ? { strokeWidth: args.strokeWidth } : {}),
          ...(args.color ? { color: args.color } : {}),
          ...(args.fill ? { fill: args.fill } : {}),
          ...(args.fill ? { fillOpacity: args.fillOpacity } : {}),
          ...(args.label ? { label: args.label } : {}),
          labelPos: args.labelPos,
        };
        // Insert frame at the start of elements so it draws cleanly behind components and wires
        return {
          document: { ...doc, elements: [shape, ...doc.elements] },
          result: {
            shape,
            enclosedCount: computed.includedIds.length,
            bounds: {
              x: computed.x,
              y: computed.y,
              width: computed.width,
              height: computed.height,
            },
          },
        };
      });
      return textJson({ ...result, syncedWithBridge });
    },
  );

  server.tool(
    "add_shape",
    "Add a geometric shape or functional stage frame (rect, circle, ellipse, polygon) with optional dashed border, corner radius, subtle fill, and label.",
    {
      shape: z.enum(["rect", "circle", "ellipse", "polygon"]),
      x: z.number(),
      y: z.number(),
      width: z.number().positive(),
      height: z.number().positive(),
      rotation: z.number().optional(),
      cornerRadius: z.number().min(0).optional(),
      points: z.array(PointSchema).optional(),
      stroke: z.enum(["solid", "dashed", "dotted", "none"]).optional().default("dashed"),
      strokeWidth: z.number().positive().optional(),
      color: z.string().optional(),
      fill: z.string().optional(),
      fillOpacity: z.number().min(0).max(1).optional(),
      label: z.string().optional(),
      labelPos: z.enum(["top-left", "top", "center", "bottom"]).optional().default("top-left"),
    },
    async (args) => {
      const { result: shape, syncedWithBridge } = await session.mutate((doc) => {
        const created: ShapeElement = {
          id: uniqueElementId(doc, generateId("shp")),
          kind: "shape",
          shape: args.shape,
          x: roundCoord(args.x),
          y: roundCoord(args.y),
          width: roundCoord(args.width),
          height: roundCoord(args.height),
          ...(args.rotation !== undefined ? { rotation: args.rotation } : {}),
          ...(args.cornerRadius !== undefined ? { cornerRadius: args.cornerRadius } : {}),
          ...(args.points ? { points: args.points } : {}),
          stroke: args.stroke,
          ...(args.strokeWidth !== undefined ? { strokeWidth: args.strokeWidth } : {}),
          ...(args.color ? { color: args.color } : {}),
          ...(args.fill ? { fill: args.fill } : {}),
          ...(args.fillOpacity !== undefined ? { fillOpacity: args.fillOpacity } : {}),
          ...(args.label ? { label: args.label } : {}),
          labelPos: args.labelPos,
        };
        return {
          document: { ...doc, elements: [...doc.elements, created] },
          result: created,
        };
      });
      return textJson({ shape, syncedWithBridge });
    },
  );

  // 12. add_text
  server.tool(
    "add_text",
    "Add a LaTeX math or text annotation at (x, y) in TikZ cm. Set `anchor` to pin a specific outer edge at (x, y): 'left' (west), 'right' (east), 'top' (north), 'bottom' (south), or 'center' (default).",
    {
      x: z.number(),
      y: z.number(),
      text: z.string().describe("Plain text or LaTeX math, e.g. '$V_{out} = -\\frac{R_f}{R_1} V_{in}$'"),
      fontSize: z.enum(["xs", "sm", "md", "lg", "xl"]).optional().default("md"),
      align: z.enum(["left", "center", "right"]).optional(),
      anchor: z.enum(["left", "center", "right", "top", "bottom"]).optional().default("center"),
      rotation: z.number().optional(),
      color: z.string().optional(),
      framed: z.boolean().optional().default(false),
    },
    async (args) => {
      const { result: textEl, syncedWithBridge } = await session.mutate((doc) => {
        const align =
          args.align ??
          (args.anchor === "left" || args.anchor === "right" ? args.anchor : "center");
        const created: TextElement = {
          id: uniqueElementId(doc, generateId("txt")),
          kind: "text",
          x: roundCoord(args.x),
          y: roundCoord(args.y),
          text: args.text,
          fontSize: args.fontSize,
          align,
          ...(args.anchor !== "center" ? { anchor: args.anchor } : {}),
          ...(args.rotation !== undefined ? { rotation: args.rotation } : {}),
          ...(args.color ? { color: args.color } : {}),
          ...(args.framed ? { framed: true } : {}),
        };
        return {
          document: { ...doc, elements: [...doc.elements, created] },
          result: created,
        };
      });
      return textJson({ text: textEl, syncedWithBridge });
    },
  );

  // 13. update_element
  server.tool(
    "update_element",
    "Update properties of an existing element (by id or designator). Pass dx/dy to translate components (with optional rubberBand=true), wires, curves, shapes, or text.",
    {
      id: z.string().describe("Element id or component designator"),
      patch: z.record(z.unknown()).optional().default({}),
      dx: z.number().optional().describe("Relative X translation in cm"),
      dy: z.number().optional().describe("Relative Y translation in cm"),
      rubberBand: z.boolean().optional().default(true),
    },
    async ({ id, patch, dx, dy, rubberBand }) => {
      const { result, document, syncedWithBridge } = await session.mutate<
        { error: string } | { updated: SchematicElement }
      >((doc) => {
        let working = doc;
        const idx = findElementIndex(working, id);
        if (idx < 0) {
          return { document: doc, result: { error: `Element '${id}' not found.` } as const };
        }
        const target = working.elements[idx]!;
        const movedWithRubber =
          target.kind === "component" &&
          rubberBand &&
          (dx !== undefined || dy !== undefined);
        if (movedWithRubber) {
          working = moveComponentWithRubberBand(working, target.id, dx ?? 0, dy ?? 0);
        }

        const nextIdx = findElementIndex(working, target.id);
        let current = working.elements[nextIdx]!;
        if (!movedWithRubber && (dx !== undefined || dy !== undefined)) {
          current = translateElementBy(current, dx ?? 0, dy ?? 0);
        }
        const merged = {
          ...current,
          ...patch,
          id: current.id,
          kind: current.kind,
        } as SchematicElement;

        const elements = [...working.elements];
        elements[nextIdx] = merged;
        const candidateDoc = { ...working, elements };
        const normalized = normalizeSchematicDocument(candidateDoc);
        if (!normalized.ok) {
          return { document: doc, result: { error: normalized.error } as const };
        }
        const updated = normalized.document.elements.find((e) => e.id === current.id) ?? merged;
        return { document: normalized.document, result: { updated } as const };
      });

      if ("error" in result) return textJson(result);
      const pins =
        result.updated.kind === "component"
          ? getComponentPins(result.updated, document.settings.standard)
          : undefined;
      return textJson({ updated: result.updated, ...(pins ? { pins } : {}), syncedWithBridge });
    },
  );

  // 14. remove_elements
  server.tool(
    "remove_elements",
    "Delete one or more elements by id or component designator, cleanly detaching wire pin references pointing to deleted components.",
    {
      ids: z.array(z.string()).min(1),
    },
    async ({ ids }) => {
      const { result, syncedWithBridge } = await session.mutate((doc) => {
        const targetSet = new Set(ids);
        const removedCompIds = new Set<string>();
        const removedDesignators = new Set<string>();
        for (const el of doc.elements) {
          if (
            targetSet.has(el.id) ||
            (el.kind === "component" && targetSet.has(el.designator))
          ) {
            if (el.kind === "component") {
              removedCompIds.add(el.id);
              removedDesignators.add(el.designator);
            }
          }
        }
        const before = doc.elements.length;
        const kept = doc.elements
          .filter(
            (el) =>
              !targetSet.has(el.id) &&
              !(el.kind === "component" && targetSet.has(el.designator)),
          )
          .map((el) => {
            if (el.kind !== "wire") return el;
            let touched = false;
            const points = el.points.map((v) => {
              if (
                v.pinRef &&
                (removedCompIds.has(v.pinRef.componentId) ||
                  removedDesignators.has(v.pinRef.componentId))
              ) {
                touched = true;
                const resolved = resolvePinRef(doc, v.pinRef);
                return { x: resolved?.x ?? v.x, y: resolved?.y ?? v.y };
              }
              return v;
            });
            return touched ? { ...el, points } : el;
          });

        return {
          document: { ...doc, elements: kept },
          result: { removed: before - kept.length, remaining: kept.length },
        };
      });
      return textJson({ ...result, syncedWithBridge });
    },
  );

  // 15. import_latex
  server.tool(
    "import_latex",
    "Parse existing CircuiTikZ LaTeX code into the active schematic document.",
    {
      latex: z.string(),
      replace: z.boolean().optional().default(true),
    },
    async ({ latex, replace }) => {
      const imported = importFromLatex(latex);
      if (replace && imported.importedCount === 0) {
        return textJson({
          error: "Could not parse any CircuiTikZ elements from the provided LaTeX; active schematic was kept unchanged.",
          warnings: imported.warnings,
        });
      }
      const { result, syncedWithBridge } = await session.mutate((doc) => {
        const nextDoc: SchematicDocument = replace
          ? imported.document
          : {
              ...doc,
              elements: [...doc.elements, ...imported.document.elements],
            };
        return {
          document: nextDoc,
          result: {
            importedCount: imported.importedCount,
            warnings: imported.warnings,
            totalElements: nextDoc.elements.length,
          },
        };
      });
      return textJson({ ...result, syncedWithBridge });
    },
  );

  // 16. export_latex
  server.tool(
    "export_latex",
    "Generate clean, idiomatic CircuiTikZ LaTeX code for the active schematic.",
    {
      standalone: z.boolean().optional().default(false),
      includeComments: z.boolean().optional().default(false),
      precision: z.number().int().min(1).max(4).optional().default(2),
    },
    async ({ standalone, includeComments, precision }) => {
      const { document } = await session.getDocument();
      const latex = exportToLatex(document, { standalone, includeComments, precision });
      return {
        content: [{ type: "text" as const, text: latex }],
      };
    },
  );

  // 17. validate_schematic
  server.tool(
    "validate_schematic",
    "Lint the active schematic for electrical and visual layout quality: overlapping components, broken pin references, duplicate designators, zero-length wires, unconnected pins, overlapping labels, labels sitting on wires, and frame borders clipping components or labels.",
    {},
    async () => {
      const { document } = await session.getDocument();
      const diagnostics = validateSchematic(document);
      return textJson({
        valid: !diagnostics.some((d) => d.severity === "error"),
        counts: {
          errors: diagnostics.filter((d) => d.severity === "error").length,
          warnings: diagnostics.filter((d) => d.severity === "warning").length,
          info: diagnostics.filter((d) => d.severity === "info").length,
        },
        diagnostics,
      });
    },
  );

  // 18. render_preview
  server.tool(
    "render_preview",
    "Render the active schematic to a crisp PNG image returned directly to the agent for visual inspection. `mode: 'svg'` is instant (~20ms, zero LaTeX required). `mode: 'latex'` compiles real standalone LaTeX with local pdflatex + dvisvgm to verify 100% genuine TeX output.",
    {
      mode: z.enum(["svg", "latex"]).optional().default("svg"),
      theme: z.enum(["light", "dark", "cream"]).optional().default("light"),
      widthPx: z.number().int().min(320).max(2400).optional().default(1200),
      showGrid: z.boolean().optional().default(false),
      showPinDots: z.boolean().optional().default(false),
      savePath: z.string().optional().describe("Optional .png file path to also save the rendered preview"),
    },
    async ({ mode, theme, widthPx, showGrid, showPinDots, savePath }) => {
      if (savePath && !hasMatchingExt(savePath, [".png"])) {
        return textJson({ error: "savePath must end with .png" });
      }
      const { document } = await session.getDocument();

      if (mode === "latex") {
        const tex = exportToLatex(document, { standalone: true });
        const compiled = await compileLatexPreview(tex, {
          background: theme === "cream" ? "#fffcf0" : "#ffffff",
          widthPx,
        });
        if (!compiled.ok || !compiled.png) {
          return textJson({
            ok: false,
            mode: "latex",
            errors: compiled.errors,
            elapsedMs: compiled.elapsedMs,
            log: compiled.log,
          });
        }
        if (savePath) {
          const resolved = path.resolve(savePath);
          fs.mkdirSync(path.dirname(resolved), { recursive: true });
          fs.writeFileSync(resolved, compiled.png);
        }
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                ok: true,
                mode: "latex",
                elapsedMs: compiled.elapsedMs,
                ...(savePath ? { savedTo: path.resolve(savePath) } : {}),
              }),
            },
            {
              type: "image" as const,
              data: compiled.png.toString("base64"),
              mimeType: "image/png",
            },
          ],
        };
      }

      const t0 = Date.now();
      const svg = renderSchematicToSvg(document, {
        theme,
        showGrid,
        showPinDots,
        pxPerCm: 72,
      });
      const png = svgToPngBuffer(svg, widthPx);
      if (savePath) {
        const resolved = path.resolve(savePath);
        fs.mkdirSync(path.dirname(resolved), { recursive: true });
        fs.writeFileSync(resolved, png);
      }
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({
              ok: true,
              mode: "svg",
              theme,
              elapsedMs: Date.now() - t0,
              ...(savePath ? { savedTo: path.resolve(savePath) } : {}),
            }),
          },
          {
            type: "image" as const,
            data: png.toString("base64"),
            mimeType: "image/png",
          },
        ],
      };
    },
  );

  // 19. save_file & load_file
  server.tool(
    "save_file",
    "Save the active schematic to disk as `.ctz.json` / `.json`, `.tex`, `.svg`, or `.png`.",
    {
      filePath: z.string(),
      format: z.enum(["json", "tex", "svg", "png"]).optional(),
      standalone: z.boolean().optional().default(true),
      theme: z.enum(["light", "dark", "cream", "transparent"]).optional().default("light"),
    },
    async ({ filePath, format, standalone, theme }) => {
      const resolved = path.resolve(filePath);
      const ext = path.extname(resolved).toLowerCase();
      const fmt =
        format ??
        (ext === ".tex" ? "tex" : ext === ".svg" ? "svg" : ext === ".png" ? "png" : ext === ".json" ? "json" : null);

      if (!fmt || !hasMatchingExt(resolved, ALLOWED_SAVE_EXT[fmt])) {
        return textJson({
          error: `Unsupported file extension for save_file. Allowed extensions: .ctz.json, .json, .tex, .svg, .png.`,
        });
      }

      const { document } = await session.getDocument();
      fs.mkdirSync(path.dirname(resolved), { recursive: true });
      if (fmt === "json") {
        fs.writeFileSync(resolved, JSON.stringify(document, null, 2), "utf8");
      } else if (fmt === "tex") {
        fs.writeFileSync(resolved, exportToLatex(document, { standalone }), "utf8");
      } else if (fmt === "svg") {
        fs.writeFileSync(resolved, renderSchematicToSvg(document, { theme }), "utf8");
      } else {
        const svg = renderSchematicToSvg(document, { theme });
        fs.writeFileSync(resolved, svgToPngBuffer(svg, 1400));
      }
      return textJson({ ok: true, filePath: resolved, format: fmt });
    },
  );

  server.tool(
    "load_file",
    "Load a `.ctz.json`, `.json`, or `.tex` schematic file from disk into the active session.",
    {
      filePath: z.string(),
    },
    async ({ filePath }) => {
      const resolved = path.resolve(filePath);
      if (!hasMatchingExt(resolved, [".json", ".ctz.json", ".tex"])) {
        return textJson({ error: "load_file only supports .ctz.json, .json, or .tex files." });
      }
      if (!fs.existsSync(resolved)) {
        return textJson({ error: `File not found: ${resolved}` });
      }
      const raw = fs.readFileSync(resolved, "utf8");
      if (resolved.toLowerCase().endsWith(".tex")) {
        const imported = importFromLatex(raw);
        if (imported.importedCount === 0) {
          return textJson({
            error: "No CircuiTikZ elements found in .tex file; active schematic unchanged.",
            warnings: imported.warnings,
          });
        }
        const { syncedWithBridge } = await session.setDocument(imported.document);
        return textJson({
          loaded: resolved,
          format: "tex",
          importedCount: imported.importedCount,
          warnings: imported.warnings,
          syncedWithBridge,
        });
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return textJson({ error: "Invalid JSON schematic file." });
      }
      const normalized = normalizeSchematicDocument(parsed);
      if (!normalized.ok) {
        return textJson({ error: `Invalid schematic document: ${normalized.error}` });
      }
      const { syncedWithBridge } = await session.setDocument(normalized.document);
      return textJson({
        loaded: resolved,
        format: "json",
        elements: normalized.document.elements.length,
        droppedInvalidElements: normalized.dropped,
        syncedWithBridge,
      });
    },
  );

  return { server, session };
}
