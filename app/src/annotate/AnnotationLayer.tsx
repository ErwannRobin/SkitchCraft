import { Fragment, useEffect, useId, useMemo, useRef, type ReactNode } from 'react';
import type { Annotation, Rect } from '../lib/types';
import type { CanvasCtx } from '../viewer/ImageCanvas';
import type { Size, View } from '../viewer/viewport';
import { AnnotationItem, ChalkTile } from './AnnotationItem';
import type { ImageLayer, Redaction } from './PixelatePreview';
import { paintOrder } from './geometry';
import { CropOverlay, MarqueeOverlay, PixelSelectionOverlay, SelectionOverlay, SnapGuidesOverlay } from './SelectionOverlay';
import { TextEditor } from './TextEditor';
import { RulerShapes } from './RulerOverlay';
import { SpotlightLayer } from './SpotlightLayer';
import { dimLayer } from './spotlight';
import { MagnifierItem } from './MagnifierItem';
import { isMagnifier, lensOf } from './magnifier';
import { warmCells, type PictureSource } from './LivePicture';
import { LiveEntries, type Scene } from './LiveScene';
import { useLiveScene } from './useLiveScene';
import { measureText } from './measure';
import { MAX_NESTING, pageTextFirst, paintStack, shownBehind, type StackEntry } from './paintStack';
import type { Annotator } from './useAnnotator';
import type { AnimationPlayer } from './animationPlayer';
import { t } from '../i18n';
import type { LayerPreview } from '../edit/useImageEdits';

/** The copies of an annotation drawn inside magnifiers: the same data under another id, so the ids of its filters and
 * clip paths stay unique in the page. Kept, so a copy is the same object from one render to the next. */
const copies = new WeakMap<Annotation, Map<string, Annotation>>();
function copyFor(a: Annotation, suffix: string): Annotation {
  if (!suffix) return a;
  let byScope = copies.get(a);
  if (!byScope) copies.set(a, byScope = new Map());
  let c = byScope.get(suffix);
  if (!c) byScope.set(suffix, c = { ...a, id: `${a.id}${suffix}` });
  return c;
}

const HIDDEN = { display: 'none' } as const;
/** How far past what a magnifier shows its scene is ready, in parts of its size. */
const ROOM = 0.5;

interface Props {
  view: View; vp: Size; annotator: Annotator; ctx: CanvasCtx; player?: AnimationPlayer | null;
  /** Straightening preview: the annotations turn with the picture (clockwise degrees); the crop box stays level. */
  tilt?: number;
  /** false: no selection frame, handles, snap guides or marquee (the live drawing shows them in a window the video leaves out). */
  chrome?: boolean;
  /** Image layers shown as an open edit mode previews them (by id: picture, rotation). */
  layerPreview?: LayerPreview | null;
  /** The canvas when annotations past the picture have grown it (document px): the spotlights' dim layer covers it,
   * as it covers the whole exported picture. Absent or null: the picture. */
  canvas?: Rect | null;
  /** On a backdrop: what its rounded corners leave of the annotations (an even-odd SVG path in document px,
   * backdrop.ts `cornerClipPath`). It cuts the committed annotations only, as the export does: the drawing in progress,
   * the selection frame and handles, the guides and the text box are never cut. */
  paintClip?: string | null;
  /** The live drawing's "Fade out": the ids of the drawings fading out now, `paused` while their fade stands still. */
  fade?: { ids: ReadonlySet<string>; paused: boolean };
}

