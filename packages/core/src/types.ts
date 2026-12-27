export type StandardStyle = "american" | "european";

export type LineStyle = "solid" | "dashed" | "dotted";

export type ArrowTip = "none" | "stealth" | "latex" | "open" | "bar" | "dot";

export type PoleSpec =
  | ""
  | "o-o"
  | "*-*"
  | "o-*"
  | "*-o"
  | "-o"
  | "o-"
  | "-*"
  | "*-";

export type LabelPlacement = "auto" | "top" | "bottom" | "left" | "right" | "center";

export type SymbolCategory =
  | "grounds"
  | "resistors"
  | "capacitors"
  | "inductors"
  | "diodes"
  | "sources"
  | "transistors"
  | "amplifiers"
  | "logic"
  | "switches"
  | "meters"
  | "transformers"
  | "rf";

export type SymbolPlacement = "bipole" | "node";

export interface Point {
  x: number;
  y: number;
}

export interface PinRef {
  componentId: string;
  pin: string;
}

export interface SymbolPinDef {
  /** Canonical pin identifier used in IR and TikZ anchor lookup (e.g. "a", "b", "G", "D", "S", "-", "+", "out"). */
  id: string;
  /** Exact TikZ anchor name (empty string means the node's own origin coordinate). */
  tikzAnchor: string;
  /** Human-readable pin name (e.g. "Gate", "Inverting Input"). */
  label: string;
  /** Pin position in TikZ cm relative to symbol origin (x right, y up). */
  x: number;
  y: number;
  /** Outward unit direction vector for smart orthogonal wire exit. */
  dx: number;
  dy: number;
}

export interface SymbolOptionDef {
  key: string;
  label: string;
  type: "boolean" | "select" | "number";
  defaultValue: boolean | string | number;
  choices?: { value: string; label: string }[];
  tikzOption?: string;
}

export interface SymbolGraphic {
  /** Normalized SVG inner markup in TikZ cm coordinates (origin at 0,0; SVG y-down). */
  svg: string;
  /** ViewBox [minX, minY, width, height] in TikZ cm (SVG y-down). */
  viewBox: [number, number, number, number];
  /** For bipoles: horizontal body half-extent in cm where leads connect. */
  bodyHalfWidth?: number;
  /** Extracted pins in TikZ cm (y-up). */
  pins: SymbolPinDef[];
}

export interface SymbolDefinition {
  id: string;
  name: string;
  nameEs: string;
  category: SymbolCategory;
  placement: SymbolPlacement;
  /** Default designator prefix (e.g. "R", "C", "U", "M", "Q", "D", "V", "GND"). */
  prefix: string;
  /** CircuiTikZ token for American style (e.g. "R", "op amp", "nmos"). */
  tikzAmerican: string;
  /** CircuiTikZ token for European style (if different or style-sensitive). */
  tikzEuropean?: string;
  /** Additional TikZ options always passed for this symbol. */
  tikzExtraOptions?: string[];
  /** Optional text rendered inside TikZ node braces (e.g. "M" for elmech motor). */
  nodeText?: string;
  /** Default span in cm for bipoles (typically 2.0). */
  defaultSpan?: number;
  /** Search keywords (EN + ES + aliases). */
  keywords: string[];
  /** Configurable CircuiTikZ options exposed in inspector & MCP. */
  options?: SymbolOptionDef[];
  /** Authentic rendered CircuiTikZ SVG + anchor geometry for American style. */
  graphicAmerican: SymbolGraphic;
  /** Authentic rendered CircuiTikZ SVG + anchor geometry for European style (falls back to American if identical). */
  graphicEuropean?: SymbolGraphic;
}

export interface VoltageAnnotation {
  label: string;
  direction?: ">" | "<";
  position?: "above" | "below";
}

export interface CurrentAnnotation {
  label: string;
  direction?: ">" | "<";
  position?: "above" | "below";
}

export interface ComponentElement {
  id: string;
  kind: "component";
  symbolId: string;
  /** TikZ node / reference designator (e.g. "R1", "U1", "M1"). */
  designator: string;
  x: number;
  y: number;
  /** CCW rotation in degrees (TikZ convention). */
  rotation: number;
  mirrorX?: boolean;
  mirrorY?: boolean;
  scale?: number;
  /** Total pin-to-pin span in cm for bipoles (default 2.0). */
  span?: number;
  styleVariant?: "inherit" | StandardStyle;
  label?: string;
  value?: string;
  labelPos?: LabelPlacement;
  voltage?: VoltageAnnotation;
  current?: CurrentAnnotation;
  poles?: PoleSpec;
  options?: Record<string, boolean | string | number>;
  color?: string;
  strokeWidth?: number;
}

