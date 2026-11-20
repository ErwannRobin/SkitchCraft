// A compact custom colour picker (about 220 px wide): saturation / brightness square, hue slider, hex field, live preview,
// recent custom colours and a pipette. Opaque colours only. A pick is one `onPick` call (pointer release, Enter, arrow-key
// burst or a click on a recent colour), never one per pointer move, so a selection gets a single undo step per pick.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { t } from '../i18n';
import type { Color } from '../lib/types';
import { addCustomColour, formatHex, hsvToRgb, parseHex, rgbToHsv, sameColor, useCustomColours, type Hsv } from './color';
import { Svg } from './icons';

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const DEFAULT_HSV: Hsv = { h: 210, s: 0.75, v: 0.9 };

export function PipetteIcon() {
  return (
    <Svg>
      <path d="M14.5 5.5l4 4" />
      <path d="M16 4a2.1 2.1 0 0 1 3 0l1 1a2.1 2.1 0 0 1 0 3l-2.5 2.5-4-4z" />
      <path d="M13.5 8.5L5 17l-.8 3.3a.4.4 0 0 0 .5.5L8 20l8.5-8.5" />
    </Svg>
  );
}

/** Pointer drag over an element as 0..1 coordinates; `end` fires once on release. */
function dragHandlers(drag: { current: boolean }, move: (x: number, y: number) => void, end: () => void) {
  const at = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    move(clamp01((e.clientX - r.left) / r.width), clamp01((e.clientY - r.top) / r.height));
  };
  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId); e.currentTarget.focus(); drag.current = true; at(e);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => { if (drag.current) at(e); },
    onPointerUp: (e: PointerEvent<HTMLElement>) => { if (!drag.current) return; drag.current = false; at(e); end(); },
    onPointerCancel: () => { drag.current = false; },
  };
}

interface Props {
  /** The colour in use; the picker starts from it and follows it when it changes from outside. */
  value: Color | null | undefined;
  onPick(c: Color): void;
  /** A pick that finishes the interaction (Enter, a recent colour): the host may close its popover. */
  onDone?(): void;
  /** Starts the pipette. */
  onPipette?(): void;
  autoFocus?: boolean;
}

