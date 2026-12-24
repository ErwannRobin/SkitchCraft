// Options bar above the image (Skitch-style): crop settings while the crop tool is picked, else the settings of the
// selected elements (colour, fill or background, width, border, a stamp's text, a step's number, an obscured area's shape,
// a spotlight's shape and the strength of the dim layer, a magnifier's shape, zoom, line and pixels).
// The step marker tool shows the number the next click places.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject, type PointerEvent as RPointerEvent } from 'react';
import { t } from '../i18n';
import { CROP_RATIOS, OUTLINE_CHOICES, PALETTE, STAMPS, type AnnotatorApi, type PlaceItem, type SpotlightVariant, type StampId } from '../annotate/toolState';
import { dimLayer, dimSlider } from '../annotate/spotlight';
import { clampZoom, zoomSlider, zoomsLabel, type Magnifier } from '../annotate/magnifier';
import type { Annotation, Color, Rect } from '../lib/types';
import { EyeOffIcon, GlyphIcon, ImageCommandIcon, Svg, TrashIcon } from './icons';
import { isLinkNote } from '../viewer/pdfLinks';
import { isIdentity, type CorrectionKind, type Corrections } from '../edit/corrections';
import { FILL_GLYPH, MAGNIFIER_GLYPH, REDACT_GLYPH, SHAPE_GLYPH, SPOTLIGHT_GLYPH, STAMP_GLYPH } from './toolGlyphs';
import { BOX_SHAPES, boxShapeOf, type BoxShape } from '../annotate/restyle';
import { ColorPicker, PipetteIcon } from './ColorPicker';
import { formatHex } from './color';
import { startEyedropper } from './eyedropper';
import { usePopover } from './Popover';
import { SizeChips, sizeContext, sizeSubject } from './sizeGlyphs';
import { keyTip, useKeysShown } from './shortcutHints';
import { PlaceItemIcon } from './StampPreview';
import { useAdvanced } from './advancedMode';
import { MAX_STEP, MIN_STEP } from '../annotate/steps';

const rgb = (c: Color) => `rgb(${c.r}, ${c.g}, ${c.b})`;
const same = (a: Color | undefined | null, b: Color | undefined | null) => !!a && !!b && a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a;
const KIND_LABEL: Record<Annotation['kind'], string> = {
  arrow: 'Arrow', rect: 'Rectangle', ellipse: 'Ellipse', text: 'Text', marker: 'Step', stamp: 'Stamp', emoji: 'Emoji', highlight: 'Highlight', pen: 'Drawing', redaction: 'Obscured area', image: 'Image', spotlight: 'Spotlight', magnifier: 'Magnifier',
};
const NO_COLOUR = new Set<Annotation['kind']>(['emoji', 'redaction', 'stamp', 'image', 'spotlight']);
const NO_BORDER = new Set<Annotation['kind']>(['highlight', 'redaction', 'image', 'spotlight']);
const TEXT_BACKGROUNDS: { name: string; color: Color | null }[] = [
  { name: 'None', color: null }, { name: 'White', color: { r: 255, g: 255, b: 255, a: 255 } }, { name: 'Black', color: { r: 28, g: 28, b: 30, a: 255 } },
  { name: 'Yellow', color: { r: 255, g: 204, b: 0, a: 255 } },
];

function Swatches({ label, caption, choices, value, onPick }: {
  label: string; /** Text shown before the swatches. */ caption?: string; choices: { name: string; color: Color | null }[]; value: Color | null | undefined; onPick(c: Color | null): void;
}) {
  const pop = usePopover(true); // the colour picker: Tab moves between its controls
  const custom = !!value && value.a > 0 && !choices.some((c) => same(c.color, value));
  const hex = custom && value ? formatHex(value).toUpperCase() : '';
  const customTitle = `${t(label)}: ${hex || t('Custom colour…')}`;
  const pipette = () => { pop.close(false); startEyedropper(onPick); };
  return (
    <div className="ctx-group" role="group" aria-label={label}>
      {caption && <span className="ctx-cap">{caption}</span>}
      <span className="ctx-group" role="radiogroup" aria-label={label}>
        {choices.map((c) => (
          <button key={c.name} type="button" role="radio" aria-checked={c.color ? same(c.color, value) : !value} className="ctx-sw" title={`${t(label)}: ${t(c.name)}`} aria-label={t(c.name)}
            // keeps the focus where it is: a text being typed takes the colour instead of closing
            onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(c.color)}>
            <span className={`swatch${!c.color || c.color.a === 0 ? ' swatch-none' : ''}`} style={c.color && c.color.a > 0 ? { background: rgb(c.color) } : undefined} />
          </button>
        ))}
        <span className="ctx-pop" ref={pop.root}>
          <button type="button" data-trigger role="radio" aria-checked={custom} className="ctx-sw" title={customTitle} aria-label={hex ? `${t('Custom colour…')} ${hex}` : t('Custom colour…')}
            aria-haspopup="dialog" aria-expanded={pop.open} onClick={() => pop.setOpen(!pop.open)}>
            <span className={`swatch${custom ? '' : ' swatch-custom'}`} style={custom && value ? { background: rgb(value) } : undefined} />
          </button>
          {pop.open && (
            <div className="pop center cp-pop" role="dialog" aria-label={t('Custom colour')}>
              <ColorPicker value={value} onPick={onPick} onDone={() => pop.close()} onPipette={pipette} />
            </div>
          )}
        </span>
      </span>
      <button type="button" className="ctx-sw ctx-pipette" title={t('Pick a colour from the image')} aria-label={t('Pick a colour from the image')} onClick={pipette}>
        <PipetteIcon />
      </button>
    </div>
  );
}

