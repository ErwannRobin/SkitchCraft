import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import type { Backend } from '../lib/backend';
import type { Backdrop, ImageSummary, Point, Adjustments, Color, Rect } from '../lib/types';
import { backdropLayout, colorOnBackdrop, showsFill, type BackdropLayout } from '../backdrop/backdrop';
import { BackdropUnderlay } from '../backdrop/BackdropUnderlay';
import { cssMatrix, throughView } from '../edit/corrections';
import { TileRenderer, type RenderStats, type SampleResult } from './renderer';
import { canvasRgb, onThemeChange } from '../ui/theme';
import { cancelEyedropper, useEyedropper } from '../ui/eyedropper';
import { EyedropperOverlay } from './EyedropperOverlay';
import { imagePixelAt } from './samplePoint';
import { actualSizeScale, clampView, clipInset, fitView, imageToScreen, isFitNorm, normToView, pan, percentScale, revealView, screenToImage, viewToNorm, zoomAt, type Bounds, type NormView, type Size, type View } from './viewport';
import { foldAngle, magnetRotation, notchZoomFactor, pinchWheelFactor, sizeWheelSteps, snapAngle, wheelAction, type WheelMode } from './wheel';
import { t } from '../i18n';

export interface CanvasHandle {
  fit(): void; actual(): void; zoomStep(dir: 1 | -1): void;
  /** Fits the whole picture between `top` and `bottom` CSS px of the viewport kept free (for a bar over it). */
  fitBetween(top: number, bottom: number): void;
  /** Zoom to p% (100% = 1 image px per device px), keeping the viewport center fixed. */
  zoomToPercent(p: number): void;
  /** Self-test only: null when WebGL2 is unavailable. */
  renderStats(): RenderStats | null;
  /** Self-test only: draw one frame synchronously (rAF is paused in hidden windows). */
  drawNow(): void;
  /** Self-test only: force a draw and sample an n x n grid inside the image's on-screen rect. */
  drawAndSample(n: number): SampleResult | null;
  /** The color the picture shows under a client position (the pipette), or null outside the picture. */
  samplePixel(clientX: number, clientY: number): Color | null;
  /** Document point under a client position, or null without a document. */
  clientToDoc(clientX: number, clientY: number): Point | null;
  /** Client position of a document point, or null without a document. */
  docToClient(p: Point): { x: number; y: number } | null;
  /** Document point at the center of the viewport. */
  viewCenter(): Point | null;
  /** Current view independent of image size (zoom = scale / fit scale; fx, fy = center as fractions), or null without a document. */
  getView(): NormView | null;
  /** Apply a normalized view (clamped). Programmatic: never calls `onViewChange`. */
  setView(v: NormView): void;
  /** Pans (zoom kept) so the document rect is in sight; nothing happens when it already is. */
  reveal(rect: { x: number; y: number; width: number; height: number }): void;
}

/** Third argument handed to `children`: lets the annotation layer fetch coarse tiles and skip costly effects while the view moves. */
export interface CanvasCtx {
  doc: ImageSummary; interacting: boolean;
  fetchTile(docId: number, level: number, col: number, row: number, signal?: AbortSignal): Promise<ArrayBuffer>;
}
export interface ToolPointerCtx { scale: number; shift: boolean; alt: boolean; /** ⌘ on macOS, Ctrl elsewhere */ mod?: boolean }
export interface ContextMenuInfo { clientX: number; clientY: number; doc: Point | null; hitId: string | null }

