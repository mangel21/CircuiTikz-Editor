import { validateSchematic, type Diagnostic, type SchematicDocument } from "@circuitikz-editor/core";

/**
 * Issues worth interrupting for. Open pins (severity "info") are normal while drawing,
 * so they never light up the button.
 */
export function validate(doc: SchematicDocument): Diagnostic[] {
  const rank = { error: 0, warning: 1, info: 2 } as const;
  return validateSchematic(doc)
    .filter((d) => d.severity !== "info")
    .sort((a, b) => rank[a.severity] - rank[b.severity]);
}
