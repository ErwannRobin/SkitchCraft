// "Shared links" (SkitchCraft Cloud, stage 1): the pictures published from this device, newest first, with their
// link, views and a delete button. It becomes the cloud library in stage 2. The list comes from skitchcraft.com;
// when it cannot be reached, the sheet says so and the rest of the app works as usual.
import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { CloseIcon } from '../ui/icons';
import { useModal } from '../ui/useModal';
import { cloudErrorMessage, type Publication } from '../lib/cloud';
import { formatBytes } from './fileSize';
import './session.css';

export interface SharedLinksSheetProps {
  list(): Promise<Publication[]>;
  remove(id: string): Promise<void>;
  copy(text: string): Promise<void>;
  open(url: string): void;
  /** Asks before deleting; true to go on. */
  confirmDelete(p: Publication): Promise<boolean>;
  onClose(): void;
}

type Load = { state: 'loading' } | { state: 'ready'; items: Publication[] } | { state: 'error'; message: string };

const dateOf = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
};

export function SharedLinksSheet(p: SharedLinksSheetProps) {
  const root = useRef<HTMLDivElement>(null);
  useModal(root, p.onClose);
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const { list } = p;
  const refresh = useCallback(() => {
    setLoad({ state: 'loading' });
    list().then((items) => setLoad({ state: 'ready', items }), (e) => setLoad({ state: 'error', message: cloudErrorMessage(e) }));
  }, [list]);
  useEffect(refresh, [refresh]);

  const copy = async (text: string) => {
    try { await p.copy(text); setNote(t('Link copied')); } catch { setNote(t('The link could not be copied: select it and copy it by hand.')); }
  };
  const remove = async (item: Publication) => {
    if (!(await p.confirmDelete(item))) return;
    setBusy(item.id);
    try {
      await p.remove(item.id);
      setLoad((l) => (l.state === 'ready' ? { state: 'ready', items: l.items.filter((x) => x.id !== item.id) } : l));
      setNote(t('Deleted: the link no longer works.'));
    } catch (e) { setNote(cloudErrorMessage(e)); } finally { setBusy(null); }
  };

  return (
    <div className="overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) p.onClose(); }}>
      <div ref={root} tabIndex={-1} className="sheet dlg dlg-links" role="dialog" aria-modal="true" aria-labelledby="links-title">
        <header className="sheet-head">
          <h2 id="links-title">{t('Shared links')}</h2>
          <button type="button" className="icon-btn small" onClick={p.onClose} aria-label={t('Close')}><CloseIcon /></button>
        </header>
        <div className="dlg-body">
          <p className="links-intro">{t('Pictures shared from this device. Anyone with a link can see its picture. A picture not viewed for 12 months is deleted.')}</p>
          {load.state === 'loading' && <p className="links-state" role="status">{t('Loading…')}</p>}
          {load.state === 'error' && (
            <p className="links-state" role="alert">{load.message} <button type="button" className="dlg-btn" onClick={refresh}>{t('Try again')}</button></p>
          )}
          {load.state === 'ready' && load.items.length === 0 && <p className="links-state">{t('Nothing shared from this device yet. Use Share link to publish a picture.')}</p>}
          {load.state === 'ready' && load.items.length > 0 && (
            <ul className="links-list">
              {load.items.map((x) => (
                <li key={x.id} className="links-item">
                  <img className="links-thumb" src={x.rawUrl} alt="" loading="lazy" width={64} height={48} />
                  <div className="links-text">
                    <span className="links-title">{x.title || t('Untitled')}</span>
                    <span className="links-meta">
                      {dateOf(x.createdAt)} · {t('{n} views', { n: x.views })} · {x.width} × {x.height} · {formatBytes(x.bytes)}
                      {x.status !== 'active' && ` · ${t('No longer available')}`}
                    </span>
                  </div>
                  <div className="links-actions">
                    <button type="button" className="dlg-btn" disabled={x.status !== 'active'} onClick={() => void copy(x.url)}>{t('Copy link')}</button>
                    <button type="button" className="dlg-btn" disabled={x.status !== 'active'} onClick={() => p.open(x.url)}>{t('Open')}</button>
                    <button type="button" className="dlg-btn danger" disabled={busy === x.id} onClick={() => void remove(x)}>{t('Delete')}</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {note && <p className="links-note" role="status">{note}</p>}
        </div>
      </div>
    </div>
  );
}
