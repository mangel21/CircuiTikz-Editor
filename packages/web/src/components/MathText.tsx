import { memo } from "react";
import { texToHtml } from "../lib/math";

export const MathText = memo(function MathText({ children }: { children: string }) {
  return <span className="math" dangerouslySetInnerHTML={{ __html: texToHtml(children) }} />;
});
