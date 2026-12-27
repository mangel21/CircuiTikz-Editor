import { Fragment, type ReactNode } from "react";

type Kind = "comment" | "command" | "math" | "bracket" | "number" | "plain";

const TOKEN = /(%.*$)|(\\(?:[a-zA-Z@]+|.))|(\$[^$]*\$)|([[\]{}()])|(-?\d+(?:\.\d+)?(?:cm|pt|mm|em)?)/g;
const KINDS: readonly Kind[] = ["comment", "command", "math", "bracket", "number"];

/** Tones only: weight and grey level, never hue. */
export function highlightLine(line: string): ReactNode {
  const out: ReactNode[] = [];
  let at = 0;
  for (const m of line.matchAll(TOKEN)) {
    if (m.index > at) out.push(line.slice(at, m.index));
    const kind = KINDS[m.slice(1).findIndex((g) => g !== undefined)] ?? "plain";
    out.push(
      <span key={m.index} className={`tk-${kind}`}>
        {m[0]}
      </span>,
    );
    at = m.index + m[0].length;
  }
  if (at < line.length) out.push(line.slice(at));
  return <Fragment>{out.length ? out : " "}</Fragment>;
}
