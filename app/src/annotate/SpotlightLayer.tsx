import { memo, useId } from 'react';
import type { Rect } from '../lib/types';
import { clampCornerRadius, pivotOf, rotationOf, trianglePoints } from './geometry';
import type { DimLayer } from './spotlight';

/**
 * The dim layer of the spotlights (annotate/spotlight.ts): black at the layer's strength over `area` (the whole
 * picture, margins of a grown canvas included), with a hole for every spotlight. One mask for all of them, so the
 * holes join and nothing is darkened twice: the same picture as the exporter's `dim_layer` (crates/sc-annotate).
 */
export const SpotlightLayer = memo(function SpotlightLayer({ layer, area }: { layer: DimLayer; area: Rect }) {
  // not the annotation's id: one written by hand may hold what `url(#…)` cannot (a space, a parenthesis)
  const id = `spot-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`;
  return (
    <g className="spotlight-dim">
      <mask id={id} maskUnits="userSpaceOnUse" x={area.x} y={area.y} width={area.width} height={area.height}>
        <rect x={area.x} y={area.y} width={area.width} height={area.height} fill="#fff" />
        {layer.holes.map((h) => {
          const b = h.bounds, rot = rotationOf(h), c = pivotOf(h)!;
          const transform = rot ? `rotate(${rot} ${c.x} ${c.y})` : undefined;
          if (h.kind === 'triangle') return <polygon key={h.id} points={trianglePoints(b, h.apex).map((p) => `${p.x},${p.y}`).join(' ')} fill="#000" transform={transform} />;
          return h.kind === 'ellipse'
            ? <ellipse key={h.id} cx={b.x + b.width / 2} cy={b.y + b.height / 2} rx={b.width / 2} ry={b.height / 2} fill="#000" transform={transform} />
            : <rect key={h.id} x={b.x} y={b.y} width={b.width} height={b.height} rx={clampCornerRadius(h.cornerRadius, b.width, b.height)} fill="#000" transform={transform} />;
        })}
      </mask>
      <rect x={area.x} y={area.y} width={area.width} height={area.height} fill="#000" fillOpacity={layer.dim} mask={`url(#${id})`} />
    </g>
  );
});