export function ColorPicker({ value, onPick, onDone, onPipette, autoFocus = true }: Props) {
  const [hsv, setHsv] = useState<Hsv>(() => (value && value.a > 0 ? rgbToHsv(value) : DEFAULT_HSV));
  const hsvR = useRef(hsv);
  const [text, setText] = useState<string | null>(null);
  const svRef = useRef<HTMLDivElement>(null);
  const recents = useCustomColours();
  const set = (h: Hsv) => { hsvR.current = h; setHsv(h); setText(null); };
  /** A grey or black has no hue of its own: keep the one on screen. */
  const fromColor = (c: Color): Hsv => { const n = rgbToHsv(c); return n.s === 0 || n.v === 0 ? { ...n, h: hsvR.current.h } : n; };

  useEffect(() => { if (autoFocus) svRef.current?.focus({ preventScroll: true }); }, [autoFocus]);
  // follow a colour that changed from outside (pipette, another selection)
  useEffect(() => {
    if (!value || value.a === 0 || sameColor(hsvToRgb(hsvR.current), { ...value, a: 255 })) return;
    set(fromColor(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value?.r, value?.g, value?.b, value?.a]);

  const colour = hsvToRgb(hsv);
  const hex = formatHex(colour);
  const commit = (c: Color = hsvToRgb(hsvR.current)) => { addCustomColour(c); onPick(c); };

  const svDrag = useRef(false), hueDrag = useRef(false);
  const sv = dragHandlers(svDrag, (s, v) => set({ ...hsvR.current, s, v: 1 - v }), () => commit());
  const hue = dragHandlers(hueDrag, (x) => set({ ...hsvR.current, h: Math.min(359.9, x * 360) }), () => commit());

  const nudge = (e: KeyboardEvent, apply: (h: Hsv, step: number, dir: number, axis: 'x' | 'y') => Hsv, keys: Record<string, [number, 'x' | 'y']>) => {
    const k = keys[e.key]; if (!k || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault(); e.stopPropagation();
    set(apply(hsvR.current, e.shiftKey ? 10 : 1, k[0], k[1]));
  };
  /** Arrow keys move the draft; releasing the key (end of a burst) is the pick. */
  const keyUp = (e: KeyboardEvent) => { if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') { e.stopPropagation(); commit(); } };

  const hexValid = text === null || parseHex(text) !== null;
  return (
    <div className="cp" role="group" aria-label={t('Custom colour')}>
      <div ref={svRef} className="cp-sv" role="slider" tabIndex={0} aria-label={t('Saturation and brightness')}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(hsv.s * 100)} aria-valuetext={`${t('Saturation')} ${Math.round(hsv.s * 100)}%, ${t('Brightness')} ${Math.round(hsv.v * 100)}%`}
        style={{ backgroundColor: formatHex(hsvToRgb({ h: hsv.h, s: 1, v: 1 })) }} {...sv}
        onKeyDown={(e) => nudge(e, (h, st, d, ax) => (ax === 'x' ? { ...h, s: clamp01(h.s + d * st / 100) } : { ...h, v: clamp01(h.v + d * st / 100) }),
          { ArrowLeft: [-1, 'x'], ArrowRight: [1, 'x'], ArrowUp: [1, 'y'], ArrowDown: [-1, 'y'] })}
        onKeyUp={keyUp}>
        <span className="cp-knob" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: hex }} />
      </div>
      <div className="cp-hue" role="slider" tabIndex={0} aria-label={t('Hue')} aria-valuemin={0} aria-valuemax={360} aria-valuenow={Math.round(hsv.h)} aria-valuetext={`${Math.round(hsv.h)}°`} {...hue}
        onKeyDown={(e) => {
          if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); e.stopPropagation(); set({ ...hsvR.current, h: e.key === 'Home' ? 0 : 359 }); return; }
          nudge(e, (h, st, d) => ({ ...h, h: Math.min(359.9, Math.max(0, h.h + d * st)) }),
            { ArrowLeft: [-1, 'x'], ArrowDown: [-1, 'x'], ArrowRight: [1, 'x'], ArrowUp: [1, 'x'] });
        }}
        onKeyUp={keyUp}>
        <span className="cp-knob" style={{ left: `${hsv.h / 360 * 100}%`, background: formatHex(hsvToRgb({ h: hsv.h, s: 1, v: 1 })) }} />
      </div>
      <div className="cp-row">
        <span className="cp-preview" style={{ background: hex }} title={hex.toUpperCase()} aria-hidden="true" />
        <label className="cp-hex">
          <span className="cp-hex-cap">{t('Hex')}</span>
          <input type="text" value={text ?? hex.toUpperCase()} spellCheck={false} autoCapitalize="off" autoComplete="off" maxLength={7} aria-invalid={!hexValid} aria-label={t('Hex')}
            className={hexValid ? undefined : 'bad'}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => {
              setText(e.target.value);
              const c = parseHex(e.target.value);
              if (c) { const h = fromColor(c); hsvR.current = h; setHsv(h); }
            }}
            onBlur={() => setText(null)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key !== 'Enter') return;
              e.preventDefault();
              const c = parseHex(text ?? hex);
              if (!c) { setText(null); return; }
              set(fromColor(c)); commit(c); onDone?.();
            }} />
        </label>
        {onPipette && (
          <button type="button" className="cp-pipette" aria-label={t('Pick a colour from the image')} title={t('Pick a colour from the image')} onClick={onPipette}>
            <PipetteIcon />
          </button>
        )}
      </div>
      {recents.length > 0 && (
        <div className="cp-recents" role="group" aria-label={t('Recent colours')}>
          {recents.map((c) => {
            const h = formatHex(c).toUpperCase();
            return (
              <button key={h} type="button" className="cp-recent" aria-label={h} title={h} aria-pressed={sameColor(c, { ...colour, a: 255 })} style={{ background: h }}
                onClick={() => { set(fromColor(c)); commit(c); onDone?.(); }} />
            );
          })}
        </div>
      )}
    </div>
  );
}
