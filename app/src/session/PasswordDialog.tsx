import { useRef, useState } from 'react';
import { t } from '../i18n';
import { useModal } from '../ui/useModal';

/** Asks for the password of a protected PDF; `wrong` when the last one was refused. */
export function PasswordDialog({ name, wrong, onSubmit, onCancel }: { name: string; wrong: boolean; onSubmit(password: string): void; onCancel(): void }) {
  const root = useRef<HTMLFormElement>(null);
  const [value, setValue] = useState('');
  useModal(root, onCancel);
  return (
    <div className="overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <form ref={root} className="sheet dlg dlg-narrow" role="dialog" aria-modal="true" aria-labelledby="pw-title" onSubmit={(e) => { e.preventDefault(); if (value) onSubmit(value); }}>
        <div className="dlg-body">
          <h2 id="pw-title">{t('This PDF is protected')}</h2>
          <p className="dlg-info">{t('Enter the password to open {name}.', { name })}</p>
          <label className="dlg-field">
            <span className="dlg-label">{t('Password')}</span>
            <input className="ctx-text" type="password" value={value} autoFocus autoComplete="off" spellCheck={false} aria-invalid={wrong || undefined} onChange={(e) => setValue(e.target.value)} />
          </label>
          {wrong && <p className="dlg-note" role="alert">{t('That password is not right. Try again.')}</p>}
          <div className="dlg-actions">
            <button type="button" className="dlg-btn" onClick={onCancel}>{t('Cancel')}</button>
            <button type="submit" className="dlg-btn primary" disabled={!value}>{t('Open')}</button>
          </div>
        </div>
      </form>
    </div>
  );
}
