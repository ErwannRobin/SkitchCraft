// The camera bubble (window `rec-camera`): the user's camera, mirrored, in a circle with a coloured border. It is a real window
// on screen, so the recorder captures it. No visible controls (they would be in the video): drag to move (it snaps to the sides
// and the centre lines of the recorded area), drag its edge, wheel or pinch to resize around the centre, click to select it (the
// bar's colours and size then change its border, which otherwise keeps the look it appeared with; its selection, with an anchor
// at each corner of the disc's square that resizes it, shows in `rec-ui`, out of the video), double-click for fullscreen
// (a second double-click or the bar's Fullscreen button comes back). It starts round and can become an oval (its anchors);
// with Shift held, a resize keeps it round.
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { DEFAULT_STYLE } from '../annotate/toolState';
import { t } from '../i18n';
import { isTauri, type Backend } from '../lib/backend';
import type { RecordPhase } from '../lib/types';
import {
  anchorAt, applyBox, borderWidth, BUBBLE_SIZES, currentBox, dragAnchor, enterFullscreen, EV, exitFullscreen, isDeviceId, listenStudio, onRing, RECORD_CAMERA_DEVICE_KEY,
  resizeBubble, ringCursor, saveCameraDevices, scaleBubble, sendTo, snapBubble, wheelFactor, type Box, type Corner, type StudioCameraCmd, type StudioCameraDevice, type StudioStyle,
} from './studio';
import { loadJson } from '../ui/storage';
import { sendCamera, wantsPictures } from './composite';
import './record.css';

/** Tells the bar's menu which cameras there are: this page, which uses the camera, can read their names. */
async function publishCameras() {
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    const cams = all.filter((d) => d.kind === 'videoinput' && d.deviceId).map((d) => ({ id: d.deviceId, label: d.label }));
    if (cams.length) saveCameraDevices(cams);
  } catch { /* no list: the menu offers the default camera */ }
}

const DRAG_SLOP = 4;
const HELLO_EVERY_MS = 300, HELLO_MAX_MS = 10_000;
const rgb = (c: { r: number; g: number; b: number }) => `rgb(${c.r}, ${c.g}, ${c.b})`;

