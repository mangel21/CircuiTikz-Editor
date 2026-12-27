import { describe, it, expect } from "vitest";
import {
  createEmptyDocument,
  connectPinsInDocument,
  moveComponentWithRubberBand,
  routeOrthogonalWire,
  simplifyPolyline,
  splitWireAtComponent,
} from "../src/index.js";
import type { ComponentElement, Point, WireElement } from "../src/types.js";

const p = (x: number, y: number) => ({ x, y });
const a = p(0, 0),
  b = p(3, 2),
  right = p(1, 0),
  left = p(-1, 0),
  up = p(0, 1);
const r: ComponentElement = {
  kind: "component",
  id: "r",
  symbolId: "resistor",
  designator: "R1",
  x: 0,
  y: 0,
  rotation: 0,
};
function orthogonal(path: Point[]) {
  for (let i = 1; i < path.length; i++)
    expect(path[i]!.x === path[i - 1]!.x || path[i]!.y === path[i - 1]!.y).toBe(true);
}

describe("orthogonal routing", () => {
  it("removes redundant points without erasing a reversal", () => {
    expect(simplifyPolyline([a, a, p(1, 0), p(3, 0), p(2, 0), p(2, 0)])).toEqual([a, p(3, 0), p(2, 0)]);
  });
  it("obeys horizontal, vertical and straight modes", () => {
    expect(routeOrthogonalWire(a, b, up, left, { mode: "h" })).toEqual([a, p(3, 0), b]);
    expect(routeOrthogonalWire(a, b, right, left, { mode: "v" })).toEqual([a, p(0, 2), b]);
    expect(routeOrthogonalWire(a, b, right, left, { mode: "straight", waypoints: [p(1, 2)] })).toEqual([
      a,
      p(1, 2),
      b,
    ]);
  });
  it("visits waypoints and keeps terminal coordinates exact", () => {
    const s = p(0.123, 0.456),
      t = p(4.333, 3.456);
    const path = routeOrthogonalWire(s, t, right, left, { waypoints: [p(2, 1.5)], mode: "h" });
    orthogonal(path);
    expect(path).toContainEqual(p(2, 1.5));
    expect(path[0]).toEqual(s);
    expect(path.at(-1)).toEqual(t);
  });
  it("leaves and enters from the pin side, including behind and aligned destinations", () => {
    expect(routeOrthogonalWire(a, b, up, left)).toEqual([a, p(0, 2), b]);
    for (const to of [p(-3, 0), p(-3, 2)]) {
      const path = routeOrthogonalWire(a, to, right, left, { stubLength: 0.75, gridSize: 0.5 });
      orthogonal(path);
      expect(path[1]!.x).toBeGreaterThanOrEqual(1);
      expect(path.at(-2)!.x).toBeLessThanOrEqual(-4);
    }
  });
  it("honors both off-grid ends and snaps the free dogleg axis", () => {
    const s = p(0.05, 0.1),
      t = p(2.23, 1.7);
    const path = routeOrthogonalWire(s, t, right, left);
    expect(path[0]).toEqual(s);
    expect(path.at(-1)).toEqual(t);
    expect(path[1]!.x % 0.5).toBe(0);
    orthogonal(path);
  });
  it("keeps positive pin exits with colliding snapped stubs", () => {
    for (const dir of [right, left, up, p(0, -1)]) {
      const end = p(-dir.x * 0.25, -dir.y * 0.25);
      const path = routeOrthogonalWire(a, end, dir, dir);
      orthogonal(path);
      const first = path[1]!,
        last = path.at(-2)!;
      expect(first.x * dir.x + first.y * dir.y).toBeGreaterThanOrEqual(0.5);
      expect((last.x - end.x) * dir.x + (last.y - end.y) * dir.y).toBeGreaterThan(0);
    }
  });
  it("tries the opposite elbow or an exterior lane for obstacles", () => {
    const obstacles = [{ minX: 1, minY: -0.4, maxX: 2, maxY: 0.4, width: 1, height: 0.8 }];
    expect(routeOrthogonalWire(a, b, undefined, undefined, { obstacles })).toEqual([a, p(0, 2), b]);
    const path = routeOrthogonalWire(a, p(3, 0), undefined, undefined, { obstacles });
    expect(path.some((pt) => Math.abs(pt.y) >= 0.4)).toBe(true);
    orthogonal(path);
  });
  it("routes tight opposing pins without hairpin overshoot and connects omnidirectional terminals directly", () => {
    // Tight opposing vertical gap (< 0.5cm grid) like op-amp up pin to VCC
    const path = routeOrthogonalWire(p(11.9167, 4.039), p(11.92, 4.5), p(0, 1), p(0, -1), { gridSize: 0.5 });
    orthogonal(path);
    expect(Math.max(...path.map((pt) => pt.y))).toBeLessThanOrEqual(4.5001);
    expect(Math.min(...path.map((pt) => pt.y))).toBeGreaterThanOrEqual(4.0389);

    // Omnidirectional terminal (ocirc) connects straight without looping around
    const d = createEmptyDocument();
    d.elements = [
      { kind: "component", id: "m1", symbolId: "pfet", designator: "M1", x: 5.5, y: 4.5, rotation: 90 },
      { kind: "component", id: "vout", symbolId: "ocirc", designator: "VOUT", x: 13.5, y: 4.5, rotation: 0 },
    ];
    const { wire } = connectPinsInDocument(d, { componentId: "M1", pin: "D" }, { componentId: "VOUT", pin: "in" });
    expect(wire.points).toHaveLength(2);
    expect(wire.points.every((pt) => pt.y === 4.5)).toBe(true);
  });
});

