// The emoji or stamp the stamp tool places, shown above the pointer while it is over the image (where a drawing
// tool shows its glyph): the real item, not an outline.
import { useEffect, useState, type CSSProperties } from 'react';
import { t } from '../i18n';
import { STAMPS, type PlaceItem } from '../annotate/toolState';
import { emojiImage } from '../lib/nativeEmoji';
import { GlyphIcon } from './icons';
import { STAMP_GLYPH } from './toolGlyphs';

/** The item drawn small, as in the right panel. */
export function PlaceItemIcon({ item }: { item: PlaceItem }) {
  if (item.type === 'emoji') {
    const src = emojiImage(item.glyph);
    return src ? <img className="place-emoji" src={src} alt="" draggable={false} /> : null;
  }
  const st = STAMPS[item.stamp];
  return (
    <span className="place-stamp" style={{ '--stamp': `rgb(${st.color.r}, ${st.color.g}, ${st.color.b})` } as CSSProperties}>
      <span className="stamp-disc"><GlyphIcon g={STAMP_GLYPH[st.symbol]} size={12} /></span>{t(st.label)}
    </span>
  );
}

export function StampPreview({ item }: { item: PlaceItem }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const move = (e: PointerEvent) => {
      // only over the image itself (not over a bar floating on it); a finger has no pointer to follow
      const over = e.target instanceof Element && !!e.target.closest('.canvas-wrap');
      setAt(over && e.pointerType !== 'touch' ? { x: e.clientX, y: e.clientY } : null);
    };
    const leave = () => setAt(null);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerdown', move, true);
    document.documentElement.addEventListener('pointerleave', leave);
    window.addEventListener('blur', leave);
    return () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerdown', move, true);
      document.documentElement.removeEventListener('pointerleave', leave);
      window.removeEventListener('blur', leave);
    };
  }, []);
  if (!at) return null;
  return (
    <div className="place-preview" style={{ left: at.x, top: at.y }} aria-hidden="true">
      <PlaceItemIcon item={item} />
    </div>
  );
}
