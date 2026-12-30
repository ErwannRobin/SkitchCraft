// "Redact sensitive info": what was found in the picture (annotate/sensitive.ts), outlined on it as it will look once
// hidden, and listed by type.
// Each find, or a whole type, can be switched off; nothing is hidden before "Redact" is pressed. Advanced mode also
// chooses how each group found is hidden (text, cards and keys, faces). The panel never says
// that a picture is safe: it says what was found, and asks to check the rest.
import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../i18n';
import { inOval, isWeak, methodOf, redactionsFor, SENSITIVE_KINDS, styleGroup, type SensitiveFind, type SensitiveKind, type SensitiveMethod, type SensitiveStyle } from '../annotate/sensitive';
import { AnnotationItem } from '../annotate/AnnotationItem';
import { paintOrder } from '../annotate/geometry';
import type { Fetch, ImageLayer } from '../annotate/PixelatePreview';
import type { Annotation, ImageSummary } from '../lib/types';
import type { Size, View } from '../viewer/viewport';

const KIND_LABEL: Record<SensitiveKind, string> = {
  email: 'E-mail addresses', phone: 'Phone numbers', card: 'Payment cards', iban: 'Bank accounts (IBAN)', secret: 'Keys and passwords', face: 'Faces',
};

export interface SensitiveReview {
  docId: number;
  /** null while the picture is being read. */
  finds: SensitiveFind[] | null;
  /** Faces were looked for too (where that works). */
  faces: boolean;
  /** The finds switched off. */
  off: ReadonlySet<SensitiveFind>;
  /** The find pointed at in the list (its outline stands out). */
  hot: SensitiveFind | null;
}

/**
 * The finds on the picture: those to redact as they will look, with a full outline; those switched off as they are, with
 * a dashed one. Only a preview: it is not in the annotation layer, so no export, copy or save takes it.
 */
export function SensitiveOutlines({ review, style, annotations, doc, fetchTile, view, vp }: {
  review: SensitiveReview; style: SensitiveStyle; annotations: Annotation[]; doc: ImageSummary; fetchTile: Fetch | undefined; view: View; vp: Size;
}) {
  const fetchRef = useRef(fetchTile); fetchRef.current = fetchTile;
  const layers = useMemo(() => annotations.filter((a): a is ImageLayer => a.kind === 'image'), [annotations]);
  // an id for each box, the same whatever is switched off or chosen: its last preview stays until the next one is ready
  const preview = paintOrder((review.finds ?? []).flatMap((f, i) => { let k = 0; return review.off.has(f) ? [] : redactionsFor([f], style, () => `sensitive-${i}-${k++}`); }));
  const s = view.scale, tx = vp.width / 2 - view.cx * s, ty = vp.height / 2 - view.cy * s;
  return (
    <svg className="sensitive-marks" width={vp.width} height={vp.height} aria-hidden="true">
      <g className="sensitive-preview" transform={`matrix(${s} 0 0 ${s} ${tx} ${ty})`}>
        {preview.map((a) => <AnnotationItem key={a.id} a={a} scale={s} filters={false} doc={doc} fetchRef={fetchRef} layers={layers} />)}
      </g>
      {(review.finds ?? []).flatMap((f, i) => f.boxes.map((b, k) => {
        const x = tx + b.x * s, y = ty + b.y * s, width = b.width * s, height = b.height * s;
        const outline = (className: string) => (inOval(f, style)
          ? <ellipse className={className} cx={x + width / 2} cy={y + height / 2} rx={width / 2} ry={height / 2} />
          : <rect className={className} x={x} y={y} width={width} height={height} />);
        return (
          <g key={`${i}.${k}`} className={`${review.off.has(f) ? 'off' : 'on'}${review.hot === f ? ' hot' : ''}`}>
            {outline('under')}{outline('line')}
          </g>
        );
      }))}
    </svg>
  );
}

function Check({ checked, mixed = false, label, onChange }: { checked: boolean; mixed?: boolean; label: string; onChange(on: boolean): void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = mixed; }, [mixed]);
  return <label><input ref={ref} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /><span>{label}</span></label>;
}

function Choice<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: [T, string][]; onPick(v: T): void }) {
  return (
    <div className="sensitive-choice">
      <span aria-hidden="true">{label}</span>
      <div className={`seg${options.length > 3 ? ' two' : ''}`} role="radiogroup" aria-label={label}>
        {options.map(([v, name]) => <button key={v} type="button" role="radio" aria-checked={value === v} className="seg-btn" onClick={() => onPick(v)}>{name}</button>)}
      </div>
    </div>
  );
}

