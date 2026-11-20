// The pipette over the canvas: a transparent layer that swallows every pointer event (so no tool or selection sees
// them), shows a loupe with the colour under the pointer, and hands the clicked colour to the eyedropper store.
import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { t } from '../i18n';
import type { Color } from '../lib/types';
import { formatHex } from '../ui/color';
import { cancelEyedropper, finishEyedropper } from '../ui/eyedropper';
import { loupePosition } from './samplePoint';
import type { Size } from './viewport';

const LOUPE_W = 112, LOUPE_H = 34;

interface Props {
  vp: Size;
  /** The picture's colour at a point of the viewport (CSS px), or null outside the picture. */
  sample(x: number, y: number): Color | null;
}

export function EyedropperOverlay({ vp, sample }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ x: number; y: number; color: Color | null } | null>(null);
  const raf = useRef(0);
  const at = useRef<{ x: number; y: number } | null>(null);
  const sampleRef = useRef(sample); sampleRef.current = sample;

  // Esc ends the pipette and nothing else (no deselect, no tool change): this runs in the capture phase
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      cancelEyedropper();
    };
    window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('keydown', key, true); cancelAnimationFrame(raf.current); };
  }, []);

  const local = (e: { clientX: number; clientY: number }) => {
    const r = root.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  // one read per frame: every read draws the picture again
  const move = (e: RPointerEvent) => {
    at.current = local(e);
    if (raf.current) return;
    raf.current = requestAnimationFrame(() => {
      raf.current = 0;
      const p = at.current; if (!p) return;
      setHover({ ...p, color: sampleRef.current(p.x, p.y) });
    });
  };
  const swallow = (e: { stopPropagation(): void }) => e.stopPropagation();

  const color = hover?.color ?? null;
  const pos = hover ? loupePosition(hover, vp, LOUPE_W, LOUPE_H) : null;
  return (
    <div ref={root} className="eyedrop-overlay" role="application" aria-label={t('Pick a colour from the image')}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.button === 2 || (e.button === 0 && e.ctrlKey)) { e.preventDefault(); cancelEyedropper(); return; }
        move(e);
      }}
      onPointerMove={(e) => { e.stopPropagation(); move(e); }}
      onPointerUp={(e) => {
        e.stopPropagation();
        if (e.button !== 0 || e.ctrlKey) return;
        const p = local(e);
        const c = sampleRef.current(p.x, p.y);
        if (c) finishEyedropper(c);
      }}
      onPointerLeave={() => { at.current = null; setHover(null); }}
      onPointerCancel={swallow} onDoubleClick={swallow} onClick={swallow}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}>
      <div className="eyedrop-hint">{t('Click the image to pick a colour. Esc cancels.')}</div>
      {hover && pos && (
        <div className="eyedrop-loupe" style={{ left: pos.left, top: pos.top }} aria-live="off">
          <span className={`eyedrop-chip${color ? '' : ' none'}`} style={color ? { background: formatHex(color) } : undefined} />
          <span className="eyedrop-hex">{color ? formatHex(color).toUpperCase() : t('Outside the image')}</span>
        </div>
      )}
    </div>
  );
}
