// The Measure tool on screen: the measurement's lines (inside the annotation layer's SVG, document px) and its readout,
// a small label next to the measured point that stays inside the view. Nothing here is part of the document.
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent as RMouseEvent, type PointerEvent as RPointerEvent } from 'react';
import { t } from '../i18n';
import type { Size, View } from '../viewer/viewport';
import { CopyIcon, StampIcon } from '../ui/icons';
import { keyTip } from '../ui/shortcutHints';
import { formatLength, placeReadout, rulerValues, sizeText, toLogical, type Measurement, type RulerValues } from './ruler';
import type { Annotator } from './useAnnotator';

// a dark line under a white one: one of the two stands out from any picture
const CASING = 'rgba(0,0,0,0.8)', CORE = '#fff';

/** The lines of a measurement, with a constant on-screen width. `preview`: dashed (the item under the pointer, not kept yet). */
export function RulerShapes({ m, s, preview = false }: { m: Measurement; s: number; preview?: boolean }) {
  const dash = preview ? `${5 / s} ${4 / s}` : undefined;
  const twice = (d: string, thin = false, dashed = dash) => (
    <>
      <path d={d} fill="none" stroke={CASING} strokeWidth={(thin ? 2.5 : 3.5) / s} strokeDasharray={dashed} strokeLinecap="round" />
      <path d={d} fill="none" stroke={CORE} strokeWidth={(thin ? 1 : 1.5) / s} strokeDasharray={dashed} strokeLinecap="round" />
    </>
  );
  if (m.kind === 'item') {
    const r = m.rect, cx = m.at.x + 0.5, cy = m.at.y + 0.5;
    return (
      <g pointerEvents="none">
        {/* the row and the column that were followed, then the box they give */}
        {twice(`M${r.x} ${cy}H${r.x + r.width}M${cx} ${r.y}V${r.y + r.height}`, true, `${3 / s} ${3 / s}`)}
        {twice(`M${r.x} ${r.y}h${r.width}v${r.height}h${-r.width}Z`)}
      </g>
    );
  }
  const { a, b } = m, dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy);
  // end marks across the line (a cross when the two points are the same)
  const k = 6 / s, nx = L ? (-dy / L) * k : k, ny = L ? (dx / L) * k : 0;
  const mark = (p: { x: number; y: number }) => `M${p.x - nx} ${p.y - ny}L${p.x + nx} ${p.y + ny}`;
  const cross = L ? '' : `M${a.x} ${a.y - k}V${a.y + k}`;
  return (
    <g pointerEvents="none">
      {/* the width and the height of a slanted distance */}
      {dx !== 0 && dy !== 0 && twice(`M${a.x} ${a.y}H${b.x}V${b.y}`, true, `${3 / s} ${3 / s}`)}
      {twice(`M${a.x} ${a.y}L${b.x} ${b.y}${mark(a)}${mark(b)}${cross}`)}
    </g>
  );
}

const px = (size: string) => t('{size} px', { size });
const pt = (size: string) => t('{size} pt', { size });

/** The readout's lines: the size in the picture's px, the straight distance of a slanted one, then the same in logical px when the scale is not 1. */
export function readoutLines(m: Measurement, scale: number): string[] {
  const part = (v: RulerValues, unit: (s: string) => string): string[] => {
    const { size, diagonal } = sizeText(v);
    return diagonal ? [unit(size), t('Distance: {size}', { size: unit(diagonal) })] : [unit(size)];
  };
  const v = rulerValues(m), lines = part(v, px);
  if (Math.abs(scale - 1) > 1e-6) {
    const logical = part(toLogical(v, scale), pt);
    lines.push(t('{size} at {scale}x', { size: logical[0], scale: formatLength(scale) }), ...logical.slice(1));
  }
  return lines;
}

/** The same values as a sentence, for assistive technology. */
export function spokenMeasurement(m: Measurement, scale: number): string {
  const say = (v: RulerValues, unit: (s: string) => string): string => {
    const d = v.distance == null ? null : unit(formatLength(Math.round(v.distance * 10) / 10));
    if (d && (v.width === 0 || v.height === 0)) return t('Distance: {size}', { size: d });
    const wh = t('Width {width}, height {height}', { width: unit(formatLength(v.width)), height: unit(formatLength(v.height)) });
    return d ? `${wh}. ${t('Distance: {size}', { size: d })}` : wh;
  };
  const v = rulerValues(m), physical = say(v, px);
  return Math.abs(scale - 1) > 1e-6 ? `${physical}. ${t('{size} at {scale}x', { size: say(toLogical(v, scale), pt), scale: formatLength(scale) })}` : physical;
}

