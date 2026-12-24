import { useMemo, useRef, type ReactNode } from 'react';
import type { Annotation, Rect } from '../lib/types';
import type { CanvasCtx } from '../viewer/ImageCanvas';
import type { Size, View } from '../viewer/viewport';
import { AnnotationItem } from './AnnotationItem';
import type { ImageLayer, Redaction } from './PixelatePreview';
import { paintOrder } from './geometry';
import { CropOverlay, MarqueeOverlay, PixelSelectionOverlay, SelectionOverlay, SnapGuidesOverlay } from './SelectionOverlay';
import { TextEditor } from './TextEditor';
import { SpotlightLayer } from './SpotlightLayer';
import { dimLayer, pageTextFirst } from './spotlight';
import { MagnifierItem } from './MagnifierItem';
import { drawableLens, isMagnifier } from './magnifier';
import { measureText } from './measure';
import { bubbleContents, insideBubble, paintStack, type StackEntry } from './paintStack';
import type { Annotator } from './useAnnotator';
import type { AnimationPlayer } from './animationPlayer';
import { t } from '../i18n';
import type { LayerPreview } from '../edit/useImageEdits';

/** The copies of an annotation drawn inside bubbles: the same data under another id, so the ids of its filters and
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
}

export function AnnotationLayer({ view, vp, annotator: an, ctx, player, tilt = 0, chrome = true, layerPreview, canvas }: Props) {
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
  // every redaction, the one being drawn too: a bubble shows the picture with all of them, wherever they are in the list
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
  // everything drawn, from the bottom up; a magnifier draws what is under it a second time, enlarged, in its bubble
  const stack = useMemo(() => paintStack(ordered, { dimAt: dim?.at, draft, draftAfter: lastRedaction, hidden: editor?.id }),
    [ordered, dim?.at, draft, lastRedaction, editor?.id]);
  // what each bubble shows, worked out once for the stack
  const contents = useMemo(() => bubbleContents(stack, measureText), [stack]);
  const draw = (e: StackEntry, i: number, depth: number, scope: string): ReactNode => {
    if (e.t === 'dim') return dim && <SpotlightLayer key={`dim${scope}`} layer={dim} area={dimArea} />;
    const a = copyFor(e.a, scope), shown = !e.live && filters;
    if (isMagnifier(a)) {
      if (!drawableLens(a)) return null;
      // past the nesting limit a bubble stays empty: no picture in it, and nothing of what is under it
      const under = insideBubble(contents, i, depth);
      return (
        <MagnifierItem key={a.id} a={a} filters={shown} doc={ctx.doc} fetchRef={fetchRef} player={player} redactions={redactions} layers={layers} empty={!under}>
          {under?.map((j) => draw(stack[j], j, depth + 1, `${scope}~${i}`))}
        </MagnifierItem>
      );
    }
    const redaction = a.kind === 'redaction';
    return <AnnotationItem key={a.id} a={a} scale={s} filters={shown} doc={ctx.doc} fetchRef={fetchRef} player={player} layers={redaction ? layers : undefined} live={e.live} />;
  };
  const selected = useMemo(() => {
    const ids = new Set(an.selectedIds);
    return annotations.filter((a) => ids.has(a.id) && a.id !== editor?.id);
  }, [an.selectedIds, annotations, editor?.id]);
  return (
    <>
      <svg className="annot-layer" width={vp.width} height={vp.height} aria-label={t('Annotations')} role="img" style={{ pointerEvents: 'none' }}>
        <defs>
          <pattern id="hatch" width={hs} height={hs} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width={hs} height={hs} fill="#888" />
            <line x1="0" y1="0" x2="0" y2={hs} stroke="#222" strokeWidth={hs / 3} />
          </pattern>
        </defs>
        <g transform={`matrix(${s} 0 0 ${s} ${tx} ${ty})`}>
          <g transform={tilt ? `rotate(${tilt} ${ctx.doc.width / 2} ${ctx.doc.height / 2})` : undefined}>
          {stack.map((e, i) => draw(e, i, 0, ''))}
          </g>
          {editor?.line && <rect x={editor.line.box.x} y={editor.line.box.y} width={editor.line.box.width} height={editor.line.box.height}
            fill={`rgb(${editor.line.paper.r}, ${editor.line.paper.g}, ${editor.line.paper.b})`} />}
          {chrome && <SelectionOverlay sel={selected} s={s} />}
          {chrome && <SnapGuidesOverlay guides={an.snapGuides} s={s} />}
          {chrome && marquee && <MarqueeOverlay rect={marquee} s={s} shape={an.marqueeShape} />}
          {an.pixelSelection && <PixelSelectionOverlay rect={an.pixelSelection} s={s} shape={an.pixelShape} />}
          {/* an applied crop is shown by cutting the picture to it (App); the crop tool shows it as a box over the whole picture */}
          {cropDraft && <CropOverlay doc={ctx.doc} rect={cropDraft} s={s} />}
        </g>
      </svg>
      {editor && <TextEditor ed={editor} view={view} vp={vp} onCommit={an.commitText} onCancel={an.cancelText} />}
    </>
  );
}