export interface WireVertex {
  x: number;
  y: number;
  pinRef?: PinRef;
}

export interface WireLabel {
  text: string;
  position?: "above" | "below" | "left" | "right";
  t?: number;
}

export interface WireElement {
  id: string;
  kind: "wire";
  points: WireVertex[];
  style?: LineStyle;
  strokeWidth?: number;
  color?: string;
  startPole?: "none" | "circ" | "ocirc";
  endPole?: "none" | "circ" | "ocirc";
  currentArrow?: CurrentAnnotation;
  label?: WireLabel;
}

export interface CurveArrowElement {
  id: string;
  kind: "curve";
  start: Point;
  end: Point;
  c1: Point;
  c2: Point;
  curved: boolean;
  startArrow: ArrowTip;
  endArrow: ArrowTip;
  style: LineStyle;
  strokeWidth?: number;
  color?: string;
  label?: string;
  labelPos?: "above" | "below" | "left" | "right";
  labelT?: number;
}

export interface ShapeElement {
  id: string;
  kind: "shape";
  shape: "rect" | "circle" | "ellipse" | "polygon";
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  cornerRadius?: number;
  points?: Point[];
  stroke: LineStyle | "none";
  strokeWidth?: number;
  color?: string;
  fill?: string;
  fillOpacity?: number;
  label?: string;
  labelPos?: "top-left" | "top" | "center" | "bottom";
}

export interface TextElement {
  id: string;
  kind: "text";
  x: number;
  y: number;
  text: string;
  fontSize?: "xs" | "sm" | "md" | "lg" | "xl";
  align?: "left" | "center" | "right";
  /** Anchor point at (x, y): "center" (default), "left" (west), "right" (east), "top" (north), or "bottom" (south). */
  anchor?: "left" | "center" | "right" | "top" | "bottom";
  rotation?: number;
  color?: string;
  framed?: boolean;
}

export interface JunctionElement {
  id: string;
  kind: "junction";
  x: number;
  y: number;
  filled?: boolean;
}

export type SchematicElement =
  | ComponentElement
  | WireElement
  | CurveArrowElement
  | ShapeElement
  | TextElement
  | JunctionElement;

export interface DocumentSettings {
  standard: StandardStyle;
  gridSize: number;
  showGrid: boolean;
  snapToGrid: boolean;
  snapToPins: boolean;
  scale: number;
  preambleExtra?: string;
}

export interface SchematicDocument {
  version: 2;
  name: string;
  settings: DocumentSettings;
  elements: SchematicElement[];
}

export interface WorldPin {
  componentId: string;
  designator: string;
  pin: string;
  tikzAnchor: string;
  label: string;
  x: number;
  y: number;
  dx: number;
  dy: number;
}

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export interface Diagnostic {
  severity: "error" | "warning" | "info";
  code: string;
  message: string;
  elementIds?: string[];
  point?: Point;
}

export interface LatexExportOptions {
  standalone?: boolean;
  includeComments?: boolean;
  precision?: number;
  scale?: number;
}

export interface LatexImportResult {
  document: SchematicDocument;
  warnings: string[];
  importedCount: number;
}

export interface SvgRenderOptions {
  theme?: "dark" | "light" | "cream" | "transparent";
  paddingCm?: number;
  pxPerCm?: number;
  showGrid?: boolean;
  showPinDots?: boolean;
  strokeColor?: string;
  backgroundColor?: string;
}

export interface RouteOptions {
  /** Prefer starting horizontally ("h"), vertically ("v"), or automatically from pin exit vectors ("auto"). */
  mode?: "auto" | "h" | "v" | "straight";
  /** Minimum stub length exiting a pin in cm (default 0.5). */
  stubLength?: number;
  /** Snap intermediate corners to this grid in cm (default 0.5). */
  gridSize?: number;
  /** Optional intermediate waypoints. */
  waypoints?: Point[];
  /** Existing obstacle boxes to avoid if simple L-route crosses them. */
  obstacles?: BoundingBox[];
}

export interface SchematicTemplate {
  id: string;
  name: string;
  nameEs: string;
  description: string;
  descriptionEs: string;
  category: string;
  document: SchematicDocument;
}
