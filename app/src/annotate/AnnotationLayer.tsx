import { Fragment, useMemo, useRef } from 'react';
import type { Rect } from '../lib/types';
import type { CanvasCtx } from '../viewer/ImageCanvas';
import type { Size, View } from '../viewer/viewport';
import { AnnotationItem } from './AnnotationItem';
import type { ImageLayer } from './PixelatePreview';
import { paintOrder } from './geometry';
import { CropOverlay, MarqueeOverlay, PixelSelectionOverlay, SelectionOverlay, SnapGuidesOverlay } from './SelectionOverlay';
import { TextEditor } from './TextEditor';
import { RulerShapes } from './RulerOverlay';
import { SpotlightLayer } from './SpotlightLayer';
import { dimLayer, pageTextUnderDim } from './spotlight';
import type { Annotator } from './useAnnotator';
import type { AnimationPlayer } from './animationPlayer';
import { t } from '../i18n';
import type { LayerPreview } from '../edit/useImageEdits';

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
  // edited lines of a PDF page's text are the page's content: always under the dim layer (as in the saved PDF)
  const ordered = useMemo(() => (hidden ? [] : pageTextUnderDim(paintOrder(annotations), dim?.at)), [annotations, hidden, dim?.at]);
  const dimArea = useMemo(() => canvas ?? { x: 0, y: 0, width: ctx.doc.width, height: ctx.doc.height }, [canvas, ctx.doc.width, ctx.doc.height]);
  // the image layers are part of the picture: obscured areas hide them too (as the exporter does)
  const layers = useMemo(() => annotations.filter((a): a is ImageLayer => a.kind === 'image'), [annotations]);
  // where the draft goes in paint order: after the last image layer and the last pixelate (pixelate draft) or the last
  // redaction (solid draft)
  const solidDraft = draftRedaction?.method === 'solid';
  const lastRedaction = useMemo(() => {
    let at = -1;
    ordered.forEach((a, i) => { if (a.kind === 'image' || (a.kind === 'redaction' && (solidDraft || a.method === 'pixelate'))) at = i; });
    return at;
  }, [ordered, solidDraft]);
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
          {draftRedaction && lastRedaction < 0 && <AnnotationItem a={draftRedaction} scale={s} filters={false} doc={ctx.doc} fetchRef={fetchRef} player={player} layers={layers} live />}
          {ordered.map((a, i) => (
            <Fragment key={a.id}>
              {dim && a.id === dim.at && <SpotlightLayer layer={dim} area={dimArea} />}
              {a.id === editor?.id ? null : <AnnotationItem a={a} scale={s} filters={filters} doc={ctx.doc} fetchRef={fetchRef} player={player} layers={a.kind === 'redaction' ? layers : undefined} />}
              {/* a redaction draft sits with the redactions, below every other annotation but the image layers (as once committed) */}
              {draftRedaction && i === lastRedaction && <AnnotationItem a={draftRedaction} scale={s} filters={false} doc={ctx.doc} fetchRef={fetchRef} player={player} layers={layers} live />}
            </Fragment>
          ))}
          {dim && draft && dim.at === draft.id && <SpotlightLayer layer={dim} area={dimArea} />}
          {draft && !draftRedaction && <AnnotationItem a={draft} scale={s} filters={false} doc={ctx.doc} fetchRef={fetchRef} player={player} live />}
          </g>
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
        </g>
      </svg>
      {editor && <TextEditor ed={editor} view={view} vp={vp} onCommit={an.commitText} onCancel={an.cancelText} />}
    </>
  );
}