const COPIED_MS = 1400;

/**
 * The readout of the Measure tool, next to the measured point, with its two actions. The values are a button that copies
 * the size (↩ does the same; a copy icon shows on hover and focus): its name is the values, its tooltip says what a click
 * does. The icon in the top right corner stamps the measurement on the picture (Space or ⇧↩; ⇧↩ also while the values have the focus).
 * It is placed inside the view whatever the zoom and the scroll. The values are also announced (a polite live region) when a
 * measurement is made, moved with the keys, copied or stamped, not while the pointer moves.
 */
export function RulerReadout({ annotator: an, view, vp }: { annotator: Annotator; view: View; vp: Size }) {
  const ref = useRef<HTMLElement | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const note = an.rulerNote, shown = an.rulerHover ?? an.ruler;
  useEffect(() => {
    if (note?.kind !== 'copied') { setCopied(false); return; }
    setCopied(true);
    const id = window.setTimeout(() => setCopied(false), COPIED_MS);
    return () => window.clearTimeout(id);
  }, [note?.key, note?.kind]);

  const s = view.scale, tx = vp.width / 2 - view.cx * s, ty = vp.height / 2 - view.cy * s;
  // next to the end point of a distance, or to the pixel an item was searched from
  const at = shown ? (shown.kind === 'distance' ? shown.b : { x: shown.at.x + 0.5, y: shown.at.y + 0.5 }) : note?.kind === 'none' ? note.at ?? null : null;
  const ax = at ? Math.min(Math.max(at.x * s + tx, 0), vp.width) : 0, ay = at ? Math.min(Math.max(at.y * s + ty, 0), vp.height) : 0;
  const lines = shown ? readoutLines(shown, an.rulerScale) : at ? [t('No edges found here')] : [];
  const text = lines.join('\n');
  useLayoutEffect(() => {
    const el = ref.current; if (!el) { setPos(null); return; }
    const p = placeReadout({ x: ax, y: ay }, { width: el.offsetWidth, height: el.offsetHeight }, vp);
    setPos((q) => (q && Math.abs(q.x - p.x) < 0.5 && Math.abs(q.y - p.y) < 0.5 ? q : p));
  }, [ax, ay, text, copied, vp.width, vp.height]);

  const spoken = !note ? ''
    : note.kind === 'none' ? t('No edges found here')
    : note.kind === 'copied' ? t('Copied: {text}', { text: note.text ?? '' })
    : note.kind === 'stamped' ? t('Measurement stamped on the picture')
    : an.ruler ? spokenMeasurement(an.ruler, an.rulerScale) : '';
  const style = pos ? { left: pos.x, top: pos.y } : { left: 0, top: 0, visibility: 'hidden' as const };
  const stop = { onPointerDown: (e: RPointerEvent) => e.stopPropagation(), onDoubleClick: (e: RMouseEvent) => e.stopPropagation() };
  const body = lines.map((l, i) => <span key={i} className={i ? 'ruler-sub' : undefined}>{l}</span>);
  // while a distance is dragged or an item is only previewed, the readout lets the pointer through and hides
  // its actions (their room is kept, so the box does not change size)
  const passive = an.rulerBusy || !!an.rulerHover;
  return (
    <>
      {shown && (
        <div ref={(el) => { ref.current = el; }} className={passive ? 'ruler-readout passive' : 'ruler-readout'} style={style} {...stop}
          onMouseDown={(e) => e.preventDefault() /* a click leaves the focus where it was: the tool's keys keep working */}>
          <button type="button" className="ruler-copy" tabIndex={passive ? -1 : 0} title={keyTip(t('Copy the size'), '↩')} onClick={() => an.copyRuler()}
            onKeyDown={(e) => { if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); e.stopPropagation(); an.stampRuler(); } }}>
            <span className="ruler-values">
              {body}
              {copied && <span className="ruler-sub">{t('Copied')}</span>}
            </span>
            <span className="ruler-copy-icon"><CopyIcon size={14} /></span>
          </button>
          <button type="button" className="ruler-stamp" title={keyTip(t('Stamp on the picture'), t('Space'))} aria-label={t('Stamp on the picture')} onClick={() => an.stampRuler()}>
            <StampIcon size={16} />
          </button>
        </div>
      )}
      {!shown && at && <div ref={(el) => { ref.current = el; }} className="ruler-readout" style={{ ...style, pointerEvents: 'none' }} aria-hidden="true">{body}</div>}
      <div className="sc-visually-hidden" role="status" aria-live="polite">{spoken}</div>
    </>
  );
}
