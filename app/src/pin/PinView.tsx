// A pinned picture (window `pin-<N>`): the flattened picture, as it was when it was pinned, in a window without a frame
// that stays above the other windows. Drag it anywhere to move it, turn the wheel to resize it (it keeps its ratio),
// ⌥ / Alt + wheel to fade it, double-click or Esc to close it. Every gesture has a key (see `pinKeyAction`) and is in the
// menu (right-click, the ⋯ button, the Menu key or M). The rules are in pinGeometry.ts; the window is made in `pin.rs`.
import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { t } from '../i18n';
import { errorMessage, isTauri, type Backend, type PinInfo } from '../lib/backend';
import {
  clampOpacity, clampScale, closesOnDoubleClick, isDrag, keepReachable, largestScreen, OPACITY_PRESETS, percent, pinKeyAction, resizeBox, scaleLimits, sizeAt,
  stepOpacity, stepScale, wheelFactor, wheelOpacity, type Box, type ScaleLimits, type Size,
} from './pinGeometry';
import './pin.css';

/** How long a message ("Copied") stays on the pin. */
const NOTE_MS = 1600;

const tauriWindow = () => import('@tauri-apps/api/window');

/** This window's place and size. */
async function currentBox(): Promise<Box> {
  const w = (await tauriWindow()).getCurrentWindow();
  const [pos, size, scale] = await Promise.all([w.outerPosition(), w.innerSize(), w.scaleFactor()]);
  const p = pos.toLogical(scale), s = size.toLogical(scale);
  return { x: p.x, y: p.y, w: s.width, h: s.height };
}
/** The screens, in the units `currentBox` uses. */
async function screens(): Promise<Box[]> {
  const list = await (await tauriWindow()).availableMonitors();
  return list.map((m) => {
    const p = m.position.toLogical(m.scaleFactor), s = m.size.toLogical(m.scaleFactor);
    return { x: p.x, y: p.y, w: s.width, h: s.height };
  });
}
async function applyBox(b: Box, resize: boolean): Promise<void> {
  const { getCurrentWindow, LogicalPosition, LogicalSize } = await tauriWindow();
  const w = getCurrentWindow();
  await Promise.all([w.setPosition(new LogicalPosition(b.x, b.y)), ...(resize ? [w.setSize(new LogicalSize(b.w, b.h))] : [])]);
}
async function closeWindow(): Promise<void> {
  if (!isTauri()) return;
  await (await tauriWindow()).getCurrentWindow().close();
}