/** Turning, straightening and perspective from the crop options (like a phone's photo editor). */
export interface CropRotation {
  /** Corrections being previewed (each -45..45). */
  values: Corrections;
  /** The correction the ruler moves. */
  kind: CorrectionKind;
  onKind(k: CorrectionKind): void;
  onChange(k: CorrectionKind, v: number): void;
  onReset(): void;
  onTurn(cmd: 'rotateLeft' | 'rotateRight' | 'flipHorizontal' | 'flipVertical'): void;
  /** Applies the corrections, then the crop. */
  onApplyCorrections(): void;
  busy: boolean;
  /** Fits the crop box to the picture's content (its plain margin trimmed); null where it does not apply (animations). */
  onCropToContent: (() => void) | null;
  /** The content is being looked for. */
  findingContent: boolean;
}

const CORRECTIONS: { id: CorrectionKind; label: string; hint: string; icon: ReactNode }[] = [
  { id: 'tilt', label: 'Straighten', hint: 'Fixes a tilted horizon or a leaning picture',
    icon: <><circle cx="12" cy="12" r="7.5" /><path d="M12 4.5a7.5 7.5 0 0 1 7.5 7.5h-15A7.5 7.5 0 0 1 12 4.5z" fill="currentColor" stroke="none" /><path d="M2.5 12h19" /></> },
  { id: 'vertical', label: 'Vertical perspective', hint: 'Makes buildings, walls or doors stand straight instead of leaning back or forward',
    icon: <><path d="M8.5 5h7l3.5 14H5z" /><path d="M12 2.5v19" strokeDasharray="2 2" /></> },
  { id: 'horizontal', label: 'Horizontal perspective', hint: 'Makes something photographed from an angle look square-on',
    icon: <><path d="M5 5l14 3.5v7L5 19z" /><path d="M2.5 12h19" strokeDasharray="2 2" /></> },
];

export const TILT_LIMIT = 45;
const PX_PER_DEG = 7;

/** A ruler that slides under a fixed centre mark: drag it (or scroll) to straighten; double-click resets. */
export function TiltDial({ value, onChange, label }: { value: number; onChange(v: number): void; label?: string }) {
  const W = 260, H = 34, c = W / 2;
  const drag = useRef<{ x: number; v: number } | null>(null);
  const set = (v: number) => {
    let n = Math.max(-TILT_LIMIT, Math.min(TILT_LIMIT, Math.round(v * 10) / 10));
    if (Math.abs(n) < 0.4) n = 0;
    if (n !== value) onChange(n);
  };
  const ticks: ReactNode[] = [];
  for (let d = -TILT_LIMIT; d <= TILT_LIMIT; d++) {
    const x = c + (d - value) * PX_PER_DEG;
    if (x < -2 || x > W + 2) continue;
    const major = d % 5 === 0, zero = d === 0;
    ticks.push(<line key={d} x1={x} x2={x} y1={zero ? 6 : major ? 10 : 15} y2={H - 6} className={zero ? 'tick zero' : major ? 'tick major' : 'tick'} />);
  }
  const text = `${value > 0 ? '+' : ''}${value.toLocaleString(undefined, { maximumFractionDigits: 1 })}°`;
  return (
    <div className="tilt-dial" role="slider" tabIndex={0} aria-label={label ?? t('Straighten')} aria-valuemin={-TILT_LIMIT} aria-valuemax={TILT_LIMIT} aria-valuenow={value}
      aria-valuetext={text} title={t('Drag to adjust (double-click: 0)')}
      onPointerDown={(e: RPointerEvent<HTMLDivElement>) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, v: value }; }}
      onPointerMove={(e) => { const d = drag.current; if (d) set(d.v - (e.clientX - d.x) / PX_PER_DEG); }}
      onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
      onDoubleClick={() => onChange(0)}
      onWheel={(e) => { e.stopPropagation(); set(value + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) / PX_PER_DEG / 2); }}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 1 : 0.1;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); set(value - step); }
        else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); set(value + step); }
        else if (e.key === '0') { e.stopPropagation(); onChange(0); }
      }}>
      <span className={`tilt-value${value ? ' on' : ''}`}>{label ? `${label} ` : ''}{text}</span>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        <defs>
          <linearGradient id="tilt-fade" x1="0" x2="1">
            <stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset=".18" stopColor="#fff" stopOpacity="1" />
            <stop offset=".82" stopColor="#fff" stopOpacity="1" /><stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <mask id="tilt-mask"><rect width={W} height={H} fill="url(#tilt-fade)" /></mask>
        </defs>
        <g mask="url(#tilt-mask)">{ticks}</g>
        <path d={`M${c - 4} 1h8l-4 5z`} className="tilt-caret" />
        <line x1={c} x2={c} y1={6} y2={H - 4} className="tilt-mark" />
      </svg>
    </div>
  );
}

type CropLayout = 'line' | 'two' | 'stack';
/** Gaps and paddings of a bar, from its style. */
const px = (v: string) => parseFloat(v) || 0;

/**
 * Where the crop options go, from the room there is: all on one line (Cancel / Apply at its end); the main options with
 * Cancel / Apply on the first line and the rotation under them; or, too narrow for that, Cancel / Apply on the bottom line.
 */