const methods = (): [SensitiveMethod, string][] => [['pixelate', t('Pixelate')], ['blur', t('Blur')], ['erase', t('Blend')], ['solid', t('Solid block')]];

export function SensitivePanel({ review, style, onStyle, hasLayers, onOff, onHot, onApply, onClose }: {
  review: SensitiveReview;
  style: SensitiveStyle;
  /** Changes how the finds are hidden (advanced mode); absent: not offered. */
  onStyle?(style: SensitiveStyle): void;
  /** Pictures are inserted on this one: their text is not read. */
  hasLayers: boolean;
  onOff(off: Set<SensitiveFind>): void; onHot(f: SensitiveFind | null): void; onApply(): void; onClose(): void;
}) {
  const root = useRef<HTMLDivElement>(null);
  // the keyboard starts in the panel, and goes back to what opened it
  const [from] = useState(() => (document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null));
  useEffect(() => { root.current?.focus({ preventScroll: true }); return () => { if (from?.isConnected) from.focus({ preventScroll: true }); }; }, [from]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const { finds, off } = review;
  const set = (list: SensitiveFind[], on: boolean) => { const next = new Set(off); for (const f of list) if (on) next.delete(f); else next.add(f); onOff(next); };
  const has = (group: keyof SensitiveStyle) => !!finds?.some((f) => styleGroup(f.kind) === group);
  const count = finds ? finds.filter((f) => !off.has(f)).length : 0;
  return (
    <div ref={root} tabIndex={-1} className="sensitive-panel" role="dialog" aria-label={t('Redact sensitive info')}>
      <h2>{t('Redact sensitive info')}</h2>
      {!finds && <p role="status">{t('Reading the picture…')}</p>}
      {finds && (
        <p role="status">
          {finds.length ? t('Found: {n}. Some may be missing: check the rest of the picture yourself.', { n: finds.length })
            : t('Nothing was found. Something private can still be there: check the picture yourself.')}
          {!review.faces && ` ${t('Faces are not searched.')}`}{hasLayers && ` ${t('Inserted pictures are not searched.')}`}
        </p>
      )}
      {finds && finds.length > 0 && (
        <div className="sensitive-list">
          {SENSITIVE_KINDS.map((kind) => {
            const list = finds.filter((f) => f.kind === kind);
            if (!list.length) return null;
            const on = list.filter((f) => !off.has(f)).length, name = `${t(KIND_LABEL[kind])} (${list.length})`;
            return (
              <div key={kind} role="group" aria-label={name}>
                <div className="sensitive-kind"><Check checked={on === list.length} mixed={on > 0 && on < list.length} label={name} onChange={(v) => set(list, v)} /></div>
                <ul>
                  {list.map((f, k) => (
                    <li key={k} onPointerEnter={() => onHot(f)} onPointerLeave={() => onHot(null)} onFocus={() => onHot(f)} onBlur={() => onHot(null)}>
                      <Check checked={!off.has(f)} label={kind === 'face' ? t('Face {n}', { n: k + 1 }) : f.text} onChange={(v) => set([f], v)} />
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}
      {onStyle && has('text') && <Choice label={t('Text')} value={style.text} options={methods()} onPick={(text) => onStyle({ ...style, text })} />}
      {onStyle && has('secret') && <Choice label={t('Cards, keys and passwords')} value={style.secret} options={methods()} onPick={(secret) => onStyle({ ...style, secret })} />}
      {onStyle && has('face') && <Choice label={t('Faces')} value={style.face} options={[['ellipse', t('Oval')], ['rect', t('Rectangle')], ['solid', t('Solid block')]]} onPick={(face) => onStyle({ ...style, face })} />}
      {finds?.some((f) => f.kind !== 'face' && isWeak(methodOf(f.kind, style))) && <p>{t(onStyle ? 'Pixelated or blurred text can sometimes be recovered. Solid blocks are safer.' : 'Pixelated or blurred text can sometimes be recovered. Solid blocks (advanced mode) are safer.')}</p>}
      <div className="sensitive-actions">
        <button type="button" className="ctx-btn" onClick={onClose}>{t(finds && !finds.length ? 'Close' : 'Cancel')}</button>
        {finds && finds.length > 0 && <button type="button" className="ctx-btn primary" disabled={!count} onClick={onApply}>{t('Redact ({n})', { n: count })}</button>}
      </div>
    </div>
  );
}