export function AnnotationLayer({ view, vp, annotator: an, ctx, player, tilt = 0, chrome = true, layerPreview, canvas, paintClip, fade }: Props) {
  const clipId = `annot-clip-${useId().replace(/[^a-z0-9]/gi, '')}`, cut = paintClip ? `url(#${clipId})` : undefined;
  const { draft, editor, cropDraft, marquee } = an;
  const annotations = useMemo(() => (layerPreview
    ? an.annotations.map((a) => (a.kind === 'image' && layerPreview[a.id] ? { ...a, ...layerPreview[a.id] } : a))
    : an.annotations), [an.annotations, layerPreview]);
  const fetchRef = useRef<CanvasCtx['fetchTile'] | undefined>(undefined); fetchRef.current = ctx.fetchTile;
  const s = view.scale;
  const tx = vp.width / 2 - view.cx * s, ty = vp.height / 2 - view.cy * s;
  const filters = !ctx.interacting;
  const hs = 12 / s;
  // hidden (pointer tool, advanced mode): only the picture shows, with the pixel selection and the crop
  const hidden = an.annotationsHidden;
  const draftRedaction = draft?.kind === 'redaction' ? draft : null;
  // the spotlights (the one being drawn too) share one dim layer, drawn where the first of them is in the list
  const dim = useMemo(() => (hidden ? null : dimLayer(annotations, draft)), [annotations, draft, hidden]);
  // edited lines of a PDF page's text are the page's content: under everything drawn on the page (as in the saved PDF)
  const ordered = useMemo(() => (hidden ? [] : pageTextFirst(paintOrder(annotations))), [annotations, hidden]);
  const dimArea = useMemo(() => canvas ?? { x: 0, y: 0, width: ctx.doc.width, height: ctx.doc.height }, [canvas, ctx.doc.width, ctx.doc.height]);
  // the image layers are part of the picture: obscured areas hide them too (as the exporter does)
  const layers = useMemo(() => annotations.filter((a): a is ImageLayer => a.kind === 'image'), [annotations]);
  // every redaction, the one being drawn too: a magnifier shows the picture with all of them, wherever they are in the list
  const redactions = useMemo(() => {
    const list = annotations.filter((a): a is Redaction => a.kind === 'redaction');
    return draftRedaction ? [...list, draftRedaction] : list;
  }, [annotations, draftRedaction]);
  // where the draft goes in paint order: after the last image layer and the last pixelate (pixelate draft) or the last
  // redaction (solid draft)
  const solidDraft = draftRedaction?.method === 'solid';
  const lastRedaction = useMemo(() => {
    let at = -1;
    ordered.forEach((a, i) => { if (a.kind === 'image' || (a.kind === 'redaction' && (solidDraft || a.method === 'pixelate'))) at = i; });
    return at;
  }, [ordered, solidDraft]);
  // everything drawn, from the bottom up; a magnifier draws what is behind it a second time, enlarged
  const stack = useMemo(() => paintStack(ordered, { dimAt: dim?.at, draft, draftAfter: lastRedaction, hidden: editor?.id }),
    [ordered, dim?.at, draft, lastRedaction, editor?.id]);
  const behind = useMemo(() => shownBehind(stack, measureText), [stack]);
  const fadeGroup = (going: boolean, children: ReactNode) => (
    <g className={going ? 'annot-fading' : undefined} style={fade?.paused ? { animationPlayState: 'paused' } : undefined}>{children}</g>
  );
  const draw = (e: StackEntry, i: number, depth: number, scope: string): ReactNode => {
    if (e.t === 'dim') {
      if (!dim) return null;
      const layer = <SpotlightLayer layer={dim} area={dimArea} />;
      // the dim layer goes with the last of its spotlights
      return <Fragment key={`dim${scope}`}>{fade ? fadeGroup(dim.holes.every((h) => fade.ids.has(h.id)), layer) : layer}</Fragment>;
    }
    const a = copyFor(e.a, scope), under = depth < MAX_NESTING ? behind[i] : null;
    const item = <AnnotationItem a={a} scale={s} filters={!e.live && filters} doc={ctx.doc} fetchRef={fetchRef} player={player} layers={a.kind === 'redaction' ? layers : undefined} live={e.live} />;
    return (
      <Fragment key={a.id}>
        {under && isMagnifier(a) && (
          <MagnifierItem a={a} filters={!e.live && filters} doc={ctx.doc} fetchRef={fetchRef} player={player} redactions={redactions} layers={layers}>
            {under.map((j) => draw(stack[j], j, depth + 1, `${scope}~${i}`))}
          </MagnifierItem>
        )}
        {/* always in a group where drawings can fade, so an item is not mounted anew when its fade starts */}
        {fade ? fadeGroup(fade.ids.has(a.id), item) : item}
      </Fragment>
    );
  };
  const selected = useMemo(() => {
    const ids = new Set(an.selectedIds);
    return annotations.filter((a) => ids.has(a.id) && a.id !== editor?.id);
  }, [an.selectedIds, annotations, editor?.id]);
  // The committed annotations go in two runs, cut where a redaction draft is drawn (the only thing that paints between
  // them): one group per run, so a backdrop clips two groups, not one per annotation, on every pan and zoom frame. The dim
  // layer of a first spotlight being drawn is cut like the committed one: it covers the whole picture.
  const isEntry = (e: StackEntry) => e.t === 'item' && e.a.id === ordered[lastRedaction]?.id;
  const split = stack.findIndex(isEntry) + 1, top = split + (draftRedaction ? 1 : 0);
  const end = stack.length - (draft && !draftRedaction ? 1 : 0);
  const run = (from: number, to: number, hide = false) => to > from && (
    <g style={hide ? HIDDEN : undefined} clipPath={cut} data-backdrop-cut={cut ? '' : undefined}>
      {stack.slice(from, to).map((e, k) => draw(e, from + k, 0, ''))}
    </g>
  );
  // From the first magnifier up, everything is drawn by the live scene while anything changes: in this layer, one SVG,
  // the browser would paint all that the magnifiers enlarge again at every step (LiveScene.tsx).
  const first = stack.findIndex((_, i) => behind[i]), from = first < 0 ? stack.length : Math.max(first, top);
  const phase = useLiveScene(first >= 0 && chrome && !fade, an.transforming || !!draft || ctx.interacting,
    [stack, dim, dimArea, layers, paintClip, tilt, s, tx, ty, vp.width, vp.height]);
  const live = phase !== 'layer', dpr = globalThis.devicePixelRatio || 1;
  const src = useMemo((): PictureSource => ({ doc: ctx.doc, fetchRef, player, redactions, layers }), [ctx.doc, player, redactions, layers]);
  const near = useMemo(() => (live ? shownBehind(stack, measureText, ROOM) : behind), [live, stack, behind]);
  const scene: Scene = { stack, behind: near, src, dim, dimArea };
  const places = (a: number, b: number) => Array.from({ length: Math.max(0, b - a) }, (_, k) => a + k);
  // the tiles the first frame of a move needs, read while nothing moves
  useEffect(() => {
    const fetch = fetchRef.current;
    if (live || first < 0 || !fetch) return;
    const wait = window.setTimeout(() => {
      for (const e of stack) { const l = e.t === 'item' && isMagnifier(e.a) ? lensOf(e.a) : null; if (l) warmCells(fetch, ctx.doc, l.source, s * l.zoom * dpr); }
    }, 100);
    return () => window.clearTimeout(wait);
  }, [live, first, stack, ctx.doc, s, dpr]);
  const cx = ctx.doc.width / 2, cy = ctx.doc.height / 2;
  const world = `translate(${tx}px, ${ty}px) scale(${s})${tilt ? ` translate(${cx}px, ${cy}px) rotate(${tilt}deg) translate(${-cx}px, ${-cy}px)` : ''}`;
  const worldStyle = { position: 'absolute', left: 0, top: 0, transformOrigin: '0 0', transform: world } as const;
  // drawn over the annotations
  const over = (
    <>
      {editor?.line && <rect x={editor.line.box.x} y={editor.line.box.y} width={editor.line.box.width} height={editor.line.box.height}
        fill={`rgb(${editor.line.paper.r}, ${editor.line.paper.g}, ${editor.line.paper.b})`} />}
      {chrome && <SelectionOverlay sel={selected} s={s} />}
      {chrome && <SnapGuidesOverlay guides={an.snapGuides} s={s} />}
      {chrome && marquee && <MarqueeOverlay rect={marquee} s={s} shape={an.marqueeShape} />}
      {an.pixelSelection && <PixelSelectionOverlay rect={an.pixelSelection} s={s} shape={an.pixelShape} />}
      {/* an applied crop is shown by cutting the picture to it (App); the crop tool shows it as a box over the whole picture */}
      {cropDraft && <CropOverlay doc={ctx.doc} rect={cropDraft} s={s} />}
      {/* the Measure tool's overlay: never part of the document (its readout is drawn by the app, outside the crop's clip) */}
      {chrome && an.tool === 'measure' && an.ruler && <RulerShapes m={an.ruler} s={s} />}
      {chrome && an.tool === 'measure' && an.rulerHover && <RulerShapes m={an.rulerHover} s={s} preview />}
    </>
  );
  return (
    <>
      <svg className="annot-layer" width={vp.width} height={vp.height} aria-label={t('Annotations')} role="img" style={{ pointerEvents: 'none' }}>
        <defs>
          <ChalkTile />
          <pattern id="hatch" width={hs} height={hs} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width={hs} height={hs} fill="#888" />
            <line x1="0" y1="0" x2="0" y2={hs} stroke="#222" strokeWidth={hs / 3} />
          </pattern>
          {paintClip && <clipPath id={clipId}><path d={paintClip} clipRule="evenodd" /></clipPath>}
        </defs>
        <g transform={`matrix(${s} 0 0 ${s} ${tx} ${ty})`}>
          <g transform={tilt ? `rotate(${tilt} ${ctx.doc.width / 2} ${ctx.doc.height / 2})` : undefined}>
          {run(0, split)}
          {/* a redaction draft sits with the redactions, below every other annotation but the image layers (as once committed) */}
          {draftRedaction && draw(stack[split], split, 0, '')}
          {run(top, Math.min(from, end))}
          {phase !== 'live' && run(from, end, live)}
          {end < stack.length && (!live || end < from) && draw(stack[end], end, 0, '')}
          </g>
          {!live && over}
        </g>
      </svg>
      {live && (
        <>
          <div className="live-scene" aria-hidden="true" style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' }}>
            <div style={{ ...worldStyle, clipPath: paintClip ? `path(evenodd, "${paintClip}")` : undefined }}>
              <LiveEntries at={places(from, end)} scene={scene} px={s * dpr} depth={0} scope="~live" />
            </div>
            {/* what is being drawn is never cut by the corners of a backdrop */}
            {end < stack.length && end >= from && <div style={worldStyle}><LiveEntries at={[end]} scene={scene} px={s * dpr} depth={0} scope="~live" /></div>}
          </div>
          <svg width={vp.width} height={vp.height} aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, overflow: 'hidden', pointerEvents: 'none' }}>
            <g transform={`matrix(${s} 0 0 ${s} ${tx} ${ty})`}>{over}</g>
          </svg>
        </>
      )}
      {editor && <TextEditor ed={editor} view={view} vp={vp} onCommit={an.commitText} onCancel={an.cancelText} />}
    </>
  );
}
