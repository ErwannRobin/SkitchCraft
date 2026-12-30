// The live drawing overlay (window `rec-draw`): a transparent window over the recorded area. The bar (the source of truth)
// sends the tool, style, commands and draw on / off; strokes are real pixels on screen, so the recorder captures them.
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type Ref } from 'react';
import { AnnotationLayer } from '../annotate/AnnotationLayer';
import { useAnnotator } from '../annotate/useAnnotator';
import type { Backend } from '../lib/backend';
import type { ImageSummary, Point, PointerAt, RecordState } from '../lib/types';
import { t } from '../i18n';
import type { CanvasCtx, ToolPointerCtx } from '../viewer/ImageCanvas';
import type { ToolStyle } from '../annotate/toolState';
import { sizeContext, sizeSubject } from '../ui/sizeGlyphs';
import {
  EV, listenStudio, liveToolForKey, sendTo, type DrawCmd, type StudioChrome, type StudioDraw, type StudioDrawCmd, type StudioFade, type StudioKey, type StudioSelection, type StudioShapePick, type StudioShapes, type StudioStyle,
} from './studio';
import { DRAWINGS_EVERY_MS, shownDrawings } from './composite';
import { Corners } from './Corners';
import { FADE_OUT_MS, FadeClock } from './fade';
import './record.css';

const CLEAR_FADE_MS = 250;
const HELLO_EVERY_MS = 300, HELLO_MAX_MS = 10_000;
const noTile: CanvasCtx['fetchTile'] = () => Promise.reject(new Error('no tiles'));

/** A document the size of the window (CSS px): one level, no tiles. */
export function liveDoc(width: number, height: number): ImageSummary {
  return {
    docId: -1, path: '', fileName: 'live', format: 'live', fileSize: 0, width, height, tileSize: 256,
    levels: [{ width, height, cols: 1, rows: 1 }], exifOrientation: 1, iccProfile: null, colorConverted: false, sourceBitDepth: 8, hasAlpha: true,
    timings: { decodeMs: 0, orientMs: 0, colorMs: 0, pyramidMs: 0, totalMs: 0 }, memoryBytes: 0, fromCache: false,
  };
}

/** The big pointer: an arrow three times the usual size, its tip (path point 2,2 of the 3× view box: 6,6 px) on (x, y). Clicks go through it. */
export const bigPointerTransform = (x: number, y: number) => `translate3d(${x - 6}px, ${y - 6}px, 0)`;
export function BigPointer({ x, y, ref }: { x: number; y: number; ref?: Ref<SVGSVGElement> }) {
  return (
    <svg ref={ref} className="live-pointer" width="66" height="96" viewBox="0 0 22 32" aria-hidden="true" style={{ transform: bigPointerTransform(x, y) }}>
      <path d="M2 2v23l5.6-5.4 4 9.4 4.3-1.9-4-9.2 7.8-.3z" fill="#fff" stroke="#000" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  );
}

