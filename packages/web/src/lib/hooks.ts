import type { SchematicDocument } from "@circuitikz-editor/core";
import { useEffect, useState } from "react";
import { useStore } from "../store/createStore";
import { editor } from "../store/editor";

/** The document once it stops changing: for LaTeX and checks, which must not run on every drag frame. */
export function useSettledDoc(delay = 140): SchematicDocument {
  const doc = useStore(editor, (s) => s.doc);
  const busy = useStore(editor, (s) => s.busy);
  const [settled, setSettled] = useState(doc);
  useEffect(() => {
    if (busy || doc === settled) return;
    const id = window.setTimeout(() => setSettled(doc), delay);
    return () => window.clearTimeout(id);
  }, [doc, busy, settled, delay]);
  return settled;
}
