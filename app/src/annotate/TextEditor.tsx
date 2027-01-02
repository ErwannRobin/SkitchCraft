import { useEffect, useRef, useState } from 'react';
import type { Size, View } from '../viewer/viewport';
import { haloText, rgba, shadowText } from './geometry';
import { lineBaseline, lineStyle, lineWidth } from './lineFont';
import { fontStack, useHandFont } from './handFont';
import { cssBaseline, measureText } from './measure';
import type { TextEditorState } from './useAnnotator';
import { t } from '../i18n';

const ACCENT = '#0a84ff';
/** A blur this soon after opening is the press that opened the editor settling focus, not the user leaving. */
const OPEN_GRACE_MS = 250;
/** WKWebView reports the Enter that confirms an IME candidate just after compositionend. */
const COMPOSE_GRACE_MS = 120;

const focusCanvas = () => requestAnimationFrame(() => document.querySelector<HTMLElement>('.canvas-wrap')?.focus({ preventScroll: true }));

export function TextEditor({ ed, view, vp, onCommit, onCancel }: {
  ed: TextEditorState; view: View; vp: Size; onCommit(s: string, key: number): void; onCancel(key: number): void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  const openedAt = useRef(0);
  const composing = useRef(false);
  const composedAt = useRef(0);
  const [val, setVal] = useState(ed.content);
  useEffect(() => {
    done.current = false; openedAt.current = performance.now(); setVal(ed.content);
    const t = ref.current; if (!t) return;
    const at = Math.min(t.value.length, ed.caret ?? t.value.length);
    const [from, to] = ed.select ? [Math.min(ed.select[0], t.value.length), Math.min(ed.select[1], t.value.length)] : [at, at];
    const focus = () => { t.focus({ preventScroll: true }); t.setSelectionRange(from, to); };
    focus();
    // WebKit and Chromium may move focus to the canvas wrapper once the opening click finishes: take it back.
    const raf = requestAnimationFrame(() => { if (document.activeElement !== t && !done.current) focus(); });
    return () => cancelAnimationFrame(raf);
  }, [ed.key, ed.content]);

  const s = view.scale, size = ed.size;
  const lines = val.split('\n');
  const line = ed.line, hand = !!ed.draft;
  useHandFont();
  const w = Math.max(size * 2, line?.box.width ?? 0, ...lines.map((l) => (line ? lineWidth(l || ' ', size, line) : measureText(l || ' ', size, hand)))) + size * 0.3;
  const o = haloText(size) * s;
  const lead = ((line ? lineBaseline(size, line) : cssBaseline(size, hand)) - 0.8 * size) * s;
  const left = (ed.at.x - view.cx) * s + vp.width / 2;
  const top = (ed.at.y - view.cy) * s + vp.height / 2 - lead;
  const halo = ed.outline.a > 0 ? rgba(ed.outline) : 'transparent';
  // a transparent color: the letters are typed as their border, with the caret in its color
  const clear = ed.color.a === 0 && !line;
  const ink = clear ? 'transparent' : rgba({ ...ed.color, a: 255 });
  const shadow = `0 ${shadowText(size) * s}px ${shadowText(size) * s}px rgba(0,0,0,.35)`;
  return (
    <textarea
      ref={ref} className="text-input" aria-label={t('Annotation text')} value={val} rows={lines.length} spellCheck={false}
      onChange={(e) => setVal(line ? e.target.value.replace(/\s*\n\s*/g, ' ') : e.target.value)}
      onCompositionStart={() => { composing.current = true; }}
      onCompositionEnd={() => { composing.current = false; composedAt.current = performance.now(); }}
      style={{
        position: 'absolute', left, top, margin: 0, padding: 0, border: 0, resize: 'none', overflow: 'hidden', whiteSpace: 'pre', minWidth: 0,
        transform: ed.rotation ? `rotate(${ed.rotation}deg)` : 'none', transformOrigin: `0px ${lead}px`,
        width: w * s, height: lines.length * 1.25 * size * s, background: !line && ed.background ? rgba(ed.background) : 'transparent', outline: `1px dashed ${ACCENT}`, outlineOffset: line ? 2 : 4,
        // a line of the page's own text keeps the page's font, weight, spacing, ink and size, with no halo or shadow: it is
        // the document's text
        ...(line ? lineStyle(line, size * s, 1.25) : { font: `bold ${size * s}px/1.25 ${fontStack(hand)}` }),
        color: ink, caretColor: clear ? halo : ink,
        ...(line ? {} : { WebkitTextStroke: `${2 * o}px ${halo}`, paintOrder: 'stroke fill', textShadow: shadow }),
        // selected text keeps its ink, halo and shadow (see `.text-input::selection`): the browser default repaints it white
        '--text-ink': ink, '--text-halo': line ? 'transparent' : halo, '--text-shadow': line ? 'none' : shadow,
      } as React.CSSProperties}
      onKeyDown={(e) => {
        e.stopPropagation();
        const ime = e.nativeEvent.isComposing || e.keyCode === 229 || composing.current || performance.now() - composedAt.current < COMPOSE_GRACE_MS;
        if (e.key === 'Enter' && (!e.shiftKey || line) && !ime) { e.preventDefault(); done.current = true; onCommit(val, ed.key); focusCanvas(); }
        else if (e.key === 'Escape') { done.current = true; onCancel(ed.key); focusCanvas(); }
      }}
      onBlur={(e) => {
        if (done.current) return;
        if (performance.now() - openedAt.current < OPEN_GRACE_MS) { e.currentTarget.focus({ preventScroll: true }); return; }
        done.current = true; onCommit(val, ed.key);
      }}
    />
  );
}
