// The camera bubble (window `rec-camera`): the user's camera, mirrored, in a circle with a coloured border. It is a real window
// on screen, so the recorder captures it. No visible controls (they would be in the video): drag to move, wheel or pinch to scale
// around the centre, double-click for fullscreen (a second double-click or the bar's Fullscreen button comes back).
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { DEFAULT_STYLE } from '../annotate/toolState';
import { t } from '../i18n';
import { isTauri, type Backend } from '../lib/backend';
import {
  applyBox, borderWidth, BUBBLE_SIZES, currentBox, enterFullscreen, EV, exitFullscreen, listenStudio, resizeBubble, scaleBubble, sendTo, wheelFactor,
  type Box, type StudioCameraCmd, type StudioStyle,
} from './studio';
import './record.css';

const DRAG_SLOP = 4;
const HELLO_EVERY_MS = 300, HELLO_MAX_MS = 10_000;
const rgb = (c: { r: number; g: number; b: number }) => `rgb(${c.r}, ${c.g}, ${c.b})`;

export function CameraBubble({ backend }: { backend: Backend }) {
  const video = useRef<HTMLVideoElement>(null);
  const [style, setStyle] = useState(DEFAULT_STYLE);
  const [fullscreen, setFullscreen] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const area = useRef<Box | null>(null);
  /** The window's box as this component last set it; `stale` after a drag (the system moved it), so it is read again. */
  const box = useRef<Box | null>(null);
  const stale = useRef(true);
  const saved = useRef<Box | null>(null);
  const fsR = useRef(false);
  const gotStyle = useRef(false);
  const queue = useRef<Promise<void>>(Promise.resolve());
  /** Window operations run one after the other. */
  const run = useCallback((fn: () => Promise<void>) => { queue.current = queue.current.then(fn).catch(() => {}); }, []);
  const move = useCallback(async (next: (b: Box) => Box) => {
    if (!box.current || stale.current) { box.current = await currentBox(); stale.current = false; }
    box.current = next(box.current);
    await applyBox(box.current);
  }, []);

  const toggleFullscreen = useCallback((want?: boolean) => {
    run(async () => {
      const to = want ?? !fsR.current;
      if (to === fsR.current) return;
      if (!area.current) area.current = (await backend.studioInfo())?.area ?? null;
      const a = area.current; if (!a) return;
      if (to) {
        const now = await currentBox();
        const e = enterFullscreen(now, a);
        saved.current = e.saved; box.current = e.next; stale.current = false;
      } else {
        box.current = exitFullscreen(saved.current, a); stale.current = false; saved.current = null;
      }
      fsR.current = to; setFullscreen(to);
      await applyBox(box.current);
      await backend.studioCameraFull(to).catch(() => {});
      void sendTo('rec-bar', EV.cameraState, { fullscreen: to });
    });
  }, [backend, run]);

  // the camera
  useEffect(() => {
    let stream: MediaStream | null = null, live = true;
    const stop = () => stream?.getTracks().forEach((tr) => tr.stop());
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 }, audio: false });
        if (!live) { stop(); return; }
        const v = video.current;
        if (v) { v.srcObject = stream; void v.play().catch(() => {}); }
      } catch { if (live) setUnavailable(true); }
    })();
    window.addEventListener('beforeunload', stop);
    return () => { live = false; window.removeEventListener('beforeunload', stop); stop(); };
  }, []);

  // the recorded area, the bar's style and commands
  useEffect(() => {
    let live = true;
    const offs: (() => void)[] = [];
    void backend.studioInfo().then((i) => { if (i) area.current = i.area; }).catch(() => {});
    void (async () => {
      const list = await Promise.all([
        listenStudio<StudioStyle>(EV.style, (p) => { gotStyle.current = true; setStyle(p.style); }),
        listenStudio<StudioCameraCmd>(EV.cmd, (p) => {
          if (p.cmd === 'fullscreen') toggleFullscreen();
          else if (p.cmd === 'size' && p.size && !fsR.current) run(() => move((b) => resizeBubble(b, BUBBLE_SIZES[p.size!])));
        }),
      ]);
      if (!live) { list.forEach((f) => f()); return; }
      offs.push(...list);
      // the bar may not be listening yet: say hello again until its style arrives
      const started = Date.now();
      const hello = () => {
        if (!live || gotStyle.current || Date.now() - started > HELLO_MAX_MS) { window.clearInterval(timer); return; }
        void sendTo('rec-bar', EV.hello, { label: 'rec-camera' });
      };
      const timer = window.setInterval(hello, HELLO_EVERY_MS);
      hello();
      offs.push(() => window.clearInterval(timer));
    })();
    return () => { live = false; offs.forEach((f) => f()); };
  }, [backend, move, run, toggleFullscreen]);

  // scale: wheel, trackpad pinch (a wheel with ctrlKey, or WebKit's gesture events). Esc also leaves fullscreen, though this window
  // is not focusable (no keyboard), so in the app it never fires.
  useEffect(() => {
    if (!isTauri()) return;
    const scale = (f: number) => { if (!fsR.current && Math.abs(f - 1) > 1e-4) run(() => move((b) => scaleBubble(b, f))); };
    const onWheel = (e: WheelEvent) => { e.preventDefault(); scale(wheelFactor(e.deltaY * (e.ctrlKey ? 3 : 1))); };
    let last = 1;
    type GestureEvent = Event & { scale: number };
    const gStart = (e: Event) => { e.preventDefault(); last = 1; };
    const gChange = (e: Event) => { e.preventDefault(); const s = (e as GestureEvent).scale; scale(s / last); last = s; };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && fsR.current) { e.preventDefault(); toggleFullscreen(false); } };
    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('gesturestart', gStart); window.addEventListener('gesturechange', gChange);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('gesturestart', gStart); window.removeEventListener('gesturechange', gChange);
      window.removeEventListener('keydown', onKey);
    };
  }, [move, run, toggleFullscreen]);

  // drag anywhere: once the pointer moves past a few pixels, the system takes over the window move
  const press = useRef<{ x: number; y: number } | null>(null);
  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => { if (e.button === 0) { press.current = { x: e.clientX, y: e.clientY }; stale.current = true; } };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (!p || fsR.current || e.buttons !== 1 || Math.hypot(e.clientX - p.x, e.clientY - p.y) < DRAG_SLOP) return;
    press.current = null;
    void import('@tauri-apps/api/window').then((m) => m.getCurrentWindow().startDragging()).catch(() => {});
  };

  const bw = borderWidth(style.size);
  const ring = fullscreen ? 'none' : `0 0 0 ${bw}px ${rgb(style.color)}, 0 1px 14px rgba(0, 0, 0, .35)`;
  return (
    <div className="cam-root" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={() => { press.current = null; }}
      onDoubleClick={() => toggleFullscreen()} onContextMenu={(e) => e.preventDefault()}>
      <div className={`cam-disc${fullscreen ? ' cam-full' : ''}`} style={{ boxShadow: ring }}>
        {unavailable
          ? <span className="cam-unavailable">{t('Camera unavailable')}</span>
          : <video ref={video} className="cam-video" autoPlay muted playsInline />}
      </div>
    </div>
  );
}
