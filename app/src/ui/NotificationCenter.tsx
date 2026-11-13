// Notifications of this session, grouped by type (newest type first). Each type has its display setting (Show / Mute
// / Hide); a group opens to show its notifications.
import { useEffect, useState } from 'react';
import { t } from '../i18n';
import { PolicyControl } from './Toasts';
import { clearEntries, markRead, policyOf, useNotifications, type NotifyEntry } from './notifications';

const time = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

interface Group { type: string; title: string; kind: NotifyEntry['kind']; entries: NotifyEntry[] }

export function NotificationCenter() {
  const { entries } = useNotifications();
  const [open, setOpen] = useState<Set<string>>(new Set());
  useEffect(() => { markRead(); }, [entries.length]);
  const groups: Group[] = [];
  const at = new Map<string, Group>();
  for (const e of [...entries].reverse()) {
    let g = at.get(e.type);
    if (!g) { g = { type: e.type, title: e.text, kind: e.kind, entries: [] }; at.set(e.type, g); groups.push(g); }
    g.entries.push(e);
  }
  const toggle = (type: string) => setOpen((s) => { const n = new Set(s); if (n.has(type)) n.delete(type); else n.add(type); return n; });
  return (
    <div className="notif-center">
      <div className="panel-toolbar">
        <span className="panel-count">{t('{n} notifications', { n: entries.length })}</span>
        <button type="button" className="ctx-chip" disabled={!entries.length} onClick={clearEntries}>{t('Clear all')}</button>
      </div>
      {groups.length === 0
        ? <p className="side-empty">{t('No notifications yet.')}</p>
        : (
          <ul className="notif-groups">
            {groups.map((g) => {
              const expanded = open.has(g.type), last = g.entries[0];
              return (
                <li key={g.type} className={`notif-group ${g.kind}${policyOf(g.type) !== 'show' ? ' quiet' : ''}`}>
                  <button type="button" className="notif-group-head" aria-expanded={expanded} onClick={() => toggle(g.type)}>
                    <span className="notif-chev" aria-hidden="true">{expanded ? '▾' : '▸'}</span>
                    <span className="notif-title">{t(g.title)}</span>
                    <span className="notif-badge">{g.entries.length}</span>
                    <time>{time(last.at)}</time>
                  </button>
                  <div className="notif-group-policy"><PolicyControl type={g.type} /></div>
                  {expanded && (
                    <ol className="notif-items">
                      {g.entries.map((e) => (
                        <li key={e.id}><time>{time(e.at)}</time><span>{t(e.text)}{e.detail && <small>{t(e.detail)}</small>}</span></li>
                      ))}
                    </ol>
                  )}
                </li>
              );
            })}
          </ul>
        )}
    </div>
  );
}
