// Notifications of this session, sorted by type: one section per type of the catalogue that has entries, in catalogue
// order. A section shows its icon, name, count and the time of its newest entry, then its entries, newest first.
import { useEffect, useState } from 'react';
import { t } from '../i18n';
import { ChevronIcon } from './icons';
import { NotifyTypeIcon } from './NotifyTypeIcon';
import { PolicyControl } from './Toasts';
import { clearEntries, clearType, markRead, policyOf, relativeTime, sectionsOf, useNotifications, type NotifyType } from './notifications';

const clock = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Re-renders every 30 seconds so the relative times stay right. */
function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const h = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(h); }, []);
  return now;
}

export function NotificationCenter() {
  const { entries } = useNotifications();
  const now = useNow();
  const [closed, setClosed] = useState<Set<NotifyType>>(new Set());
  useEffect(() => { markRead(); }, [entries.length]);
  const sections = sectionsOf(entries);
  const toggle = (type: NotifyType) => setClosed((s) => { const n = new Set(s); if (n.has(type)) n.delete(type); else n.add(type); return n; });
  return (
    <div className="notif-center">
      <div className="panel-toolbar">
        <span className="panel-count">{t('{n} notifications', { n: entries.length })}</span>
        <button type="button" className="ctx-chip" disabled={!entries.length} onClick={clearEntries}>{t('Clear all')}</button>
      </div>
      {sections.length === 0
        ? <p className="side-empty">{t('No notifications yet.')}</p>
        : (
          <ul className="notif-groups">
            {sections.map(({ info, entries: list }) => {
              const open = !closed.has(info.id);
              return (
                <li key={info.id} className={`notif-group ${info.id === 'error' ? 'error' : ''}${policyOf(info.id) !== 'show' ? ' quiet' : ''}`}>
                  <button type="button" className="notif-group-head" aria-expanded={open} onClick={() => toggle(info.id)}>
                    <span className="notif-ico"><NotifyTypeIcon type={info.id} /></span>
                    <span className="notif-title">{t(info.label)}</span>
                    <span className="notif-badge">{list.length}</span>
                    {list.length > 1 && <time dateTime={new Date(list[0].at).toISOString()} title={clock(list[0].at)}>{relativeTime(list[0].at, now)}</time>}
                    <span className="notif-chev" aria-hidden="true"><ChevronIcon /></span>
                  </button>
                  {open && (<>
                    <ol className="notif-items">
                      {list.map((e) => (
                        <li key={e.id}>
                          <span>{t(e.text)}{e.detail && <small>{t(e.detail)}</small>}</span>
                          <time dateTime={new Date(e.at).toISOString()} title={clock(e.at)}>{relativeTime(e.at, now)}</time>
                        </li>
                      ))}
                    </ol>
                    <div className="notif-group-policy">
                      <PolicyControl type={info.id} />
                      <button type="button" className="ctx-chip" onClick={() => clearType(info.id)}>{t('Clear')}</button>
                    </div>
                  </>)}
                </li>
              );
            })}
          </ul>
        )}
    </div>
  );
}