describe("editing", () => {
  it("splits reversed wires in traversal order, retaining the original outer poles", () => {
    const doc = createEmptyDocument();
    doc.elements = [
      { kind: "wire", id: "w", points: [p(3, 0), p(-3, 0)], startPole: "ocirc", endPole: "circ" },
    ];
    const split = splitWireAtComponent(doc, "w", r)!;
    expect(split.newWires).toHaveLength(2);
    expect(split.newWires[0]!.points.at(-1)?.pinRef).toEqual({ componentId: "r", pin: "b" });
    expect(split.newWires[1]!.points[0]?.pinRef?.pin).toBe("a");
    expect(split.newWires[0]?.endPole).toBeUndefined();
    expect(split.newWires[1]?.endPole).toBe("circ");
    expect(splitWireAtComponent(doc, "w", { ...r, y: 0.2 })).toBeNull();
    expect(splitWireAtComponent(doc, "w", { ...r, symbolId: "potentiometer" })).toBeNull();
  });
  it("keeps a fixed opposite pin and creates orthogonal doglegs on movement", () => {
    const d = createEmptyDocument();
    d.elements = [r, { ...r, id: "r2", designator: "R2", x: 5 }];
    const { document, wire } = connectPinsInDocument(
      d,
      { componentId: "r", pin: "b" },
      { componentId: "R2", pin: "a" },
      { id: "test" },
    );
    expect(wire.points).toHaveLength(2);
    const moved = moveComponentWithRubberBand(document, "r", 0, 1);
    const points = (moved.elements.at(-1) as WireElement).points;
    expect(points[0]).toMatchObject({ x: 1, y: 1, pinRef: { componentId: "r" } });
    expect(points.at(-1)).toMatchObject({ x: 4, y: 0, pinRef: { componentId: "r2" } });
    orthogonal(points);
    expect(wire.points[0]?.y).toBe(0);
    expect(d.elements).toHaveLength(2);
  });
  it("slides a free elbow and leaves the far end of the wire fixed", () => {
    const d = createEmptyDocument();
    d.elements = [r];
    const { document } = connectPinsInDocument(d, { componentId: "r", pin: "b" }, b);
    const moved = moveComponentWithRubberBand(document, "r", 0.1, 0.5);
    const points = (moved.elements.at(-1) as WireElement).points;
    expect(points[1]).toMatchObject({ x: 3, y: 0.5 });
    expect(points.at(-1)).toMatchObject(b);
    orthogonal(points);
  });
});
