import { memo, type ReactNode } from 'react';
import type { AnimationPlayer } from './animationPlayer';
import { emojiImage } from '../lib/nativeEmoji';
import type { Annotation, Color, ImageSummary, Point, Rect } from '../lib/types';
import {
  annotationBounds, arrowCurve, arrowOutline, clampCornerRadius, FONT_STACK, haloArrow, haloEmoji, haloStamp, haloStroked, haloText, markerLayout, padRect,
  PILL_FILL, pivotOf, rgba, rotationOf, shadowEmoji, shadowStamp, shadowStroked, shadowText, stampIconTransform, stampLabelLayout, stampSymbol, textLayout,
} from './geometry';
import { iconOf, stampIconDrawing, useStampIcons } from '../lib/stampIcons';
import { isLinkNote } from '../viewer/pdfLinks';
import { EditedLine } from './EditedLine';
import { measureText } from './measure';
import { PixelatePreview, type FetchRef, type ImageLayer } from './PixelatePreview';

const col = (c: Color) => rgba(c);
const opaque = (c: Color) => rgba({ ...c, a: 255 });
const pts = (p: Point[]) => p.map((q) => `${q.x},${q.y}`).join(' ');
const WHITE = '#fff';
const OUTLINE_DEFAULT: Color = { r: 255, g: 255, b: 255, a: 255 };

/**
 * Shadow filter on an outer, unrotated group (the shadow keeps falling straight down), rotation on an inner group.
 * `bounds` is the axis-aligned bounds of the rotated body; the halo is covered by `pad`.
 */
function Finish({ id, a, bounds, shadow, pad, filters, alpha, children }: {
  id: string; a: Annotation; bounds: Rect; shadow: number; pad: number; filters: boolean; alpha: number; children: ReactNode;
}) {
  const region = padRect(bounds, pad + 3 * shadow);
  const rot = rotationOf(a), pv = pivotOf(a);
  return (
    <g opacity={alpha < 1 ? alpha : undefined} filter={filters ? `url(#sh-${id})` : undefined}>
      {filters && (
        <filter id={`sh-${id}`} filterUnits="userSpaceOnUse" x={region.x} y={region.y} width={region.width} height={region.height + shadow}>
          <feDropShadow dx={0} dy={shadow} stdDeviation={shadow / 2} floodColor="#000" floodOpacity={0.35} />
        </filter>
      )}
      <g transform={rot && pv ? `rotate(${rot} ${pv.x} ${pv.y})` : undefined}>{children}</g>
    </g>
  );
}

/**
 * The halo with the body on it. `hollow` (a transparent color): the body is cut out of the halo instead, so only the
 * border is left and the picture shows through (`Finish::hollow` in sc-annotate). `body` gets the paint to use.
 */
function HaloBody({ id, a, pad, hollow, color, halo, body }: { id: string; a: Annotation; pad: number; hollow: boolean; color: Color; halo: ReactNode; body(paint: string): ReactNode }) {
  if (!hollow) return <>{halo}{body(opaque(color))}</>;
  // inside the rotated group: the box of the unrotated element
  const r = padRect(annotationBounds({ ...a, rotation: 0 } as Annotation, measureText), pad + 1);
  return (
    <>
      <mask id={`cut-${id}`} maskUnits="userSpaceOnUse" x={r.x} y={r.y} width={r.width} height={r.height}>
        <rect x={r.x} y={r.y} width={r.width} height={r.height} fill={WHITE} />
        {body('#000')}
      </mask>
      <g mask={`url(#cut-${id})`}>{halo}</g>
    </>
  );
}

const DIRS16 = Array.from({ length: 16 }, (_, k) => [Math.cos((2 * Math.PI * k) / 16), Math.sin((2 * Math.PI * k) / 16)] as const);

/** Emoji halo: the emoji's alpha mask and 16 copies offset by o, tinted with the outline color, under the emoji. */
function EmojiHaloFilter({ id, box, o, outline }: { id: string; box: Rect; o: number; outline: Color }) {
  const r = padRect(box, o + 1);
  return (
    <filter id={id} filterUnits="userSpaceOnUse" x={r.x} y={r.y} width={r.width} height={r.height} colorInterpolationFilters="sRGB">
      <feFlood floodColor={opaque(outline)} floodOpacity={outline.a / 255} result="f" />
      <feComposite in="f" in2="SourceAlpha" operator="in" result="t" />
      {DIRS16.map(([dx, dy], k) => <feOffset key={k} in="t" dx={o * dx} dy={o * dy} result={`o${k}`} />)}
      <feMerge>
        {DIRS16.map((_, k) => <feMergeNode key={k} in={`o${k}`} />)}
        <feMergeNode in="SourceGraphic" />
      </feMerge>
    </filter>
  );
}

