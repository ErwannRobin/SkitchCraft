// Options bar above the image (Skitch-style): crop settings while the crop tool is picked, else the settings of the
// selected elements (colour, fill or background, width, border, a stamp's text, an obscured area's shape).
import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { CROP_RATIOS, OUTLINE_CHOICES, PALETTE, type AnnotatorApi, type SizeId } from '../annotate/toolState';
import type { Annotation, Color } from '../lib/types';
import { GlyphIcon, TrashIcon } from './icons';
import { FILL_GLYPH, GLYPH, REDACT_GLYPH } from './toolGlyphs';

const rgb = (c: Color) => `rgb(${c.r}, ${c.g}, ${c.b})`;
const same = (a: Color | undefined | null, b: Color | undefined | null) => !!a && !!b && a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a;
const SIZES: { id: SizeId; label: string }[] = [{ id: 's', label: 'S' }, { id: 'm', label: 'M' }, { id: 'l', label: 'L' }, { id: 'xl', label: 'XL' }];
const KIND_LABEL: Record<Annotation['kind'], string> = {
  arrow: 'Arrow', rect: 'Rectangle', ellipse: 'Ellipse', text: 'Text', marker: 'Step', stamp: 'Stamp', emoji: 'Emoji', highlight: 'Highlight', pen: 'Drawing', redaction: 'Obscured area',
};
const NO_COLOUR = new Set<Annotation['kind']>(['emoji', 'redaction']);
const NO_SIZE = new Set<Annotation['kind']>(['highlight', 'redaction']);
const NO_BORDER = new Set<Annotation['kind']>(['highlight', 'redaction']);
const TEXT_BACKGROUNDS: { name: string; color: Color | null }[] = [
  { name: 'None', color: null }, { name: 'White', color: { r: 255, g: 255, b: 255, a: 255 } }, { name: 'Black', color: { r: 28, g: 28, b: 30, a: 255 } },
  { name: 'Yellow', color: { r: 255, g: 204, b: 0, a: 255 } },
];

function Swatches({ label, choices, value, onPick }: { label: string; choices: { name: string; color: Color | null }[]; value: Color | null | undefined; onPick(c: Color | null): void }) {
  return (
    <div className="ctx-group" role="radiogroup" aria-label={label}>
      <span className="ctx-cap">{t(label)}</span>
      {choices.map((c) => (
        <button key={c.name} type="button" role="radio" aria-checked={c.color ? same(c.color, value) : !value} className="ctx-sw" title={`${t(label)}: ${t(c.name)}`} aria-label={t(c.name)}
          onClick={() => onPick(c.color)}>
          <span className={`swatch${!c.color || c.color.a === 0 ? ' swatch-none' : ''}`} style={c.color && c.color.a > 0 ? { background: rgb(c.color) } : undefined} />
        </button>
      ))}
    </div>
  );
}

