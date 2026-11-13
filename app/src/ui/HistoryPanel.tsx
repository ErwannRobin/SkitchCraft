// The action history: every step of the picture's undo history, the current one marked. A click moves there (undo /
// redo as many steps); the fork icon opens the picture as it was at that step in a new window.
import { useEffect } from 'react';
import { t } from '../i18n';
import { describeStep } from '../annotate/historyLog';
import type { HistoryState } from '../annotate/useAnnotator';

export const ForkIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <circle cx="6" cy="5" r="2.2" /><circle cx="6" cy="19" r="2.2" /><circle cx="18" cy="8" r="2.2" />
    <path d="M6 7.2v9.6" /><path d="M18 10.2c0 4-6 3.2-11 6.6" />
  </svg>
);

export function HistoryPanel({ states, cursor, onGo, onFork, onClose }: {
  states: HistoryState[]; cursor: number; onGo(i: number): void; onFork(i: number): void; onClose(): void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const rows = states.map((s, i) => {
    const n = i === 0 ? { text: 'Opened' } : describeStep(states[i - 1], s);
    const vars = n.vars ? Object.fromEntries(Object.entries(n.vars).map(([k, v]) => [k, typeof v === 'string' ? t(v) : v])) : undefined;
    return { i, label: t(n.text, vars) };
  });
  return (
    <aside className="side-panel history-panel" role="dialog" aria-label={t('Action history')}>
      <header className="side-head">
        <strong>{t('Action history')}</strong>
        <button type="button" className="toast-x" aria-label={t('Close')} onClick={onClose}>×</button>
      </header>
      <p className="side-note">{t('Click a step to go back to it. Changing a past step asks first: the later steps can be dropped or kept in a fork.')}</p>
      <ol className="side-list" reversed>
        {[...rows].reverse().map((r) => (
          <li key={r.i} className={`hist-row${r.i === cursor ? ' current' : ''}${r.i > cursor ? ' undone' : ''}`}>
            <button type="button" className="hist-go" aria-current={r.i === cursor ? 'step' : undefined} onClick={() => onGo(r.i)}>
              <span className="hist-dot" aria-hidden="true" />{r.label}
            </button>
            <button type="button" className="hist-fork" title={t('Fork: open this step in a new window')} aria-label={t('Fork: open this step in a new window')}
              onClick={() => onFork(r.i)}><ForkIcon /></button>
          </li>
        ))}
      </ol>
    </aside>
  );
}
