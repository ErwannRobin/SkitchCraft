import { useEffect, useState, type RefObject } from 'react';
import { t } from '../i18n';

/** "Page [3] of 12" in the status bar: type a page number and press Enter (or leave the field) to go there. */
export function PageField({ page, count, onGo, inputRef }: { page: number; count: number; onGo(page: number): void; inputRef?: RefObject<HTMLInputElement | null> }) {
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => { setDraft(null); }, [page, count]);
  const commit = () => {
    const n = Math.round(Number(draft));
    setDraft(null);
    if (draft != null && draft.trim() !== '' && Number.isFinite(n) && n !== page) onGo(Math.min(Math.max(n, 1), count));
  };
  return (
    <label className="sb-page" title={t('Go to page')}>
      <span>{t('Page')}</span>
      <input
        ref={inputRef} className="sb-page-input" type="text" inputMode="numeric" value={draft ?? String(page)} size={Math.max(2, String(count).length)}
        aria-label={t('Page number')} spellCheck={false} autoComplete="off"
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.target.value.replace(/[^0-9]/g, ''))}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); commit(); e.currentTarget.blur(); }
          else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setDraft(null); e.currentTarget.blur(); }
        }}
      />
      <span>{t('of {count}', { count })}</span>
    </label>
  );
}
