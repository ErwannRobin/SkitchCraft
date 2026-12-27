// A pinned picture (window `pin-<N>`): the flattened picture, as it was when it was pinned, in a window without a frame
// that stays above the other windows. Drag it anywhere to move it, turn the wheel to resize it (it keeps its ratio),
// ⌥ / Alt + wheel to fade it, double-click or Esc to close it. Every gesture has a key (see `pinKeyAction`) and is in the
// menu (right-click, the Menu key or M). The ⋯ button shows an option bar over the top of the picture (PinBar.tsx: size, opacity);
// the pin button keeps the window on every desktop. The rules are in pinGeometry.ts; the window is made in `pin.rs`.
import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { flushSync } from 'react-dom';
import { t } from '../i18n';
import { errorMessage, isTauri, type Backend, type PinInfo } from '../lib/backend';
import {
  BAR, clampOpacity, clampScale, closeBar, closesOnDoubleClick, isDrag, keepReachable, largestScreen, openBar, OPACITY_PRESETS, percent, pinKeyAction, resizePin, scaleLimits, sizeAt,
  stepOpacity, stepScale, wheelFactor, wheelOpacity, type Box, type ScaleLimits, type Size,
} from './pinGeometry';
import { PinBar } from './PinBar';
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
/** The usable part of each screen (without the menu bar, the Dock or the taskbar). */
async function workAreas(): Promise<Box[]> {
  const list = await (await tauriWindow()).availableMonitors();
  return list.map(({ workArea, scaleFactor }) => {
    const p = workArea.position.toLogical(scaleFactor), s = workArea.size.toLogical(scaleFactor);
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
  /** The scale and its limit, for the slider. */
  const [size, setSize] = useState(1);
  const [maxSize, setMaxSize] = useState(Infinity);
  /** The option bar: shown; `barR`: the window has room for it, and how far the window moved to make it. */
  const [barOpen, setBarOpen] = useState(false);
  /** The picture's size while the option bar is open (the window can be larger than it) or opens or closes; null: it fills the window. */
  const [held, setHeld] = useState<Size | null>(null);
  const barR = useRef<{ x: number; y: number } | null>(null);
  const [everyDesktop, setEveryDesktop] = useState(false);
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
        setSize(scale.current);
      }
      if (live) setInfo(i);
    })().catch(() => {});
    return () => { live = false; window.clearTimeout(noteTimer.current); };
  }, [backend]);

  // ---- size: the wheel sends many small steps, applied together when the window is ready for the next one
  const pending = useRef(1);
  const sizing = useRef(false);
  /** The size slider: only its last value counts when the window is ready for the next one. */
  const target = useRef<number | null>(null);
  /** Changes the scale with `next` (given the scale now and its limits) and says the new size when `announce`. */
  const zoomNow = useCallback(async (next: (s: number, lim: ScaleLimits) => number, announce: boolean) => {
    const n = natural.current;
    if (!n) return;
    const all = await screens();
    const lim = scaleLimits(n, largestScreen(all));
    const to = clampScale(next(scale.current, lim), lim);
    if (Math.abs(to - scale.current) > 1e-4) {
      scale.current = to;
      if (barR.current) setHeld(sizeAt(n, to));
      await applyBox(keepReachable(resizePin(await currentBox(), sizeAt(n, to), barR.current && BAR), all), true);
    }
    // while the slider is dragged it is ahead of the window
    if (target.current === null) setSize(to);
    if (announce) say(t('Size {n}%', { n: percent(to) }));
  }, [say]);
  const zoom = useCallback((next: (s: number, lim: ScaleLimits) => number, announce: boolean) => {
    run(() => zoomNow(next, announce));
  }, [run, zoomNow]);
  const seeking = useRef(false);
  const zoomTo = useCallback((to: number) => {
    const s = Math.min(to, maxSize);
    setSize(s);
    target.current = s;
    if (seeking.current) return;
    seeking.current = true;
    run(async () => {
      try {
        while (target.current !== null) {
          const v = target.current;
          target.current = null;
          await zoomNow(() => v, false);
        }
      } finally { seeking.current = false; }
    });
  }, [run, zoomNow, maxSize]);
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

  /** The user moved the window: the picture stays there when the bar closes. */
  const moved = useCallback(() => { if (barR.current) barR.current = { x: 0, y: 0 }; }, []);

  const move = useCallback((dx: number, dy: number) => {
    if (!isTauri()) return;
    run(async () => {
      moved();
      const [box, all] = await Promise.all([currentBox(), screens()]);
      await applyBox(keepReachable({ ...box, x: box.x + dx, y: box.y + dy }, all), false);
    });
  }, [run, moved]);

  // ---- the option bar: the window grows for it, only when the picture is smaller than the bar
  const barButton = useRef<HTMLButtonElement>(null);
  const firstSlider = useRef<HTMLInputElement>(null);
  /** The bar was opened from the keyboard: its first slider takes the focus. */
  const focusBar = useRef(false);
  const toggleBar = useCallback((show: boolean) => {
    if (!isTauri()) { setBarOpen(show); return; }
    run(async () => {
      const n = natural.current;
      if (!n || show === (barR.current !== null)) return;
      const [box, all, areas] = await Promise.all([currentBox(), screens(), workAreas()]);
      const picture = sizeAt(n, scale.current);
      try {
        flushSync(() => { setHeld(picture); if (!show) setBarOpen(false); });
        if (show) {
          const opened = openBar(box, BAR, areas);
          setMaxSize(scaleLimits(n, largestScreen(all)).max);
          await applyBox(opened.box, true);
          barR.current = opened.shift;
        } else {
          const shift = barR.current ?? { x: 0, y: 0 };
          barR.current = null;
          await applyBox(keepReachable(closeBar(box, picture, shift), all), true);
        }
        setBarOpen(show);
      } finally { if (!barR.current) setHeld(null); }
    });
  }, [run]);
  useEffect(() => {
    if (barOpen && focusBar.current) firstSlider.current?.focus();
    focusBar.current = false;
  }, [barOpen]);
  const toggleEveryDesktop = useCallback(() => {
    const on = !everyDesktop;
    void backend.pinEveryDesktop?.(on).then(() => setEveryDesktop(on), fail);
  }, [backend, everyDesktop, fail]);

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
        { text: t('Show on every desktop'), checked: everyDesktop, action: toggleEveryDesktop },
        sep,
        { text: t('Close'), action: close },
      ],
    });
    // the menu before this one is freed only now: on Linux it may still have been open when `popup` came back
    void lastMenu.current?.close().catch(() => {});
    lastMenu.current = menu;
    await menu.popup(at ? new LogicalPosition(at.x, at.y) : undefined);
  }, [info, copy, save, zoom, fade, close, everyDesktop, toggleEveryDesktop]);
  /** The menu from the keyboard: under the ⋯ button. */
  const menuFromKeyboard = useCallback(() => {
    const r = barButton.current?.getBoundingClientRect();
    void openMenu(r ? { x: r.left, y: r.bottom } : { x: 0, y: 0 }).catch(() => {});
  }, [openMenu]);

  // ---- keys, wheel, pinch
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const a = pinKeyAction(e);
      if (!a) return;
      // Esc in the option bar closes the bar only
      if (e.key === 'Escape' && (e.target as Element | null)?.closest?.('.pin-bar')) {
        e.preventDefault();
        barButton.current?.focus();
        toggleBar(false);
        return;
      }
      e.preventDefault();
      switch (a.kind) {
        case 'close': close(); break;
        case 'copy': copy(); break;
        case 'save': save(); break;
        case 'menu': menuFromKeyboard(); break;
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
  }, [close, copy, save, menuFromKeyboard, toggleBar, zoom, zoomBy, fade, move]);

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
    if (e.button !== 0 || (e.target as HTMLElement).closest('button, input')) return;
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
    moved();
    if (isTauri()) void tauriWindow().then(({ getCurrentWindow }) => getCurrentWindow().startDragging()).catch(() => {});
  };
  const onUp = () => { press.current = null; };
  const onDoubleClick = (e: ReactMouseEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('button, .pin-bar')) return;
    if (closesOnDoubleClick(performance.now(), lastDrag.current)) close();
  };
  const onContextMenu = (e: ReactMouseEvent<HTMLElement>) => { e.preventDefault(); void openMenu().catch(() => {}); };

  const title = info?.title ?? t('Pinned picture');
  return (
    <main className={`pin${info && !info.seeThrough ? ' pin-opaque' : ''}`} aria-label={title}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onDoubleClick={onDoubleClick} onContextMenu={onContextMenu}>
      <div className="pin-frame" style={held ? { width: held.w, height: held.h, right: 'auto', bottom: 'auto' } : undefined}>
        {info && <img className="pin-picture" src={info.url} alt={title} draggable={false} style={{ opacity }} />}
        <div className={`pin-note${note ? ' pin-note-on' : ''}`} role="status" aria-live="polite">{note}</div>
      </div>
      {barOpen && (
        <PinBar id="pin-bar" firstRef={firstSlider} size={size} maxSize={maxSize} onSize={zoomTo}
          opacity={info?.seeThrough ? opacity : null} onOpacity={(o) => fade(() => o, false)} />
      )}
      <div className={`pin-tools${barOpen ? ' pin-tools-on' : ''}`} role="toolbar" aria-label={t('Pinned picture')}>
        <button ref={barButton} type="button" className="pin-button pin-button-first" aria-expanded={barOpen} aria-controls={barOpen ? 'pin-bar' : undefined}
          aria-label={t('Options')} title={t('Options')}
          onClick={(e) => { focusBar.current = !barOpen && e.detail === 0; toggleBar(!barOpen); }}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="3" cy="8" r="1.4" /><circle cx="8" cy="8" r="1.4" /><circle cx="13" cy="8" r="1.4" /></svg>
        </button>
        <button type="button" className="pin-button" aria-pressed={everyDesktop} aria-label={t('Show on every desktop')} title={t('Show on every desktop')} onClick={toggleEveryDesktop}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M5.5 2h5M6.3 2v4.6L4.2 9.2h7.6L9.7 6.6V2M8 9.2V14" fill={everyDesktop ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        <button type="button" className="pin-button" aria-label={t('Close')} title={`${t('Close')} (Esc)`} onClick={close}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
      </div>
    </main>
  );
}