function useCropLayout(bar: RefObject<HTMLDivElement | null>): CropLayout {
  const [layout, setLayout] = useState<CropLayout>('two');
  useLayoutEffect(() => {
    const el = bar.current; if (!el) return;
    const box = el.closest<HTMLElement>('.ctx-band, .ctx-dock, .stage') ?? el.parentElement;
    if (!box) return;
    const measure = () => {
      const cs = getComputedStyle(el), bs = getComputedStyle(box), gap = px(cs.columnGap);
      const avail = box.clientWidth - px(bs.paddingLeft) - px(bs.paddingRight) - px(cs.paddingLeft) - px(cs.paddingRight) - 1;
      const sum = (els: Element[], g = gap) => els.reduce((w, c) => w + (c as HTMLElement).offsetWidth, 0) + g * Math.max(0, els.length - 1);
      // the row and the buttons are measured by their content: the layout may stretch them to the full width
      const inner = (c: Element | undefined) => (c ? sum([...c.children], px(getComputedStyle(c).columnGap)) : 0);
      const kids = [...el.children];
      const actions = kids.find((c) => c.classList.contains('ctx-actions'));
      const row = kids.find((c) => c.classList.contains('ctx-row'));
      const main = kids.filter((c) => c !== actions && c !== row);
      const mainW = sum(main) + (actions ? gap + inner(actions) : 0);
      const rowW = inner(row);
      const next: CropLayout = mainW + (row ? gap + rowW : 0) <= avail ? 'line' : mainW <= avail ? 'two' : 'stack';
      setLayout((l) => (l === next ? l : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure); ro.observe(box);
    return () => ro.disconnect();
  });
  return layout;
}

function CropBar({ annot, rotation }: { annot: AnnotatorApi; rotation?: CropRotation }) {
  const d = annot.cropDraft!;
  const [advanced] = useAdvanced();
  const bar = useRef<HTMLDivElement>(null);
  const layout = useCropLayout(bar);
  const [w, setW] = useState(String(Math.round(d.width)));
  const [h, setH] = useState(String(Math.round(d.height)));
  useEffect(() => { setW(String(Math.round(d.width))); setH(String(Math.round(d.height))); }, [d.width, d.height]);
  const ratio = annot.cropRatio;
  // the ratios are an advanced option: simple mode crops freely (⇧ snaps to the usual formats)
  useEffect(() => { if (!advanced && ratio.id !== 'free') annot.setCropRatio({ id: 'free', portrait: false }); }, [advanced, ratio.id, annot]);
  const portraitOk = ratio.id !== 'free' && ratio.id !== '1:1';
  const commit = (nw: string, nh: string) => { const a = Number(nw), b = Number(nh); if (a >= 1 && b >= 1) annot.setCropSize(a, b); };
  const done = (apply: boolean) => {
    if (apply && rotation && !isIdentity(rotation.values)) { rotation.onApplyCorrections(); return; }
    if (apply) annot.applyCrop(); else { annot.cancelCrop(); rotation?.onReset(); }
    annot.setTool('select');
  };
  // a double-click in the crop box applies it (annotate/useAnnotator.ts)
  const doneRef = useRef(done); doneRef.current = done;
  useEffect(() => {
    const apply = () => doneRef.current(true);
    window.addEventListener('sc-apply-crop', apply);
    return () => window.removeEventListener('sc-apply-crop', apply);
  }, []);
  return (
    <div ref={bar} className={`ctxbar crop-${layout}`} role="toolbar" aria-label={t('Crop options')}>
      {advanced && (
        <div className="ctx-group" role="radiogroup" aria-label={t('Aspect ratio')}>
          {CROP_RATIOS.map((r) => (
            <button key={r.id} type="button" role="radio" aria-checked={ratio.id === r.id} className="ctx-chip" onClick={() => annot.setCropRatio({ id: r.id, portrait: ratio.portrait })}>{t(r.label)}</button>
          ))}
        </div>
      )}
      {advanced && (
        <button type="button" role="switch" aria-checked={portraitOk && ratio.portrait} disabled={!portraitOk} className={`ctx-switch${portraitOk && ratio.portrait ? ' on' : ''}`}
          title={t('Portrait')} onClick={() => annot.setCropRatio({ ...ratio, portrait: !ratio.portrait })}><span className="adv-knob" aria-hidden="true" />{t('Portrait')}</button>
      )}
      <div className="ctx-group">
        <input className="ctx-num" inputMode="numeric" aria-label={t('Crop width')} value={w} onChange={(e) => { setW(e.target.value); commit(e.target.value, h); }}
          onKeyDown={(e) => { if (e.key === 'Enter') done(true); }} />
        <span className="ctx-cap">×</span>
        <input className="ctx-num" inputMode="numeric" aria-label={t('Crop height')} value={h} onChange={(e) => { setH(e.target.value); commit(w, e.target.value); }}
          onKeyDown={(e) => { if (e.key === 'Enter') done(true); }} />
      </div>
      {rotation?.onCropToContent && (
        <button type="button" className="ctx-btn" disabled={rotation.busy || rotation.findingContent || !isIdentity(rotation.values)}
          title={t('Trims the plain margin or the transparency around the picture')} onClick={rotation.onCropToContent}>{t('Crop to content')}</button>
      )}
      <div className="ctx-group ctx-actions">
        {annot.crop && <button type="button" className="ctx-btn" onClick={() => { rotation?.onReset(); annot.restoreCrop(); }}>{t('Restore original')}</button>}
        <button type="button" className="ctx-btn" onClick={() => done(false)}>{t('✕ Cancel')}</button>
        <button type="button" className="ctx-btn primary" disabled={rotation?.busy} title={t('Apply the crop')} onClick={() => done(true)}>{t('✓ Apply')}</button>
      </div>
      {rotation && (
        <div className="ctx-row" role="group" aria-label={t('Rotation')}>
          <div className="ctx-group">
            {(['rotateLeft', 'flipHorizontal', 'flipVertical'] as const).map((c) => (
              <button key={c} type="button" className="ctx-icon" disabled={rotation.busy}
                title={t(c === 'rotateLeft' ? 'Rotate image left' : c === 'flipHorizontal' ? 'Flip horizontal' : 'Flip vertical')}
                aria-label={t(c === 'rotateLeft' ? 'Rotate image left' : c === 'flipHorizontal' ? 'Flip horizontal' : 'Flip vertical')}
                onClick={() => rotation.onTurn(c)}><ImageCommandIcon id={c} /></button>
            ))}
          </div>
          <div className="ctx-group corr-group" role="radiogroup" aria-label={t('Corrections')}>
            {CORRECTIONS.map((c) => (
              <button key={c.id} type="button" role="radio" aria-checked={rotation.kind === c.id} className={`corr-btn${rotation.values[c.id] ? ' changed' : ''}`}
                title={`${t(c.label)}: ${t(c.hint)}`} aria-label={t(c.label)} onClick={() => rotation.onKind(c.id)}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">{c.icon}</svg>
              </button>
            ))}
          </div>
          <TiltDial value={rotation.values[rotation.kind]} label={t(CORRECTIONS.find((c) => c.id === rotation.kind)!.label)}
            onChange={(v) => rotation.onChange(rotation.kind, v)} />
          <button type="button" className="ctx-chip" disabled={isIdentity(rotation.values)} onClick={rotation.onReset}>{t('Reset')}</button>
        </div>
      )}
    </div>
  );
}

function StampLabel({ annot, stamp }: { annot: AnnotatorApi; stamp: Extract<Annotation, { kind: 'stamp' }> }) {
  const [v, setV] = useState(stamp.label ?? '');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => setV(stamp.label ?? ''), [stamp.id, stamp.label]);
  useEffect(() => {
    const focus = () => { ref.current?.focus(); ref.current?.select(); };
    window.addEventListener('sc-edit-stamp-label', focus);
    return () => window.removeEventListener('sc-edit-stamp-label', focus);
  }, []);
  const commit = () => {
    const t = v.trim();
    annot.updateSelected((a) => (a.kind === 'stamp' ? { ...a, label: t || null } : a));
  };
  return (
    <label className="ctx-group">
      <input ref={ref} className="ctx-text" aria-label={t('Text')} value={v} placeholder={t('No text')} maxLength={40} onChange={(e) => setV(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') { commit(); ref.current?.blur(); } else if (e.key === 'Escape') { setV(stamp.label ?? ''); ref.current?.blur(); } e.stopPropagation(); }} />
    </label>
  );
}

const STAMP_IDS = Object.keys(STAMPS) as StampId[];

const STEP_TIP = 'Steps always follow each other: raising the last one moves them all';

/** A step number: typed, or one less / one more (annotate/steps.ts keeps the steps consecutive). */
function StepNumber({ label, value, onSet }: { label: string; value: number; onSet(v: number): void }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  const commit = () => {
    const n = parseInt(v, 10);
    if (Number.isFinite(n) && n !== value) onSet(n); else setV(String(value));
  };
  return (
    <div className="ctx-group" role="group" aria-label={t(label)} title={t(STEP_TIP)}>
      <button type="button" className="ctx-icon" title={t('One less')} aria-label={t('One less')} disabled={value <= MIN_STEP} onClick={() => onSet(value - 1)}>
        <Svg size={16}><path d="M6 12h12" /></Svg>
      </button>
      <input className="ctx-num ctx-step" inputMode="numeric" aria-label={t(label)} value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, ''))} onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { commit(); e.currentTarget.blur(); }
          else if (e.key === 'Escape') { setV(String(value)); e.currentTarget.blur(); }
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); onSet(value + (e.key === 'ArrowUp' ? 1 : -1)); }
          e.stopPropagation();
        }} />
      <button type="button" className="ctx-icon" title={t('One more')} aria-label={t('One more')} disabled={value >= MAX_STEP} onClick={() => onSet(value + 1)}>
        <Svg size={16}><path d="M6 12h12M12 6v12" /></Svg>
      </button>
    </div>
  );
}

