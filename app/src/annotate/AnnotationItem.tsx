import { memo, type ReactNode } from 'react';
import type { AnimationPlayer } from './animationPlayer';
import { emojiImage } from '../lib/nativeEmoji';
import type { Annotation, Color, ImageSummary, Point, Rect } from '../lib/types';
import {
  arrowCurve, arrowOutline, clampCornerRadius, FONT_STACK, haloArrow, haloEmoji, haloStamp, haloStroked, haloText, markerLayout, padRect, trianglePoints,
  PILL_FILL, pivotOf, rgba, rotationOf, shadowEmoji, shadowStamp, shadowStroked, shadowText, stampIconTransform, stampLabelLayout, stampSymbol, textLayout,
} from './geometry';
import { highlightColor, isHighlight } from './highlight';
import { CHALK_SIZE, draftArrow, draftDisc, draftPill, draftSeed, draftShapeOf, draftStroke, drawnBounds, grainOf } from './draft';
import chalk from '../../../assets/textures/chalk.png?inline';
import { iconOf, stampIconDrawing, useStampIcons } from '../lib/stampIcons';
import { isLinkNote } from '../viewer/pdfLinks';
import { EditedLine } from './EditedLine';
import { fontStack, useHandFont } from './handFont';
import { measureText } from './measure';
import { PixelatePreview, type FetchRef, type ImageLayer } from './PixelatePreview';

const col = (c: Color) => rgba(c);
const opaque = (c: Color) => rgba({ ...c, a: 255 });
const pts = (p: Point[]) => p.map((q) => `${q.x},${q.y}`).join(' ');
const closed = (p: Point[]) => `M${pts(p)}Z`;
const WHITE = '#fff';
const OUTLINE_DEFAULT: Color = { r: 255, g: 255, b: 255, a: 255 };

/** The chalk of the Draft style, once in the layer: each draft annotation lays it its own way (`Finish`). Inline, so the copy
 * of the layer that the web build exports holds it too. */
export const ChalkTile = () => (
  <pattern id="chalk" width={CHALK_SIZE} height={CHALK_SIZE} patternUnits="userSpaceOnUse"><image href={chalk} width={CHALK_SIZE} height={CHALK_SIZE} /></pattern>
);

/**
 * Shadow filter on an outer, unrotated group (the shadow keeps falling straight down), rotation on an inner group.
 * `bounds` is the axis-aligned bounds of the rotated body; the halo is covered by `pad`. A draft annotation is drawn in
 * chalk: border, body and shadow are thinned by the tile (`Canvas::finish_with` in sc-annotate), but not `top`, what is
 * written on the body.
 */