export function PinView({ backend }: { backend: Backend }) {
  const [info, setInfo] = useState<PinInfo | null>(null);
  const [opacity, setOpacity] = useState(1);
  const [note, setNote] = useState('');
  const opacityR = useRef(1);
  /** The picture's size at 100 % (logical px) and the scale shown now; null until the window is measured. */
  const natural = useRef<Size | null>(null);
  const scale = useRef(1);
  const queue = useRef<Promise<void>>(Promise.resolve());
  /** Window operations run one after the other. */
  const run = useCallback((fn: () => Promise<void>) => { queue.current = queue.current.then(fn).catch(() => {}); }, []);
  const noteTimer = useRef(0);
  /** Shows `text` on the pin for a moment (and to screen readers). */
  const say = useCallback((text: string) => {
    setNote(text);
    window.clearTimeout(noteTimer.current);
    noteTimer.current = window.setTimeout(() => setNote(''), NOTE_MS);
  }, []);
  const fail = useCallback((e: unknown) => say(errorMessage(e).message), [say]);

  useEffect(() => {
    let live = true;
    void (async () => {
      const i = await backend.pinInfo?.();
      if (!live || !i) return;
      document.title = i.title;
      if (isTauri()) {
        const w = (await tauriWindow()).getCurrentWindow();
        const [size, factor] = await Promise.all([w.innerSize(), w.scaleFactor()]);
        natural.current = { w: i.width / factor, h: i.height / factor };
        scale.current = size.toLogical(factor).width / natural.current.w;
      }
      if (live) setInfo(i);
    })().catch(() => {});
    return () => { live = false; window.clearTimeout(noteTimer.current); };
  }, [backend]);

  // ---- size: the wheel sends many small steps, applied together when the window is ready for the next one
  const pending = useRef(1);
  const sizing = useRef(false);
  /** Changes the scale with `next` (given the scale now and its limits) and says the new size when `announce`. */
  const zoom = useCallback((next: (s: number, lim: ScaleLimits) => number, announce: boolean) => {
    run(async () => {
      const n = natural.current;
      if (!n) return;
      const all = await screens();
      const lim = scaleLimits(n, largestScreen(all));
      const to = clampScale(next(scale.current, lim), lim);
      if (Math.abs(to - scale.current) > 1e-4) {
        scale.current = to;
        await applyBox(keepReachable(resizeBox(await currentBox(), sizeAt(n, to)), all), true);
      }
      if (announce) say(t('Size {n}%', { n: percent(to) }));
    });
  }, [run, say]);
  const zoomBy = useCallback((factor: number) => {
    pending.current *= factor;
    if (sizing.current) return;
    sizing.current = true;
    const step = () => {
      const f = pending.current;
      pending.current = 1;
      if (Math.abs(f - 1) < 1e-4) { sizing.current = false; return; }
      zoom((s) => s * f, false);
      run(async () => { step(); });
    };
    step();
  }, [run, zoom]);

  const fade = useCallback((next: (o: number) => number, announce: boolean) => {
    if (!info?.seeThrough) return;
    const o = clampOpacity(next(opacityR.current));
    opacityR.current = o;
    setOpacity(o);
    if (announce) say(t('Opacity {n}%', { n: percent(o) }));
  }, [info, say]);

  const move = useCallback((dx: number, dy: number) => {
    if (!isTauri()) return;
    run(async () => {
      const [box, all] = await Promise.all([currentBox(), screens()]);
      await applyBox(keepReachable({ ...box, x: box.x + dx, y: box.y + dy }, all), false);
    });
  }, [run]);

  const close = useCallback(() => { void closeWindow().catch(() => {}); }, []);
  const copy = useCallback(() => { void backend.pinCopy?.().then(() => say(t('Copied')), fail); }, [backend, say, fail]);
  const save = useCallback(() => {
    if (!info) return;
    void backend.pinSave?.(info.name).then((done) => { if (done) say(t('Saved')); }, fail);
  }, [backend, info, say, fail]);

  // ---- the menu: the system's own, so it is not cut by this small window. `at`: where, in this window (absent: at the pointer).
  const lastMenu = useRef<{ close(): Promise<void> } | null>(null);
  const openMenu = useCallback(async (at?: { x: number; y: number }) => {
    if (!isTauri() || !info) return;
    const [{ Menu }, { LogicalPosition }] = await Promise.all([import('@tauri-apps/api/menu'), import('@tauri-apps/api/dpi')]);
    const sep = { item: 'Separator' } as const;
    const now = percent(opacityR.current);
    const menu = await Menu.new({
      items: [
        { text: t('Copy'), action: copy },
        { text: t('Save…'), action: save },
        sep,
        { text: t('Larger'), action: () => zoom((s, lim) => stepScale(s, 1, lim), true) },
        { text: t('Smaller'), action: () => zoom((s, lim) => stepScale(s, -1, lim), true) },
        { text: t('Actual Size'), action: () => zoom(() => 1, true) },
        ...(info.seeThrough ? [sep, {
          text: t('Opacity'),
          items: OPACITY_PRESETS.map((o) => ({ text: `${percent(o)} %`, checked: percent(o) === now, action: () => fade(() => o, true) })),
        }] : []),
        sep,
        { text: t('Close'), action: close },
      ],
    });
    // the menu before this one is freed only now: on Linux it may still have been open when `popup` came back
    void lastMenu.current?.close().catch(() => {});
    lastMenu.current = menu;
    await menu.popup(at ? new LogicalPosition(at.x, at.y) : undefined);
  }, [info, copy, save, zoom, fade, close]);
  const menuButton = useRef<HTMLButtonElement>(null);
  /** The menu from the keyboard or its button: under the button. */
  const menuFromButton = useCallback(() => {
    const r = menuButton.current?.getBoundingClientRect();
    void openMenu(r ? { x: r.left, y: r.bottom } : { x: 0, y: 0 }).catch(() => {});
  }, [openMenu]);

  // ---- keys, wheel, pinch
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const a = pinKeyAction(e);
      if (!a) return;
      e.preventDefault();
      switch (a.kind) {
        case 'close': close(); break;
        case 'copy': copy(); break;
        case 'save': save(); break;
        case 'menu': menuFromButton(); break;
        case 'actualSize': zoom(() => 1, true); break;
        case 'zoom': zoom((s, lim) => stepScale(s, a.dir, lim), true); break;
        case 'opacity': fade((o) => stepOpacity(o, a.dir), true); break;
        case 'move': move(a.dx, a.dy); break;
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.altKey) fade((o) => wheelOpacity(o, e.deltaY), false);
      else zoomBy(wheelFactor(e.deltaY, e.ctrlKey));
    };
    // WebKit's own pinch events (macOS); elsewhere a pinch is a wheel with Ctrl
    let last = 1;
    type GestureEvent = Event & { scale: number };
    const gStart = (e: Event) => { e.preventDefault(); last = 1; };
    const gChange = (e: Event) => { e.preventDefault(); const s = (e as GestureEvent).scale; if (s > 0) { zoomBy(s / last); last = s; } };
    window.addEventListener('keydown', onKey);
    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('gesturestart', gStart);
    window.addEventListener('gesturechange', gChange);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('gesturestart', gStart);
      window.removeEventListener('gesturechange', gChange);
    };
  }, [close, copy, save, menuFromButton, zoom, zoomBy, fade, move]);

  // the menu bar's Save while this pin has the keyboard (macOS, see `pin::menu_command`)
  useEffect(() => {
    if (!isTauri()) return;
    let off: (() => void) | null = null, live = true;
    void import('@tauri-apps/api/webviewWindow')
      .then(({ getCurrentWebviewWindow }) => getCurrentWebviewWindow().listen<string>('pin-command', (e) => { if (e.payload === 'save') save(); }))
      .then((f) => { if (live) off = f; else f(); })
      .catch(() => {});
    return () => { live = false; off?.(); };
  }, [save]);

  // ---- drag anywhere on the picture to move the window; a double-click closes it, but not the one that ends a drag
  const press = useRef<{ x: number; y: number } | null>(null);
  const lastDrag = useRef<number | null>(null);
  const onDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    press.current = { x: e.screenX, y: e.screenY };
  };
  const onMove = (e: ReactPointerEvent<HTMLElement>) => {
    const p = press.current;
    if (!p) return;
    if (!(e.buttons & 1)) { press.current = null; return; }
    if (!isDrag(e.screenX - p.x, e.screenY - p.y)) return;
    // the system moves the window from here (and keeps the pointer until the button is released)
    press.current = null;
    lastDrag.current = performance.now();
    if (isTauri()) void tauriWindow().then(({ getCurrentWindow }) => getCurrentWindow().startDragging()).catch(() => {});
  };
  const onUp = () => { press.current = null; };
  const onDoubleClick = (e: ReactMouseEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    if (closesOnDoubleClick(performance.now(), lastDrag.current)) close();
  };
  const onContextMenu = (e: ReactMouseEvent<HTMLElement>) => { e.preventDefault(); void openMenu().catch(() => {}); };

  const title = info?.title ?? t('Pinned picture');
  return (
    <main className={`pin${info && !info.seeThrough ? ' pin-opaque' : ''}`} aria-label={title}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onDoubleClick={onDoubleClick} onContextMenu={onContextMenu}>
      {info && <img className="pin-picture" src={info.url} alt={title} draggable={false} style={{ opacity }} />}
      <div className="pin-tools" role="toolbar" aria-label={t('Pinned picture')}>
        <button ref={menuButton} type="button" className="pin-button" aria-haspopup="menu" aria-label={t('Menu')} title={`${t('Menu')} (M)`} onClick={menuFromButton}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="3" cy="8" r="1.4" /><circle cx="8" cy="8" r="1.4" /><circle cx="13" cy="8" r="1.4" /></svg>
        </button>
        <button type="button" className="pin-button" aria-label={t('Close')} title={`${t('Close')} (Esc)`} onClick={close}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
      </div>
      <div className={`pin-note${note ? ' pin-note-on' : ''}`} role="status" aria-live="polite">{note}</div>
    </main>
  );
}