/** A stamp's kind (its sign and colour together): picked as icons, not as a colour. */
function StampKinds({ annot, stamps }: { annot: AnnotatorApi; stamps: Extract<Annotation, { kind: 'stamp' }>[] }) {
  const first = stamps[0];
  const defaults = new Set(STAMP_IDS.map((id) => t(STAMPS[id].label)));
  return (
    <div className="ctx-group" role="radiogroup" aria-label={t('Stamp')}>
      {STAMP_IDS.map((id) => {
        const st = STAMPS[id];
        const on = first.symbol === st.symbol && same(first.color, st.color);
        return (
          <button key={id} type="button" role="radio" aria-checked={on} className="ctx-icon ctx-stamp" title={t(st.label)} aria-label={t(st.label)}
            onClick={() => annot.updateSelected((a) => (a.kind === 'stamp'
              // a stamp still showing its default text takes the new kind's text; typed text is kept
              ? { ...a, symbol: st.symbol, color: st.color, label: a.label === null || defaults.has(a.label) ? t(st.label) : a.label }
              : a))}>
            <span className="stamp-disc" style={{ background: rgb(st.color) }} aria-hidden="true"><GlyphIcon g={STAMP_GLYPH[st.symbol]} size={13} /></span>
          </button>
        );
      })}
    </div>
  );
}

