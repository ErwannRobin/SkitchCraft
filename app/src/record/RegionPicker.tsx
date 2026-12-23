// One transparent full-screen window per monitor (label `rec-region-<n>`) where the area of a screen recording or of a
// screenshot is dragged, or where a window is clicked (the window under the pointer is outlined). A screenshot also
// offers the last area: a click on it or Enter captures it again, a drag moves it, Esc takes it away; and Space goes
// from an area to a window and back (not for a scrolling capture, nor for a window that is
// then made an exact size). During a drag, Shift gives the area a common shape and Space held moves it.
// Esc or a right click cancels; releasing the mouse after a drag picks the area.
import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import type { Backend } from '../lib/backend';
import type { PickedRect, PickWindow, RegionOffer } from '../lib/types';
import { isMacPlatform } from '../lib/shortcuts';
import { moveInside, shapedRect } from './region';
import { Corners } from './Corners';
import './record.css';

interface Pt { x: number; y: number }

/** The rectangle between two corners, whatever the drag direction. */
export function normalizeRect(a: Pt, b: Pt): PickedRect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

/** Moves shorter than this are a click on the last area. */
const MOVE_MIN = 4;

/** Smaller drags are taken as clicks (ignored). */
const MIN_SIZE = 8;

/** The front window under a point (the list is front to back), cut to the overlay (`w` x `h`). */
export function windowAt(list: PickWindow[], p: Pt, w: number, h: number): PickWindow | null {
  const hit = list.find((x) => p.x >= x.rect.x && p.x < x.rect.x + x.rect.w && p.y >= x.rect.y && p.y < x.rect.y + x.rect.h);
  if (!hit) return null;
  const x0 = Math.max(0, hit.rect.x), y0 = Math.max(0, hit.rect.y);
  const x1 = Math.min(w, hit.rect.x + hit.rect.w), y1 = Math.min(h, hit.rect.y + hit.rect.h);
  return x1 - x0 >= MIN_SIZE && y1 - y0 >= MIN_SIZE ? { id: hit.id, title: hit.title, rect: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } } : null;
}

/** The point is inside the rectangle. */
export function inRect(p: Pt, r: PickedRect): boolean {
  return p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;
}

/** No room above the box for the size label: it goes below. */
const LABEL_ROOM = 34;

/** Room for the hint of the last area, and half its widest. */
const HINT_ROOM = 80, HINT_HALF = 220;

/** Where the hint of the last area `r` goes on an overlay (`w` x `h`): the middle of its top edge, below the area, else
 *  above it, else inside it; never cut by the sides of the screen. */
export function hintPlace(r: PickedRect, w: number, h: number): Pt {
  const half = Math.min(HINT_HALF, w / 2);
  const x = Math.min(Math.max(r.x + r.w / 2, half), w - half);
  // near the top of the screen, the size label is below the area too
  const under = r.y + r.h + 16 + (r.y < LABEL_ROOM ? LABEL_ROOM : 0);
  if (under + HINT_ROOM <= h) return { x, y: under };
  // the size label is just above the area
  if (r.y >= HINT_ROOM + LABEL_ROOM) return { x, y: r.y - LABEL_ROOM - HINT_ROOM + 10 };
  return { x, y: Math.max(16, r.y + r.h / 2 - HINT_ROOM / 2) };
}

function sizedHint(capture: boolean, [w, h]: [number, number]): string {
  return capture ? t('Click a window to capture it at {w} × {h}. Esc cancels.', { w, h }) : t('Click a window to record it at {w} × {h}. Esc cancels.', { w, h });
}

