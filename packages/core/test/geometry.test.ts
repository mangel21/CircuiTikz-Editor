import { describe, it, expect } from "vitest";
import {
  SYMBOLS,
  getSymbol,
  getSymbolByTikz,
  getSymbolGraphic,
  searchSymbols,
  createEmptyDocument,
  computeAutoJunctions,
  findNearestPin,
  findNearestWirePoint,
  getComponentPins,
  evaluateCubicBezier,
  evaluateCubicBezierTangent,
  getDocumentBounds,
  getElementBounds,
  nextDesignator,
  resolvePinRef,
  resolveWireVertices,
  snapPoint,
  roundCoord,
  validateSchematic,
} from "../src/index.js";
import type { ComponentElement, WireElement, Point } from "../src/types.js";

const r: ComponentElement = {
  kind: "component",
  id: "r",
  symbolId: "resistor",
  designator: "R1",
  x: 1,
  y: 2,
  rotation: 0,
};
const p = (x: number, y: number) => ({ x, y });
const wire = (...points: Point[]): WireElement => ({ kind: "wire", id: "w", points });

describe("catalog", () => {
  it("has 146 distinct symbols and 169 extracted graphics", () => {
    expect(new Set(SYMBOLS.map((s) => s.id)).size).toBe(146);
    expect(SYMBOLS.reduce((n, s) => n + 1 + Number(!!s.graphicEuropean), 0)).toBe(169);
    for (const s of SYMBOLS) {
      expect(getSymbol(s.id)).toBe(s);
      expect(getSymbolGraphic(s, "american").svg.length).toBeGreaterThan(0);
      expect(getSymbolGraphic(s, "european")).toBe(s.graphicEuropean ?? s.graphicAmerican);
    }
  });
  it("indexes aliases and bilingual searches", () => {
    expect(getSymbolByTikz("american resistor")?.id).toBe("resistor");
    expect(getSymbolByTikz("european resistor")?.id).toBe("resistor");
    expect(getSymbol("opamp")?.id).toBe("op_amp");
    expect(getSymbolByTikz("sD")?.id).toBe("schottky");
    expect(searchSymbols("resistencia", "resistors")[0]?.id).toBe("resistor");
    expect(searchSymbols("nmos")[0]?.id).toBe("nmos");
  });
});

describe("geometry", () => {
  it("snaps and normalizes negative zero", () => {
    expect(Object.is(roundCoord(-0.0001), -0)).toBe(false);
    expect(snapPoint(p(0.45, -1.43), 0.5)).toEqual(p(0.5, -1.5));
  });
  it("keeps absolute span, scales wiper, mirrors and rotates outward normals", () => {
    const pins = getComponentPins(
      { ...r, symbolId: "potentiometer", span: 5, scale: 2, rotation: 90, mirrorX: true, mirrorY: true },
      "american",
    );
    expect(pins[0]).toMatchObject({ pin: "a", x: 1, y: 4.5, dx: 0, dy: 1 });
    expect(pins[1]).toMatchObject({ pin: "b", x: 1, y: -0.5, dy: -1 });
    expect(pins[2]).toMatchObject({ pin: "wiper", x: 2.12, y: 2, dx: 1 });
  });
  it("transforms node pins and resolves name, ID, and stale vertices", () => {
    const d = createEmptyDocument();
    d.elements.push({ ...r, symbolId: "nmos", mirrorX: true, rotation: 90 });
    const ref = { componentId: "R1", pin: "G" };
    expect(resolvePinRef(d, ref)).toMatchObject({ x: 1, y: 2.98, dx: 0, dy: 1 });
    expect(
      resolveWireVertices(d, {
        ...wire(),
        points: [
          { x: 0, y: 0, pinRef: ref },
          { x: 1, y: 1, pinRef: { ...ref, pin: "bad" } },
        ],
      }),
    ).toEqual([p(1, 2.98), p(1, 1)]);
    expect(findNearestPin(d, p(1, 3), 0.05)?.pin).toBe("G");
    expect(findNearestPin(d, p(1, 3), 0.05, "r")).toBeUndefined();
    expect(nextDesignator(d, "R")).toBe("R2");
  });
  it("projects onto a finite sloping segment and honors thresholds", () => {
    const d = createEmptyDocument();
    d.elements = [wire(p(0, 0), p(2, 2))];
    expect(findNearestWirePoint(d, p(2, 0))?.point).toEqual(p(1, 1));
    expect(findNearestWirePoint(d, p(3, 3))?.point).toEqual(p(2, 2));
    expect(findNearestWirePoint(d, p(3, 3), 1)).toBeUndefined();
  });
  it("bounds rotated bodies, ellipses and the actual cubic extrema", () => {
    const d = createEmptyDocument(),
      start = p(0, 0),
      c1 = p(0, 4),
      c2 = p(2, 4),
      end = p(2, 0);
    expect(evaluateCubicBezier(start, c1, c2, end, 0.5)).toEqual(p(1, 3));
    expect(evaluateCubicBezierTangent(start, c1, c2, end, 0.5)).toEqual(p(3, 0));
    d.elements = [
      {
        kind: "curve",
        id: "c",
        start,
        c1,
        c2,
        end,
        curved: true,
        style: "solid",
        startArrow: "none",
        endArrow: "open",
      },
    ];
    expect(getDocumentBounds(d)).toMatchObject({ width: 2, height: 3 });
    expect(getElementBounds(d, { ...r, rotation: 90, span: 4 }).height).toBeCloseTo(4.24);
    expect(
      getElementBounds(d, {
        id: "s",
        kind: "shape",
        shape: "ellipse",
        width: 4,
        height: 1,
        x: 0,
        y: 0,
        rotation: 90,
        stroke: "solid",
      }),
    ).toMatchObject({ width: 1, height: 4 });
  });
  it("ignores crossings and ordinary elbows but recognizes T junctions and pins on a segment", () => {
    const d = createEmptyDocument();
    d.elements = [wire(p(-2, 0), p(2, 0)), wire(p(0, -2), p(0, 2))];
    expect(computeAutoJunctions(d)).toEqual([]);
    d.elements.push(wire(p(1, 0), p(1, 1), p(2, 1)));
    expect(computeAutoJunctions(d)).toEqual([p(1, 0)]);
    d.elements.push({ ...r, symbolId: "ground", x: -1, y: 0 });
    expect(computeAutoJunctions(d)).toContainEqual(p(-1, 0));
  });
  it("deduplicates three terminating branches within 0.02 cm", () => {
    const d = createEmptyDocument();
    d.elements = [wire(p(-1, 0), p(0, 0)), wire(p(0.01, 0), p(1, 0)), wire(p(0, 0), p(0, 1))];
    expect(computeAutoJunctions(d)).toHaveLength(1);
  });
});

it("reports all diagnostic categories and skips optional pins", () => {
  const d = createEmptyDocument();
  d.elements = [
    r,
    { ...r, id: "bad", symbolId: "no-such-part" },
    { ...wire(), points: [{ x: 3, y: 3, pinRef: { componentId: "r", pin: "bad" } }, p(3, 3)] },
  ];
  const codes = validateSchematic(d).map((e) => e.code);
  expect(codes).toEqual(
    expect.arrayContaining([
      "DUPLICATE_DESIGNATOR",
      "UNKNOWN_SYMBOL",
      "BROKEN_PIN_REF",
      "OVERLAPPING_COMPONENTS",
      "ZERO_LENGTH_WIRE",
      "UNCONNECTED_PIN",
    ]),
  );
  d.elements = [{ ...r, symbolId: "op_amp" }];
  expect(validateSchematic(d)).toHaveLength(3);
});
