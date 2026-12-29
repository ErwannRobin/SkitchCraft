import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { editPointMap, normDeg, withRotation } from '../annotate/transform';
import { t } from '../i18n';
import type { AnnotatorApi, ImageEditExtra, PointMap } from '../annotate/toolState';
import { errorMessage, type Backend } from '../lib/backend';
import type { Adjustments, Annotation, AngleFill, ColorScope, EditCapabilities, EditOp, EditProgress, ImageSummary, Point, Quad, Rect, RedEye, RegionShape } from '../lib/types';
import type { NotifyType } from '../ui/notifications';
import type { CanvasCtx } from '../viewer/ImageCanvas';
import type { Size, View } from '../viewer/viewport';
import { ZERO_ADJUSTMENTS, isIdentityAdjust } from './adjust';
import { LANGUAGE_PICTURE_REASON, commandDisabledReason, type ImageCommand } from './commands';
import { rotateAngleDims } from './editDims';
import {
  clampMargins, clampPoint, extendPreset, extendProblem, insetQuad, isConvexQuad, type ExtendPreset, type Margins,
} from './geometry';
import { ANGLE_LIMIT, AdjustBar, ExtendBar, RedEyeBar, RotateAngleBar, StraightenBar, ToleranceBar } from './ModeBar';
import { adjustPreview, layerHit, layerImage, selectedLayers, type ImageLayer } from './layerEdits';
import { ExtendOverlay, PickOverlay, RedEyeOverlay, RotateAngleOverlay, StraightenOverlay } from './overlays';
import { ProgressView } from './ProgressView';
import { ResizeSheet } from './ResizeSheet';

export { IMAGE_COMMANDS, type ImageCommand } from './commands';

export type Notify = (type: NotifyType, title: string, detail?: string, action?: { label: string; run(): void }) => void;
export type EditMode = 'extend' | 'straighten' | 'redEye' | 'rotateAngle' | 'resize' | 'adjust' | 'makeTransparent';

export interface ImageEditsOptions {
  backend: Backend;
  annotator: AnnotatorApi;
  displayDoc: ImageSummary | null;
  /** The file open in the window (`displayDoc` is its edited picture): a transparency pick stays armed until it changes. */
  fileDocId: number | null;
  /** Every doc an edit or Replace creates; App closes it once unreferenced. */
  onDocCreated(summary: ImageSummary): void;
  notify: Notify;
  /** Runs an edit on an animation or a video (frame by frame, by App) instead; false when the picture is a still. */
  animatedEdit?(op: EditOp): boolean;
}

export interface ImageEdits {
  run(cmd: ImageCommand): void;
  rotate(quarterTurns: 1 | 2 | 3): void;
  /** Rotates by any angle (clockwise degrees); `after` runs once the rotated image is shown. */
  rotateBy(degrees: number, fill: AngleFill, after?: (summary: ImageSummary) => void): void;
  /** Runs one edit; `after` runs once its result is shown. `opts.region`: only those pixels (document px) change, the picture keeps its
   * size and the annotations stay put; `opts.add`: image layers added in the same undo step; `opts.done`: always called once, true when
   * the result was shown. */
  runOp(op: EditOp, after?: (summary: ImageSummary) => void, opts?: RunOpts): void;
  mode: EditMode | null;
  overlay(view: View, vp: Size, ctx: CanvasCtx): ReactNode;
  modeBar: ReactNode;
  /** Settings of the open mode shown where a tool's options go (the band above the image), instead of a mode bar. */
  options: ReactNode;
  progressView: ReactNode;
  busy: boolean;
  capabilities: EditCapabilities | null;
  disabledReason(cmd: ImageCommand): string | null;
  cancel(): void;
  /** Live preview for the canvas while an adjust / rotate-by-angle mode is open (null / 0 otherwise). */
  preview: { adjust: Adjustments | null; rotation: number };
  /** Live preview of the image layers a mode edits (by id: the picture or the rotation to show), or null. */
  layerPreview: LayerPreview | null;
}

