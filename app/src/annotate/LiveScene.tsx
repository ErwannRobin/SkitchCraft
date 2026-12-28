// The magnifiers, and all that is over the first of them, while anything changes: a drag, a new shape, the view moving or
// zooming. In the annotation layer, one SVG, WebKit (the desktop app) paints all a magnifier enlarges again at every step.
// Here each part is painted once, on a layer of its own that the graphics card slides, scales and cuts. The annotation layer
// takes over again once things stand still (annotate/useLiveScene.ts).
import { memo, useId, useLayoutEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import type { Annotation, Point, Rect } from '../lib/types';
import { AnnotationItem } from './AnnotationItem';
import { clampCornerRadius, haloStroked, rotationOf, shadowEmoji, shadowStamp, shadowStroked, shadowText } from './geometry';
import { castShadowOf, SHADOW_ALPHA } from './glass';
import { isHighlight } from './highlight';
import { lensOf, type Lens, type Magnifier } from './magnifier';
import { lensParts } from './MagnifierItem';
import { LivePicture, type PictureSource } from './LivePicture';
import { movedBy } from './movedBy';
import { MAX_NESTING, reach, type StackEntry } from './paintStack';
import { measureText } from './measure';
import { SpotlightLayer } from './SpotlightLayer';
import type { DimLayer } from './spotlight';

const AT: CSSProperties = { position: 'absolute', left: 0, top: 0, transformOrigin: '0 0', willChange: 'transform' };

/** Most device px painted for one part of the scene; one that is larger is painted coarser until things stand still. */
const PAINT_MAX = 12e6;
/** The same for the soft shadow a magnifier casts: it has no detail to lose. */
const SHADOW_MAX = 6e4;
/** Most parts the annotations in one place are painted in: more are painted together, a few in each. */
const PARTS_MAX = 24;

/** Device px per document px to paint a part at: `px`, or less for a large one. Kept while the zoom changes little, so
 * zooming the view stretches what is painted instead of painting it at every step. */
function usePaintScale(px: number, box: Rect, most: number): number {
  const kept = useRef(0), k = kept.current;
  if (!k || px > 2 * k || px < k / 3) kept.current = px;
  return Math.min(kept.current, Math.sqrt(most / Math.max(1, box.width * box.height)));
}

/** The size of the shadow under an annotation (`Finish` in AnnotationItem.tsx), 0 for one that has none. */
function shadowOf(a: Annotation): number {
  switch (a.kind) {
    case 'arrow': return shadowStroked(a.stroke.width);
    case 'pen': return a.highlighter ? 0 : shadowStroked(a.stroke.width);
    case 'rect': case 'ellipse': case 'triangle': return isHighlight(a) || !(a.stroke || a.fill) ? 0 : shadowStroked(a.stroke?.width ?? 0);
    case 'marker': case 'stamp': return shadowStamp(a.radius);
    case 'text': return a.line ? 0 : shadowText(a.size);
    case 'emoji': return shadowEmoji(a.size);
    default: return 0;
  }
}

const ZERO: Point = { x: 0, y: 0 };
const BLACK = { r: 0, g: 0, b: 0 };
/** `v` with every color in it black, as see-through as it was. */
function blackened<T>(v: T): T {
  if (typeof v !== 'object' || !v || Array.isArray(v)) return v;
  if ('r' in v && 'g' in v && 'b' in v) return { ...v, ...BLACK };
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, blackened(x)])) as T;
}

/** SVG content in document px, painted once around `box` on a layer of its own (`r`: CSS px per document px), moved by `d`. */
function Paint({ box, d, r, opacity, filter, children }: { box: Rect; d: Point; r: number; opacity?: number; filter?: string; children: ReactNode }) {
  const w = Math.max(1, Math.ceil(box.width * r)), h = Math.max(1, Math.ceil(box.height * r));
  return (
    <div style={{ ...AT, width: w, height: h, transform: `translate(${box.x + d.x}px, ${box.y + d.y}px) scale(${1 / r})`, opacity, filter }}>
      <svg width={w} height={h} viewBox={`${box.x} ${box.y} ${w / r} ${h / r}`} style={{ display: 'block', overflow: 'hidden' }}>{children}</svg>
    </div>
  );
}

/**
 * A part of the scene: the annotations `list` over their shadows. A shadow is their black copy,
 * painted so small that enlarging it blurs it: WebKit takes a fifth of a second for an SVG blur filter around a large shape,
 * and the graphics card cannot make dozens of them in one frame either.
 */