/** An image layer's opacity (10-100 %): the slider shows the value live, one undo step when the change ends. */
function ImageOpacity({ annot, image }: { annot: AnnotatorApi; image: Extract<Annotation, { kind: 'image' }> }) {
  const stored = Math.round((image.opacity ?? 1) * 100);
  const [v, setV] = useState(stored);
  useEffect(() => setV(stored), [image.id, stored]);
  const commit = () => {
    const o = Math.min(100, Math.max(10, v)) / 100;
    annot.updateSelected((a) => (a.kind === 'image' ? { ...a, opacity: o >= 1 ? undefined : o } : a));
  };
  return (
    <label className="ctx-group">
      <input type="range" className="ctx-range" min={10} max={100} step={1} value={v} aria-label={t('Opacity')} aria-valuetext={`${v} %`}
        onChange={(e) => setV(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
      <span className="ctx-cap" aria-hidden="true">{v} %</span>
    </label>
  );
}

/**
 * A spotlight's shape (`shape`: of the selected spotlights, or the tool's) and the strength of the dim layer. The picture
 * has one dim layer whatever the number of spotlights, so the strength shown is the layer's and a change goes to every
 * spotlight; without a spotlight yet, it is the strength the next one gets.
 */
function SpotlightChoices({ annot, shape }: { annot: AnnotatorApi; shape: SpotlightVariant | null }) {
  const pct = Math.round((dimLayer(annot.annotations)?.dim ?? annot.style.spotlightDim) * 100);
  const range = dimSlider(pct); // the real value, also when a file has one outside 10–90 % or off the 5 % steps
  return (
    <>
      <div className="ctx-group" role="radiogroup" aria-label={t('Shape')}>
        {(['rect', 'ellipse'] as const).map((sh) => (
          <button key={sh} type="button" role="radio" aria-checked={shape === sh} className="ctx-icon" title={t(sh === 'rect' ? 'Rectangle' : 'Ellipse')} aria-label={t(sh === 'rect' ? 'Rectangle' : 'Ellipse')}
            onClick={() => annot.setStyle({ spotlight: sh })}><GlyphIcon g={SPOTLIGHT_GLYPH[sh]} size={18} /></button>
        ))}
      </div>
      <label className="ctx-group" title={t('Dimming')}>
        <span className="ctx-cap">{t('Dimming')}</span>
        <input type="range" className="ctx-range" min={range.min} max={range.max} step={range.step} value={pct} aria-label={t('Dimming')} aria-valuetext={`${pct} %`}
          onChange={(e) => annot.setStyle({ spotlightDim: Number(e.target.value) / 100 })} />
        <span className="ctx-cap" aria-hidden="true">{pct} %</span>
      </label>
    </>
  );
}

/**
 * A magnifier's shape, zoom, line and pixels: those of the selected magnifiers (`items`), or without a selection the
 * tool's, for the next one drawn. A change of zoom resizes the bubble around its centre; the area shown stays.
 */
function MagnifierChoices({ annot, items }: { annot: AnnotatorApi; items: Magnifier[] | null }) {
  const st = annot.style;
  // one value when every selected magnifier has it, else none
  const one = <T,>(of: (m: Magnifier) => T, tool: T): T | null => (!items ? tool : items.every((m) => of(m) === of(items[0])) ? of(items[0]) : null);
  const shape = one((m) => m.shape, st.magnifier), connector = one((m) => m.connector !== false, st.magnifierConnector), pixelated = one((m) => !!m.pixelated, st.magnifierPixelated);
  // the real values, also after a corner drag; magnifiers of different zooms show their range (the handle is on the first one's)
  const zooms = items ? items.map((m) => clampZoom(m.zoom)) : [clampZoom(st.magnifierZoom)];
  const zoom = zooms[0], range = zoomSlider(zoom, ...zooms.slice(1)), shownZoom = zoomsLabel(zooms);
  const toggle = (label: string, on: boolean | null, set: (v: boolean) => void) => (
    <button type="button" role="switch" aria-checked={on === true} className={`ctx-switch${on ? ' on' : ''}`} title={t(label)} onClick={() => set(!on)}>
      <span className="adv-knob" aria-hidden="true" />{t(label)}
    </button>
  );
  return (
    <>
      <div className="ctx-group" role="radiogroup" aria-label={t('Shape')}>
        {(['ellipse', 'rect'] as const).map((sh) => (
          <button key={sh} type="button" role="radio" aria-checked={shape === sh} className="ctx-icon" title={t(sh === 'rect' ? 'Rectangle' : 'Ellipse')} aria-label={t(sh === 'rect' ? 'Rectangle' : 'Ellipse')}
            onClick={() => annot.setStyle({ magnifier: sh })}><GlyphIcon g={MAGNIFIER_GLYPH[sh]} size={18} /></button>
        ))}
      </div>
      <label className="ctx-group" title={t('Zoom')}>
        <span className="ctx-cap">{t('Zoom')}</span>
        <input type="range" className="ctx-range" min={range.min} max={range.max} step={range.step} value={zoom} aria-label={t('Zoom')} aria-valuetext={shownZoom}
          onChange={(e) => annot.setStyle({ magnifierZoom: Number(e.target.value) })} />
        <span className="ctx-cap" aria-hidden="true">{shownZoom}</span>
      </label>
      {toggle('Connecting line', connector, (v) => annot.setStyle({ magnifierConnector: v }))}
      {toggle('Sharp pixels', pixelated, (v) => annot.setStyle({ magnifierPixelated: v }))}
    </>
  );
}

/** The options of the selected elements. `simple` (simple mode): only what the left tool strip lacks (no colour, size,
 * border or delete); nothing when the selection has no such option. */
function ItemBar({ annot, items, simple = false }: { annot: AnnotatorApi; items: Annotation[]; simple?: boolean }) {
  useKeysShown(); // tooltips follow the "Show shortcuts" switch
  const kinds = new Set(items.map((a) => a.kind));
  const sizeCtx = items.map((a) => sizeContext('select', undefined, sizeSubject(a))).find((c) => c !== null) ?? null;
  const st = { ...annot.style, ...(annot.selectionStyle ?? {}) };
  const title = items.length === 1 ? t(items[0].kind === 'arrow' && items[0].head === false ? 'Line' : KIND_LABEL[items[0].kind]) : t('{n} items', { n: items.length });
  const shapes = items.some((a) => a.kind === 'rect' || a.kind === 'ellipse');
  const text = items.find((a): a is Extract<Annotation, { kind: 'text' }> => a.kind === 'text');
  const stamp = items.length === 1 && items[0].kind === 'stamp' ? items[0] : null;
  const marker = items.length === 1 && items[0].kind === 'marker' ? items[0] : null;
  const image = items.find((a): a is Extract<Annotation, { kind: 'image' }> => a.kind === 'image');
  const redaction = items.find((a): a is Extract<Annotation, { kind: 'redaction' }> => a.kind === 'redaction' && a.method !== 'solid');
  const spotlights = items.filter((a): a is Extract<Annotation, { kind: 'spotlight' }> => a.kind === 'spotlight');
  const magnifiers = items.filter((a): a is Magnifier => a.kind === 'magnifier');
  const boxes = items.filter((a) => boxShapeOf(a) !== null);
  const boxShape = boxes.length && boxes.every((a) => boxShapeOf(a) === boxShapeOf(boxes[0])) ? boxShapeOf(boxes[0]) : null;
  const stamps = items.some((a) => a.kind === 'stamp');
  if (simple && !(stamp || marker || image || redaction || text || boxes.length || stamps || spotlights.length || magnifiers.length)) return null;
  return (
    <div className="ctxbar" role="toolbar" aria-label={`${title} options`}>
      {stamp && <StampLabel annot={annot} stamp={stamp} />}
      {marker && <StepNumber label="Step number" value={marker.number} onSet={(v) => annot.setStepNumber(marker.id, v)} />}
      {image && <ImageOpacity annot={annot} image={image} />}
      {items.some((a) => a.kind === 'stamp') && <StampKinds annot={annot} stamps={items.filter((a): a is Extract<Annotation, { kind: 'stamp' }> => a.kind === 'stamp')} />}
      {!simple && [...kinds].some((k) => !NO_COLOUR.has(k)) && <Swatches label={t('Colour')} choices={PALETTE} value={st.color} onPick={(c) => c && annot.setStyle({ color: c })} />}
      {boxes.length > 0 && <BoxShapes annot={annot} value={boxShape} fill={shapes ? !!st.shapeFill : null} />}
      {text && <Swatches label={t('Background')} caption={t('Background:')} choices={TEXT_BACKGROUNDS} value={text.background}
        onPick={(c) => annot.updateSelected((a) => (a.kind === 'text' ? { ...a, background: c } : a))} />}
      {!simple && sizeCtx && <SizeChips ctx={sizeCtx} value={st.size} onPick={(size) => annot.setStyle({ size })} />}
      {!simple && [...kinds].some((k) => !NO_BORDER.has(k)) && <Swatches label={t('Border')} choices={OUTLINE_CHOICES.slice(0, 3)} value={st.outline} onPick={(c) => c && annot.setStyle({ outline: c })} />}
      {redaction && (() => {
        const round = redaction.shape === 'ellipse', erase = redaction.method === 'erase';
        const set = (patch: { shape?: 'rect' | 'ellipse'; method?: 'pixelate' | 'erase' }) =>
          annot.updateSelected((a) => (a.kind === 'redaction' && a.method !== 'solid' ? { ...a, ...patch } : a));
        const glyph = (e: boolean, r: boolean) => REDACT_GLYPH[e ? (r ? 'eraseRound' : 'erase') : (r ? 'round' : 'pixelate')];
        return (
          <>
            <div className="ctx-group" role="radiogroup" aria-label={t('Effect')}>
              {([false, true] as const).map((e) => (
                <button key={String(e)} type="button" role="radio" aria-checked={erase === e} className="ctx-icon" title={t(e ? 'Remove' : 'Pixelate')} aria-label={t(e ? 'Remove' : 'Pixelate')}
                  onClick={() => set({ method: e ? 'erase' : 'pixelate' })}><GlyphIcon g={glyph(e, round)} size={18} /></button>
              ))}
            </div>
            <div className="ctx-group" role="radiogroup" aria-label={t('Shape')}>
              {(['rect', 'ellipse'] as const).map((sh) => (
                <button key={sh} type="button" role="radio" aria-checked={(redaction.shape ?? 'rect') === sh} className="ctx-icon" title={t(sh === 'rect' ? 'Rectangle' : 'Round')} aria-label={t(sh === 'rect' ? 'Rectangle' : 'Round')}
                  onClick={() => set({ shape: sh })}><GlyphIcon g={glyph(erase, sh === 'ellipse')} size={18} /></button>
              ))}
            </div>
          </>
        );
      })()}
      {spotlights.length > 0 && <SpotlightChoices annot={annot} shape={spotlights.every((a) => a.shape === spotlights[0].shape) ? spotlights[0].shape : null} />}
      {magnifiers.length > 0 && <MagnifierChoices annot={annot} items={magnifiers} />}
      {!simple && <button type="button" className="ctx-icon danger" title={keyTip(t('Delete'), '⌫')} aria-label={t('Delete')} onClick={() => annot.deleteSelected()}><TrashIcon /></button>}
    </div>
  );
}

const SHAPE_LABEL: Record<BoxShape, string> = { roundRect: 'Rounded rectangle', rect: 'Rectangle', ellipse: 'Ellipse', highlightBox: 'Highlight box' };

/** A box's shape (rounded rectangle, rectangle, ellipse, highlight box) and, `fill` not null, outline or filled. Picking a
 * shape switches the selected boxes and the shape tool to it. */
function BoxShapes({ annot, value, fill }: { annot: AnnotatorApi; value: BoxShape | null; fill: boolean | null }) {
  return (
    <>
      <div className="ctx-group" role="radiogroup" aria-label={t('Shape')}>
        {BOX_SHAPES.map((sh) => (
          <button key={sh} type="button" role="radio" aria-checked={value === sh} className="ctx-icon" title={t(SHAPE_LABEL[sh])} aria-label={t(SHAPE_LABEL[sh])}
            onClick={() => annot.setStyle({ shape: sh })}><GlyphIcon g={SHAPE_GLYPH[sh]} size={18} /></button>
        ))}
      </div>
      {fill !== null && (
        <div className="ctx-group" role="radiogroup" aria-label={t('Fill')}>
          {(['outline', 'filled'] as const).map((f) => (
            <button key={f} type="button" role="radio" aria-checked={(f === 'filled') === fill} className="ctx-icon" title={t(f === 'filled' ? 'Filled' : 'Outline')} aria-label={t(f === 'filled' ? 'Filled' : 'Outline')}
              onClick={() => annot.setStyle({ shapeFill: f === 'filled' })}><GlyphIcon g={FILL_GLYPH[f]} size={18} /></button>
          ))}
        </div>
      )}
    </>
  );
}

/** The shape tool's shape and fill (a highlight box and a line have no fill). */
function ShapeToolChoices({ annot }: { annot: AnnotatorApi }) {
  const sh = annot.style.shape;
  return <BoxShapes annot={annot} value={sh === 'line' ? null : sh} fill={sh === 'line' || sh === 'highlightBox' ? null : annot.style.shapeFill} />;
}

interface Pos { x: number; y: number }
const GAP = 12, EDGE = 8;

/** Where a `w` x `h` bar goes in a `W` x `H` area so it covers as little of `avoid` as possible: the usual top centre
 * when it is clear, else above, below, beside the content, or the bottom. */
export function placeBar(W: number, H: number, w: number, h: number, avoid: Rect | null): Pos {
  const cx = (x: number) => Math.max(EDGE, Math.min(W - w - EDGE, x)), cy = (y: number) => Math.max(EDGE, Math.min(H - h - EDGE, y));
  const top = { x: cx((W - w) / 2), y: cy(10) };
  if (!avoid) return top;
  const a = { x: avoid.x - 6, y: avoid.y - 6, width: avoid.width + 12, height: avoid.height + 12 };
  const mx = a.x + a.width / 2, my = a.y + a.height / 2;
  const candidates: Pos[] = [
    top,
    { x: cx(mx - w / 2), y: cy(a.y - h - GAP) },
    { x: cx(mx - w / 2), y: cy(a.y + a.height + GAP) },
    { x: cx((W - w) / 2), y: cy(H - h - 10) },
    { x: cx(a.x - w - GAP), y: cy(my - h / 2) },
    { x: cx(a.x + a.width + GAP), y: cy(my - h / 2) },
  ];
  const overlap = (p: Pos) => Math.max(0, Math.min(p.x + w, a.x + a.width) - Math.max(p.x, a.x)) * Math.max(0, Math.min(p.y + h, a.y + a.height) - Math.max(p.y, a.y));
  let best = candidates[0], bestArea = overlap(best);
  for (const c of candidates) { const o = overlap(c); if (o === 0) return c; if (o < bestArea) { best = c; bestArea = o; } }
  return best;
}

/** Advanced mode: the options sit in a band above the image, as part of the background (the image makes room for them). */
function Dock({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current, stage = el?.parentElement; if (!el || !stage) return;
    const set = () => stage.style.setProperty('--dock-h', `${el.offsetHeight}px`);
    set();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(set);
    ro?.observe(el);
    return () => { ro?.disconnect(); stage.style.removeProperty('--dock-h'); };
  }, []);
  return (
    <div ref={ref} className="ctx-dock">
      <div className="ctx-dock-inner">{children}</div>
    </div>
  );
}

/** The settings new elements get from the current tool (shown in the pinned band when nothing is selected). */
function StyleBar({ annot }: { annot: AnnotatorApi }) {
  const st = annot.style, tool = annot.tool;
  const colour = tool !== 'redact' && tool !== 'crop' && tool !== 'spotlight';
  const sizeCtx = sizeContext(tool, tool === 'pen' ? st.pen : st.shape);
  const size = annot.selectionStyle?.size ?? st.size; // the text being typed may have its own
  return (
    <div className="ctxbar" role="toolbar" aria-label={t('Options')}>
      {tool === 'marker' && <StepNumber label="Next step" value={annot.nextStep} onSet={annot.setNextStep} />}
      {colour && <Swatches label={t('Colour')} choices={PALETTE} value={st.color} onPick={(c) => c && annot.setStyle({ color: c })} />}
      {tool === 'shape' && <ShapeToolChoices annot={annot} />}
      {tool === 'spotlight' && <SpotlightChoices annot={annot} shape={st.spotlight} />}
      {tool === 'magnifier' && <MagnifierChoices annot={annot} items={null} />}
      {sizeCtx && <SizeChips ctx={sizeCtx} value={size} onPick={(size) => annot.setStyle({ size })} />}
      {colour && <Swatches label={t('Border')} choices={OUTLINE_CHOICES.slice(0, 3)} value={st.outline} onPick={(c) => c && annot.setStyle({ outline: c })} />}
      {tool === 'text' && <Swatches label={t('Background')} caption={t('Background:')} choices={TEXT_BACKGROUNDS} value={annot.textBackground} onPick={(c) => annot.setTextBackground(c)} />}
    </div>
  );
}

const EyeIcon = () => <Svg size={18}><path d="M2.5 12S6 6 12 6s9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z" /><circle cx="12" cy="12" r="2.8" /></Svg>;

/** Pointer tool, nothing selected: hide the annotations to work on the picture alone, or delete them all (undoable). */
function SelectBar({ annot }: { annot: AnnotatorApi }) {
  const hidden = annot.annotationsHidden;
  const label = t(hidden ? 'Show annotations' : 'Hide annotations');
  const none = !hidden && !annot.annotations.some((a) => !isLinkNote(a));
  return (
    <div className="ctxbar" role="toolbar" aria-label={t('Options')}>
      <button type="button" className="ctx-btn" aria-pressed={hidden} disabled={none} title={label} onClick={() => annot.setAnnotationsHidden(!hidden)}>
        {hidden ? <EyeIcon /> : <EyeOffIcon size={18} />} <span className="lbl">{label}</span>
      </button>
      <button type="button" className="ctx-btn" disabled={!annot.annotations.length} title={t('Clear annotations (undoable)')} aria-label={t('Clear annotations')} onClick={annot.clear}>
        <TrashIcon size={18} /> <span className="lbl">{t('Clear annotations')}</span>
      </button>
    </div>
  );
}

/** Stamp tool, nothing selected: the item each click places, and its settings (laid out like a selection's options). */
function StampToolBar({ annot, item }: { annot: AnnotatorApi; item: PlaceItem }) {
  useKeysShown();
  const st = annot.style;
  const sizeCtx = sizeContext('stamp', undefined, item.type);
  return (
    <div className="ctxbar" role="toolbar" aria-label={t('Options')}>
      <span className="ctx-title" title={item.type === 'emoji' ? t('Emoji') : undefined}><PlaceItemIcon item={item} /></span>
      {item.type === 'stamp' && (
        <div className="ctx-group" role="radiogroup" aria-label={t('Stamp')}>
          {STAMP_IDS.map((id) => {
            const k = STAMPS[id];
            return (
              <button key={id} type="button" role="radio" aria-checked={item.stamp === id} className="ctx-icon ctx-stamp" title={t(k.label)} aria-label={t(k.label)}
                onClick={() => annot.armStamp({ type: 'stamp', stamp: id })}>
                <span className="stamp-disc" style={{ background: rgb(k.color) }} aria-hidden="true"><GlyphIcon g={STAMP_GLYPH[k.symbol]} size={13} /></span>
              </button>
            );
          })}
        </div>
      )}
      {sizeCtx && <SizeChips ctx={sizeCtx} value={st.size} onPick={(size) => annot.setStyle({ size })} />}
      <Swatches label={t('Border')} choices={OUTLINE_CHOICES.slice(0, 3)} value={st.outline} onPick={(c) => c && annot.setStyle({ outline: c })} />
    </div>
  );
}

/** The background of texts: the selected ones, the one being typed, and the next ones. */
function TextBackgroundBar({ annot, value }: { annot: AnnotatorApi; value: Color | null }) {
  return (
    <div className="ctxbar" role="toolbar" aria-label={t('Options')}>
      <Swatches label={t('Background')} caption={t('Background:')} choices={TEXT_BACKGROUNDS} value={value} onPick={(c) => annot.setTextBackground(c)} />
    </div>
  );
}

export function ContextBar({ annot, rotation, pinned = false, inBand = false, modeOptions }: {
  annot: AnnotatorApi; rotation?: CropRotation;
  /** The settings of an open image-edit mode (make transparent), shown instead of the tool's. */
  modeOptions?: ReactNode;
  /** Advanced mode: the options sit on their own line in the band above the image. */
  pinned?: boolean;
  /** Simple mode: the options sit on the line of the Advanced switch (the band above the image), as part of the background. */
  inBand?: boolean;
}) {
  const ids = new Set(annot.selectedIds);
  const items = annot.selectedIds.length ? annot.annotations.filter((a) => ids.has(a.id)) : [];
  const crop = annot.tool === 'crop' && annot.cropDraft;
  if (pinned) {
    const content = modeOptions ? modeOptions : crop ? <CropBar annot={annot} rotation={rotation} /> : items.length ? <ItemBar annot={annot} items={items} />
      : annot.tool === 'select' ? <SelectBar annot={annot} /> : annot.tool === 'stamp' && annot.stampItem ? <StampToolBar annot={annot} item={annot.stampItem} /> : <StyleBar annot={annot} />;
    return <Dock>{content}</Dock>;
  }
  if (!inBand) return null;
  const content = modeOptions ? modeOptions : crop ? <CropBar annot={annot} rotation={rotation} /> : items.length ? <ItemBar annot={annot} items={items} simple />
    : annot.tool === 'select' ? <SelectBar annot={annot} />
    : annot.tool === 'stamp' && annot.stampItem ? <StampToolBar annot={annot} item={annot.stampItem} />
    : annot.tool === 'marker' ? <div className="ctxbar" role="toolbar" aria-label={t('Options')}><StepNumber label="Next step" value={annot.nextStep} onSet={annot.setNextStep} /></div>
    : annot.tool === 'text' ? <TextBackgroundBar annot={annot} value={annot.textBackground} />
    : annot.tool === 'shape' ? <div className="ctxbar" role="toolbar" aria-label={t('Options')}><ShapeToolChoices annot={annot} /></div>
    : annot.tool === 'spotlight' ? <div className="ctxbar" role="toolbar" aria-label={t('Options')}><SpotlightChoices annot={annot} shape={annot.style.spotlight} /></div>
    : annot.tool === 'magnifier' ? <div className="ctxbar" role="toolbar" aria-label={t('Options')}><MagnifierChoices annot={annot} items={null} /></div>
    : null;
  // the crop options do not fit one line next to the switch in a narrow window: they wrap, the band grows
  return content ? <div className={`ctx-band${crop ? ' wrap' : ''}`}>{content}</div> : null;
}
