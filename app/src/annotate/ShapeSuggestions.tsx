// The shapes a smart drawing can become, offered after an undo brought the free drawing back: next to the drawing in the
// app, in a popup of the bar while recording (record/RecordBar.tsx).
import { useLayoutEffect, useRef, useState, type MouseEvent as RMouseEvent, type PointerEvent as RPointerEvent } from 'react';
import { currentLang, t } from '../i18n';
import { GlyphIcon } from '../ui/icons';
import { SMART_GLYPH } from '../ui/toolGlyphs';
import type { Size, View } from '../viewer/viewport';
import { SMART_SHAPE_NAME, boundsOf, type ShapeMatch, type SmartShape } from './recognize';
import { placeReadout } from './ruler';
import type { Annotator } from './useAnnotator';

/** 0.82 as "82%", written as the language does. */
const percent = (score: number) => new Intl.NumberFormat(currentLang(), { style: 'percent', maximumFractionDigits: 0 }).format(score);

/** One button per shape, with how close the drawing is to it (each has its own score: the total is not 100%). */
export function ShapeChoices({ matches, onPick }: { matches: Pick<ShapeMatch, 'shape' | 'score'>[]; onPick(s: SmartShape): void }) {
  return (
    <>
      {matches.map((m) => (
        <button key={m.shape} type="button" className="shape-choice" onClick={() => onPick(m.shape)}>
          <GlyphIcon g={SMART_GLYPH[m.shape]} size={18} />
          <span>{t(SMART_SHAPE_NAME[m.shape])}</span>
          {' '}<span className="shape-score">{percent(m.score)}</span>
        </button>
      ))}
    </>
  );
}

export function ShapeSuggestions({ annotator: an, view, vp }: { annotator: Annotator; view: View; vp: Size }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const sg = an.shapeSuggestion, pen = sg && an.annotations.find((a) => a.id === sg.id);
  // at the bottom right corner of the drawing, kept inside the view
  const box = pen?.kind === 'pen' ? boundsOf(pen.points) : null, s = view.scale;
  const ax = box ? Math.min(Math.max((box.x + box.width - view.cx) * s + vp.width / 2, 0), vp.width) : 0;
  const ay = box ? Math.min(Math.max((box.y + box.height - view.cy) * s + vp.height / 2, 0), vp.height) : 0;
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const p = placeReadout({ x: ax, y: ay }, { width: el.offsetWidth, height: el.offsetHeight }, vp);
    setPos((q) => (q && Math.abs(q.x - p.x) < 0.5 && Math.abs(q.y - p.y) < 0.5 ? q : p));
  }, [ax, ay, sg, vp.width, vp.height]);
  if (!sg || !box) return null;
  const stop = { onPointerDown: (e: RPointerEvent) => e.stopPropagation(), onDoubleClick: (e: RMouseEvent) => e.stopPropagation() };
  return (
    <div ref={ref} className="shape-suggestions" role="group" aria-label={t('Similar shapes')} style={pos ? { left: pos.x, top: pos.y } : { left: 0, top: 0, visibility: 'hidden' }} {...stop}
      onMouseDown={(e) => e.preventDefault() /* a click leaves the focus where it was: the keys keep working */}>
      <ShapeChoices matches={sg.matches} onPick={an.pickShape} />
      <span className="sc-visually-hidden" role="status">{`${t('Similar shapes')}: ${sg.matches.map((m) => `${t(SMART_SHAPE_NAME[m.shape])} ${percent(m.score)}`).join(', ')}`}</span>
    </div>
  );
}
