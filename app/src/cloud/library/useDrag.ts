// Dragging pictures and folders in the Cloud library (issue #287 §3.5). With the mouse's own events, not the browser's
// drag and drop: the window takes files dropped from other apps (Tauri `dragDropEnabled`), and then the web page gets no
// drop event on Windows. A drop target is any element with data-drop-folder (a folder id, or "root") or data-drop-tag.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Drop } from './filing';

/** How far the pointer moves before a press becomes a drag. */
const START = 5;
/** A closed folder opens when the drag rests on it. */
const OPEN_DELAY = 700;

export interface DragState { items: string[]; label: string; x: number; y: number; over: Drop | null }
export interface DragRequest { items: string[]; label: string; /** The button came up without a drag. */ onClick?(): void }

/** The drop target at a point, if any. */
function dropAt(x: number, y: number): Drop | null {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop-folder], [data-drop-tag]');
  if (!el) return null;
  if (el.dataset.dropTag !== undefined) return { type: 'tag', name: el.dataset.dropTag };
  return { type: 'folder', id: el.dataset.dropFolder === 'root' ? null : el.dataset.dropFolder! };
}

export function useDrag(o: { allowed(items: string[], d: Drop): boolean; onDrop(items: string[], d: Drop): void; onRest(folder: string): void }) {
  const [drag, setDrag] = useState<DragState | null>(null);
  const opts = useRef(o); opts.current = o;
  const stop = useRef<(() => void) | null>(null);
  const cancel = useCallback(() => { stop.current?.(); }, []);
  useEffect(() => cancel, [cancel]);
  const start = useCallback((e: { clientX: number; clientY: number; button: number }, req: DragRequest) => {
    if (e.button !== 0) return;
    stop.current?.();
    let moving = false;
    let over: Drop | null = null;
    let rest = 0;
    let resting: string | null = null;
    const end = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      window.removeEventListener('blur', end);
      window.clearTimeout(rest);
      stop.current = null;
      setDrag(null);
    };
    const move = (ev: MouseEvent) => {
      if (!moving && Math.abs(ev.clientX - e.clientX) + Math.abs(ev.clientY - e.clientY) < START) return;
      moving = true;
      const at = dropAt(ev.clientX, ev.clientY);
      const next = at && opts.current.allowed(req.items, at) ? at : null;
      const folder = at?.type === 'folder' ? at.id : null;
      if (folder !== resting) {
        resting = folder;
        window.clearTimeout(rest);
        if (folder) rest = window.setTimeout(() => opts.current.onRest(folder), OPEN_DELAY);
      }
      over = next;
      setDrag({ items: req.items, label: req.label, x: ev.clientX, y: ev.clientY, over });
    };
    const up = () => {
      end();
      if (!moving) { req.onClick?.(); return; }
      // The click that follows a drag chooses nothing.
      const swallow = (c: MouseEvent) => { c.stopPropagation(); c.preventDefault(); };
      window.addEventListener('click', swallow, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener('click', swallow, true), 0);
      if (over) opts.current.onDrop(req.items, over);
    };
    stop.current = end;
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    window.addEventListener('blur', end);
  }, []);
  return { drag, start, cancel };
}