export type LayerPreview = Record<string, Partial<Pick<ImageLayer, 'src' | 'rotation'>>>;

export interface RunOpts { region?: Rect | null; /** the pixels of the region that change (default its whole rectangle) */ shape?: RegionShape; add?: Annotation[]; done?(ok: boolean): void }

interface Job { label: string; cancellable: boolean }

/** Edits whose result shows at once: no message afterwards (undo stays on ⌘Z). */
const OBVIOUS_EDITS = new Set<EditOp['op']>(['rotate', 'flip', 'rotateAngle', 'perspective', 'crop', 'extend', 'resize', 'adjust', 'redEye', 'clear', 'makeTransparent']);

const ZERO_MARGINS: Margins = { left: 0, top: 0, right: 0, bottom: 0 };
const DETECT_MIN_CONFIDENCE = 0.5;

function opTitle(op: EditOp): { title: string; running: string } {
  switch (op.op) {
    case 'rotate': return { title: 'Image rotated', running: 'Rotating…' };
    case 'flip': return { title: 'Image flipped', running: 'Flipping…' };
    case 'crop': return { title: 'Image cropped', running: 'Cropping…' };
    case 'extend': return { title: 'Canvas extended', running: 'Extending canvas…' };
    case 'upscale': return { title: `Upscaled ${op.factor}×`, running: `Upscaling ${op.factor}×…` };
    case 'perspective': return { title: 'Image straightened', running: 'Straightening…' };
    case 'redEye': return { title: 'Red eyes fixed', running: 'Fixing red eyes…' };
    case 'removeBackground': return { title: 'Background removed', running: 'Removing background…' };
    case 'rotateAngle': return { title: `Rotated ${op.degrees > 0 ? '+' : ''}${op.degrees}°`, running: 'Rotating…' };
    case 'resize': return { title: `Resized to ${op.width}×${op.height}`, running: 'Resizing…' };
    case 'adjust': return { title: 'Colors adjusted', running: 'Adjusting colors…' };
    case 'clear': return { title: 'Pixels cleared', running: 'Clearing…' };
    case 'makeTransparent': return { title: 'Color made transparent', running: 'Making the color transparent…' };
  }
}

const isTextField = (t: EventTarget | null) => t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;

/** True when the key press belongs to another modal surface (palette, menu, popover, text editor), not to our mode bar. */
const foreignModal = (t: EventTarget | null) =>
  t instanceof Element && t.closest('[role=dialog], [role=menu], [role=listbox], .text-input') !== null;

