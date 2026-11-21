// One transparent full-screen window per monitor (label `rec-region-<n>`) where the area of a screen recording is
// dragged.
// Esc or a right click cancels; releasing the mouse after a drag picks the area.
import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import type { Backend } from '../lib/backend';
import type { PickedRect } from '../lib/types';
import './record.css';

interface Pt { x: number; y: number }

/** The rectangle between two corners, whatever the drag direction. */
export function normalizeRect(a: Pt, b: Pt): PickedRect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

/** Smaller drags are taken as clicks (ignored). */
const MIN_SIZE = 8;

export function RegionPicker({ backend }: { backend: Backend }) {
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
        <div className="rec-region-hint">{t('Drag to choose the area to record. Esc cancels.')}</div>
      )}
    </div>
  );
}