function CropBar({ annot }: { annot: AnnotatorApi }) {
  const d = annot.cropDraft!;
  const [w, setW] = useState(String(Math.round(d.width)));
  const [h, setH] = useState(String(Math.round(d.height)));
  useEffect(() => { setW(String(Math.round(d.width))); setH(String(Math.round(d.height))); }, [d.width, d.height]);
  const ratio = annot.cropRatio;
  const portraitOk = ratio.id !== 'free' && ratio.id !== '1:1';
  const commit = (nw: string, nh: string) => { const a = Number(nw), b = Number(nh); if (a >= 1 && b >= 1) annot.setCropSize(a, b); };
  const done = (apply: boolean) => { if (apply) annot.applyCrop(); else annot.cancelCrop(); annot.setTool('select'); };
  return (
    <div className="ctxbar" role="toolbar" aria-label={t('Crop options')}>
      <span className="ctx-title"><GlyphIcon g={GLYPH.crop} size={18} />{t('Crop')}</span>
      <div className="ctx-group" role="radiogroup" aria-label={t('Aspect ratio')}>
        {CROP_RATIOS.map((r) => (
          <button key={r.id} type="button" role="radio" aria-checked={ratio.id === r.id} className="ctx-chip" onClick={() => annot.setCropRatio({ id: r.id, portrait: ratio.portrait })}>{t(r.label)}</button>
        ))}
      </div>
      <button type="button" role="switch" aria-checked={portraitOk && ratio.portrait} disabled={!portraitOk} className={`ctx-switch${portraitOk && ratio.portrait ? ' on' : ''}`}
        title={t('Portrait')} onClick={() => annot.setCropRatio({ ...ratio, portrait: !ratio.portrait })}><span className="adv-knob" aria-hidden="true" />{t('Portrait')}</button>
      <div className="ctx-group">
        <input className="ctx-num" inputMode="numeric" aria-label={t('Crop width')} value={w} onChange={(e) => { setW(e.target.value); commit(e.target.value, h); }}
          onKeyDown={(e) => { if (e.key === 'Enter') done(true); }} />
        <span className="ctx-cap">×</span>
        <input className="ctx-num" inputMode="numeric" aria-label={t('Crop height')} value={h} onChange={(e) => { setH(e.target.value); commit(w, e.target.value); }}
          onKeyDown={(e) => { if (e.key === 'Enter') done(true); }} />
      </div>
      <div className="ctx-group">
        <button type="button" className="ctx-btn" onClick={() => done(false)}>{t('✕ Cancel')}</button>
        <button type="button" className="ctx-btn primary" onClick={() => done(true)}>{t('✓ Apply')}</button>
      </div>
    </div>
  );
}