function Painted({ box, d, px, list, shadows = true, scope, src, before }: {
  box: Rect; d: Point; px: number; list: readonly Annotation[]; shadows?: boolean; scope: string; src: PictureSource; /** Under the annotations. */ before?: ReactNode;
}) {
  const dpr = globalThis.devicePixelRatio || 1, r = usePaintScale(px, box, PAINT_MAX) / dpr;
  // an emoji is a picture, which has no black copy: the graphics card makes the shadow of one that is painted alone
  const emoji = shadows && list.length === 1 && list[0].kind === 'emoji', cast = shadows ? list.filter((a) => shadowOf(a) > 0 && (emoji || a.kind !== 'emoji')) : [];
  const fall = Math.max(0, ...cast.map(shadowOf));
  const draw = (a: Annotation, sub: string) => <AnnotationItem key={a.id} a={{ ...a, id: `${a.id}${scope}${sub}` }} scale={1} filters={false} doc={src.doc} fetchRef={src.fetchRef} player={src.player} live={!shadows} />;
  return (
    <>
      {fall > 0 && !emoji && <Paint box={box} d={{ x: d.x, y: d.y + fall }} r={Math.min(r, 1.5 / fall / dpr)} opacity={0.35}>{cast.map((a) => draw(blackened(a), '~sh'))}</Paint>}
      <Paint box={box} d={d} r={r} filter={emoji ? `drop-shadow(0 ${fall * r}px ${(fall * r) / 2}px rgba(0, 0, 0, 0.35))` : undefined}>{before}{list.map((a) => draw(a, ''))}</Paint>
    </>
  );
}
/** The content of a part is painted again only when it changes, not at each step of a move: only `d` differs then. */
const Still = memo(Painted, (a, b) => a.d.x === b.d.x && a.d.y === b.d.y && a.px === b.px && a.scope === b.scope && a.shadows === b.shadows && a.src.doc === b.src.doc
  && a.src.player === b.src.player && a.before === b.before && a.list.length === b.list.length && a.list.every((v, i) => v === b.list[i]) && sameBox(a.box, b.box));
const sameBox = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

/** The annotation as it was when it was last painted, and how far it has moved since: it is painted again only when more
 * than its place changes. */
function usePainted<T extends Annotation>(a: T): { a: T; d: Point } {
  const base = useRef(a);
  const d = movedBy(base.current, a);
  if (d) return { a: base.current, d };
  base.current = a;
  return { a, d: ZERO };
}

/** All that the scene draws from. */
export interface Scene {
  stack: readonly StackEntry[];
  /** For each magnifier what is under it, some room around it included (`shownBehind`). */
  behind: readonly (number[] | null)[];
  src: PictureSource; dim: DimLayer | null; dimArea: Rect;
}

function Item({ a: now, live, px, scope, src }: { a: Annotation; live?: boolean; px: number; scope: string; src: PictureSource }) {
  const { a, d } = usePainted(now);
  return <Still box={reach(a, measureText)} d={d} px={px} list={[a]} shadows={!live} scope={scope} src={src} />;
}
/** Several annotations that do not move, painted together. */
function Items({ list, px, scope, src }: { list: readonly Annotation[]; px: number; scope: string; src: PictureSource }) {
  const boxes = list.map((a) => reach(a, measureText));
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
  const box = { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) - x, height: Math.max(...boxes.map((b) => b.y + b.height)) - y };
  return <Still box={box} d={ZERO} px={px} list={list} scope={scope} src={src} />;
}

/** The dim layer of the spotlights. */
function Dim({ layer, area, px }: { layer: DimLayer; area: Rect; px: number }) {
  const r = usePaintScale(px, area, PAINT_MAX) / (globalThis.devicePixelRatio || 1);
  return <Paint box={area} d={ZERO} r={r}><SpotlightLayer layer={layer} area={area} /></Paint>;
}

/** The light on the glass of a magnifier and its outline. */
const LensPaint = memo(function LensPaint({ a, l, box, px, src }: { a: Magnifier; l: Lens; box: Rect; px: number; src: PictureSource }) {
  const id = `live-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`, glass = useMemo(() => lensParts(a, l, id, false).glass, [a, l, id]);
  return <Still box={box} d={ZERO} px={px} list={[a]} scope={id} src={src} before={glass} />;
});
/** The shadow a magnifier casts, blurred on a small canvas and enlarged. */
const LensShadow = memo(function LensShadow({ a, l, box, px }: { a: Magnifier; l: Lens; box: Rect; px: number }) {
  const ref = useRef<HTMLCanvasElement>(null), k = usePaintScale(px, box, SHADOW_MAX);
  const w = Math.max(1, Math.ceil(box.width * k)), h = Math.max(1, Math.ceil(box.height * k));
  useLayoutEffect(() => {
    const c = ref.current, g = c?.getContext('2d');
    if (!c || !g) return;
    c.width = w; c.height = h;
    const b = a.bounds, { dx, dy, blur } = castShadowOf(b), line = Math.max(0, a.stroke?.width ?? 0), far = 2 * w;
    // only the shadow is wanted: the shape itself is drawn outside the canvas. Shadows are placed and blurred in canvas px
    g.shadowColor = '#000'; g.shadowBlur = 2 * blur * k; g.shadowOffsetX = far + dx * k; g.shadowOffsetY = dy * k;
    g.setTransform(k, 0, 0, k, -far - box.x * k, -box.y * k);
    g.translate(l.center.x, l.center.y); g.rotate((rotationOf(a) * Math.PI) / 180);
    const hw = (b.width + line) / 2, hh = (b.height + line) / 2;
    g.beginPath();
    if (a.kind === 'ellipse') g.ellipse(0, 0, hw, hh, 0, 0, 2 * Math.PI);
    else { const r = clampCornerRadius(a.cornerRadius, b.width, b.height); g.roundRect(-hw, -hh, 2 * hw, 2 * hh, r > 0 ? r + line / 2 : 0); }
    g.fill();
  }, [a, l, box.x, box.y, k, w, h]);
  return <canvas ref={ref} width={w} height={h} style={{ ...AT, opacity: SHADOW_ALPHA, transform: `translate(${box.x}px, ${box.y}px) scale(${1 / k})` }} />;
});