export function LiveDraw({ backend }: { backend: Backend }) {
  // the recorded area shows as a frame while nothing is being recorded (paused, or not started yet)
  const [framed, setFramed] = useState(true);
  const [recording, setRecording] = useState(false);
  useEffect(() => {
    let live = true;
    const take = (s: RecordState) => { if (live) { setFramed(s.phase === 'paused'); setRecording(s.phase === 'recording'); } };
    void backend.recordStatus().then((s) => { if (s) take(s); }).catch(() => {});
    const off = backend.onRecordState(take);
    return () => { live = false; void off.then((f) => f()); };
  }, [backend]);
  // the big pointer (recording option): the recorder leaves the real one out, this window draws it where the backend says
  // moved straight on the element (no React render per move), so it lags as little as possible
  const [pointerShown, setPointerShown] = useState(false);
  const pointerEl = useRef<SVGSVGElement>(null);
  const lastPointer = useRef<PointerAt>(null);
  useEffect(() => {
    const off = backend.onStudioPointer((p) => {
      lastPointer.current = p;
      if (p && pointerEl.current) pointerEl.current.style.transform = bigPointerTransform(p.x, p.y);
      setPointerShown(!!p);
    });
    return () => { void off.then((f) => f()); };
  }, [backend]);
  // redactions: the app blurs what is under them with system views below this page (macOS); elsewhere they stay solid boxes
  const [nativeBlur, setNativeBlur] = useState(false);
  useEffect(() => { void backend.studioBlur([]).then(setNativeBlur).catch(() => {}); }, [backend]);
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  const doc = useMemo(() => liveDoc(size.width, size.height), [size]);
  const ann = useAnnotator(doc);
  const annRef = useRef(ann); annRef.current = ann;
  const [on, setOn] = useState(false);
  const onRef = useRef(on); onRef.current = on;
  const [fading, setFading] = useState(false);
  const [hoverCursor, setHoverCursor] = useState<string | null>(null);
  const dragging = useRef(false);
  const clearTimer = useRef(0);
  const gotStyle = useRef(false);

  // the boxes to blur follow the redactions (the one being drawn too); the clear's fade hides them at once
  const blurKey = useMemo(() => {
    if (!nativeBlur || fading) return '[]';
    const list = [...ann.annotations, ...(ann.draft ? [ann.draft] : [])];
    return JSON.stringify(list.flatMap((a) => (a.kind === 'redaction' ? [{ x: a.bounds.x, y: a.bounds.y, w: a.bounds.width, h: a.bounds.height }] : [])));
  }, [nativeBlur, fading, ann.annotations, ann.draft]);
  useEffect(() => { if (nativeBlur) void backend.studioBlur(JSON.parse(blurKey)).catch(() => {}); }, [backend, nativeBlur, blurKey]);

  useEffect(() => {
    const onResize = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const clearAll = useCallback(() => {
    window.clearTimeout(clearTimer.current);
    setFading(true);
    clearTimer.current = window.setTimeout(() => { annRef.current.clear(); setFading(false); }, CLEAR_FADE_MS);
  }, []);
  useEffect(() => () => window.clearTimeout(clearTimer.current), []);

  // "Fade out": each new drawing goes by itself; the time counts only while recording (rules in fade.ts)
  const [fadeOn, setFadeOn] = useState(false);
  const [fadingIds, setFadingIds] = useState<ReadonlySet<string>>(new Set());
  const fadeClock = useRef<FadeClock>(null);
  const editingId = ann.editor?.id ?? null;
  useEffect(() => {
    const clock = fadeClock.current ??= new FadeClock();
    let timer = 0;
    const step = () => {
      const r = clock.step(performance.now(), { on: fadeOn, running: recording, items: ann.annotations, selected: ann.selectedIds, editing: editingId });
      setFadingIds((prev) => (prev.size === r.fading.length && r.fading.every((id) => prev.has(id)) ? prev : new Set(r.fading)));
      if (r.gone.length) annRef.current.forget(r.gone); // the list changes: this effect runs again
      else if (r.next !== null) timer = window.setTimeout(step, Math.max(1, Math.ceil(r.next)));
    };
    step();
    return () => window.clearTimeout(timer);
  }, [fadeOn, recording, ann.annotations, ann.selectedIds, editingId]);
  const fade = useMemo(() => ({ ids: fadingIds, paused: !recording }), [fadingIds, recording]);

  // a video that these drawings are drawn on at the end: the app is told what shows, now and then while it changes
  const [composited, setComposited] = useState(false);
  useEffect(() => { void backend.studioInfo().then((i) => setComposited(!!i?.composited)).catch(() => {}); }, [backend]);
  /** What the open text box holds (null: what it opened with). */
  const [typed, setTyped] = useState<string | null>(null);
  useEffect(() => setTyped(null), [ann.editor?.key]);
  const shown = useMemo(() => shownDrawings(ann.annotations, ann.draft, ann.editor, typed), [ann.annotations, ann.draft, ann.editor, typed]);
  const nowR = useRef({ shown, fading, fadingIds }); nowR.current = { shown, fading, fadingIds };
  const tellTimer = useRef(0), toldAt = useRef(0);
  useEffect(() => {
    if (!composited) return;
    const tell = () => { tellTimer.current = 0; toldAt.current = Date.now(); void backend.studioDrawings(nowR.current.shown, nowR.current.fading, [...nowR.current.fadingIds]).catch(() => {}); };
    // a timer that is already running sends the newest drawings
    if (!tellTimer.current) tellTimer.current = window.setTimeout(tell, Math.max(0, toldAt.current + DRAWINGS_EVERY_MS - Date.now()));
  }, [backend, composited, shown, fading, fadingIds]);
  useEffect(() => () => window.clearTimeout(tellTimer.current), []);

  // the bar drives: tool and style, commands, draw on / off; say hello once listening so the bar answers with the current state
  useEffect(() => {
    let live = true;
    const offs: (() => void)[] = [];
    const reg = async () => {
      const list = await Promise.all([
        listenStudio<StudioStyle>(EV.style, (p) => {
          gotStyle.current = true;
          const a = annRef.current;
          // the emoji tool: the stamp tool armed with the bar's emoji
          if (p.tool === 'stamp') { if (p.emoji && (a.tool !== 'stamp' || a.stampItem?.type !== 'emoji' || a.stampItem.glyph !== p.emoji)) a.armStamp({ type: 'emoji', glyph: p.emoji }); }
          else if (a.tool !== p.tool) a.setTool(p.tool);
          // restyling with a selection would push an undo step: only what changed (a new size leaves the selection's color alone)
          const patch = Object.fromEntries(Object.entries(p.style).filter(([k, v]) => JSON.stringify(a.style[k as keyof ToolStyle]) !== JSON.stringify(v)));
          if (Object.keys(patch).length) a.setStyle(patch as Partial<ToolStyle>);
        }),
        listenStudio<StudioDraw>(EV.draw, (p) => setOn(p.on)),
        listenStudio<StudioFade>(EV.fade, (p) => setFadeOn(p.on)),
        listenStudio<StudioShapePick>(EV.shapePick, ({ shape }) => { if (shape) annRef.current.pickShape(shape); else annRef.current.dismissShapes(); }),
        listenStudio<StudioDrawCmd>(EV.cmd, ({ cmd }: { cmd: DrawCmd }) => {
          const a = annRef.current;
          if (cmd === 'undo') a.undo(); else if (cmd === 'redo') a.redo(); else clearAll();
        }),
      ]);
      if (!live) list.forEach((f) => f()); else offs.push(...list);
      // the bar may not be listening yet: say hello again until its style arrives
      const started = Date.now();
      const hello = () => {
        if (!live || gotStyle.current || Date.now() - started > HELLO_MAX_MS) { window.clearInterval(timer); return; }
        void sendTo('rec-bar', EV.hello, { label: 'rec-draw' });
      };
      const timer = window.setInterval(hello, HELLO_EVERY_MS);
      hello();
      offs.push(() => window.clearInterval(timer));
    };
    void reg();
    return () => { live = false; offs.forEach((f) => f()); };
  }, [clearAll]);

  // keys while drawing is on: Esc = off (the suggested shapes go first; a text editor closes first, it handles its own Esc), ⌘Z / ⇧⌘Z. Capture phase, so it runs before
  // the annotator's own handler (which would switch the tool to select): the bar's tool stays the overlay's tool.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!onRef.current) return;
      const a = annRef.current;
      if (e.target instanceof HTMLTextAreaElement || a.editor) return;
      if (e.key === 'Escape' && a.shapeSuggestion) { e.preventDefault(); e.stopImmediatePropagation(); a.dismissShapes(); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); setOn(false); void sendTo('rec-bar', EV.drawOff); return; }
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) a.redo(); else a.undo(); return; }
      // the bar's shortcuts work here too (tool keys, D): the bar owns the tool, it gets the key
      const key = e.key.toLowerCase();
      if (!e.metaKey && !e.ctrlKey && !e.altKey && !e.repeat && (key === 'd' || liveToolForKey(key))) {
        e.preventDefault(); e.stopImmediatePropagation();
        const k: StudioKey = { key, mod: false, shift: e.shiftKey, alt: false, fromOverlay: true };
        void sendTo('rec-bar', EV.key, k);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // switching off puts a stroke in progress down and drops the selection (using the apps selects nothing here)
  useEffect(() => {
    if (on) return;
    if (dragging.current) { dragging.current = false; annRef.current.canvasBindings.onToolCancel(); }
    if (annRef.current.selectedIds.length) annRef.current.select([]);
    annRef.current.dismissShapes();
  }, [on]);
  // the shapes a smart drawing can become show in the bar: this window is in the video
  const shapes = ann.shapeSuggestion;
  useEffect(() => {
    const p: StudioShapes = { matches: shapes && shapes.matches.map(({ shape, score }) => ({ shape, score })) };
    void sendTo('rec-bar', EV.shapes, p);
  }, [shapes]);

  // the selection's frame and handles show in rec-ui, a window the video leaves out; the bar's size button follows the selection
  const selected = useMemo(() => {
    const ids = new Set(ann.selectedIds);
    return ann.annotations.filter((a) => ids.has(a.id) && a.id !== ann.editor?.id);
  }, [ann.selectedIds, ann.annotations, ann.editor?.id]);
  useEffect(() => {
    const c: StudioChrome = { sel: selected, guides: ann.snapGuides, marquee: ann.marquee ?? null, marqueeShape: ann.marqueeShape };
    void sendTo('rec-ui', EV.chrome, c);
  }, [selected, ann.snapGuides, ann.marquee, ann.marqueeShape]);
  const selStyleSize = ann.selectionStyle?.size ?? null;
  useEffect(() => {
    const item = selected.find((a) => sizeContext('select', undefined, sizeSubject(a)) !== null);
    const p: StudioSelection | null = item ? { item, size: selStyleSize } : null;
    void sendTo('rec-bar', EV.selection, p);
  }, [selected, selStyleSize]);

  const at = (e: { clientX: number; clientY: number }): Point => ({ x: e.clientX, y: e.clientY });
  const tctx = (e: { shiftKey: boolean; altKey: boolean }): ToolPointerCtx => ({ scale: 1, shift: e.shiftKey, alt: e.altKey });
  const bind = ann.canvasBindings;
  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!on || e.button !== 0 || (e.target as HTMLElement).closest('.text-input')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragging.current = true;
    bind.onToolDown(at(e), tctx(e));
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!on) return;
    if (dragging.current) { bind.onToolMove(at(e), tctx(e)); return; }
    const c = bind.onToolHover(at(e), tctx(e)) ?? null;
    setHoverCursor((prev) => (prev === c ? prev : c));
  };
  const onUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    dragging.current = false;
    bind.onToolUp(at(e), tctx(e));
  };
  const onCancel = () => { if (dragging.current) { dragging.current = false; bind.onToolCancel(); } };
  const ctx: CanvasCtx = { doc, interacting: false, fetchTile: noTile };

  return (
    <div className="live-draw" data-on={on} data-blur={nativeBlur} style={{ cursor: on ? hoverCursor ?? bind.cursor ?? 'default' : 'default' }}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancel} onLostPointerCapture={onCancel}
      onDoubleClick={(e) => { if (on && !(e.target as HTMLElement).closest('.text-input')) bind.onToolDoubleClick(at(e), tctx(e)); }}
      onInput={(e) => { if (e.target instanceof HTMLTextAreaElement) setTyped(e.target.value); }}
      onContextMenu={(e) => e.preventDefault()}>
      <div className="live-draw-layer" style={{ '--fade-out': `${FADE_OUT_MS}ms`, opacity: fading ? 0 : 1, transition: fading ? `opacity ${CLEAR_FADE_MS}ms linear` : 'none' } as CSSProperties}>
        <AnnotationLayer annotator={ann} ctx={ctx} view={{ scale: 1, cx: size.width / 2, cy: size.height / 2 }} vp={size} chrome={false} fade={fade} />
      </div>
      {pointerShown && <BigPointer ref={pointerEl} x={lastPointer.current?.x ?? 0} y={lastPointer.current?.y ?? 0} />}
      {framed && <div className="live-frame" aria-hidden="true"><Corners /><span className="live-frame-label">{t('Paused')}</span></div>}
    </div>
  );
}
