import { memo, useId, type ReactNode, type SVGProps } from 'react';
import type { ImageSummary, Rect } from '../lib/types';
import type { AnimationPlayer } from './animationPlayer';
import { Finish } from './AnnotationItem';
import { haloStroked, rgba, shadowStroked } from './geometry';
import { connectorLine, cornerRadius, detailWidth, drawableLens, magnifierBounds, type Magnifier } from './magnifier';
import { PicturePatch, type FetchRef, type ImageLayer, type Redaction } from './PixelatePreview';

const WHITE = { r: 255, g: 255, b: 255, a: 255 };

/**
 * A magnifier: the mark around its source and the line to the bubble, then the bubble (the picture around the source
 * and `children`, what the layer draws under the magnifier, both enlarged and cut to the bubble), then its border.
 * The same parts, in the same order, as the exporter's `draw_magnifier` (crates/sc-annotate): the bubble shows what
 * is under the magnifier, never the magnifier itself or what comes after it.
 *
 * The picture in the bubble is one image that already holds the image layers and every redaction (`PicturePatch`):
 * no element of a bubble holds pixels a redaction hides, so neither does a copy of it (a bubble in a bubble, or the
 * SVG the web build exports).
 */
export const MagnifierItem = memo(function MagnifierItem({ a, filters, doc, fetchRef, player, redactions, layers, empty = false, children }: {
  a: Magnifier; filters: boolean; doc: ImageSummary | null; fetchRef: FetchRef; player?: AnimationPlayer | null;
  /** Every redaction and image layer of the picture, whatever their place in the list: they are part of the picture shown. */
  redactions?: readonly Redaction[]; layers?: readonly ImageLayer[];
  /** A bubble past the nesting limit: its outline only, nothing inside. */
  empty?: boolean;
  /** The annotations under the magnifier, in document px (the layer draws them a second time here). */
  children?: ReactNode;
}) {
  // not the annotation's id: one written by hand may hold what `url(#…)` cannot (a space, a parenthesis)
  const clip = `lens-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`;
  const l = drawableLens(a);
  if (!l) return null;
  const w = Math.max(0, a.stroke.width), o = haloStroked(w), wd = detailWidth(w), outline = a.outline ?? WHITE;
  const halo = outline.a > 0 ? rgba(outline) : null, colour = rgba({ ...a.stroke.color, a: 255 }), alpha = a.stroke.color.a / 255;
  const bounds = magnifierBounds(a), s = l.source, b = l.bubble;
  const shape = (r: Rect, extra: SVGProps<SVGRectElement & SVGEllipseElement>) => (l.shape === 'rect'
    ? <rect x={r.x} y={r.y} width={r.width} height={r.height} rx={cornerRadius(l, r)} {...(extra as object)} />
    : <ellipse cx={r.x + r.width / 2} cy={r.y + r.height / 2} rx={r.width / 2} ry={r.height / 2} {...(extra as object)} />);
  const line = a.connector === false ? null : connectorLine(l);
  const joined = (stroke: string, width: number) => line && <line x1={line[0].x} y1={line[0].y} x2={line[1].x} y2={line[1].y} stroke={stroke} strokeWidth={width} strokeLinecap="round" />;
  return (
    <g className="magnifier">
      {w > 0 && (
        <Finish id={`${a.id}-mark`} a={a} bounds={bounds} shadow={shadowStroked(w)} pad={o} filters={filters} alpha={alpha}>
          {halo && shape(s, { fill: 'none', stroke: halo, strokeWidth: wd + 2 * o, strokeLinejoin: 'round' })}
          {halo && joined(halo, wd + 2 * o)}
          {shape(s, { fill: 'none', stroke: colour, strokeWidth: wd, strokeLinejoin: 'round' })}
          {joined(colour, wd)}
        </Finish>
      )}
      {!empty && <clipPath id={clip}>{shape(b, {})}</clipPath>}
      {!empty && (
        <g clipPath={`url(#${clip})`}>
          {/* the point p of the bubble shows the point of the picture `sourcePoint(l, p)` */}
          <g transform={`translate(${b.x + b.width / 2} ${b.y + b.height / 2}) scale(${l.zoom}) translate(${-(s.x + s.width / 2)} ${-(s.y + s.height / 2)})`}>
            <PicturePatch region={s} doc={doc} fetchRef={fetchRef} pixelated={!!a.pixelated} player={player} redactions={redactions} layers={layers} />
            {children}
          </g>
        </g>
      )}
      {w > 0 && (
        <Finish id={a.id} a={a} bounds={bounds} shadow={shadowStroked(w)} pad={o} filters={filters} alpha={alpha}>
          {halo && shape(b, { fill: 'none', stroke: halo, strokeWidth: w + 2 * o, strokeLinejoin: 'round' })}
          {shape(b, { fill: 'none', stroke: colour, strokeWidth: w, strokeLinejoin: 'round' })}
        </Finish>
      )}
    </g>
  );
});
