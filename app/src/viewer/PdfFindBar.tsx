import { useEffect, type RefObject } from 'react';
import { t } from '../i18n';
import { keyTip, useKeysShown } from '../ui/shortcutHints';

interface Props {
  query: string;
  onQuery(q: string): void;
  /** Matches found, and the index of the current one (-1 when none). */
  count: number;
  cursor: number;
  busy: boolean;
  onStep(dir: 1 | -1): void;
  onClose(): void;
  inputRef: RefObject<HTMLInputElement | null>;
}

const Chevron = ({ up }: { up?: boolean }) => (
  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d={up ? 'M2 6.5l3-3 3 3' : 'M2 3.5l3 3 3-3'} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

/** The small find bar at the top right of a PDF page: the query, "3 of 12", previous / next, close. */
export function PdfFindBar({ query, onQuery, count, cursor, busy, onStep, onClose, inputRef }: Props) {
  useKeysShown(); // tooltips follow the "Show shortcuts" switch
  // focused with its text selected when it opens
  useEffect(() => { inputRef.current?.focus(); inputRef.current?.select(); }, [inputRef]);
  const has = query.trim() !== '';
  const status = !has ? '' : busy && !count ? t('Searching…') : count ? t('{n} of {total}', { n: cursor + 1, total: count }) : t('No results');
  return (
    <div className="pdf-find" role="search" aria-label={t('Find in PDF')}>
      <input
        ref={inputRef} type="text" value={query} spellCheck={false} autoComplete="off" autoCapitalize="off" autoCorrect="off"
        placeholder={t('Find')} aria-label={t('Find')}
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
          else if (e.key === 'Enter') { e.preventDefault(); onStep(e.shiftKey ? -1 : 1); }
        }}
      />
      <span className={`pdf-find-count${has && !count && !busy ? ' none' : ''}`} role="status" aria-live="polite">{status}</span>
      <button type="button" className="pdf-find-btn" disabled={!count} onClick={() => onStep(-1)} aria-label={t('Previous match')} title={t('Previous match')}><Chevron up /></button>
      <button type="button" className="pdf-find-btn" disabled={!count} onClick={() => onStep(1)} aria-label={t('Next match')} title={t('Next match')}><Chevron /></button>
      <button type="button" className="pdf-find-btn" onClick={onClose} aria-label={t('Close find')} title={keyTip(t('Close'), 'Esc')}>
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 2l6 6M8 2L2 8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
      </button>
    </div>
  );
}
