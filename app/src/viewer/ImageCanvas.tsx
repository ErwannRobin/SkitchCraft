import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from 'react';
import type { Backend } from '../lib/backend';
import type { ImageSummary } from '../lib/types';
import { TileRenderer, type DrawInfo, type RenderStats, type SampleResult } from './renderer';
import { actualSizeScale, clampView, fitView, imageToScreen, pan, percentScale, screenToImage, zoomAt, type Size, type View } from './viewport';

export interface CanvasHandle {
  fit(): void; actual(): void; zoomStep(dir: 1 | -1): void;
  /** Zoom to p% (100% = 1 image px per device px), keeping the viewport centre fixed. */
  zoomToPercent(p: number): void;
  /** Self-test only: null when WebGL2 is unavailable. */
  renderStats(): RenderStats | null;
  /** Self-test only: draw one frame synchronously (rAF is paused in hidden windows). */
  drawNow(): void;
  /** Self-test only: force a draw and sample an n x n grid inside the image's on-screen rect. */
  drawAndSample(n: number): SampleResult | null;
}
interface Hud { fps: number; p95: number; cpuMs: number; level: number; loaded: number; inflight: number; pending: number; gpuMiB: number; interacting: boolean }

/** Third argument handed to `children`: lets the annotation layer fetch coarse tiles and skip costly effects while the view moves. */
export interface CanvasCtx {
  doc: ImageSummary; interacting: boolean;
  fetchTile(docId: number, level: number, col: number, row: number, signal?: AbortSignal): Promise<ArrayBuffer>;
}
export interface ToolPointerCtx { scale: number; shift: boolean }

interface Props {
  doc: ImageSummary | null; backend: Backend; annotating: boolean;
  /** Return false to say the press was not consumed: the canvas then pans (select tool on empty space). */
  onToolDown(p: { x: number; y: number }, ctx: ToolPointerCtx): void | boolean; onToolMove(p: { x: number; y: number }): void; onToolUp(p: { x: number; y: number }): void; onToolCancel(): void;
  onZoom(scale: number, dpr: number, isFit: boolean): void; onError(msg: string): void;
  children?: (view: View, vp: Size, ctx: CanvasCtx) => ReactNode;
  /** Overrides the default cursor (grab / crosshair). */
  cursor?: string;
  /** Select tool: forward presses to onToolDown even though `annotating` is false (it returns false to pan). */
  selecting?: boolean;
}

