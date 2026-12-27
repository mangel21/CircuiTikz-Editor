import type { Diagnostic, SchematicDocument } from "@circuitikz-editor/core";
import type { Translate } from ".";
import type { MessageKey } from "./messages";

const KNOWN: Record<string, MessageKey> = {
  DUPLICATE_DESIGNATOR: "issue.duplicate",
  UNKNOWN_SYMBOL: "issue.unknown",
  OVERLAPPING_COMPONENTS: "issue.overlap",
  BROKEN_PIN_REF: "issue.brokenPin",
  ZERO_LENGTH_WIRE: "issue.zeroWire",
  UNCONNECTED_PIN: "issue.openPin",
};

/** The core reports in English; known codes are phrased in the interface language. */
export function diagnosticText(d: Diagnostic, doc: SchematicDocument, t: Translate): string {
  const key = KNOWN[d.code];
  if (!key) return d.message;
  const names = (d.elementIds ?? []).map((id) => {
    const el = doc.elements.find((e) => e.id === id);
    return el?.kind === "component" ? el.designator : id;
  });
  return t(key, { a: names[0] ?? "", b: names[1] ?? "" });
}
