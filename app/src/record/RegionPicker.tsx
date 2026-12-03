// One transparent full-screen window per monitor (label `rec-region-<n>`) where the area of a screen recording is
// dragged (or the area of a scrolling capture), or (Record a window) where a window is clicked: the window under the
// pointer is outlined.
// Esc or a right click cancels; releasing the mouse after a drag picks the area.
import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import type { Backend } from '../lib/backend';
import type { PickedRect, PickWindow } from '../lib/types';
import './record.css';

interface Pt { x: number; y: number }

/** The rectangle between two corners, whatever the drag direction. */
export function normalizeRect(a: Pt, b: Pt): PickedRect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

/** Smaller drags are taken as clicks (ignored). */
const MIN_SIZE = 8;

/** The front window under a point (the list is front to back), cut to the overlay (`w` x `h`). */
export function windowAt(list: PickWindow[], p: Pt, w: number, h: number): PickWindow | null {
  const hit = list.find((x) => p.x >= x.rect.x && p.x < x.rect.x + x.rect.w && p.y >= x.rect.y && p.y < x.rect.y + x.rect.h);
  if (!hit) return null;
  const x0 = Math.max(0, hit.rect.x), y0 = Math.max(0, hit.rect.y);
  const x1 = Math.min(w, hit.rect.x + hit.rect.w), y1 = Math.min(h, hit.rect.y + hit.rect.h);
  return x1 - x0 >= MIN_SIZE && y1 - y0 >= MIN_SIZE ? { title: hit.title, rect: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } } : null;
}

export function RegionPicker({ backend }: { backend: Backend }) {
  // Record a window: the windows to pick from (null: drag a region)
  const [windows, setWindows] = useState<PickWindow[] | null>(null);
  const [hover, setHover] = useState<PickWindow | null>(null);
  useEffect(() => { void backend.recordWindows().then(setWindows).catch(() => setWindows(null)); }, [backend]);
  // the area of a scrolling capture, not of a recording: another hint
  const [scroll, setScroll] = useState(false);
  useEffect(() => { void backend.regionPickPurpose().then((p) => setScroll(p === 'scroll')).catch(() => {}); }, [backend]);
  // macOS keeps this window unfocused (so a full-screen app stays on screen): the webview then sees no pointer moves,
  // and the backend says where the pointer is
  useEffect(() => {
    if (!windows) return;
    const off = backend.onRecordPointer((p) => setHover(p ? windowAt(windows, p, window.innerWidth, window.innerHeight) : null));
    return () => { void off.then((f) => f()); };
  }, [backend, windows]);
  const [start, setStart] = useState<Pt | null>(null);
  const [end, setEnd] = useState<Pt | null>(null);
  const done = useRef(false);
  const finish = (rect: PickedRect | null) => {
    if (done.current) return;
    done.current = true;
    void backend.recordRegionPicked(rect);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') finish(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const rect = start && end ? normalizeRect(start, end) : null;
  if (windows) {
    const at = (e: { clientX: number; clientY: number }) => windowAt(windows, { x: e.clientX, y: e.clientY }, window.innerWidth, window.innerHeight);
    return (
      <div className="rec-region rec-window-pick"
        onContextMenu={(e) => { e.preventDefault(); finish(null); }}
        onPointerMove={(e) => setHover(at(e))}
        onPointerDown={(e) => { if (e.button !== 0) return; const w = at(e); if (w) finish(w.rect); }}>
        {hover ? (
          <div className="rec-region-box" style={{ left: hover.rect.x, top: hover.rect.y, width: hover.rect.w, height: hover.rect.h }}>
            {hover.title && <span className="rec-window-title">{hover.title}</span>}
          </div>
        ) : (
          <div className="rec-region-hint">{t('Click a window to record it. Esc cancels.')}</div>
        )}
      </div>
    );
  }
  return (
    <div className="rec-region"
      onContextMenu={(e) => { e.preventDefault(); finish(null); }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        setStart({ x: e.clientX, y: e.clientY }); setEnd({ x: e.clientX, y: e.clientY });
      }}
      onPointerMove={(e) => { if (start) setEnd({ x: e.clientX, y: e.clientY }); }}
      onPointerUp={() => {
        if (rect && rect.w >= MIN_SIZE && rect.h >= MIN_SIZE) finish(rect);
        else { setStart(null); setEnd(null); }
      }}>
      {rect ? (
        <div className="rec-region-box" style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}>
          <span className="rec-region-size">{Math.round(rect.w * devicePixelRatio)} × {Math.round(rect.h * devicePixelRatio)}</span>
        </div>
      ) : (
        <div className="rec-region-hint">{scroll
          ? t('Drag over the part that scrolls, without its scroll bar. Esc cancels.')
          : t('Drag to choose the area to record. Esc cancels.')}</div>
      )}
    </div>
  );
}