interface Props {
  doc: ImageSummary | null; backend: Backend;
  /** A drawing tool is active: presses go to the tool. */
  annotating?: boolean;
  /** Control mode (select tool): presses go to the tool too (select, marquee, transform). */
  selecting?: boolean;
  onToolDown(p: Point, ctx: ToolPointerCtx): void; onToolMove(p: Point, ctx: ToolPointerCtx): void; onToolUp(p: Point, ctx: ToolPointerCtx): void; onToolCancel(): void;
  /** Control mode: return true when the double-click was consumed (text edit, straighten). Otherwise empty canvas toggles Fit / 100%. */
  onToolDoubleClick?(p: Point, ctx: ToolPointerCtx): boolean;
  /** A double-click no annotation took: text of the picture itself at that client point (a PDF line) is edited. True when consumed. */
  onTextDoubleClick?(clientX: number, clientY: number): boolean;
  /** Control mode hover: a cursor name when over a handle or an annotation, else null. */
  onToolHover?(p: Point, ctx: ToolPointerCtx): string | null;
  /** Right-click: selects the annotation under the pointer and returns its id (or null). */
  onToolContextMenu?(p: Point, ctx: ToolPointerCtx): string | null;
  /** A press landed on a PDF page's text and was left to native text selection. */
  onTextPress?(): void;
  /** True when pinch and rotate should act on the selection instead of the view. */
  hasSelection?: boolean;
  /** Selection gesture: `k` and `deg` are cumulative since onGestureStart. */
  onGestureStart?(): void; onGestureUpdate?(k: number, deg: number): void; onGestureEnd?(): void;
  onViewScale?(scale: number): void;
  /** Called on user-driven view changes (wheel, pinch, drag-pan, keyboard zoom, fit / actual). Not called for `setView`. */
  onViewChange?(v: NormView): void;
  onZoom(scale: number, dpr: number, isFit: boolean): void; onError(msg: string): void;
  children?: (view: View, vp: Size, ctx: CanvasCtx) => ReactNode;
  /** Overrides the default cursor. */
  cursor?: string;
  /** Draw only the backdrop: an animation plays above the canvas (annotating a GIF / APNG / WebP). */
  hideImage?: boolean;
  wheelMode?: WheelMode;
  /** Shift + wheel steps the size by `steps` (positive = bigger) instead of panning; unset when no size applies. */
  onSizeWheel?(steps: number): void;
  /** Rotation gesture without a selection, released past the dead zone: the snapped angle, clockwise degrees
   * in (-180, 180] (multiples of 30° or 45°). */
  onViewRotate?(degrees: number): void;
  onContextMenu?(info: ContextMenuInfo): void;
  /** P0: live color-adjustment preview applied by the tile shader (null = none). Formulas: docs/p0-completion.md. */
  adjust?: Adjustments | null;
  /** P0: live rotate-by-angle preview in degrees, clockwise (0 = none); shown like the rotation gesture. */
  previewRotation?: number;
  /** Straighten / perspective preview in the crop tool: how the picture moves (3 x 3, document px); the crop box and
   * the controls stay level. */
  imageWarp?: number[] | null;
  /** The canvas grown by annotations past the picture (document px; may start negative), or null for the picture. The view
   * fits and stays within it, the part outside the picture is drawn as paper. Changing it never re-fits on its own. */
  extent?: Rect | null;
  /** An applied crop shown as the picture (document px, inside the picture): the view fits and stays within it, and the
   * picture is cut to it (the overlays use `clipInset`). It wins over `extent`; changing it fits the view again. */
  clip?: Rect | null;
  /** The document's backdrop: drawn under the picture (`clip`, else the whole picture) with the picture's corners rounded
   * and its shadow, and the padding around it (around `extent` when annotations grew the canvas), as the export draws
   * them (backdrop/backdrop.ts). The view fits and stays within the backdrop; changing it re-fits a view still in fit mode. */
  backdrop?: Backdrop | null;
}


interface GestureState { selection: boolean; scale0: number; anchor: Point; rot: number }
interface ViewRotation { deg: number; animate: boolean }
const ZOOM_EASE = 0.3;
const ROTATION_SETTLE_MS = 3000;
const NO_PICTURE = { visibility: 'hidden' } as const;
/** Angle difference folded into (-180, 180]. */
const normalizeDelta = (d: number) => { const r = ((((d + 180) % 360) + 360) % 360) - 180; return r === -180 ? 180 : r; };
/** The color of an animation's frame at image pixel `px`: the animation plays in an element above the canvas. */
function sampleUnderlay(el: HTMLElement | null, px: Point, img: { width: number; height: number }): Color | null {
  try {
    const nw = el instanceof HTMLCanvasElement ? el.width : el instanceof HTMLImageElement ? el.naturalWidth : 0;
    const nh = el instanceof HTMLCanvasElement ? el.height : el instanceof HTMLImageElement ? el.naturalHeight : 0;
    if (!el || !nw || !nh) return null;
    const c = document.createElement('canvas'); c.width = 1; c.height = 1;
    const g = c.getContext('2d', { willReadFrequently: true }); if (!g) return null;
    g.drawImage(el as CanvasImageSource, Math.min(nw - 1, Math.floor(px.x * nw / img.width)), Math.min(nh - 1, Math.floor(px.y * nh / img.height)), 1, 1, 0, 0, 1, 1);
    const d = g.getImageData(0, 0, 1, 1).data;
    return { r: d[0], g: d[1], b: d[2], a: 255 };
  } catch { return null; } // a tainted canvas cannot be read
}
/** True when the extent reaches past the picture on any side. */
const grown = (e: Rect, d: { width: number; height: number }) => e.x < 0 || e.y < 0 || e.x + e.width > d.width || e.y + e.height > d.height;
const IS_MAC = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);

