// The option bar of a pinned picture (PinView.tsx): its size and its opacity, two sliders with marks they snap to.
import { type KeyboardEvent, type Ref } from 'react';
import { t } from '../i18n';
import { BAR, markPosition, OPACITY_MARKS, percent, SIZE_MARKS, sliderKeyValue, sliderValue } from './pinGeometry';

/** Steps of the range input between two marks. */
const FINE = 100;

interface SliderProps {
  label: string;
  /** What is above the slider: "Size 120%". */
  caption: string;
  value: number;
  marks: readonly number[];
  /** The marks past this cannot be reached: they are dimmed. */
  max: number;
  onChange: (value: number) => void;
  inputRef?: Ref<HTMLInputElement>;
}

function MarkSlider({ label, caption, value, marks, max, onChange, inputRef }: SliderProps) {
  const last = marks.length - 1;
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const next = sliderKeyValue(value, e.key, marks, getComputedStyle(e.currentTarget).direction === 'rtl');
    if (next === null) return;
    // the pin's own keys (arrows move it) must not get this one
    e.preventDefault();
    e.stopPropagation();
    onChange(next);
  };
  return (
    <div className="pin-slider">
      <span className="pin-slider-caption" aria-hidden="true">{caption}</span>
      <input ref={inputRef} type="range" min={0} max={last * FINE} step={1} value={Math.round(markPosition(value, marks) * FINE)}
        aria-label={label} aria-valuetext={`${percent(value)}%`}
        onChange={(e) => onChange(sliderValue(Number(e.target.value) / FINE, marks))} onKeyDown={onKeyDown} />
      <div className="pin-marks" aria-hidden="true">
        {marks.map((m, i) => (
          <span key={m} className={m > max + 1e-3 ? 'pin-mark-off' : undefined} style={{ insetInlineStart: `${(i / last) * 100}%` }}>{percent(m)}</span>
        ))}
      </div>
    </div>
  );
}

export interface PinBarProps {
  id: string;
  size: number;
  maxSize: number;
  onSize: (scale: number) => void;
  /** Null: the window cannot be see-through, so it has no opacity. */
  opacity: number | null;
  onOpacity: (opacity: number) => void;
  firstRef: Ref<HTMLInputElement>;
}

export function PinBar({ id, size, maxSize, onSize, opacity, onOpacity, firstRef }: PinBarProps) {
  return (
    <div id={id} className="pin-bar" role="group" aria-label={t('Options')} style={{ height: BAR.h }}>
      <MarkSlider inputRef={firstRef} label={t('Size')} caption={t('Size {n}%', { n: percent(size) })} value={size} marks={SIZE_MARKS} max={maxSize} onChange={onSize} />
      {opacity !== null && (
        <MarkSlider label={t('Opacity')} caption={t('Opacity {n}%', { n: percent(opacity) })} value={opacity} marks={OPACITY_MARKS} max={1} onChange={onOpacity} />
      )}
    </div>
  );
}