function Finish({ id, a, bounds, shadow, pad, filters, alpha, children, top }: {
  id: string; a: Annotation; bounds: Rect; shadow: number; pad: number; filters: boolean; alpha: number; children: ReactNode; top?: ReactNode;
}) {
  const region = padRect(bounds, pad + 3 * shadow);
  const rot = rotationOf(a), pv = pivotOf(a), grain = grainOf(a);
  const opacity = alpha < 1 ? alpha : undefined, turn = rot && pv ? `rotate(${rot} ${pv.x} ${pv.y})` : undefined;
  const finished = (
    // the filter, then the mask, on one element: around a filtered group, WebKit cuts the shadow off
    <g opacity={grain ? undefined : opacity} filter={filters ? `url(#sh-${id})` : undefined} mask={grain ? `url(#ck-${id})` : undefined}>
      {filters && (
        <filter id={`sh-${id}`} filterUnits="userSpaceOnUse" x={region.x} y={region.y} width={region.width} height={region.height + shadow}>
          <feDropShadow dx={0} dy={shadow} stdDeviation={shadow / 2} floodColor="#000" floodOpacity={0.35} />
        </filter>
      )}
      <g transform={turn}>{children}{!grain && top}</g>
    </g>
  );
  if (!grain) return finished;
  const box = { x: region.x, y: region.y, width: region.width, height: region.height + shadow }, { anchor, scale, shift, least } = grain;
  return (
    <g opacity={opacity}>
      <pattern id={`gr-${id}`} href="#chalk" patternTransform={`${turn ?? ''} translate(${anchor.x} ${anchor.y}) scale(${scale}) translate(${-shift[0]} ${-shift[1]})`} />
      <mask id={`ck-${id}`} maskUnits="userSpaceOnUse" {...box}>
        {least > 0 && <rect {...box} fill={WHITE} opacity={least} />}
        <rect {...box} fill={`url(#gr-${id})`} />
      </mask>
      {finished}
      {top && <g transform={turn}>{top}</g>}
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
  const r = padRect(drawnBounds({ ...a, rotation: 0 } as Annotation, measureText), pad + 1);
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

/** The disc of a marker or a stamp, clean or (with a seed) in the Draft style. `icon`: its `data-stamp-icon`. */
function Disc({ c, r, seed, paint, icon }: { c: Point; r: number; seed: number | null; paint: React.SVGProps<SVGPathElement & SVGCircleElement>; icon?: string }) {
  const props = { ...(paint as object), 'data-stamp-icon': icon };
  return seed === null ? <circle cx={c.x} cy={c.y} r={r} {...props} /> : <path d={closed(draftDisc(c, r, seed))} strokeLinejoin="round" {...props} />;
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
  useHandFont();
  if (isLinkNote(a)) return null; // a link note draws nothing
  const outline = ('outline' in a && a.outline) || OUTLINE_DEFAULT;
  const halo = outline.a > 0 ? col(outline) : null;
  const hollow = (c: Color) => c.a === 0 && halo !== null;
  const alpha = (c: Color) => (hollow(c) ? 1 : c.a / 255);
  const bounds = drawnBounds(a, measureText), seed = draftSeed(a);
  switch (a.kind) {
    case 'arrow': {
      if (a.head === false && seed === null) {
        const w = a.stroke.width, o = haloStroked(w), p = pts(arrowCurve(a.start, a.end, a.via, a.via2));
        return (
          <Finish id={a.id} a={a} bounds={bounds} shadow={shadowStroked(w)} pad={o} filters={filters} alpha={alpha(a.stroke.color)}>
            <HaloBody id={a.id} a={a} pad={o} hollow={hollow(a.stroke.color)} color={a.stroke.color}
              halo={halo && <polyline points={p} fill="none" stroke={halo} strokeWidth={w + 2 * o} strokeLinejoin="round" strokeLinecap="round" />}
              body={(c) => <polyline points={p} fill="none" stroke={c} strokeWidth={w} strokeLinejoin="round" strokeLinecap="round" />} />
          </Finish>
        );
      }
      const poly = seed === null ? arrowOutline(a.start, a.end, a.via, a.via2, a.stroke.width) : draftArrow(a.start, a.end, a.via, a.via2, a.stroke.width, a.head !== false, seed);
      if (!poly) return null;
      // a draft line is a filled outline too (its width is uneven), with the halo of a line
      const w = a.stroke.width, o = a.head === false ? haloStroked(w) : haloArrow(w), p = pts(poly);
      return (
        <Finish id={a.id} a={a} bounds={bounds} shadow={shadowStroked(w)} pad={o} filters={filters} alpha={alpha(a.stroke.color)}>
          <HaloBody id={a.id} a={a} pad={o} hollow={hollow(a.stroke.color)} color={a.stroke.color}
            halo={halo && <polygon points={p} fill="none" stroke={halo} strokeWidth={2 * o} strokeLinejoin="round" />}
            body={(c) => <polygon points={p} fill={c} />} />
        </Finish>
      );
    }
    case 'rect': case 'ellipse': case 'triangle': {
      const w = a.stroke?.width ?? 0, o = haloStroked(w), b = a.bounds;
      const draft = draftShapeOf(a), area = draft && closed(draft.area), lines = draft && w > 0 && draft.strokes.map(closed).join('');
      const shape = (extra: React.SVGProps<SVGRectElement & SVGEllipseElement & SVGPolygonElement>) => draft
        ? <path d={area!} {...(extra as object)} />
        : a.kind === 'triangle'
        ? <polygon points={pts(trianglePoints(b, a.apex))} {...(extra as object)} />
        : a.kind === 'rect'
        ? <rect x={b.x} y={b.y} width={b.width} height={b.height} rx={clampCornerRadius(a.cornerRadius, b.width, b.height)} {...(extra as object)} />
        : <ellipse cx={b.x + b.width / 2} cy={b.y + b.height / 2} rx={b.width / 2} ry={b.height / 2} {...(extra as object)} />;
      if (isHighlight(a)) {
        const c = highlightColor(a), rot = rotationOf(a), pv = pivotOf(a)!;
        return c && shape({ fill: col(c), transform: rot ? `rotate(${rot} ${pv.x} ${pv.y})` : undefined });
      }
      const ink = a.stroke?.color ?? a.fill, cut = !!ink && hollow(ink) && !(a.fill && a.fill.a > 0);
      return (
        <Finish id={a.id} a={a} bounds={bounds} shadow={shadowStroked(w)} pad={o} filters={filters && !!(a.stroke || a.fill)} alpha={a.stroke ? alpha(a.stroke.color) : 1}>
          {/* halo first, under everything (as the exporter): a filled shape keeps one clean edge */}
          {ink && (
            <HaloBody id={a.id} a={a} pad={o} hollow={cut} color={ink}
              // the lines of a draft shape are outlines to fill: their border is a ring around them
              halo={halo && (lines ? <path d={lines} fill="none" stroke={halo} strokeWidth={2 * o} strokeLinejoin="round" />
                : shape({ fill: 'none', stroke: halo, strokeWidth: w + 2 * o, strokeLinejoin: 'round' }))}
              body={(c) => (
                <>
                  {a.fill && shape({ fill: cut ? c : col(a.fill), stroke: 'none' })}
                  {a.stroke && (cut || a.stroke.color.a > 0) && (lines ? <path d={lines} fill={c} /> : shape({ fill: 'none', stroke: c, strokeWidth: w, strokeLinejoin: 'round' }))}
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
      const o = haloStroked(w), rough = seed === null ? null : draftStroke(a.points, w, seed).map(closed).join('');
      return (
        <Finish id={a.id} a={a} bounds={bounds} shadow={shadowStroked(w)} pad={o} filters={filters} alpha={alpha(a.stroke.color)}>
          <HaloBody id={a.id} a={a} pad={o} hollow={hollow(a.stroke.color)} color={a.stroke.color}
            halo={halo && (rough !== null ? <path d={rough} fill="none" stroke={halo} strokeWidth={2 * o} strokeLinejoin="round" />
              : <polyline points={p} fill="none" stroke={halo} strokeWidth={w + 2 * o} strokeLinejoin="round" strokeLinecap="round" />)}
            body={(c) => (rough !== null ? <path d={rough} fill={c} />
              : <polyline points={p} fill="none" stroke={c} strokeWidth={w} strokeLinejoin="round" strokeLinecap="round" />)} />
        </Finish>
      );
    }
    case 'marker': {
      const m = markerLayout(a.position, a.radius), o = haloStamp(a.radius);
      const disc = (paint: React.SVGProps<SVGPathElement & SVGCircleElement>) => <Disc c={a.position} r={a.radius} seed={seed} paint={paint} />;
      return (
        <Finish id={a.id} a={a} bounds={bounds} shadow={shadowStamp(a.radius)} pad={o} filters={filters} alpha={alpha(a.color)}
          // without a disc under it, the number takes the border's color
          top={<text x={a.position.x} y={m.baselineY} fontSize={m.fontSize} fontWeight="bold" textAnchor="middle" fill={hollow(a.color) && halo ? halo : WHITE} fontFamily={fontStack(seed !== null)}>{a.number}</text>}>
          <HaloBody id={a.id} a={a} pad={o} hollow={hollow(a.color)} color={a.color}
            halo={halo && disc({ fill: 'none', stroke: halo, strokeWidth: 2 * o })}
            body={(c) => disc({ fill: c })} />
        </Finish>
      );
    }
    case 'stamp': {
      const r = a.radius, o = haloStamp(r), c = a.position;
      const drawing = stampIconDrawing(iconOf(a), stampIcons.state, stampIcons.icons);
      const sym = drawing === 'symbol' ? stampSymbol(a.symbol, c, r) : null;
      const lab = a.label ? stampLabelLayout(c, r, measureText(a.label, 0.62 * r, seed !== null)) : null;
      const pill = lab && ((paint: React.SVGProps<SVGPathElement & SVGRectElement>) => seed === null
        ? <rect x={lab.pill.x} y={lab.pill.y} width={lab.pill.width} height={lab.pill.height} rx={lab.rx} {...(paint as object)} />
        : <path d={closed(draftPill(lab.pill, lab.rx, r, seed))} {...(paint as object)} />);
      const top = (
        <>
          {lab && <text x={lab.textX} y={lab.baselineY} fontSize={lab.fontSize} fontWeight="bold" fill={WHITE} fontFamily={fontStack(seed !== null)}>{a.label}</text>}
          {Array.isArray(drawing) && <g transform={stampIconTransform(c, r)} fill={WHITE}>{drawing.map((d, i) => <path key={i} d={d} />)}</g>}
          {sym?.type === 'polyline' && <polyline points={pts(sym.points)} fill="none" stroke={WHITE} strokeWidth={sym.width} strokeLinecap="round" strokeLinejoin="round" />}
          {sym?.type === 'lines' && sym.segments.map((s, i) => <line key={i} x1={s[0].x} y1={s[0].y} x2={s[1].x} y2={s[1].y} stroke={WHITE} strokeWidth={sym.width} strokeLinecap="round" />)}
          {sym?.type === 'path' && <path d={sym.d} fill={WHITE} />}
          {sym?.type === 'path' && sym.strokeD && <path d={sym.strokeD} fill="none" stroke={WHITE} strokeWidth={sym.stroke} strokeLinecap="round" />}
          {sym?.type === 'glyph' && <text x={c.x} y={sym.baselineY} fontSize={sym.fontSize} fontWeight="bold" textAnchor="middle" fill={WHITE} fontFamily={FONT_STACK}>{sym.text}</text>}
        </>
      );
      return (
        <Finish id={a.id} a={a} bounds={bounds} shadow={shadowStamp(r)} pad={o} filters={filters} alpha={a.color.a / 255} top={top}>
          {pill && (
            <>
              {halo && pill({ fill: 'none', stroke: halo, strokeWidth: 2 * o, strokeLinejoin: 'round' })}
              {pill({ fill: col(PILL_FILL) })}
            </>
          )}
          {halo && <Disc c={c} r={r} seed={seed} paint={{ fill: 'none', stroke: halo, strokeWidth: 2 * o }} />}
          {/* data-stamp-icon: what a stamp with an icon shows, for the web export, which copies this layer (lib/web/canvas.ts) */}
          <Disc c={c} r={r} seed={seed} paint={{ fill: opaque(a.color) }} icon={iconOf(a) === null ? undefined : stampIcons.icons ? 'loaded' : drawing === 'wait' ? 'wait' : 'failed'} />
        </Finish>
      );
    }
    case 'text': {
      if (a.line) return <EditedLine a={a} line={a.line} />;
      const l = textLayout(a.position, a.content, a.size, !!a.background, (s) => measureText(s, a.size, seed !== null));
      const o = haloText(a.size);
      const text = (paint: React.SVGProps<SVGTextElement>) => l.lines.map((s, i) => (
        <text key={i} x={a.position.x} y={l.baselines[i]} fontSize={a.size} fontWeight="bold" strokeLinejoin="round" fontFamily={fontStack(seed !== null)} style={{ whiteSpace: 'pre' }} {...paint}>{s}</text>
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
      return <PixelatePreview id={a.id} bounds={b} doc={doc} fetchRef={fetchRef} scale={scale} live={live} round={a.shape === 'ellipse'} mode={a.method} player={player} layers={layers} />;
    }
  }
});