export function RegionPicker({ backend }: { backend: Backend }) {
  // a window is clicked: the windows to pick from (null: a region is dragged, or the list is on its way)
  const [windows, setWindows] = useState<PickWindow[] | null>(null);
  const [hover, setHover] = useState<PickWindow | null>(null);
  /** Where the pointer is, to outline the window under it as soon as the list comes. */
  const pointer = useRef<Pt | null>(null);
  // what the area is for (null while unknown: no hint yet)
  const [offer, setOffer] = useState<RegionOffer | null>(null);
  useEffect(() => {
    let asked = 0;
    const load = () => {
      const n = ++asked;
      void backend.regionOffer().catch(() => ({ capture: false, scroll: false, window: false, switch: false, sized: null, again: false, last: null })).then((o) => {
        if (n !== asked) return;
        setOffer(o);
        if (o.window) { setStart(null); setEnd(null); }
      });
      void backend.recordWindows().catch(() => null).then((list) => {
        if (n !== asked) return;
        setWindows(list);
        setHover(list && pointer.current ? windowAt(list, pointer.current, window.innerWidth, window.innerHeight) : null);
      });
    };
    load();
    // Esc on any overlay took the last area away, or Space changed what is picked: a drag ends too
    const off = backend.onRegionOffer(() => { setStart(null); setEnd(null); setMoving(false); setWindows(null); setHover(null); load(); });
    return () => { asked = -1; void off.then((f) => f()); };
  }, [backend]);
  // macOS keeps this window unfocused (so a full-screen app stays on screen): the webview then sees no pointer moves,
  // and the backend says where the pointer is
  useEffect(() => {
    const off = backend.onRecordPointer((p) => {
      pointer.current = p;
      if (windows) setHover(p ? windowAt(windows, p, window.innerWidth, window.innerHeight) : null);
    });
    return () => { void off.then((f) => f()); };
  }, [backend, windows]);
  const [start, setStart] = useState<Pt | null>(null);
  const [end, setEnd] = useState<Pt | null>(null);
  /** The drag started on the last area: it moves it. */
  const [moving, setMoving] = useState(false);
  /** Shift is down: the dragged area takes a common shape. */
  const [snap, setSnap] = useState(false);
  /** Space is held during a drag: the pointer moves the area. */
  const [carry, setCarry] = useState(false);
  const dragging = start !== null && !moving;
  const pressed = start !== null;
  useEffect(() => { void backend.regionDragging(pressed).catch(() => {}); if (!pressed) setCarry(false); }, [backend, pressed]);
  useEffect(() => {
    const off = backend.onRegionSpace((down) => { if (dragging) setCarry(down); });
    return () => { void off.then((f) => f()); };
  }, [backend, dragging]);
  const done = useRef(false);
  const finish = (rect: PickedRect | null, windowId?: number) => {
    if (done.current) return;
    done.current = true;
    void backend.recordRegionPicked(rect, windowId);
  };
  const again = () => {
    if (done.current) return;
    done.current = true;
    void backend.captureRegionAgain();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Shift') { setSnap(e.type === 'keydown'); return; }
      if (e.key === ' ') {
        e.preventDefault();
        if (e.type === 'keyup') setCarry(false);
        else if (dragging) setCarry(true);
        else if (!e.repeat && !start && offer?.switch) void backend.regionSwitch();
        return;
      }
      if (e.repeat || e.type !== 'keydown') return;
      if (e.key === 'Escape') { if (offer?.again) void backend.regionEscape(); else finish(null); }
      else if (e.key === 'Enter' && offer?.again && !start) again();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKey); };
  });
  // a capture counts in points on macOS, in pixels elsewhere
  const shaped = start && end && !moving && snap ? shapedRect(start, end, window.innerWidth, window.innerHeight, isMacPlatform() ? 1 : 1 / devicePixelRatio) : null;
  const rect = shaped?.rect ?? (start && end && !moving ? normalizeRect(start, end) : null);
  if (offer?.window) {
    const at = (e: { clientX: number; clientY: number }) => {
      pointer.current = { x: e.clientX, y: e.clientY };
      return windows && windowAt(windows, pointer.current, window.innerWidth, window.innerHeight);
    };
    return (
      <div className="rec-region rec-window-pick"
        onContextMenu={(e) => { e.preventDefault(); finish(null); }}
        onPointerMove={(e) => setHover(at(e))}
        onPointerDown={(e) => { if (e.button !== 0) return; const w = at(e); if (w) finish(w.rect, w.id); }}>
        {hover && (
          <div className="rec-region-box" style={{ left: hover.rect.x, top: hover.rect.y, width: hover.rect.w, height: hover.rect.h }}>
            <Corners />
            {(hover.title || offer.sized) && <span className="rec-window-title">{[hover.title, offer.sized?.join(' × ')].filter(Boolean).join(' · ')}</span>}
          </div>
        )}
        {(!hover || offer.switch) && (
          <div className={`rec-region-hint keys${hover ? ' low' : ''}`}>
            {offer.sized ? sizedHint(offer.capture, offer.sized)
              : offer.capture ? t('Click a window to capture it. Esc cancels.') : t('Click a window to record it. Esc cancels.')}
            {offer.switch && <span>{t('Press Space to choose an area.')}</span>}
          </div>
        )}
      </div>
    );
  }
  const shift = moving && start && end && Math.hypot(end.x - start.x, end.y - start.y) >= MOVE_MIN ? { x: end.x - start.x, y: end.y - start.y } : null;
  const at = offer?.last ?? null;
  const last = at && shift ? moveInside(at, shift.x, shift.y, window.innerWidth, window.innerHeight) : at;
  const big = rect != null && rect.w >= MIN_SIZE && rect.h >= MIN_SIZE;
  // the last area stays until a drag is a real one, so a click on it does not flicker
  const box = last && !big ? last : rect;
  const hint = last && !big && !shift ? hintPlace(last, window.innerWidth, window.innerHeight) : null;
  return (
    <div className="rec-region"
      onContextMenu={(e) => { e.preventDefault(); finish(null); }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        const p = { x: e.clientX, y: e.clientY };
        pointer.current = p;
        setSnap(e.shiftKey); setStart(p); setEnd(p); setMoving(!!last && inRect(p, last));
      }}
      onPointerMove={(e) => {
        const p = { x: e.clientX, y: e.clientY }, from = pointer.current;
        pointer.current = p;
        // macOS: these windows get no key events, but the pointer's say that Shift is down
        setSnap(e.shiftKey);
        if (!start || !end) return;
        if (carry && from) {
          const r = normalizeRect(start, end), to = moveInside(r, p.x - from.x, p.y - from.y, window.innerWidth, window.innerHeight);
          const by = { x: to.x - r.x, y: to.y - r.y };
          setStart({ x: start.x + by.x, y: start.y + by.y }); setEnd({ x: end.x + by.x, y: end.y + by.y });
        } else setEnd(p);
      }}
      onPointerUp={() => {
        if (rect && big) { finish(rect); return; }
        if (moving && !shift) { again(); return; }
        if (shift && offer) {
          // shown there at once; the backend then says where it is exactly
          setOffer({ ...offer, last });
          void backend.regionMoved(shift.x, shift.y).then(setOffer).catch(() => {});
        }
        setStart(null); setEnd(null); setMoving(false);
      }}>
      {box ? (
        <div className={`rec-region-box${last && !big ? ' last' : ''}`} style={{ left: box.x, top: box.y, width: box.w, height: box.h }}>
          <Corners />
          <span className={`rec-region-size${box.y < LABEL_ROOM ? ' below' : ''}`}>{Math.round(box.w * devicePixelRatio)} × {Math.round(box.h * devicePixelRatio)}{shaped && box === rect && ` · ${shaped.shape}`}</span>
        </div>
      ) : offer && (
        <div className="rec-region-hint keys">
          {offer.scroll ? t('Drag over the part that scrolls, without its scroll bar. Esc cancels.')
            : offer.capture ? t('Drag to choose the area to capture. Esc cancels.') : t('Drag to choose the area to record. Esc cancels.')}
          <span>{t('Hold Shift while dragging for a common shape, such as 16:9.')}</span>
          {offer.switch && <span>{t('Press Space to choose a window.')}</span>}
        </div>
      )}
      {hint && (
        <div className="rec-region-hint last" style={{ left: hint.x, top: hint.y }}>
          <strong>{t('Click the area or press Enter to capture it.')}</strong>
          <span>{t('Drag it to move it. Press Esc to choose another area.')}</span>
        </div>
      )}
    </div>
  );
}