export function useImageEdits(opts: ImageEditsOptions): ImageEdits {
  const { backend, displayDoc } = opts;
  const latest = useRef(opts);
  latest.current = opts;

  const [capabilities, setCapabilities] = useState<EditCapabilities | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [progress, setProgress] = useState<EditProgress | null>(null);
  const busyRef = useRef(false);

  const [mode, setMode] = useState<EditMode | null>(null);
  const [margins, setMargins] = useState<Margins>(ZERO_MARGINS);
  const [quad, setQuad] = useState<Quad | null>(null);
  const [detecting, setDetecting] = useState(false);
  const quadTouched = useRef(false);
  const [eyes, setEyes] = useState<RedEye[]>([]);
  const [selectedEye, setSelectedEye] = useState<number | null>(null);
  const [angle, setAngle] = useState(0);
  const [fill, setFill] = useState<AngleFill>('crop');
  const [adj, setAdj] = useState<Adjustments>(ZERO_ADJUSTMENTS);
  // make a color transparent: kept between uses
  const [pickScope, setPickScope] = useState<ColorScope>('connected');
  const [tolerance, setTolerance] = useState(10);
  // with image layers selected, the commands that can edit them do (not the picture): the open mode's layers, else null
  const [layerIds, setLayerIds] = useState<string[] | null>(null);
  const targets = useMemo(() => selectedLayers(opts.annotator.annotations, opts.annotator.selectedIds), [opts.annotator.annotations, opts.annotator.selectedIds]);
  const targetKey = targets.map((l) => l.id).join(' ');
  /** The selected layers when the open mode started: another selection closes it. */
  const modeKey = useRef('');
  const layersOf = (ids: readonly string[]) => latest.current.annotator.annotations.filter((a): a is ImageLayer => a.kind === 'image' && ids.includes(a.id));

  useEffect(() => {
    let live = true;
    backend.editCapabilities().then((c) => { if (live) setCapabilities(c); }, () => { /* commands stay disabled */ });
    return () => { live = false; };
  }, [backend]);

  const docId = displayDoc?.docId ?? null;

  const disabledReason = useCallback(
    (cmd: ImageCommand) => commandDisabledReason(cmd, { doc: displayDoc, busy: job !== null, capabilities, layers: targets.length, languagePicture: !!opts.annotator.languagePicture }),
    [displayDoc, job, capabilities, targets.length, opts.annotator.languagePicture],
  );

  /** Runs one job with the busy gate held; `work` reports failures by throwing. */
  const guarded = useCallback(async (label: string, cancellable: boolean, work: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setProgress(null);
    setJob({ label, cancellable });
    try { await work(); } finally { busyRef.current = false; setJob(null); setProgress(null); }
  }, []);

  const reportFailure = useCallback((e: unknown, what: string) => {
    const { code, message } = errorMessage(e);
    if (code === 'cancelled') latest.current.notify('edit', 'Edit canceled');
    else latest.current.notify('error', what, message);
  }, []);

  /** Bumped when the document changes or the hook unmounts: results of older jobs are discarded. */
  const epoch = useRef(0);
  useEffect(() => () => { epoch.current++; }, []);
  // a new picture closes the open mode, except a transparency pick: it works like a tool and stays armed through its own
  // edits and through undo / redo, until another file opens
  useEffect(() => {
    epoch.current++;
    setMode((m) => (m === 'makeTransparent' ? m : null));
  }, [docId]);
  const fileDocId = opts.fileDocId;
  useEffect(() => { setMode(null); }, [fileDocId]);
  // picking a tool on the left bar puts the transparency pick down
  const tool = opts.annotator.tool;
  useEffect(() => { setMode((m) => (m === 'makeTransparent' ? null : m)); }, [tool]);
  // selecting image layers (or other ones, or none) closes a mode opened for the picture or for other layers
  useEffect(() => { if (modeKey.current !== targetKey) setMode(null); }, [targetKey]);

  /** Shows `summary` as the new base image: annotations follow `map`, one undo step, toast with Undo. Discards a stale result. */
  const commit = useCallback((source: ImageSummary, startEpoch: number, summary: ImageSummary, map: PointMap | null, title: string | null, detail?: string, after?: (s: ImageSummary) => void, extra?: ImageEditExtra): boolean => {
    const { annotator: a, onDocCreated, notify } = latest.current;
    if (epoch.current !== startEpoch || latest.current.displayDoc?.docId !== source.docId) {
      void backend.closeImage(summary.docId).catch(() => undefined);
      notify('edit', 'Edit discarded: the image changed');
      return false;
    }
    a.applyImageEdit(summary, map, extra);
    onDocCreated(summary);
    setMode(null);
    after?.(summary);
    // edits whose result is plain to see (turned, cropped, straightened...) need no message
    if (!title) return true;
    notify('edit', title, detail, {
      label: 'Undo',
      run: () => { if (!latest.current.annotator.undoImageEdit(summary.docId)) latest.current.notify('edit', 'Nothing to undo: the image changed since'); },
    });
    return true;
  }, [backend]);

  const runEdit = useCallback((op: EditOp, after?: (s: ImageSummary) => void, opts?: RunOpts) => {
    const doc = latest.current.displayDoc;
    if (!doc) { opts?.done?.(false); return; }
    // the crop tool, the pixel selection and the rotation gesture come here without the menu's disabled reason
    if (latest.current.annotator.languagePicture) { latest.current.notify('edit', t(LANGUAGE_PICTURE_REASON)); opts?.done?.(false); return; }
    const { title, running } = opTitle(op);
    const startEpoch = epoch.current;
    const region = opts?.region ?? null;
    let ok = false;
    void guarded(running, true, async () => {
      const unsubscribe = await backend.onEditProgress(setProgress);
      try {
        const result = await (region ? backend.editImage(doc.docId, op, region, opts?.shape ?? 'rect') : backend.editImage(doc.docId, op));
        const notes = result.notes.join(' · ') || undefined;
        // a region keeps the picture's size: the annotations stay where they are
        ok = commit(doc, startEpoch, result.summary, region ? null : editPointMap(op, doc, result.summary), OBVIOUS_EDITS.has(op.op) && !notes ? null : title, notes, after,
          region ? { add: opts?.add, keepPixelSelection: true } : opts?.add ? { add: opts.add } : undefined);
      } catch (e) { reportFailure(e, 'Edit failed'); }
      finally { unsubscribe(); }
    }).then(() => opts?.done?.(ok));
  }, [backend, commit, guarded, reportFailure]);

  /** Runs `op` on the pixels of the image layers `ids` (one after the other), then swaps their pictures in one undo step. */
  const runLayers = useCallback((op: EditOp, ids: readonly string[], after?: () => void) => {
    const { title, running } = opTitle(op);
    const startEpoch = epoch.current;
    void guarded(running, true, async () => {
      const unsubscribe = await backend.onEditProgress(setProgress);
      try {
        const out = new Map<string, { from: string; to: string }>();
        const notes = new Set<string>();
        for (const l of layersOf(ids)) {
          const r = await backend.editLayer(l.src, op);
          out.set(l.id, { from: l.src, to: r.layer.dataUrl });
          r.notes.forEach((n) => notes.add(n));
        }
        if (epoch.current !== startEpoch) { latest.current.notify('edit', 'Edit discarded: the image changed'); return; }
        // a layer changed meanwhile (undo...) keeps its picture
        latest.current.annotator.updateAnnotations([...out.keys()], (a) => {
          const o = out.get(a.id);
          return a.kind === 'image' && o && a.src === o.from ? { ...a, src: o.to } : a;
        });
        after?.();
        const detail = [...notes].join(' · ') || undefined;
        if (!OBVIOUS_EDITS.has(op.op) || detail) latest.current.notify('edit', title, detail);
      } catch (e) { reportFailure(e, 'Edit failed'); }
      finally { unsubscribe(); }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backend, guarded, reportFailure]);

  /** Turns each image layer of `ids` about its own center (clockwise degrees), one undo step. */
  const rotateLayers = useCallback((ids: readonly string[], deg: number) => {
    latest.current.annotator.updateAnnotations(ids, (a) => (a.kind === 'image' ? withRotation(a, normDeg((a.rotation ?? 0) + deg)) : a));
  }, []);

  const replace = useCallback(() => {
    const doc = latest.current.displayDoc;
    if (!doc) return;
    const startEpoch = epoch.current;
    void guarded('Opening image…', false, async () => {
      try {
        const path = await backend.pickFile();
        if (!path) return;
        const next = await backend.openImage(path);
        if (next.docId === doc.docId) { latest.current.notify('edit', 'Already showing this image'); return; }
        const s = Math.min(next.width / doc.width, next.height / doc.height);
        const map: PointMap = (p: Point) => ({ x: p.x * s, y: p.y * s });
        commit(doc, startEpoch, next, map, null, next.fileName);
      } catch (e) { reportFailure(e, 'Replace failed'); }
    });
  }, [backend, commit, guarded, reportFailure]);

  const detect = useCallback(async (manual: boolean) => {
    const doc = latest.current.displayDoc;
    if (!doc) return;
    setDetecting(true);
    try {
      const r = await backend.detectDocument(doc.docId);
      if (latest.current.displayDoc?.docId !== doc.docId) return;
      if (r.quad && r.confidence >= DETECT_MIN_CONFIDENCE) {
        if (manual || !quadTouched.current) { setQuad(r.quad); quadTouched.current = false; }
      } else if (manual) latest.current.notify('edit', 'No document found', 'Drag the corners into place by hand.');
    } catch (e) {
      if (manual) latest.current.notify('error', 'Detection failed', errorMessage(e).message);
    } finally { setDetecting(false); }
  }, [backend]);

  const startMode = useCallback((m: EditMode) => {
    const doc = latest.current.displayDoc;
    if (!doc) return;
    const a = latest.current.annotator, layers = selectedLayers(a.annotations, a.selectedIds);
    modeKey.current = layers.map((l) => l.id).join(' ');
    setLayerIds(layers.length ? layers.map((l) => l.id) : null);
    setMode(m);
    if (m === 'extend') setMargins(ZERO_MARGINS);
    if (m === 'redEye') { setEyes([]); setSelectedEye(null); }
    if (m === 'rotateAngle') { setAngle(0); setFill('crop'); }
    if (m === 'adjust') setAdj(ZERO_ADJUSTMENTS);
    if (m === 'straighten') {
      quadTouched.current = false;
      setQuad(insetQuad(doc));
      void detect(false);
    }
  }, [detect]);

  const rotate = useCallback((q: 1 | 2 | 3) => { runEdit({ op: 'rotate', quarterTurns: q }); }, [runEdit]);
  const rotateBy = useCallback((degrees: number, fill: AngleFill, after?: (s: ImageSummary) => void) => {
    const d = ((Math.round(degrees * 10) / 10) % 360 + 360) % 360;
    if (d === 0) return;
    // whole quarter turns stay lossless
    if (d % 90 === 0) runEdit({ op: 'rotate', quarterTurns: (d / 90) as 1 | 2 | 3 }, after);
    else runEdit({ op: 'rotateAngle', degrees: d > 180 ? d - 360 : d, fill }, after);
  }, [runEdit]);

  const run = useCallback((cmd: ImageCommand) => {
    const a = latest.current.annotator, layers = selectedLayers(a.annotations, a.selectedIds), ids = layers.map((l) => l.id);
    if (commandDisabledReason(cmd, { doc: latest.current.displayDoc, busy: busyRef.current, capabilities, layers: layers.length, languagePicture: !!latest.current.annotator.languagePicture }) !== null) return;
    if (layers.length) {
      switch (cmd) {
        case 'removeBackground': return runLayers({ op: 'removeBackground', method: 'auto' }, ids);
        case 'upscale2': return runLayers({ op: 'upscale', factor: 2 }, ids);
        case 'upscale4': return runLayers({ op: 'upscale', factor: 4 }, ids);
        case 'rotateLeft': return rotateLayers(ids, -90);
        case 'rotateRight': return rotateLayers(ids, 90);
        case 'flipHorizontal': return runLayers({ op: 'flip', axis: 'horizontal' }, ids);
        case 'flipVertical': return runLayers({ op: 'flip', axis: 'vertical' }, ids);
        default: break; // the modes below open on the layers
      }
    }
    switch (cmd) {
      case 'removeBackground': return runEdit({ op: 'removeBackground', method: 'auto' });
      case 'upscale2': return runEdit({ op: 'upscale', factor: 2 });
      case 'upscale4': return runEdit({ op: 'upscale', factor: 4 });
      case 'replace': return replace();
      case 'crop': setMode(null); return latest.current.annotator.setTool('crop');
      case 'extend': return startMode('extend');
      case 'straighten': return startMode('straighten');
      case 'redEye': return startMode('redEye');
      case 'transparentArea': case 'transparentColor': {
        const scope: ColorScope = cmd === 'transparentArea' ? 'connected' : 'all';
        // picking the open one again puts it down, like a tool
        if (mode === 'makeTransparent' && pickScope === scope) return setMode(null);
        setPickScope(scope);
        return startMode('makeTransparent');
      }
      case 'rotateLeft': return rotate(3);
      case 'rotateRight': return rotate(1);
      case 'flipHorizontal': return runEdit({ op: 'flip', axis: 'horizontal' });
      case 'flipVertical': return runEdit({ op: 'flip', axis: 'vertical' });
      case 'rotateAngle': return startMode('rotateAngle');
      case 'resize': return startMode('resize');
      case 'adjust': return startMode('adjust');
    }
  }, [capabilities, replace, rotate, runEdit, runLayers, rotateLayers, startMode, mode, pickScope]);

  const cancelRunning = useCallback(() => { void backend.cancelEdit(); }, [backend]);
  const cancel = useCallback(() => {
    if (busyRef.current) cancelRunning(); else setMode(null);
  }, [cancelRunning]);

  // ---- mode actions
  const extendMargins = useMemo(() => (displayDoc ? clampMargins(margins, displayDoc) : margins), [margins, displayDoc]);
  const extendIssue = displayDoc ? extendProblem(extendMargins, displayDoc, capabilities?.maxPixels ?? null) : 'Open an image first';
  const quadIssue = quad && !isConvexQuad(quad) ? 'The corners must form a convex shape' : null;

  const clampedAngle = Math.min(ANGLE_LIMIT, Math.max(-ANGLE_LIMIT, Math.round(angle * 10) / 10));
  const angleIssue = displayDoc && mode === 'rotateAngle'
    ? clampedAngle === 0 ? 'Set an angle first' : layerIds ? null
      : capabilities && (() => { const d = rotateAngleDims(displayDoc.width, displayDoc.height, clampedAngle, fill); return d.width * d.height > capabilities.maxPixels ? 'The result would exceed the pixel limit' : null; })()
    : null;
  const adjustIssue = isIdentityAdjust(adj) ? 'Move a slider first' : null;

  const apply = useCallback(() => {
    if (layerIds) {
      if (mode === 'rotateAngle' && !angleIssue) { rotateLayers(layerIds, clampedAngle); setMode(null); }
      else if (mode === 'adjust' && !adjustIssue) runLayers({ op: 'adjust', ...adj }, layerIds, () => setMode(null));
      return;
    }
    if (mode === 'extend' && !extendIssue) runEdit({ op: 'extend', ...extendMargins });
    else if (mode === 'straighten' && quad && !quadIssue) runEdit({ op: 'perspective', quad });
    else if (mode === 'redEye' && eyes.length > 0) runEdit({ op: 'redEye', eyes });
    else if (mode === 'rotateAngle' && !angleIssue) runEdit({ op: 'rotateAngle', degrees: clampedAngle, fill });
    else if (mode === 'adjust' && !adjustIssue) runEdit({ op: 'adjust', ...adj });
  }, [mode, layerIds, extendIssue, extendMargins, quad, quadIssue, eyes, angleIssue, clampedAngle, fill, adjustIssue, adj, runEdit, runLayers, rotateLayers]);

  /** A click in the transparency pick on layers: the color under it goes in the topmost selected layer there. */
  const pickInLayers = useCallback(async (p: Point) => {
    if (!layerIds) return;
    try {
      const sized = await Promise.all(layersOf(layerIds).map(async (layer) => {
        const img = await layerImage(layer.src);
        return { layer, natural: { width: img.naturalWidth, height: img.naturalHeight } };
      }));
      const hit = layerHit(sized, p);
      if (!hit) { latest.current.notify('edit', t('Click on the selected image layer')); return; }
      runLayers({ op: 'makeTransparent', point: hit.point, tolerance, scope: pickScope }, [hit.layer.id]);
    } catch (e) { reportFailure(e, 'Edit failed'); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layerIds, tolerance, pickScope, runLayers, reportFailure]);

  const removeSelectedEye = useCallback(() => {
    if (selectedEye === null) return;
    setEyes((list) => list.filter((_, i) => i !== selectedEye));
    setSelectedEye(null);
  }, [selectedEye]);

  const keyActions = useRef({ apply, removeSelectedEye, cancel, mode });
  keyActions.current = { apply, removeSelectedEye, cancel, mode };
  const active = mode !== null || job !== null;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || foreignModal(e.target)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = keyActions.current;
      const consume = () => { e.preventDefault(); e.stopPropagation(); };
      if (e.key === 'Escape') { consume(); k.cancel(); return; }
      if (busyRef.current) return;
      if (e.key === 'Enter' && k.mode && !(e.target instanceof HTMLButtonElement)) { consume(); k.apply(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && k.mode === 'redEye' && !isTextField(e.target)) { consume(); k.removeSelectedEye(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [active]);

  const overlay = useCallback((view: View, vp: Size): ReactNode => {
    if (!displayDoc || job) return null;
    const g = { view, vp, image: displayDoc };
    if (layerIds) {
      // the picture's guides do not apply; a click may land on a layer past the picture's edges
      return mode === 'makeTransparent' ? <PickOverlay {...g} anywhere onPick={(p) => void pickInLayers(p)} /> : null;
    }
    if (mode === 'extend') return <ExtendOverlay {...g} margins={extendMargins} />;
    if (mode === 'straighten' && quad) {
      return <StraightenOverlay {...g} quad={quad} onMove={(i, p) => {
        quadTouched.current = true;
        setQuad((q) => (q ? (q.map((c, j) => (j === i ? clampPoint(p, displayDoc) : c)) as Quad) : q));
      }} />;
    }
    if (mode === 'rotateAngle') return <RotateAngleOverlay {...g} angle={clampedAngle} fill={fill} />;
    if (mode === 'redEye') {
      return <RedEyeOverlay {...g} eyes={eyes} selected={selectedEye}
        onAdd={(eye) => { setEyes((l) => [...l, eye]); setSelectedEye(eyes.length); }} onSelect={setSelectedEye} />;
    }
    if (mode === 'makeTransparent') {
      // each click is applied at once; the mode stays open on the new picture for the next click
      return <PickOverlay {...g} onPick={(point) => runEdit({ op: 'makeTransparent', point, tolerance, scope: pickScope }, () => setMode('makeTransparent'))} />;
    }
    return null;
  }, [displayDoc, job, mode, layerIds, pickInLayers, extendMargins, quad, eyes, selectedEye, clampedAngle, fill, tolerance, pickScope, runEdit]);

  let modeBar: ReactNode = null;
  if (displayDoc && !job) {
    const common = { onApply: apply, onCancel: cancel };
    if (mode === 'extend') {
      modeBar = <ExtendBar {...common} applyDisabled={extendIssue} image={displayDoc} margins={extendMargins} problem={extendIssue}
        onPreset={(p: ExtendPreset) => setMargins(extendPreset(p, displayDoc))}
        onChange={(side, v) => setMargins((m) => ({ ...m, [side]: Number.isFinite(v) ? v : 0 }))} />;
    } else if (mode === 'straighten') {
      modeBar = <StraightenBar {...common} applyDisabled={quad ? null : 'Waiting for the corners'} detecting={detecting} problem={quadIssue} onDetect={() => void detect(true)} />;
    } else if (mode === 'redEye') {
      modeBar = <RedEyeBar {...common} applyDisabled={eyes.length === 0 ? 'Draw at least one circle' : null} count={eyes.length}
        canRemove={selectedEye !== null} onRemove={removeSelectedEye} />;
    } else if (mode === 'rotateAngle') {
      modeBar = layerIds
        ? <RotateAngleBar {...common} applyDisabled={angleIssue} angle={clampedAngle} onAngle={(v) => setAngle(v)} onReset={() => setAngle(0)} />
        : <RotateAngleBar {...common} applyDisabled={angleIssue} angle={clampedAngle} fill={fill}
          size={rotateAngleDims(displayDoc.width, displayDoc.height, clampedAngle, fill)} onAngle={(v) => setAngle(v)} onFill={setFill} onReset={() => setAngle(0)} />;
    } else if (mode === 'adjust') {
      modeBar = <AdjustBar {...common} applyDisabled={adjustIssue} values={adj} onChange={(k, v) => setAdj((a) => ({ ...a, [k]: v }))} onResetAll={() => setAdj(ZERO_ADJUSTMENTS)} />;
    } else if (mode === 'resize') {
      modeBar = <ResizeSheet base={displayDoc} maxPixels={capabilities?.maxPixels ?? null} onCancel={cancel}
        onApply={(width, height) => {
          const op: EditOp = { op: 'resize', width, height };
          // a video or an animation is resized frame by frame (it shrinks the file too)
          if (latest.current.animatedEdit?.(op)) { setMode(null); return; }
          runEdit(op);
        }} />;
    }
  }

  const options = displayDoc && !job && mode === 'makeTransparent' ? <ToleranceBar tolerance={tolerance} onTolerance={setTolerance} /> : null;

  const progressView = job ? <ProgressView label={job.label} progress={progress} onCancel={job.cancellable ? cancelRunning : null} /> : null;

  const previewAdjust = mode === 'adjust' && !layerIds && !isIdentityAdjust(adj) ? adj : null;
  const previewRotation = mode === 'rotateAngle' && !layerIds && !job ? clampedAngle : 0;
  const preview = useMemo(() => ({ adjust: previewAdjust, rotation: previewRotation }), [previewAdjust, previewRotation]);

  // colors of the layers being adjusted: drawn off screen while the sliders move (each new set replaces the last)
  const [adjustSrcs, setAdjustSrcs] = useState<Record<string, string> | null>(null);
  const shownUrls = useRef<string[]>([]);
  const adjustLayers = mode === 'adjust' && layerIds && !isIdentityAdjust(adj) ? layerIds : null;
  useEffect(() => {
    const show = (next: Record<string, string> | null, urls: string[]) => {
      const old = shownUrls.current;
      shownUrls.current = urls;
      setAdjustSrcs(next);
      old.forEach((u) => URL.revokeObjectURL(u));
    };
    if (!adjustLayers) { show(null, []); return; }
    let live = true;
    const timer = setTimeout(() => {
      void (async () => {
        const next: Record<string, string> = {}, urls: string[] = [];
        for (const l of layersOf(adjustLayers)) {
          const url = await adjustPreview(l.src, adj).catch(() => null);
          if (url) { urls.push(url); next[l.id] = url; }
        }
        if (live) show(next, urls); else urls.forEach((u) => URL.revokeObjectURL(u));
      })();
    }, 30);
    return () => { live = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adjustLayers, adj]);
  useEffect(() => () => shownUrls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const annotations = opts.annotator.annotations;
  const layerPreview = useMemo((): LayerPreview | null => {
    if (!layerIds || job) return null;
    if (mode === 'rotateAngle' && clampedAngle !== 0) {
      const out: LayerPreview = {};
      for (const a of annotations) if (a.kind === 'image' && layerIds.includes(a.id)) out[a.id] = { rotation: normDeg((a.rotation ?? 0) + clampedAngle) };
      return out;
    }
    if (mode === 'adjust' && adjustSrcs) {
      const out: LayerPreview = {};
      for (const [id, src] of Object.entries(adjustSrcs)) out[id] = { src };
      return out;
    }
    return null;
  }, [layerIds, job, mode, clampedAngle, adjustSrcs, annotations]);
  return { run, rotate, rotateBy, runOp: runEdit, mode, overlay, modeBar, options, progressView, busy: job !== null, capabilities, disabledReason, cancel, preview, layerPreview };
}