export const ImageCanvas = forwardRef<CanvasHandle, Props>(function ImageCanvas(props, ref) {
  const { doc, backend } = props;
  const annotating = !!props.annotating, selecting = !!props.selecting;
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const rend = useRef<TileRenderer | null>(null);
  const viewR = useRef<View>({ scale: 1, cx: 0, cy: 0 });
  const vpR = useRef<Size>({ width: 800, height: 600 });
  const dprR = useRef(window.devicePixelRatio || 1);
  const fitMode = useRef(true);
  const raf = useRef(0);
  /** Never yet: a time of 0 would count as recent in the first moments of the page, which `performance.now()` counts from. */
  const lastInteract = useRef(-Infinity);
  /** The view moved less than 400 ms ago (overlays may skip work meanwhile). */
  const interactingR = useRef(false);
  const space = useRef(false);
  const drag = useRef<{ mode: 'pan' | 'tool'; x: number; y: number } | null>(null);
  const touches = useRef(new Map<number, Point>());
  const touch0 = useRef<{ dist: number; angle: number; rot: number } | null>(null);
  const gesture = useRef<GestureState | null>(null);
  const pinchIdle = useRef(0);
  const zoomAnim = useRef<{ target: number; anchor: Point; raf: number } | null>(null);
  const cb = useRef(props); cb.current = props;
  const docR = useRef(doc); docR.current = doc;
  // with a backdrop, the bounds are the picture and its padding
  const framed = doc && props.backdrop ? backdropLayout(props.backdrop, props.clip ?? { x: 0, y: 0, width: doc.width, height: doc.height }, props.clip ? null : props.extent) : null;
  const extentR = useRef<Rect | null>(null); extentR.current = framed?.frame ?? props.clip ?? props.extent ?? null;
  const framedR = useRef<BackdropLayout | null>(null); framedR.current = framed;
  /** What the view fits and stays within: the crop, else the grown canvas, else the picture. */
  const bounds = (): Bounds | null => extentR.current ?? docR.current;
  /** The extent changed while a pointer was down on a view still in fit mode: fit when it comes up. */
  const refitPending = useRef(false);
  const [view, setView] = useState<View>(viewR.current);
  const [vp, setVp] = useState<Size>(vpR.current);
  const [glError, setGlError] = useState<string | null>(null);
  const [cursor, setCursor] = useState('grab');
  const [hoverCursor, setHoverCursor] = useState<string | null>(null);
  const [viewRot, setViewRot] = useState<ViewRotation>({ deg: 0, animate: false });

  const frame = useCallback(() => {
    raf.current = 0;
    const r = rend.current; if (!r) return;
    const now = performance.now();
    interactingR.current = now - lastInteract.current < 400;
    r.draw(viewR.current, vpR.current, dprR.current);
    // The overlays (annotations, selection, text layers) are committed in this same frame as the picture: left to React's
    // scheduler they would paint a frame later and trail behind the image while zooming, panning or resizing.
    const v = { ...viewR.current }, size = vpR.current;
    flushSync(() => { setView(v); setVp(size); });
    cb.current.onZoom(viewR.current.scale, dprR.current, fitMode.current);
    cb.current.onViewScale?.(viewR.current.scale);
  }, []);
  const schedule = useCallback(() => { if (!raf.current) raf.current = requestAnimationFrame(frame); }, [frame]);
  /** Draws the pending frame now (from a rAF tick or a resize callback, never from React render or effects): waiting for
   * the next animation frame would show the picture one frame late, stretched or shifted against the overlays. */
  const drawPending = useCallback(() => {
    if (!raf.current) return;
    cancelAnimationFrame(raf.current);
    frame();
  }, [frame]);
  const settle = useRef(0);
  useEffect(() => () => window.clearTimeout(settle.current), [doc]);
  const interact = () => {
    lastInteract.current = performance.now();
    window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => { setView({ ...viewR.current }); schedule(); }, 450);
  };

  const emitView = useCallback(() => {
    const d = extentR.current ?? docR.current, f = cb.current.onViewChange; if (!d || !f) return;
    f(viewToNorm(viewR.current, d, vpR.current));
  }, []);
  /** `keepFit`: layout-driven (resize), `silent`: programmatic (setView). Neither reports through onViewChange. */
  const apply = useCallback((v: View, keepFit = false, silent = false) => {
    const d = bounds(); if (!d) return;
    viewR.current = clampView(v, d, vpR.current, dprR.current);
    if (!keepFit) fitMode.current = false;
    schedule();
    if (!keepFit && !silent) emitView();
  }, [schedule, emitView]);
  const stopZoomAnim = useCallback(() => {
    if (zoomAnim.current) cancelAnimationFrame(zoomAnim.current.raf);
    zoomAnim.current = null;
  }, []);
  const fit = useCallback(() => {
    const d = bounds(); if (!d) return;
    stopZoomAnim();
    fitMode.current = true; viewR.current = fitView(d, vpR.current); schedule();
  }, [schedule, stopZoomAnim]);
  const zoomTo = useCallback((scale: number, anchor?: Point) => {
    const a = anchor ?? { x: vpR.current.width / 2, y: vpR.current.height / 2 };
    apply(zoomAt(viewR.current, vpR.current, a, scale));
  }, [apply]);
  /** Mouse-wheel zoom: eases towards the target scale, keeping the point under the cursor fixed. */
  const smoothZoom = useCallback((anchor: Point, factor: number) => {
    const d = bounds(); if (!d) return;
    const cur = zoomAnim.current;
    const target = clampView({ ...viewR.current, scale: (cur ? cur.target : viewR.current.scale) * factor }, d, vpR.current, dprR.current).scale;
    zoomAnim.current = { target, anchor, raf: cur?.raf ?? 0 };
    if (zoomAnim.current.raf) return;
    const tick = () => {
      const a = zoomAnim.current; if (!a) return;
      const now = viewR.current.scale, ratio = a.target / now;
      const done = Math.abs(Math.log(ratio)) < 0.003;
      interact();
      zoomTo(done ? a.target : now * Math.pow(ratio, ZOOM_EASE), a.anchor);
      drawPending(); // this tick is already in a frame: draw it now rather than in the next one
      if (done) zoomAnim.current = null; else a.raf = requestAnimationFrame(tick);
    };
    zoomAnim.current.raf = requestAnimationFrame(tick);
  }, [zoomTo, drawPending]);

  const rectOf = () => wrap.current!.getBoundingClientRect();
  /** Color under a point of the viewport (CSS px): from the GL canvas, or from the animation element playing above it. */
  const samplePoint = useCallback((x: number, y: number): Color | null => {
    const d = docR.current, r = rend.current; if (!d) return null;
    if (r && !cb.current.hideImage) {
      const f = framedR.current, fill = cb.current.backdrop?.fill;
      if (!f || !fill) return r.samplePixel(viewR.current, vpR.current, dprR.current, x, y);
      // On a backdrop the color picked is the one on screen: the fill on the padding, on a grown canvas' margin and in
      // the cut corners (the canvas has no pixel there, or a hidden one), and a see-through pixel over the fill behind
      // it, not the pixel's own color darkened by its alpha.
      const at = screenToImage(viewR.current, vpR.current, { x, y });
      return colorOnBackdrop(f, fill, at.x, at.y, showsFill(f, at.x, at.y) ? null : r.samplePixel(viewR.current, vpR.current, dprR.current, x, y));
    }
    const px = imagePixelAt(viewR.current, vpR.current, d, { x, y });
    return px ? sampleUnderlay(wrap.current?.querySelector<HTMLElement>('.anim-underlay') ?? null, px, d) : null;
  }, []);
  const pipette = useEyedropper();
  // the pipette belongs to one picture: leaving it (or the canvas) ends the mode
  useEffect(() => () => cancelEyedropper(), [doc?.docId]);
  useEffect(() => { if (pipette && !doc) cancelEyedropper(); }, [pipette, doc]);
  useImperativeHandle(ref, () => ({
    fit: () => { fit(); emitView(); },
    fitBetween: (top, bottom) => {
      const d = bounds(), vp = vpR.current; if (!d) return;
      const room = { width: vp.width, height: Math.max(40, vp.height - top - bottom) };
      const v = fitView(d, room);
      // the picture's center goes to the middle of the free band
      const target = top + room.height / 2;
      stopZoomAnim(); fitMode.current = false;
      viewR.current = { scale: v.scale, cx: (d.x ?? 0) + d.width / 2, cy: (d.y ?? 0) + d.height / 2 - (target - vp.height / 2) / v.scale };
      schedule(); emitView();
    }, actual: () => { interact(); stopZoomAnim(); zoomTo(actualSizeScale(dprR.current)); },
    zoomToPercent: (p) => { interact(); stopZoomAnim(); zoomTo(percentScale(p, dprR.current)); },
    zoomStep: (dir) => { interact(); stopZoomAnim(); zoomTo(viewR.current.scale * (dir > 0 ? 1.25 : 0.8)); },
    drawNow: () => { rend.current?.draw(viewR.current, vpR.current, dprR.current); },
    renderStats: () => rend.current?.stats() ?? null,
    drawAndSample: (n) => {
      const r = rend.current, d = docR.current; if (!r || !d) return null;
      const vp = vpR.current, v = viewR.current;
      const a = imageToScreen(v, vp, { x: 0, y: 0 }), b = imageToScreen(v, vp, { x: d.width, y: d.height });
      const x0 = Math.max(0, a.x), y0 = Math.max(0, a.y), x1 = Math.min(vp.width, b.x), y1 = Math.min(vp.height, b.y);
      return r.drawAndSample(v, vp, dprR.current, { x: x0, y: y0, width: Math.max(1, x1 - x0), height: Math.max(1, y1 - y0) }, n);
    },
    samplePixel: (cx, cy) => {
      if (!wrap.current) return null;
      const r = rectOf();
      return samplePoint(cx - r.left, cy - r.top);
    },
    clientToDoc: (cx, cy) => {
      if (!docR.current || !wrap.current) return null;
      const r = rectOf();
      return screenToImage(viewR.current, vpR.current, { x: cx - r.left, y: cy - r.top });
    },
    docToClient: (p) => {
      if (!docR.current || !wrap.current) return null;
      const r = rectOf(), s = imageToScreen(viewR.current, vpR.current, p);
      return { x: s.x + r.left, y: s.y + r.top };
    },
    viewCenter: () => (docR.current ? { x: viewR.current.cx, y: viewR.current.cy } : null),
    getView: () => { const d = bounds(); return d ? viewToNorm(viewR.current, d, vpR.current) : null; },
    reveal: (rect) => {
      if (!bounds()) return;
      const v = revealView(viewR.current, vpR.current, rect);
      if (v) { stopZoomAnim(); apply(v, false, true); }
    },
    setView: (n) => {
      const d = bounds(); if (!d) return;
      stopZoomAnim();
      if (isFitNorm(n)) { fitMode.current = true; viewR.current = fitView(d, vpR.current); schedule(); return; }
      apply(normToView(n, d, vpR.current, dprR.current), false, true);
    },
  }), [fit, zoomTo, stopZoomAnim, emitView, apply, schedule, samplePoint]);

  // renderer lifecycle
  useEffect(() => {
    try {
      const r = new TileRenderer(canvas.current!, (id, l, c, rw, s) => backend.fetchTile(id, l, c, rw, s));
      r.onInvalidate = schedule; r.onError = (m) => cb.current.onError(m);
      r.bg = canvasRgb();
      rend.current = r;
    } catch (e) { setGlError(String((e as Error).message ?? e)); }
    const offTheme = onThemeChange(() => { if (rend.current) { rend.current.bg = canvasRgb(); schedule(); } });
    return () => { offTheme(); rend.current?.dispose(); rend.current = null; if (raf.current) cancelAnimationFrame(raf.current); raf.current = 0; };
  }, [backend, schedule]);

  useEffect(() => { if (rend.current) { rend.current.hideImage = !!props.hideImage; schedule(); } }, [props.hideImage, schedule]);

  // live color-adjustment preview
  useEffect(() => { rend.current?.setAdjust(props.adjust ?? null); }, [props.adjust, backend]);

  // document change
  useEffect(() => {
    rend.current?.setDocument(doc);
    if (rend.current) { rend.current.extent = props.extent ?? null; rend.current.bare = !!props.backdrop; }
    if (doc) fit(); else schedule();
    setViewRot({ deg: 0, animate: false });
  }, [doc, fit, schedule]);

  // the grown canvas changed (an annotation moved past the picture, or back): the paper and the limits follow live;
  // the view itself re-fits while it is still in fit mode (e.g. undo of a move that had grown the canvas), but never under
  // a pointer that is down: that waits for the pointer to come up
  const ext = props.extent;
  useEffect(() => {
    if (rend.current) rend.current.extent = ext ?? null;
    if (docR.current) {
      if (fitMode.current) { if (drag.current) refitPending.current = true; else fit(); }
      else apply(viewR.current, true);
    }
    schedule();
  }, [ext?.x, ext?.y, ext?.width, ext?.height, fit, apply, schedule]);

  // a crop applied (the picture shrinks to it) or the crop tool opened (the whole picture again): fit the new bounds
  const clip = props.clip;
  const firstClip = useRef(true);
  useEffect(() => {
    if (firstClip.current) { firstClip.current = false; return; }
    if (docR.current) { if (drag.current) refitPending.current = true; else fit(); }
    schedule();
  }, [clip?.x, clip?.y, clip?.width, clip?.height, fit, schedule]);

  // a backdrop set, changed or removed: the bounds are its frame; a view in fit mode fits it, another keeps its place
  const backdropFrame = framed?.frame;
  useEffect(() => {
    if (rend.current) rend.current.bare = !!backdropFrame;
    if (docR.current) {
      if (fitMode.current) { if (drag.current) refitPending.current = true; else fit(); }
      else apply(viewR.current, true);
    }
    schedule();
  }, [backdropFrame?.x, backdropFrame?.y, backdropFrame?.width, backdropFrame?.height, fit, apply, schedule]);

  // size + dpr tracking
  useEffect(() => {
    const el = wrap.current!;
    const onSize = (sync = false) => {
      const rc = el.getBoundingClientRect();
      vpR.current = { width: Math.max(1, rc.width), height: Math.max(1, rc.height) };
      dprR.current = window.devicePixelRatio || 1;
      if (fitMode.current) fit(); else apply(viewR.current, true);
      schedule();
      // the layout changed (a panel opened, the window resized): redraw before this frame paints, so the picture and the
      // overlays move together instead of the stretched canvas showing for a frame
      if (sync) drawPending();
    };
    const ro = new ResizeObserver(() => onSize(true)); ro.observe(el);
    let mq: MediaQueryList | null = null;
    const watchDpr = () => {
      mq?.removeEventListener('change', onDpr);
      mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      mq.addEventListener('change', onDpr);
    };
    const onDpr = () => { onSize(); watchDpr(); };
    watchDpr(); onSize();
    return () => { ro.disconnect(); mq?.removeEventListener('change', onDpr); };
  }, [fit, apply, schedule, drawPending]);


  // ---- pinch and rotate: on the selection when there is one, else on the view
  const rotationSettle = useRef(0);
  const endViewRotation = (rot: number) => {
    const snapped = snapAngle(rot);
    if (snapped === 0) { setViewRot({ deg: 0, animate: true }); return; }
    // settle on the snapped angle the shortest way from where the fingers stopped
    setViewRot({ deg: rot + foldAngle(snapped - rot), animate: true });
    cb.current.onViewRotate?.(snapped);
    // The edit replaces the document (which resets the rotation); if it never arrives, settle back.
    window.clearTimeout(rotationSettle.current);
    rotationSettle.current = window.setTimeout(() => setViewRot({ deg: 0, animate: true }), ROTATION_SETTLE_MS);
  };
  useEffect(() => () => window.clearTimeout(rotationSettle.current), []);
  const gestureBegin = (anchor: Point) => {
    if (gesture.current) return;
    const selection = !!cb.current.hasSelection;
    gesture.current = { selection, scale0: viewR.current.scale, anchor, rot: 0 };
    stopZoomAnim();
    if (selection) cb.current.onGestureStart?.();
  };
  const gestureUpdate = (ratio: number, rot: number, anchor?: Point) => {
    const g = gesture.current; if (!g) return;
    g.rot = rot;
    if (g.selection) { cb.current.onGestureUpdate?.(ratio, rot); return; }
    interact(); zoomTo(g.scale0 * ratio, anchor ?? g.anchor);
    setViewRot({ deg: magnetRotation(rot), animate: false });
  };
  const gestureEnd = () => {
    const g = gesture.current; gesture.current = null;
    if (!g) return;
    if (g.selection) cb.current.onGestureEnd?.(); else endViewRotation(g.rot);
  };

  // wheel + WebKit gesture events (non-passive)
  useEffect(() => {
    const el = wrap.current!;
    const rel = (e: { clientX: number; clientY: number }) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    let pinch = 1, sizeAcc = 0, sizeAt = 0;
    const onWheel = (e: WheelEvent) => {
      if (!docR.current) return;
      e.preventDefault();
      const onSize = cb.current.onSizeWheel;
      if (e.shiftKey && !e.ctrlKey && !e.metaKey && onSize) {
        if (e.timeStamp - sizeAt > 300) sizeAcc = 0; // a new scroll starts from zero
        sizeAt = e.timeStamp;
        const r = sizeWheelSteps(e, sizeAcc); sizeAcc = r.acc;
        if (r.steps) onSize(r.steps);
        return;
      }
      interact();
      const k = e.deltaMode === 1 ? 16 : 1;
      if (e.ctrlKey || e.metaKey) {
        const f = pinchWheelFactor(e);
        if (cb.current.hasSelection) {
          if (!gesture.current) { pinch = 1; gestureBegin(rel(e)); }
          pinch *= f; gestureUpdate(pinch, 0);
          window.clearTimeout(pinchIdle.current);
          pinchIdle.current = window.setTimeout(gestureEnd, 160);
        } else zoomTo(viewR.current.scale * f, rel(e));
      } else if (wheelAction(e, cb.current.wheelMode ?? 'auto') === 'zoom') smoothZoom(rel(e), notchZoomFactor(e));
      else apply(pan(viewR.current, -e.deltaX * k, -e.deltaY * k));
    };
    const onGStart = (e: Event) => { e.preventDefault(); if (docR.current) gestureBegin(rel(e as unknown as MouseEvent)); };
    const onGChange = (e: Event) => {
      e.preventDefault();
      const ge = e as unknown as { scale: number; rotation: number; clientX: number; clientY: number };
      if (docR.current) gestureUpdate(ge.scale, ge.rotation, rel(ge));
    };
    const onGEnd = (e: Event) => { e.preventDefault(); gestureEnd(); };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gesturestart', onGStart); el.addEventListener('gesturechange', onGChange); el.addEventListener('gestureend', onGEnd);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gesturestart', onGStart); el.removeEventListener('gesturechange', onGChange); el.removeEventListener('gestureend', onGEnd);
      window.clearTimeout(pinchIdle.current); stopZoomAnim();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apply, zoomTo, smoothZoom, stopZoomAnim]);

  // space key
  useEffect(() => {
    const isField = (t: EventTarget | null) => t instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName);
    const kd = (e: KeyboardEvent) => { if (e.code === 'Space' && !isField(e.target)) { space.current = true; if (!(e.target instanceof HTMLButtonElement)) e.preventDefault(); setCursor('grab'); } };
    const ku = (e: KeyboardEvent) => { if (e.code === 'Space') { space.current = false; setCursor(annotating || selecting ? 'default' : 'grab'); } };
    window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
    return () => { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); };
  }, [annotating, selecting]);
  useEffect(() => setCursor(annotating ? 'crosshair' : selecting ? 'default' : 'grab'), [annotating, selecting]);

  const local = (e: { clientX: number; clientY: number }) => { const r = wrap.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  // A mouse may report many moves per frame: each reaches the tool, in one render just before the frame is painted.
  const moves = useRef<{ list: [Point, ToolPointerCtx][]; raf: number }>({ list: [], raf: 0 });
  const takeMoves = () => { const m = moves.current, list = m.list; cancelAnimationFrame(m.raf); m.raf = 0; m.list = []; return list; };
  const flushMoves = () => { for (const [p, ctx] of takeMoves()) cb.current.onToolMove(p, ctx); };
  const queueMove = (p: Point, ctx: ToolPointerCtx) => {
    const m = moves.current;
    m.list.push([p, ctx]);
    if (!m.raf) m.raf = requestAnimationFrame(() => flushSync(flushMoves));
  };
  const flushRefit = () => { if (refitPending.current) { refitPending.current = false; if (fitMode.current) fit(); } };
  const cancelDrag = () => { takeMoves(); const d = drag.current; drag.current = null; if (d?.mode === 'tool') cb.current.onToolCancel(); flushRefit(); };
  const toImg = (e: { clientX: number; clientY: number }) => screenToImage(viewR.current, vpR.current, local(e));
  const tctx = (e: { shiftKey: boolean; altKey: boolean; metaKey: boolean; ctrlKey: boolean }): ToolPointerCtx =>
    ({ scale: viewR.current.scale, shift: e.shiftKey, alt: e.altKey, mod: IS_MAC ? e.metaKey : e.ctrlKey });

  // two-finger touch: pinch and rotate
  const touchGesture = () => {
    const [a, b] = [...touches.current.values()];
    return { dist: Math.hypot(b.x - a.x, b.y - a.y) || 1, angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  };
  const endTouchGesture = () => { touch0.current = null; gestureEnd(); };

  const preview = props.previewRotation ?? 0;
  const warp = props.imageWarp ?? null;
  return (
    <div
      ref={wrap} className="canvas-wrap" tabIndex={-1}
      style={{ outline: 'none', cursor: drag.current?.mode === 'pan' ? 'grabbing' : space.current ? 'grab' : (hoverCursor ?? props.cursor ?? cursor) }}
      onPointerDown={(e) => {
        if (!doc || (e.target as HTMLElement).closest('.text-input')) return;
        if (e.pointerType === 'touch') {
          touches.current.set(e.pointerId, local(e));
          if (touches.current.size === 2) {
            cancelDrag();
            const t = touchGesture(); touch0.current = { dist: t.dist, angle: t.angle, rot: 0 };
            gestureBegin(t.mid);
            return;
          }
          if (touches.current.size > 2) return;
        }
        // a press on a PDF page's text (the pointer tool, nothing of the annotations under it) belongs to the browser:
        // native text selection; any other press ends such a selection
        if (e.button === 0 && e.pointerType !== 'touch' && !space.current && selecting && (e.target as HTMLElement).closest?.('.pdf-text-layer span')
          && cb.current.onToolHover?.(toImg(e), tctx(e)) == null) { cb.current.onTextPress?.(); return; }
        const sel = document.getSelection();
        if (sel && !sel.isCollapsed && sel.anchorNode?.parentElement?.closest('.pdf-text-layer')) sel.removeAllRanges();
        e.currentTarget.setPointerCapture(e.pointerId);
        const l = local(e);
        if (e.button === 1 || (!annotating && !selecting) || space.current) drag.current = { mode: 'pan', x: l.x, y: l.y };
        else if (e.button === 0 && !(IS_MAC && e.ctrlKey)) {
          drag.current = { mode: 'tool', x: l.x, y: l.y };
          cb.current.onToolDown(toImg(e), tctx(e));
        }
      }}
      onPointerMove={(e) => {
        if (e.pointerType === 'touch' && touches.current.has(e.pointerId)) {
          touches.current.set(e.pointerId, local(e));
          if (touch0.current && touches.current.size === 2) {
            const t = touchGesture(), t0 = touch0.current;
            t0.rot += normalizeDelta(t.angle - t0.angle); t0.angle = t.angle; // unwrap across the atan2 seam
            gestureUpdate(t.dist / t0.dist, t0.rot, t.mid);
            return;
          }
        }
        const d = drag.current;
        if (!d) {
          const c = !space.current && e.pointerType !== 'touch' ? cb.current.onToolHover?.(toImg(e), tctx(e)) ?? null : null;
          setHoverCursor((prev) => (prev === c ? prev : c));
          return;
        }
        if (d.mode === 'pan') { const l = local(e); interact(); apply(pan(viewR.current, l.x - d.x, l.y - d.y)); d.x = l.x; d.y = l.y; }
        else queueMove(toImg(e), tctx(e));
      }}
      onPointerUp={(e) => {
        if (e.pointerType === 'touch') { touches.current.delete(e.pointerId); if (touch0.current) { endTouchGesture(); return; } }
        flushMoves();
        const d = drag.current; drag.current = null;
        if (d?.mode === 'tool') cb.current.onToolUp(toImg(e), tctx(e));
        flushRefit();
      }}
      onPointerCancel={(e) => { touches.current.delete(e.pointerId); if (touch0.current) endTouchGesture(); cancelDrag(); }}
      onLostPointerCapture={cancelDrag}
      onPointerLeave={() => setHoverCursor(null)}
      onDoubleClick={(e) => {
        if (!doc || (e.target as HTMLElement).closest('.text-input')) return;
        const p = toImg(e), ctx = tctx(e);
        if (cb.current.onToolDoubleClick?.(p, ctx)) return;
        if (cb.current.onTextDoubleClick?.(e.clientX, e.clientY)) return;
        if (annotating || (selecting && cb.current.onToolHover?.(p, ctx) != null)) return;
        const r = wrap.current!.getBoundingClientRect(); interact();
        const a = actualSizeScale(dprR.current);
        if (fitMode.current || Math.abs(viewR.current.scale - a) > 1e-6) zoomTo(a, { x: e.clientX - r.left, y: e.clientY - r.top }); else { fit(); emitView(); }
      }}
      onContextMenu={(e) => {
        if ((e.target as HTMLElement).closest('.text-input')) return;
        e.preventDefault();
        const p = doc ? toImg(e) : null;
        const hitId = p ? cb.current.onToolContextMenu?.(p, tctx(e)) ?? null : null;
        cb.current.onContextMenu?.({ clientX: e.clientX, clientY: e.clientY, doc: p, hitId });
      }}
    >
      <div
        className="canvas-rot"
        style={{
          position: 'absolute', inset: 0, transformOrigin: '50% 50%', transform: viewRot.deg + preview ? `rotate(${viewRot.deg + preview}deg)` : undefined,
          transition: viewRot.animate && !preview ? 'transform 150ms ease-out' : 'none',
        }}
      >
        {/* hidden without a picture: some drivers (WebKitGTK in a VM without GPU) keep showing the last picture after
            the canvas is cleared */}
        {framed && <BackdropUnderlay layout={framed} backdrop={props.backdrop!} view={view} vp={vp} />}
        <canvas ref={canvas} className="gl-canvas" aria-label={t('Image viewer')} role="img"
          style={!doc ? NO_PICTURE : warp ? { transformOrigin: '0 0', transform: cssMatrix(throughView(warp, view.scale, vp.width / 2 - view.cx * view.scale, vp.height / 2 - view.cy * view.scale)) }
            : framed ? { clipPath: clipInset(framed.picture, view, vp, framed.geometry.radius) }
            : props.clip ? { clipPath: clipInset(props.clip, view, vp) } : undefined} />
        {doc && !framed && !props.clip && props.extent && grown(props.extent, doc) && (
          <div className="paper-frame" aria-hidden="true" style={{
            left: (props.extent.x - view.cx) * view.scale + vp.width / 2, top: (props.extent.y - view.cy) * view.scale + vp.height / 2,
            width: props.extent.width * view.scale, height: props.extent.height * view.scale,
          }} />
        )}
        {glError && <div className="gl-error" role="alert">WebGL2 unavailable: {glError}</div>}
        {!doc && !glError && <div className="empty">{t('Open an image or folder, or drop one here.')}</div>}
        {doc && props.children?.(view, vp, { doc, interacting: interactingR.current, fetchTile: (d, l, c, r, sg) => backend.fetchTile(d, l, c, r, sg) })}
      </div>
      {doc && pipette && <EyedropperOverlay vp={vp} sample={samplePoint} />}
    </div>
  );
});
