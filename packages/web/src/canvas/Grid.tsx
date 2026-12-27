import { memo } from "react";
import { PX_PER_CM } from "../lib/units";
import type { Camera } from "../store/camera";

/** Drawn in screen space so dots and hairlines stay one pixel at any zoom. */
export const Grid = memo(function Grid({ cam, size, show }: { cam: Camera; size: number; show: boolean }) {
  const k = PX_PER_CM * cam.zoom;
  // Skip levels that would collapse into noise when zoomed out.
  let minor = size > 0 ? size : 0.5;
  for (const step of [size, 0.25, 0.5, 1, 2, 5]) {
    minor = step;
    if (step >= size && step * k >= 9) break;
  }
  let major = 1;
  while (major * k < 24) major *= 5;
  const m = minor * k;
  const M = major * k;
  const ox = Math.round(cam.panX) + 0.5;
  const oy = Math.round(cam.panY) + 0.5;
  return (
    <g className="grid" aria-hidden="true">
      {show && (
        <>
          <defs>
            <pattern id="grid-minor" width={m} height={m} patternUnits="userSpaceOnUse" x={cam.panX - m / 2} y={cam.panY - m / 2}>
              <circle className="grid-dot" cx={m / 2} cy={m / 2} r={0.75} />
            </pattern>
            <pattern id="grid-major" width={M} height={M} patternUnits="userSpaceOnUse" x={cam.panX} y={cam.panY}>
              <path className="grid-line" d={`M0 0H${M}M0 0V${M}`} />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#grid-major)" />
          {minor < major && <rect width="100%" height="100%" fill="url(#grid-minor)" />}
          <circle className="grid-origin" cx={ox} cy={oy} r={2.5} />
        </>
      )}
    </g>
  );
});
