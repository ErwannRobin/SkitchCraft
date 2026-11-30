// Notifications of this session, sorted by type: one section per type of the catalogue that has entries, in catalogue
// order. A section shows its icon, name and count, then its entries (newest first) on a vertical timeline. Time is
// printed only on the first entry and after a gap (see notifyTimeline.ts). The per-type Show / Mute / Hide icon
// buttons appear when the section is hovered or focused. Each error has a Report button that
// opens the feedback sheet on a bug report quoting it.
import { useEffect, useState, type ComponentType } from 'react';
import { t } from '../i18n';
import { BellIcon, BellOffIcon, ChevronIcon, ClearAllIcon, EyeOffIcon, SendIcon, TrashIcon } from './icons';
import { NotifyTypeIcon } from './NotifyTypeIcon';
import { POLICY_HINT, POLICY_LABEL } from './Toasts';
import { clearEntries, clearType, markRead, policiesFor, policyOf, sectionsOf, setPolicy, useNotifications, type NotifyPolicy, type NotifyType } from './notifications';
import { timelineMarkers } from './notifyTimeline';

const POLICY_ICON: Record<NotifyPolicy, ComponentType> = { show: BellIcon, mute: BellOffIcon, hide: EyeOffIcon };

/** Show / Mute / Hide as icon buttons; the pressed one is tinted. */
function PolicyIcons({ type }: { type: NotifyType }) {
  const cur = policyOf(type);
  return (
    <span className="notif-policy" role="group" aria-label={t('How to show this type of notification')}>
      {policiesFor(type).map((p) => {
        const Icon = POLICY_ICON[p];
        return (
          <button key={p} type="button" className="notif-icon-btn" aria-pressed={cur === p} title={t(POLICY_HINT[p])} aria-label={t(POLICY_LABEL[p])}
            onClick={() => setPolicy(type, p)}><Icon /></button>
        );
      })}
    </span>
  );
}

const clock = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Re-renders every 30 seconds so the relative times stay right. */
function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const h = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(h); }, []);
  return now;
}

/** `onReport`: opens the feedback sheet on a report of this error (nothing is sent yet). */
export function NotificationCenter({ onReport }: { onReport?: (text: string, detail?: string) => void } = {}) {
  const { entries } = useNotifications();
  const now = useNow();
  const [closed, setClosed] = useState<Set<NotifyType>>(new Set());
  useEffect(() => { markRead(); }, [entries.length]);
  const sections = sectionsOf(entries);
  const toggle = (type: NotifyType) => setClosed((s) => { const n = new Set(s); if (n.has(type)) n.delete(type); else n.add(type); return n; });
  return (
    <div className="notif-center">
      <div className="panel-toolbar">
        <span className="panel-count"><BellIcon size={13} />{t('{n} notifications', { n: entries.length })}</span>
        <button type="button" className="notif-icon-btn" disabled={!entries.length} onClick={clearEntries} title={t('Clear all')} aria-label={t('Clear all')}><ClearAllIcon /></button>
      </div>
      {sections.length === 0
        ? <p className="side-empty notif-empty"><BellIcon size={18} />{t('No notifications yet.')}</p>
        : (
          <ul className="notif-groups">
            {sections.map(({ info, entries: list }) => {
              const open = !closed.has(info.id);
              const policy = policyOf(info.id);
              const markers = timelineMarkers(list.map((e) => e.at), now);
              return (
                <li key={info.id} className={`notif-group ${info.id === 'error' ? 'error' : ''}${policy !== 'show' ? ' quiet' : ''}`}>
                  <button type="button" className="notif-group-head" aria-expanded={open} onClick={() => toggle(info.id)}>
                    <span className="notif-ico"><NotifyTypeIcon type={info.id} /></span>
                    <span className="notif-title">{t(info.label)}</span>
                    <span className="notif-badge">{list.length}</span>
                    {policy !== 'show' && <span className="notif-state" title={t(POLICY_HINT[policy])} aria-label={t(POLICY_LABEL[policy])}>{policy === 'mute' ? <BellOffIcon size={13} /> : <EyeOffIcon size={13} />}</span>}
                    <span className="notif-chev" aria-hidden="true"><ChevronIcon /></span>
                  </button>
                  {open && (<>
                    <ol className="notif-items">
                      {list.map((e, i) => (
                        <li key={e.id} className={e.kind === 'error' ? 'error' : undefined}>
                          {markers[i] && <time dateTime={new Date(e.at).toISOString()} title={clock(e.at)}>{markers[i]}</time>}
                          <span className="notif-text" title={clock(e.at)}>{t(e.text)}{e.detail && <small>{t(e.detail)}</small>}</span>
                          {e.kind === 'error' && onReport && (
                            <button type="button" className="notif-icon-btn notif-report" onClick={() => onReport(e.text, e.detail)}
                              title={t('Report this error to the SkitchCraft team')} aria-label={t('Report this error')}><SendIcon size={13} /></button>
                          )}
                        </li>
                      ))}
                    </ol>
                    <div className="notif-group-policy">
                      <PolicyIcons type={info.id} />
                      <button type="button" className="notif-icon-btn" onClick={() => clearType(info.id)} title={t('Clear')} aria-label={t('Clear')}><TrashIcon size={15} /></button>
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
