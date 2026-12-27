/** One TeX point in centimetres. */
export const PT = 0.0351459;
/** Screen pixels per TikZ centimetre at 100 %. */
export const PX_PER_CM = 52;
export const DEFAULT_LINE_PT = 0.4;

/** Stroke width in cm for an element whose width is stored in points. */
export const strokeCm = (pt: number | undefined, fallbackPt = DEFAULT_LINE_PT): number => (pt ?? fallbackPt) * PT;