/** A magnifier of the scene: its shadow, what it enlarges cut to its shape, its glass and its outline. */
function LiveLens({ at, a, l, scene, px, depth, scope }: { at: number; a: Magnifier; l: Lens; scene: Scene; px: number; depth: number; scope: string }) {
  const painted = usePainted(a), base = painted.a, baseLens = painted.d.x || painted.d.y ? lensOf(base)! : l;
  const b = a.bounds, rot = rotationOf(a), line = Math.max(0, a.stroke?.width ?? 0), radius = a.kind === 'rect' ? clampCornerRadius(a.cornerRadius, b.width, b.height) : null;
  // What was under it once stays, so it is not painted anew each time it comes back.
  const seen = useRef(new Set<string>()), near = scene.behind[at] ?? [];
  const idOf = (j: number) => { const e = scene.stack[j]; return e.t === 'dim' ? '' : e.a.id; };
  for (const j of near) seen.current.add(idOf(j));
  const under: number[] = [];
  for (let j = 0; j < at; j++) { const e = scene.stack[j]; if (seen.current.has(idOf(j)) && (e.t === 'dim' || (e.a.kind !== 'image' && e.a.kind !== 'redaction'))) under.push(j); }
  const grow = (r: Rect, m: number): Rect => ({ x: r.x - m, y: r.y - m, width: r.width + 2 * m, height: r.height + 2 * m });
  const shadow = castShadowOf(base.bounds), ring = line + haloStroked(line) + 4 * shadowStroked(line) + 2;
  const c = l.center;
  return (
    <>
      <div style={{ ...AT, transform: `translate(${painted.d.x}px, ${painted.d.y}px)` }}>
        {a.castShadow && <LensShadow a={base} l={baseLens} box={grow(baseLens.area, line + 3 * shadow.blur + Math.hypot(shadow.dx, shadow.dy) + 1)} px={px} />}
      </div>
      <div style={{
        ...AT, width: b.width, height: b.height, overflow: 'hidden', borderRadius: radius === null ? '50%' : radius,
        transformOrigin: '50% 50%', transform: `translate(${b.x}px, ${b.y}px)${rot ? ` rotate(${rot}deg)` : ''}`,
      }}>
        {/* from the center of the shape: the picture stays upright in a turned one */}
        <div style={{ ...AT, left: '50%', top: '50%', transform: `${rot ? `rotate(${-rot}deg) ` : ''}scale(${l.zoom}) translate(${-c.x}px, ${-c.y}px)` }}>
          <LivePicture region={l.source} px={px * l.zoom} src={scene.src} />
          <LiveEntries at={under} scene={scene} px={px * l.zoom} depth={depth + 1} scope={`${scope}~${at}`} />
        </div>
      </div>
      <div style={{ ...AT, transform: `translate(${painted.d.x}px, ${painted.d.y}px)` }}>
        <LensPaint a={base} l={baseLens} box={grow(baseLens.area, ring)} px={px} src={scene.src} />
      </div>
    </>
  );
}

/** The entries `at` of the stack, from the bottom up, in document px. `px`: device px per document px where they are drawn. */
export function LiveEntries({ at, scene, px, depth, scope }: { at: readonly number[]; scene: Scene; px: number; depth: number; scope: string }) {
  const { stack, src, dim, dimArea } = scene;
  // annotations that stand still are painted together when there are many
  const size = Math.ceil(at.length / PARTS_MAX), out: ReactNode[] = [];
  let run: Annotation[] = [], block = -1;
  const flush = () => { if (run.length) out.push(<Items key={`run${block}`} list={run} px={px} scope={scope} src={src} />); run = []; };
  for (const i of at) {
    const e = stack[i];
    if (e.t === 'dim') { flush(); if (dim) out.push(<Dim key="dim" layer={dim} area={dimArea} px={px} />); continue; }
    const l = depth < MAX_NESTING && scene.behind[i] ? lensOf(e.a as Magnifier) : null;
    if (l) { flush(); out.push(<LiveLens key={e.a.id} at={i} a={e.a as Magnifier} l={l} scene={scene} px={px} depth={depth} scope={scope} />); continue; }
    if (size > 1 && !e.live) {
      const b = Math.floor(i / size);
      if (b !== block) { flush(); block = b; }
      run.push(e.a);
      continue;
    }
    flush();
    out.push(<Item key={e.a.id} a={e.a} live={e.live} px={px} scope={scope} src={src} />);
  }
  flush();
  return out;
}