function StampLabel({ annot, stamp }: { annot: AnnotatorApi; stamp: Extract<Annotation, { kind: 'stamp' }> }) {
  const [v, setV] = useState(stamp.label ?? '');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => setV(stamp.label ?? ''), [stamp.id, stamp.label]);
  useEffect(() => {
    const focus = () => { ref.current?.focus(); ref.current?.select(); };
    window.addEventListener('vw-edit-stamp-label', focus);
    return () => window.removeEventListener('vw-edit-stamp-label', focus);
  }, []);
  const commit = () => {
    const t = v.trim();
    annot.updateSelected((a) => (a.kind === 'stamp' ? { ...a, label: t || null } : a));
  };
  return (
    <label className="ctx-group">
      <span className="ctx-cap">{t('Text')}</span>
      <input ref={ref} className="ctx-text" value={v} placeholder={t('No text')} maxLength={40} onChange={(e) => setV(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') { commit(); ref.current?.blur(); } else if (e.key === 'Escape') { setV(stamp.label ?? ''); ref.current?.blur(); } e.stopPropagation(); }} />
    </label>
  );
}

function ItemBar({ annot, items }: { annot: AnnotatorApi; items: Annotation[] }) {
  const kinds = new Set(items.map((a) => a.kind));
  const st = { ...annot.style, ...(annot.selectionStyle ?? {}) };
  const title = items.length === 1 ? t(KIND_LABEL[items[0].kind]) : t('{n} items', { n: items.length });
  const shapes = items.some((a) => a.kind === 'rect' || a.kind === 'ellipse');
  const text = items.find((a): a is Extract<Annotation, { kind: 'text' }> => a.kind === 'text');
  const stamp = items.length === 1 && items[0].kind === 'stamp' ? items[0] : null;
  const redaction = items.find((a): a is Extract<Annotation, { kind: 'redaction' }> => a.kind === 'redaction' && a.method !== 'solid');
  return (
    <div className="ctxbar" role="toolbar" aria-label={`${title} options`}>
      <span className="ctx-title">{title}</span>
      {stamp && <StampLabel annot={annot} stamp={stamp} />}
      {[...kinds].some((k) => !NO_COLOUR.has(k)) && <Swatches label={t('Colour')} choices={PALETTE} value={st.color} onPick={(c) => c && annot.setStyle({ color: c })} />}
      {shapes && (
        <div className="ctx-group" role="radiogroup" aria-label={t('Fill')}>
          <span className="ctx-cap">{t('Fill')}</span>
          {(['outline', 'filled'] as const).map((f) => (
            <button key={f} type="button" role="radio" aria-checked={(f === 'filled') === !!st.shapeFill} className="ctx-icon" title={f === 'filled' ? 'Filled' : 'Outline'} aria-label={f === 'filled' ? 'Filled' : 'Outline'}
              onClick={() => annot.setStyle({ shapeFill: f === 'filled' })}><GlyphIcon g={FILL_GLYPH[f]} size={18} /></button>
          ))}
        </div>
      )}
      {text && <Swatches label={t('Background')} choices={TEXT_BACKGROUNDS} value={text.background}
        onPick={(c) => annot.updateSelected((a) => (a.kind === 'text' ? { ...a, background: c } : a))} />}
      {[...kinds].some((k) => !NO_SIZE.has(k)) && (
        <div className="ctx-group" role="radiogroup" aria-label={t('Width')}>
          <span className="ctx-cap">{t('Width')}</span>
          {SIZES.map((s) => <button key={s.id} type="button" role="radio" aria-checked={st.size === s.id} className="ctx-chip" onClick={() => annot.setStyle({ size: s.id })}>{t(s.label)}</button>)}
        </div>
      )}
      {[...kinds].some((k) => !NO_BORDER.has(k)) && <Swatches label={t('Border')} choices={OUTLINE_CHOICES.slice(0, 3)} value={st.outline} onPick={(c) => c && annot.setStyle({ outline: c })} />}
      {redaction && (() => {
        const round = redaction.shape === 'ellipse', erase = redaction.method === 'erase';
        const set = (patch: { shape?: 'rect' | 'ellipse'; method?: 'pixelate' | 'erase' }) =>
          annot.updateSelected((a) => (a.kind === 'redaction' && a.method !== 'solid' ? { ...a, ...patch } : a));
        const glyph = (e: boolean, r: boolean) => REDACT_GLYPH[e ? (r ? 'eraseRound' : 'erase') : (r ? 'round' : 'pixelate')];
        return (
          <>
            <div className="ctx-group" role="radiogroup" aria-label={t('Effect')}>
              <span className="ctx-cap">{t('Effect')}</span>
              {([false, true] as const).map((e) => (
                <button key={String(e)} type="button" role="radio" aria-checked={erase === e} className="ctx-icon" title={t(e ? 'Remove' : 'Pixelate')} aria-label={t(e ? 'Remove' : 'Pixelate')}
                  onClick={() => set({ method: e ? 'erase' : 'pixelate' })}><GlyphIcon g={glyph(e, round)} size={18} /></button>
              ))}
            </div>
            <div className="ctx-group" role="radiogroup" aria-label={t('Shape')}>
              <span className="ctx-cap">{t('Shape')}</span>
              {(['rect', 'ellipse'] as const).map((sh) => (
                <button key={sh} type="button" role="radio" aria-checked={(redaction.shape ?? 'rect') === sh} className="ctx-icon" title={t(sh === 'rect' ? 'Rectangle' : 'Round')} aria-label={t(sh === 'rect' ? 'Rectangle' : 'Round')}
                  onClick={() => set({ shape: sh })}><GlyphIcon g={glyph(erase, sh === 'ellipse')} size={18} /></button>
              ))}
            </div>
          </>
        );
      })()}
      <button type="button" className="ctx-icon danger" title={t('Delete (⌫)')} aria-label={t('Delete')} onClick={() => annot.deleteSelected()}><TrashIcon /></button>
    </div>
  );
}

export function ContextBar({ annot }: { annot: AnnotatorApi }) {
  if (annot.tool === 'crop' && annot.cropDraft) return <CropBar annot={annot} />;
  if (!annot.selectedIds.length) return null;
  const ids = new Set(annot.selectedIds);
  const items = annot.annotations.filter((a) => ids.has(a.id));
  return items.length ? <ItemBar annot={annot} items={items} /> : null;
}
