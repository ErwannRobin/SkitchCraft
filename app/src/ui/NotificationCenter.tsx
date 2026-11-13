// Every notification of this session, newest first, with the display policy of each type.
import { useEffect } from 'react';
import { t } from '../i18n';
import { PolicyControl } from './Toasts';
import { clearEntries, markRead, useNotifications } from './notifications';

const time = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export function NotificationCenter({ onClose }: { onClose(): void }) {
  const { entries } = useNotifications();
  useEffect(() => { markRead(); }, [entries.length]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const list = [...entries].reverse();
  return (
    <aside className="side-panel notif-center" role="dialog" aria-label={t('Notifications')}>
      <header className="side-head">
        <strong>{t('Notifications')}</strong>
        <span className="side-actions">
          <button type="button" className="ctx-chip" disabled={!entries.length} onClick={clearEntries}>{t('Clear all')}</button>
          <button type="button" className="toast-x" aria-label={t('Close')} onClick={onClose}>×</button>
        </span>
      </header>
      {list.length === 0
        ? <p className="side-empty">{t('No notifications yet.')}</p>
        : (
          <ol className="side-list">
            {list.map((e) => (
              <li key={e.id} className={`notif-row ${e.kind}`}>
                <div className="notif-main">
                  <strong>{t(e.text)}</strong>
                  {e.detail && <small>{t(e.detail)}</small>}
                </div>
                <div className="notif-meta">
                  <time>{time(e.at)}</time>
                  <PolicyControl type={e.type} />
                </div>
              </li>
            ))}
          </ol>
        )}
    </aside>
  );
}