export interface ItemProps {
  a: Annotation; scale: number; filters: boolean; doc: ImageSummary | null; fetchRef: FetchRef;
  /** Draft being dragged: the pixelate preview refreshes while the pointer moves. */
  live?: boolean;
  /** The animation playing under the annotations (obscure previews follow its frames). */
  player?: AnimationPlayer | null;
  /** Redactions: the image layers (pasted or lifted pictures), part of the picture an obscured area hides. */
  layers?: ImageLayer[];
}

export const AnnotationItem = memo(function AnnotationItem({ a, scale, filters, doc, fetchRef, live, player, layers }: ItemProps) {
  // a stamp with an icon fetches the icon set the first time one is drawn, and is drawn again when it is there
  const stampIcons = useStampIcons(a.kind === 'stamp' && iconOf(a) !== null);
  if (isLinkNote(a)) return null; // a link note draws nothing
  const outline = ('outline' in a && a.outline) || OUTLINE_DEFAULT;
  const halo = outline.a > 0 ? col(outline) : null;
  const hollow = (c: Color) => c.a === 0 && halo !== null;
  const alpha = (c: Color) => (hollow(c) ? 1 : c.a / 255);
  const bounds = annotationBounds(a, measureText);
  switch (a.kind) {
    case 'arrow': {
      if (a.head === false) {
        const w = a.stroke.width, o = haloStroked(w), p = pts(arrowCurve(a.start, a.end, a.via, a.via2));
        return (
          <Finish id={a.id} a={a} bounds={bounds} shadow={shadowStroked(w)} pad={o} filters={filters} alpha={alpha(a.stroke.color)}>
            <HaloBody id={a.id} a={a} pad={o} hollow={hollow(a.stroke.color)} color={a.stroke.color}
              halo={halo && <polyline points={p} fill="none" stroke={halo} strokeWidth={w + 2 * o} strokeLinejoin="round" strokeLinecap="round" />}
              body={(c) => <polyline points={p} fill="none" stroke={c} strokeWidth={w} strokeLinejoin="round" strokeLinecap="round" />} />
          </Finish>
        );
      }
      const poly = arrowOutline(a.start, a.end, a.via, a.via2, a.stroke.width);
      if (!poly) return null;
      const w = a.stroke.width, o = haloArrow(w), p = pts(poly);
      return (
        <Finish id={a.id} a={a} bounds={bounds} shadow={shadowStroked(w)} pad={o} filters={filters} alpha={alpha(a.stroke.color)}>
          <HaloBody id={a.id} a={a} pad={o} hollow={hollow(a.stroke.color)} color={a.stroke.color}
            halo={halo && <polygon points={p} fill="none" stroke={halo} strokeWidth={2 * o} strokeLinejoin="round" />}
            body={(c) => <polygon points={p} fill={c} />} />
        </Finish>
      );
    }
    case 'rect': case 'ellipse': {
      const w = a.stroke?.width ?? 0, o = haloStroked(w), b = a.bounds;
      const shape = (extra: React.SVGProps<SVGRectElement & SVGEllipseElement>) => a.kind === 'rect'
        ? <rect x={b.x} y={b.y} width={b.width} height={b.height} rx={clampCornerRadius(a.cornerRadius, b.width, b.height)} {...(extra as object)} />
        : <ellipse cx={b.x + b.width / 2} cy={b.y + b.height / 2} rx={b.width / 2} ry={b.height / 2} {...(extra as object)} />;
      const ink = a.stroke?.color ?? a.fill, cut = !!ink && hollow(ink) && !(a.fill && a.fill.a > 0);
      return (
        <Finish id={a.id} a={a} bounds={bounds} shadow={shadowStroked(w)} pad={o} filters={filters && !!(a.stroke || a.fill)} alpha={a.stroke ? alpha(a.stroke.color) : 1}>
          {/* halo first, under everything (as the exporter): a filled shape keeps one clean edge */}
          {ink && (
            <HaloBody id={a.id} a={a} pad={o} hollow={cut} color={ink}
              halo={halo && shape({ fill: 'none', stroke: halo, strokeWidth: w + 2 * o, strokeLinejoin: 'round' })}
              body={(c) => (
                <>
                  {a.fill && shape({ fill: cut ? c : col(a.fill), stroke: 'none' })}
                  {a.stroke && (cut || a.stroke.color.a > 0) && shape({ fill: 'none', stroke: c, strokeWidth: w, strokeLinejoin: 'round' })}
                </>
              )} />
          )}
        </Finish>
      );
    }
    case 'highlight': {
      const rot = rotationOf(a), c = pivotOf(a)!;
      return <rect x={a.bounds.x} y={a.bounds.y} width={a.bounds.width} height={a.bounds.height} fill={col(a.color)} transform={rot ? `rotate(${rot} ${c.x} ${c.y})` : undefined} />;
    }
    case 'pen': {
      if (a.points.length < 1) return null;
      const w = a.stroke.width, p = pts(a.points.length === 1 ? [a.points[0], a.points[0]] : a.points);
      if (a.highlighter) return <polyline points={p} fill="none" stroke={col(a.stroke.color)} strokeWidth={w} strokeLinejoin="round" strokeLinecap="round" />;
      const o = haloStroked(w);
      return (
        <Finish id={a.id} a={a} bounds={bounds} shadow={shadowStroked(w)} pad={o} filters={filters} alpha={alpha(a.stroke.color)}>
          <HaloBody id={a.id} a={a} pad={o} hollow={hollow(a.stroke.color)} color={a.stroke.color}
            halo={halo && <polyline points={p} fill="none" stroke={halo} strokeWidth={w + 2 * o} strokeLinejoin="round" strokeLinecap="round" />}
            body={(c) => <polyline points={p} fill="none" stroke={c} strokeWidth={w} strokeLinejoin="round" strokeLinecap="round" />} />
        </Finish>
      );
    }
    case 'marker': {
      const m = markerLayout(a.position, a.radius), o = haloStamp(a.radius);
      return (
        <Finish id={a.id} a={a} bounds={bounds} shadow={shadowStamp(a.radius)} pad={o} filters={filters} alpha={alpha(a.color)}>
          <HaloBody id={a.id} a={a} pad={o} hollow={hollow(a.color)} color={a.color}
            halo={halo && <circle cx={a.position.x} cy={a.position.y} r={a.radius} fill="none" stroke={halo} strokeWidth={2 * o} />}
            body={(c) => <circle cx={a.position.x} cy={a.position.y} r={a.radius} fill={c} />} />
          {/* without a disc under it, the number takes the border's color */}
          <text x={a.position.x} y={m.baselineY} fontSize={m.fontSize} fontWeight="bold" textAnchor="middle" fill={hollow(a.color) && halo ? halo : WHITE} fontFamily={FONT_STACK}>{a.number}</text>
        </Finish>
      );
    }
    case 'stamp': {
      const r = a.radius, o = haloStamp(r), c = a.position;
      const drawing = stampIconDrawing(iconOf(a), stampIcons.state, stampIcons.icons);
      const sym = drawing === 'symbol' ? stampSymbol(a.symbol, c, r) : null;
      const lab = a.label ? stampLabelLayout(c, r, measureText(a.label, 0.62 * r)) : null;
      return (
        <Finish id={a.id} a={a} bounds={bounds} shadow={shadowStamp(r)} pad={o} filters={filters} alpha={a.color.a / 255}>
          {lab && a.label && (
            <>
              {halo && <rect x={lab.pill.x} y={lab.pill.y} width={lab.pill.width} height={lab.pill.height} rx={lab.rx} fill="none" stroke={halo} strokeWidth={2 * o} strokeLinejoin="round" />}
              <rect x={lab.pill.x} y={lab.pill.y} width={lab.pill.width} height={lab.pill.height} rx={lab.rx} fill={col(PILL_FILL)} />
              <text x={lab.textX} y={lab.baselineY} fontSize={lab.fontSize} fontWeight="bold" fill={WHITE} fontFamily={FONT_STACK}>{a.label}</text>
            </>
          )}
          {halo && <circle cx={c.x} cy={c.y} r={r} fill="none" stroke={halo} strokeWidth={2 * o} />}
          {/* data-stamp-icon: what a stamp with an icon shows, for the web export, which copies this layer (lib/web/canvas.ts) */}
          <circle cx={c.x} cy={c.y} r={r} fill={opaque(a.color)} data-stamp-icon={iconOf(a) === null ? undefined : stampIcons.icons ? 'loaded' : drawing === 'wait' ? 'wait' : 'failed'} />
          {Array.isArray(drawing) && <g transform={stampIconTransform(c, r)} fill={WHITE}>{drawing.map((d, i) => <path key={i} d={d} />)}</g>}
          {sym?.type === 'polyline' && <polyline points={pts(sym.points)} fill="none" stroke={WHITE} strokeWidth={sym.width} strokeLinecap="round" strokeLinejoin="round" />}
          {sym?.type === 'lines' && sym.segments.map((s, i) => <line key={i} x1={s[0].x} y1={s[0].y} x2={s[1].x} y2={s[1].y} stroke={WHITE} strokeWidth={sym.width} strokeLinecap="round" />)}
          {sym?.type === 'path' && <path d={sym.d} fill={WHITE} />}
          {sym?.type === 'path' && sym.strokeD && <path d={sym.strokeD} fill="none" stroke={WHITE} strokeWidth={sym.stroke} strokeLinecap="round" />}
          {sym?.type === 'glyph' && <text x={c.x} y={sym.baselineY} fontSize={sym.fontSize} fontWeight="bold" textAnchor="middle" fill={WHITE} fontFamily={FONT_STACK}>{sym.text}</text>}
        </Finish>
      );
    }
    case 'text': {
      if (a.line) return <EditedLine a={a} line={a.line} />;
      const l = textLayout(a.position, a.content, a.size, !!a.background, (s) => measureText(s, a.size));
      const o = haloText(a.size);
      const text = (paint: React.SVGProps<SVGTextElement>) => l.lines.map((s, i) => (
        <text key={i} x={a.position.x} y={l.baselines[i]} fontSize={a.size} fontWeight="bold" strokeLinejoin="round" fontFamily={FONT_STACK} style={{ whiteSpace: 'pre' }} {...paint}>{s}</text>
      ));
      return (
        <Finish id={a.id} a={a} bounds={bounds} shadow={shadowText(a.size)} pad={o} filters={filters} alpha={alpha(a.color)}>
          {l.background && a.background && <rect x={l.background.x} y={l.background.y} width={l.background.width} height={l.background.height} rx={0.25 * a.size} fill={col(a.background)} />}
          {hollow(a.color)
            ? <HaloBody id={a.id} a={a} pad={o} hollow color={a.color} halo={text({ fill: 'none', stroke: halo!, strokeWidth: 2 * o })} body={(c) => text({ fill: c })} />
            : text({ fill: opaque(a.color), stroke: halo ?? 'none', strokeWidth: 2 * o, paintOrder: 'stroke' })}
        </Finish>
      );
    }
    case 'emoji': {
      const url = emojiImage(a.glyph);
      if (!url || !(a.size > 0)) return null;
      const o = haloEmoji(a.size), box = { x: a.center.x - a.size / 2, y: a.center.y - a.size / 2, width: a.size, height: a.size };
      return (
        <Finish id={a.id} a={a} bounds={bounds} shadow={shadowEmoji(a.size)} pad={o} filters={filters} alpha={1}>
          {halo && <EmojiHaloFilter id={`eh-${a.id}`} box={box} o={o} outline={outline} />}
          <image href={url} x={box.x} y={box.y} width={box.width} height={box.height} preserveAspectRatio="xMidYMid meet" filter={halo ? `url(#eh-${a.id})` : undefined} />
        </Finish>
      );
    }
    case 'image': {
      const b = a.bounds, rot = rotationOf(a), c = pivotOf(a)!;
      if (!(b.width > 0 && b.height > 0) || !a.src) return null;
      // a pasted or lifted picture: stretched to its box, no halo or shadow (the exporter ignores the outline too)
      return (
        <image href={a.src} x={b.x} y={b.y} width={b.width} height={b.height} preserveAspectRatio="none" opacity={a.opacity != null && a.opacity < 1 ? a.opacity : undefined}
          transform={rot ? `rotate(${rot} ${c.x} ${c.y})` : undefined} style={{ imageRendering: 'auto' }} />
      );
    }
    case 'redaction': {
      const b = a.bounds;
      if (a.method === 'solid') {
        const x0 = Math.floor(b.x), y0 = Math.floor(b.y);
        return <rect className="redaction-solid" x={x0} y={y0} width={Math.ceil(b.x + b.width) - x0} height={Math.ceil(b.y + b.height) - y0} fill="#000" />;
      }
      return <PixelatePreview id={a.id} bounds={b} doc={doc} fetchRef={fetchRef} scale={scale} live={live} round={a.shape === 'ellipse'} mode={a.method === 'erase' ? 'erase' : 'pixelate'} player={player} layers={layers} />;
    }
  }
});
