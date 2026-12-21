// The field that renames a picture, a folder or a tag in place (docs/ui/cloud.md §4.11): over its title in the list, in
// the preview pane or in the sidebar. Enter saves, Esc cancels, leaving the field saves. A refusal keeps the field open with the typed title, the
// service's sentence and its next step, and "Cancel" to get out.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { t } from '../../i18n';
import { cloudFixLabel, type CloudFix } from '../../lib/cloud';
import { TITLE_MAX } from './actions';

export interface RenameFieldProps {
  initial: string;
  /** The field's name and its longest text (a picture's title by default). */
  label?: string;
  maxLength?: number;
  /** What could not be done, before the reason. */
  failed?: string;
  busy: boolean;
  error: { message: string | null; fix: CloudFix | null } | null;
  className?: string;
  style?: CSSProperties;
  onCommit(text: string): void;
  onCancel(): void;
  onFix?(f: CloudFix): void;
}

export function RenameField(p: RenameFieldProps) {
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(p.initial);
  useEffect(() => { input.current?.focus({ preventScroll: true }); input.current?.select(); }, []);
  useEffect(() => { if (p.error) input.current?.focus({ preventScroll: true }); }, [p.error]);
  return (
    <div ref={box} className={`lw-rename${p.className ? ` ${p.className}` : ''}`} style={p.style}
      onMouseDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
      onBlur={(e) => {
        if (p.busy || p.error || box.current?.contains(e.relatedTarget as Node | null)) return;
        p.onCommit(text);
      }}>
      <input ref={input} className="sc-input" type="text" value={text} maxLength={p.maxLength ?? TITLE_MAX} aria-label={p.label ?? t('Title')} spellCheck={false}
        aria-invalid={p.error ? true : undefined} aria-describedby={p.error ? 'lw-rename-error' : undefined} aria-busy={p.busy || undefined} readOnly={p.busy}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') { e.preventDefault(); if (!p.busy) p.onCommit(text); } else if (e.key === 'Escape') { e.preventDefault(); p.onCancel(); }
        }} />
      {p.error && (
        <div className="lw-rename-error">
          <p id="lw-rename-error" role="alert">{p.failed ?? t('The title could not be saved.')} {p.error.message}</p>
          <div className="lw-actions">
            {p.error.fix && p.onFix && <button type="button" className="sc-btn secondary small" onClick={() => p.onFix!(p.error!.fix!)}>{cloudFixLabel(p.error.fix)}</button>}
            <button type="button" className="sc-btn secondary small" onClick={() => p.onCommit(text)}>{t('Try again')}</button>
            <button type="button" className="sc-btn quiet small" onClick={p.onCancel}>{t('Cancel')}</button>
          </div>
        </div>
      )}
    </div>
  );
}
