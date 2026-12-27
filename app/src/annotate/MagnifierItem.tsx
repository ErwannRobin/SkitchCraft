import { Fragment, memo, useId, type ReactNode } from 'react';
import type { ImageSummary } from '../lib/types';
import type { AnimationPlayer } from './animationPlayer';
import { clampCornerRadius, rotationOf } from './geometry';
import { castShadowOf, glassLayers, outlinePath, SHADOW_ALPHA } from './glass';
import { lensOf, type Magnifier } from './magnifier';
import { PicturePatch, type FetchRef, type ImageLayer, type Redaction } from './PixelatePreview';

/**
 * What a magnifier shows: the picture behind the shape and `children` (what the layer draws under it), both enlarged about
 * its center and cut to the shape, over the shadow it casts and under the light on its glass (when it has them). The shape
 * itself (its outline) is drawn over it, as any other. The same as the exporter's `magnify` (crates/sc-annotate).
 *
 * The picture is one image that already holds the image layers and every redaction (`PicturePatch`): no element in here
 * holds pixels a redaction hides, so neither does a copy of it (a magnifier behind another, or the SVG the web build
 * exports).
 */
export const MagnifierItem = memo(function MagnifierItem({ a, filters, doc, fetchRef, player, redactions, layers, children }: {
  a: Magnifier; /** False while the view moves: no shadow, as for the other shapes. */ filters: boolean; doc: ImageSummary | null; fetchRef: FetchRef; player?: AnimationPlayer | null;
  /** Every redaction and image layer of the picture, whatever their place in the list: they are part of the picture shown. */
  redactions?: readonly Redaction[]; layers?: readonly ImageLayer[];
  /** The annotations under the magnifier, in document px (the layer draws them a second time here). */
  children?: ReactNode;
}) {
  // not the annotation's id: one written by hand may hold what `url(#…)` cannot (a space, a parenthesis)
  const clip = `lens-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`;
  const l = lensOf(a);
  if (!l) return null;
  const b = a.bounds, c = l.center, rot = rotationOf(a), transform = rot ? `rotate(${rot} ${c.x} ${c.y})` : undefined;
  const line = Math.max(0, a.stroke?.width ?? 0), radius = a.kind === 'rect' ? clampCornerRadius(a.cornerRadius, b.width, b.height) : null;
  const shape = (more: object) => (radius === null
    ? <ellipse cx={c.x} cy={c.y} rx={b.width / 2} ry={b.height / 2} transform={transform} {...more} />
    : <rect x={b.x} y={b.y} width={b.width} height={b.height} rx={radius} transform={transform} {...more} />);
  const shadow = a.castShadow && filters ? castShadowOf(b) : null, light = a.glass ? glassLayers(b, radius, rot, line) : [];
  const room = shadow ? line + 3 * shadow.blur + 1 : 0;
  return (
    <g className="magnifier">
      <clipPath id={clip}>{shape({})}</clipPath>
      {shadow && (
        <>
          <filter id={`${clip}-shadow`} filterUnits="userSpaceOnUse" x={l.area.x - room} y={l.area.y - room} width={l.area.width + 2 * room} height={l.area.height + 2 * room}>
            <feGaussianBlur stdDeviation={shadow.blur} />
          </filter>
          <g className="magnifier-shadow" transform={`translate(${shadow.dx} ${shadow.dy})`} opacity={SHADOW_ALPHA}>
            <g filter={`url(#${clip}-shadow)`}>{shape({ fill: '#000', stroke: '#000', strokeWidth: line })}</g>
          </g>
        </>
      )}
      <g clipPath={`url(#${clip})`}>
        {/* the point p of the shape shows the point of the picture `sourcePoint(l, p)` */}
        <g transform={`translate(${c.x} ${c.y}) scale(${l.zoom}) translate(${-c.x} ${-c.y})`}>
          <PicturePatch region={l.source} doc={doc} fetchRef={fetchRef} player={player} redactions={redactions} layers={layers} />
          {children}
        </g>
      </g>
      {light.length > 0 && (
        <g className="magnifier-glass" transform={transform}>
          {light.map((g, i) => (
            <Fragment key={i}>
              <linearGradient id={`${clip}-g${i}`} gradientUnits="userSpaceOnUse" x1={g.from.x} y1={g.from.y} x2={g.to.x} y2={g.to.y}>
                {g.stops.map(([at, alpha], k) => <stop key={k} offset={at} stopColor={g.white ? '#fff' : '#000'} stopOpacity={alpha} />)}
              </linearGradient>
              {g.clip && <clipPath id={`${clip}-c${i}`}><path d={outlinePath(g.clip)} /></clipPath>}
              <path d={g.paths.map(outlinePath).join('')} fillRule="evenodd" fill={`url(#${clip}-g${i})`} clipPath={g.clip ? `url(#${clip}-c${i})` : undefined} />
            </Fragment>
          ))}
        </g>
      )}
    </g>
  );
});