export function CameraBubble({ backend }: { backend: Backend }) {
  const video = useRef<HTMLVideoElement>(null);
  const [style, setStyle] = useState(DEFAULT_STYLE);
  const [fullscreen, setFullscreen] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [selected, setSelected] = useState(false);
  /** The camera picked in the bar's menu (null: the default one). */
  const [deviceId, setDeviceId] = useState<string | null>(() => loadJson(RECORD_CAMERA_DEVICE_KEY, null, isDeviceId));
  const area = useRef<Box | null>(null);
  /** The window's box as this component last set it; `stale` after a drag (the system moved it), so it is read again. */
  const box = useRef<Box | null>(null);
  const stale = useRef(true);
  const saved = useRef<Box | null>(null);
  const fsR = useRef(false);
  /** Selected in the bar: the anchors resize it, and `rec-ui` shows the selection where the bubble is. */
  const selR = useRef(false);
  /** Tells `rec-ui` where the selection goes (null: none). */
  const tellBox = useCallback((b: Box | null) => { void sendTo('rec-ui', EV.cameraBox, { box: selR.current && !fsR.current ? b : null }); }, []);
  const gotStyle = useRef(false);
  const queue = useRef<Promise<void>>(Promise.resolve());
  /** Window operations run one after the other. */
  const run = useCallback((fn: () => Promise<void>) => { queue.current = queue.current.then(fn).catch(() => {}); }, []);
  const move = useCallback(async (next: (b: Box) => Box) => {
    if (!box.current || stale.current) { box.current = await currentBox(); stale.current = false; }
    box.current = next(box.current);
    await applyBox(box.current);
    tellBox(box.current);
  }, [tellBox]);
  /** The box a drag wants now: applied in the queue, only the latest one when the pointer moves faster than the window. */
  const want = useRef<Box | null>(null);
  const flying = useRef(false);
  const follow = useCallback((b: Box) => {
    want.current = b;
    if (flying.current) return;
    flying.current = true;
    run(async () => {
      try {
        while (want.current) { const n = want.current; want.current = null; box.current = n; stale.current = false; await applyBox(n); tellBox(n); }
      } finally { flying.current = false; }
    });
  }, [run, tellBox]);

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
      tellBox(box.current);
      await backend.studioCameraFull(to).catch(() => {});
      void sendTo('rec-bar', EV.cameraState, { fullscreen: to });
    });
  }, [backend, run, tellBox]);

  // the camera (the picked one; one that is gone: the default one)
  useEffect(() => {
    let stream: MediaStream | null = null, live = true;
    const stop = () => stream?.getTracks().forEach((tr) => tr.stop());
    const open = (id: string | null) => navigator.mediaDevices.getUserMedia({
      video: { width: 1280, height: 720, ...(id ? { deviceId: { exact: id } } : {}) }, audio: false,
    });
    (async () => {
      try {
        stream = await open(deviceId).catch((e: unknown) => { if (deviceId) return open(null); throw e; });
        if (!live) { stop(); return; }
        setUnavailable(false);
        const v = video.current;
        if (v) { v.srcObject = stream; void v.play().catch(() => {}); }
        void publishCameras();
      } catch { if (live) setUnavailable(true); }
    })();
    const devices = navigator.mediaDevices;
    devices?.addEventListener?.('devicechange', publishCameras);
    window.addEventListener('beforeunload', stop);
    return () => { live = false; devices?.removeEventListener?.('devicechange', publishCameras); window.removeEventListener('beforeunload', stop); stop(); };
  }, [deviceId]);

  // a video that the bubble is drawn on at the end: the app gets the camera's pictures while it records
  const [sends, setSends] = useState(false);
  const styleR = useRef(style); styleR.current = style;
  useEffect(() => {
    let live = true, composited = false, phase: RecordPhase = 'paused';
    const update = () => { if (live) setSends(composited && wantsPictures(phase)); };
    void backend.studioInfo().then((i) => { composited = !!i?.composited; update(); }).catch(() => {});
    void backend.recordStatus().then((s) => { if (s) { phase = s.phase; update(); } }).catch(() => {});
    const off = backend.onRecordState((s) => { phase = s.phase; update(); });
    return () => { live = false; void off.then((f) => f()); };
  }, [backend]);
  useEffect(() => (sends && !unavailable
    ? sendCamera(backend, () => video.current, () => ({ full: fsR.current, ring: borderWidth(styleR.current.size), color: styleR.current.color }))
    : undefined), [backend, sends, unavailable]);

  // the recorded area, the bar's style and commands
  useEffect(() => {
    let live = true;
    const offs: (() => void)[] = [];
    void backend.studioInfo().then((i) => { if (i) area.current = i.area; }).catch(() => {});
    void (async () => {
      const list = await Promise.all([
        listenStudio<StudioStyle>(EV.style, (p) => { gotStyle.current = true; setStyle(p.style); }),
        listenStudio<StudioCameraDevice>(EV.cameraDevice, (p) => setDeviceId(p.id)),
        listenStudio<{ on: boolean }>(EV.cameraSelected, (p) => {
          selR.current = p.on; setSelected(p.on);
          run(async () => { if (!box.current || stale.current) { box.current = await currentBox(); stale.current = false; } tellBox(box.current); });
        }),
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
  }, [backend, move, run, tellBox, toggleFullscreen]);

  // the recorded window moved and the app moved the bubble along: its place is read again, the bubble saved while full moves too
  useEffect(() => {
    const off = backend.onStudioArea((a) => {
      const old = area.current;
      area.current = a; stale.current = true;
      if (old && saved.current) saved.current = { ...saved.current, x: saved.current.x + a.x - old.x, y: saved.current.y + a.y - old.y };
      if (selR.current) run(async () => { box.current = await currentBox(); stale.current = false; tellBox(box.current); });
    });
    return () => { void off.then((f) => f()); };
  }, [backend, run, tellBox]);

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

  // press inside the disc: a click selects it, a drag moves it (snapping); press on its edge: a drag resizes it around its centre.
  // Selected: press an anchor (a corner of its box) to drag that corner only, the opposite one staying put. The bubble can be
  // an oval; with Shift held, a resize keeps it a circle. Screen coordinates: the window moves under the pointer.
  const press = useRef<{ sx: number; sy: number; cx: number; cy: number; ring: boolean; anchor: Corner | null; moved: boolean; start: Box | null } | null>(null);
  const [cursor, setCursor] = useState('grab');
  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || fsR.current) return;
    const p = {
      sx: e.screenX, sy: e.screenY, cx: e.screenX - e.clientX + window.innerWidth / 2, cy: e.screenY - e.clientY + window.innerHeight / 2,
      ring: onRing(e.clientX, e.clientY, window.innerWidth, window.innerHeight),
      anchor: selR.current ? anchorAt(e.clientX, e.clientY, window.innerWidth, window.innerHeight) : null,
      moved: false, start: null as Box | null,
    };
    press.current = p;
    e.currentTarget.setPointerCapture(e.pointerId);
    // the place it starts from (the queue: after any move still running)
    run(async () => { p.start = box.current && !stale.current ? box.current : await currentBox(); });
    if (!area.current) void backend.studioInfo().then((i) => { if (i) area.current = i.area; }).catch(() => {});
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (!p || !(e.buttons & 1)) {
      // hover: the resize cursor on the edge
      const corner = selected ? anchorAt(e.clientX, e.clientY, window.innerWidth, window.innerHeight) : null;
      const ring = !fsR.current && (corner !== null || onRing(e.clientX, e.clientY, window.innerWidth, window.innerHeight));
      setCursor(corner !== null ? (corner === 0 || corner === 3 ? 'nwse-resize' : 'nesw-resize')
        : ring ? ringCursor(e.clientX - window.innerWidth / 2, e.clientY - window.innerHeight / 2) : 'grab');
      return;
    }
    const dx = e.screenX - p.sx, dy = e.screenY - p.sy;
    if (!p.moved && Math.hypot(dx, dy) < DRAG_SLOP) return;
    p.moved = true;
    const b = p.start; if (!b || fsR.current) return;
    if (p.anchor !== null) { follow(dragAnchor(b, p.anchor, dx, dy, e.shiftKey)); return; }
    if (p.ring) {
      // the pointer's distance to the centre scales the bubble around it, keeping its shape (Shift: a circle)
      const r0 = Math.max(1, Math.hypot(p.sx - p.cx, p.sy - p.cy)), r = Math.hypot(e.screenX - p.cx, e.screenY - p.cy);
      follow(scaleBubble(b, r / r0, e.shiftKey));
      return;
    }
    const moved = { ...b, x: b.x + dx, y: b.y + dy };
    follow(area.current ? snapBubble(moved, area.current) : moved);
  };
  const onUp = () => {
    const p = press.current; press.current = null;
    // a click (no drag, not on an anchor): select or unselect the camera in the bar
    if (p && !p.moved && p.anchor === null && !fsR.current) void sendTo('rec-bar', EV.cameraPick, {});
  };

  const bw = borderWidth(style.size);
  const ring = fullscreen ? 'none' : `0 0 0 ${bw}px ${rgb(style.color)}, 0 1px 14px rgba(0, 0, 0, .35)`;
  return (
    <div className="cam-root" style={{ cursor }} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { press.current = null; }}
      onDoubleClick={() => toggleFullscreen()} onContextMenu={(e) => e.preventDefault()}>
      <div className={`cam-disc${fullscreen ? ' cam-full' : ''}`} style={{ boxShadow: ring }}>
        {unavailable
          ? <span className="cam-unavailable">{t('Camera unavailable')}</span>
          : <video ref={video} className="cam-video" autoPlay muted playsInline />}
      </div>
    </div>
  );
}