export const ImageCanvas = forwardRef<CanvasHandle, Props>(function ImageCanvas(props, ref) {
  const { doc, backend, annotating } = props;
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const rend = useRef<TileRenderer | null>(null);
  const viewR = useRef<View>({ scale: 1, cx: 0, cy: 0 });
  const vpR = useRef<Size>({ width: 800, height: 600 });
  const dprR = useRef(window.devicePixelRatio || 1);
  const fitMode = useRef(true);
  const raf = useRef(0);
  const lastInteract = useRef(0);
  const lastFrame = useRef(0);
  const intervals = useRef<number[]>([]);
  const hudR = useRef<Hud>({ fps: 0, p95: 0, cpuMs: 0, level: 0, loaded: 0, inflight: 0, pending: 0, gpuMiB: 0, interacting: false });
  const space = useRef(false);
  const drag = useRef<{ mode: 'pan' | 'tool'; x: number; y: number } | null>(null);
  const cb = useRef(props); cb.current = props;
  const docR = useRef(doc); docR.current = doc;
  const [view, setView] = useState<View>(viewR.current);
  const [vp, setVp] = useState<Size>(vpR.current);
  const [hud, setHud] = useState<Hud>(hudR.current);
  const [glError, setGlError] = useState<string | null>(null);
  const [cursor, setCursor] = useState('grab');

  const frame = useCallback(() => {
    raf.current = 0;
    const r = rend.current; if (!r) return;
    const now = performance.now();
    const interacting = now - lastInteract.current < 400;
    if (interacting) {
      const dt = now - lastFrame.current;
      if (lastFrame.current && dt < 250) { intervals.current.push(dt); if (intervals.current.length > 120) intervals.current.shift(); }
    } else intervals.current = [];
    lastFrame.current = now;
    const info: DrawInfo = r.draw(viewR.current, vpR.current, dprR.current);
    const iv = [...intervals.current].sort((a, b) => a - b);
    const avg = iv.length ? iv.reduce((a, b) => a + b, 0) / iv.length : 0;
    hudR.current = {
      fps: avg ? 1000 / avg : 0, p95: iv.length ? iv[Math.min(iv.length - 1, Math.floor(iv.length * 0.95))] : 0,
      cpuMs: info.cpuMs, level: info.level, loaded: info.loaded, inflight: info.inflight, pending: info.pending,
      gpuMiB: info.gpuBytes / 1048576, interacting,
    };
    setView({ ...viewR.current }); setVp(vpR.current);
    cb.current.onZoom(viewR.current.scale, dprR.current, fitMode.current);
  }, []);
  const schedule = useCallback(() => { if (!raf.current) raf.current = requestAnimationFrame(frame); }, [frame]);
  const settle = useRef(0);
  useEffect(() => () => window.clearTimeout(settle.current), [doc]);
  const interact = () => {
    lastInteract.current = performance.now();
    window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => { setView({ ...viewR.current }); schedule(); }, 450);
  };

  const apply = useCallback((v: View, keepFit = false) => {
    const d = docR.current; if (!d) return;
    viewR.current = clampView(v, d, vpR.current, dprR.current);
    if (!keepFit) fitMode.current = false;
    schedule();
  }, [schedule]);
  const fit = useCallback(() => {
    const d = docR.current; if (!d) return;
    fitMode.current = true; viewR.current = fitView(d, vpR.current); schedule();
  }, [schedule]);
  const zoomTo = useCallback((scale: number, anchor?: { x: number; y: number }) => {
    const a = anchor ?? { x: vpR.current.width / 2, y: vpR.current.height / 2 };
    apply(zoomAt(viewR.current, vpR.current, a, scale));
  }, [apply]);

  useImperativeHandle(ref, () => ({
    fit, actual: () => { interact(); zoomTo(actualSizeScale(dprR.current)); },
    zoomToPercent: (p) => { interact(); zoomTo(percentScale(p, dprR.current)); },
    zoomStep: (dir) => { interact(); zoomTo(viewR.current.scale * (dir > 0 ? 1.25 : 0.8)); },
    drawNow: () => { rend.current?.draw(viewR.current, vpR.current, dprR.current); },
    renderStats: () => rend.current?.stats() ?? null,
    drawAndSample: (n) => {
      const r = rend.current, d = docR.current; if (!r || !d) return null;
      const vp = vpR.current, v = viewR.current;
      const a = imageToScreen(v, vp, { x: 0, y: 0 }), b = imageToScreen(v, vp, { x: d.width, y: d.height });
      const x0 = Math.max(0, a.x), y0 = Math.max(0, a.y), x1 = Math.min(vp.width, b.x), y1 = Math.min(vp.height, b.y);
      return r.drawAndSample(v, vp, dprR.current, { x: x0, y: y0, width: Math.max(1, x1 - x0), height: Math.max(1, y1 - y0) }, n);
    },
  }), [fit, zoomTo]);

  // renderer lifecycle
  useEffect(() => {
    try {
      const r = new TileRenderer(canvas.current!, (id, l, c, rw, s) => backend.fetchTile(id, l, c, rw, s));
      r.onInvalidate = schedule; r.onError = (m) => cb.current.onError(m);
      rend.current = r;
    } catch (e) { setGlError(String((e as Error).message ?? e)); }
    return () => { rend.current?.dispose(); rend.current = null; if (raf.current) cancelAnimationFrame(raf.current); raf.current = 0; };
  }, [backend, schedule]);

  // document change
  useEffect(() => {
    rend.current?.setDocument(doc);
    if (doc) fit(); else schedule();
  }, [doc, fit, schedule]);

  // size + dpr tracking
  useEffect(() => {
    const el = wrap.current!;
    const onSize = () => {
      const rc = el.getBoundingClientRect();
      vpR.current = { width: Math.max(1, rc.width), height: Math.max(1, rc.height) };
      dprR.current = window.devicePixelRatio || 1;
      if (fitMode.current) fit(); else apply(viewR.current, true);
      schedule();
    };
    const ro = new ResizeObserver(onSize); ro.observe(el);
    let mq: MediaQueryList | null = null;
    const watchDpr = () => {
      mq?.removeEventListener('change', onDpr);
      mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      mq.addEventListener('change', onDpr);
    };
    const onDpr = () => { onSize(); watchDpr(); };
    watchDpr(); onSize();
    return () => { ro.disconnect(); mq?.removeEventListener('change', onDpr); };
  }, [fit, apply, schedule]);

  // HUD refresh
  useEffect(() => { const t = setInterval(() => setHud(hudR.current), 250); return () => clearInterval(t); }, []);

  // wheel + gestures (non-passive)
  useEffect(() => {
    const el = wrap.current!;
    const rel = (e: { clientX: number; clientY: number }) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const onWheel = (e: WheelEvent) => {
      if (!docR.current) return;
      e.preventDefault(); interact();
      const k = e.deltaMode === 1 ? 16 : 1;
      if (e.ctrlKey || e.metaKey) {
        const dy = Math.max(-60, Math.min(60, e.deltaY * k));
        zoomTo(viewR.current.scale * Math.exp(-dy * 0.01), rel(e));
      } else apply(pan(viewR.current, -e.deltaX * k, -e.deltaY * k));
    };
    let g0 = 1;
    const onGStart = (e: Event) => { e.preventDefault(); g0 = viewR.current.scale; };
    const onGChange = (e: Event) => {
      e.preventDefault(); interact();
      const ge = e as unknown as { scale: number; clientX: number; clientY: number };
      zoomTo(g0 * ge.scale, rel(ge));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gesturestart', onGStart); el.addEventListener('gesturechange', onGChange);
    el.addEventListener('gestureend', (e) => e.preventDefault());
    return () => { el.removeEventListener('wheel', onWheel); el.removeEventListener('gesturestart', onGStart); el.removeEventListener('gesturechange', onGChange); };
  }, [apply, zoomTo]);

  // space key
  useEffect(() => {
    const isField = (t: EventTarget | null) => t instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName);
    const kd = (e: KeyboardEvent) => { if (e.code === 'Space' && !isField(e.target)) { space.current = true; if (!(e.target instanceof HTMLButtonElement)) e.preventDefault(); setCursor('grab'); } };
    const ku = (e: KeyboardEvent) => { if (e.code === 'Space') { space.current = false; setCursor(annotating ? 'crosshair' : 'grab'); } };
    window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
    return () => { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); };
  }, [annotating]);
  useEffect(() => setCursor(annotating ? 'crosshair' : 'grab'), [annotating]);

  const local = (e: React.PointerEvent) => { const r = wrap.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const cancelDrag = () => { const d = drag.current; drag.current = null; if (d?.mode === 'tool') cb.current.onToolCancel(); };
  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') { const d = drag.current; drag.current = null; if (d?.mode === 'tool') cb.current.onToolCancel(); } };
    window.addEventListener('keydown', onEsc); return () => window.removeEventListener('keydown', onEsc);
  }, []);
  const toImg = (e: React.PointerEvent) => screenToImage(viewR.current, vpR.current, local(e));

  return (
    <div
      ref={wrap} className="canvas-wrap" tabIndex={-1} style={{ outline: 'none', cursor: drag.current?.mode === 'pan' ? 'grabbing' : (props.cursor ?? cursor) }}
      onPointerDown={(e) => {
        if (!doc || (e.target as HTMLElement).closest('.text-input')) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const l = local(e);
        if (e.button === 1 || (!annotating && !props.selecting) || space.current) drag.current = { mode: 'pan', x: l.x, y: l.y };
        else if (e.button === 0) {
          drag.current = { mode: 'tool', x: l.x, y: l.y };
          const used = cb.current.onToolDown(toImg(e), { scale: viewR.current.scale, shift: e.shiftKey });
          if (used === false) drag.current = { mode: 'pan', x: l.x, y: l.y };
        }
      }}
      onPointerMove={(e) => {
        const d = drag.current; if (!d) return;
        if (d.mode === 'pan') { const l = local(e); interact(); apply(pan(viewR.current, l.x - d.x, l.y - d.y)); d.x = l.x; d.y = l.y; }
        else cb.current.onToolMove(toImg(e));
      }}
      onPointerUp={(e) => { const d = drag.current; drag.current = null; if (d?.mode === 'tool') cb.current.onToolUp(toImg(e)); }}
      onPointerCancel={cancelDrag}
      onLostPointerCapture={cancelDrag}
      onDoubleClick={(e) => {
        if (!doc || annotating) return;
        const r = wrap.current!.getBoundingClientRect(); interact();
        const a = actualSizeScale(dprR.current);
        if (fitMode.current || Math.abs(viewR.current.scale - a) > 1e-6) zoomTo(a, { x: e.clientX - r.left, y: e.clientY - r.top }); else fit();
      }}
    >
      <canvas ref={canvas} className="gl-canvas" aria-label="Image viewer" role="img" />
      {glError && <div className="gl-error" role="alert">WebGL2 unavailable: {glError}</div>}
      {!doc && !glError && <div className="empty">Open an image or folder, or drop one here.</div>}
      {doc && props.children?.(view, vp, { doc, interacting: hudR.current.interacting, fetchTile: (d, l, c, r, sg) => backend.fetchTile(d, l, c, r, sg) })}
      {doc && (
        <div className="hud" aria-label="Performance HUD">
          <div>{hud.interacting ? `${hud.fps.toFixed(0)} fps · p95 ${hud.p95.toFixed(1)} ms` : 'idle'}</div>
          <div>draw {hud.cpuMs.toFixed(2)} ms · level {hud.level}/{doc.levels.length - 1}</div>
          <div>tiles {hud.loaded} · in-flight {hud.inflight} · queued {hud.pending}</div>
          <div>GPU cache {hud.gpuMiB.toFixed(1)} MiB</div>
        </div>
      )}
    </div>
  );
});
