// "Shared links": the SkitchCraft Cloud library (issue #243). Stage 1 listed this device's pictures; from stage 2 it is
// the library of the account: sign-in by e-mail link (no password), the storage used against the plan's, and the plan
// (Free or Pro). The app shows a small preview of the newest pictures (copy, open, and open a full-sync share's
// editable file here); the whole list, with every detail and action, is the web library on skitchcraft.com, which the
// app opens already signed in (docs/decisions.md D22). The list comes from skitchcraft.com; when it cannot be reached,
// the sheet says so and the rest of the app works as usual. In the Mac App Store build (`purchases` false) it offers no
// purchase and no link to the payment pages. Every figure (storage, retention, prices) and every plan offered comes from
// the service (issue #287, C3): the sheet draws the plans it lists, and reads capabilities, never a plan's name. The
// service's notices show as banners on top (a level this version does not know shows as information).
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { t } from '../i18n';
import { CloseIcon } from '../ui/icons';
import { useModal } from '../ui/useModal';
import {
  closeNotice, cloudErrorFix, cloudErrorMessage, cloudFixLabel, currentConfig, daysText, libraryPreview, planFacts, planOffers, sizeText, thumbnailOf, visibleNotices,
  type CloudAccount, type CloudConfig, type CloudFix, type Publication,
} from '../lib/cloud';
import './session.css';

export interface SharedLinksSheetProps {
  list(): Promise<Publication[]>;
  copy(text: string): Promise<void>;
  open(url: string): void;
  /** Opens the web library (every picture, every detail and action) in the browser, signed in. */
  openWeb(): Promise<void>;
  /** Downloads a full-sync share's editable document and opens it in the app. */
  openDocument(p: Publication): Promise<void>;
  account(): Promise<CloudAccount>;
  /** The service configuration (never fails: the last good copy or the defaults). */
  config?(): Promise<CloudConfig>;
  signIn(email: string): Promise<{ request: string; code: string }>;
  /** pending | done | expired | cancelled */
  signInStatus(request: string): Promise<string>;
  cancelSignIn(request: string): Promise<void>;
  /** Asks, then signs this device out; false when the person changed their mind. */
  signOut(): Promise<boolean>;
  /** Opens a Stripe page in the browser: checkout of a plan (null: Pro) for an interval, or the customer portal (null). */
  billing(interval: 'month' | 'year' | null, plan?: string | null): Promise<void>;
  /** The next step of a refusal: update the app, reconnect this device (revoked key), or open the service's address. */
  fix?(f: CloudFix): Promise<void>;
  onClose(): void;
}

type Load = { state: 'loading' } | { state: 'ready'; items: Publication[] } | { state: 'error'; message: string; fix: CloudFix | null };
type SignIn = { state: 'idle' } | { state: 'sending' } | { state: 'waiting'; request: string; code: string; email: string } | { state: 'expired' };

const POLL_MS = 3000;

const dateOf = (iso: string | null) => {
  const d = iso ? new Date(iso) : null;
  return !d || Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
};

export function SharedLinksSheet(p: SharedLinksSheetProps) {
  const root = useRef<HTMLDivElement>(null);
  useModal(root, p.onClose);
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [account, setAccount] = useState<CloudAccount | null>(null);
  const [note, setNote] = useState<string | null>(null);
  /** The next step offered with the note (update, reconnect…). */
  const [noteFix, setNoteFix] = useState<CloudFix | null>(null);
  const say = (text: string) => { setNote(text); setNoteFix(null); };
  const [busy, setBusy] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [signIn, setSignIn] = useState<SignIn>({ state: 'idle' });
  const [paying, setPaying] = useState(false);
  const [config, setConfig] = useState<CloudConfig>(currentConfig);
  const [closed, setClosed] = useState(0);
  const { list, account: getAccount, config: getConfig } = p;

  const refresh = useCallback(() => {
    setLoad({ state: 'loading' });
    list().then((items) => setLoad({ state: 'ready', items }), (e) => setLoad({ state: 'error', message: cloudErrorMessage(e), fix: cloudErrorFix(e) }));
    getAccount().then(setAccount, () => setAccount(null));
    getConfig?.().then(setConfig, () => {});
  }, [list, getAccount, getConfig]);
  useEffect(refresh, [refresh]);

  // Back from the browser (a payment, the customer portal): the plan may have changed.
  useEffect(() => {
    if (!paying) return;
    const again = () => { getAccount().then(setAccount, () => {}); };
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, [paying, getAccount]);

  // Waiting for the e-mail link: poll until the person confirmed it on the web page.
  const { signInStatus } = p;
  useEffect(() => {
    if (signIn.state !== 'waiting') return;
    let stop = false;
    const timer = window.setInterval(() => {
      signInStatus(signIn.request).then((status) => {
        if (stop) return;
        if (status === 'done') { setSignIn({ state: 'idle' }); setNote(t('Signed in.')); setNoteFix(null); refresh(); }
        else if (status === 'expired' || status === 'cancelled') setSignIn({ state: 'expired' });
      }, () => {});
    }, POLL_MS);
    return () => { stop = true; window.clearInterval(timer); };
  }, [signIn, signInStatus, refresh]);

  const failed = (e: unknown) => { setNote(cloudErrorMessage(e)); setNoteFix(cloudErrorFix(e)); };
  const { fix: runFix } = p;
  const applyFix = async (f: CloudFix) => {
    if (!runFix) return;
    try {
      await runFix(f);
      setNote(null); setNoteFix(null);
      if (f.kind === 'reconnect') { setSignIn({ state: 'idle' }); refresh(); }
    } catch (e) { failed(e); }
  };
  const fixButton = (f: CloudFix | null) => f && runFix
    ? <button type="button" className="dlg-btn" onClick={() => void applyFix(f)}>{cloudFixLabel(f)}</button> : null;
  const copy = async (text: string) => {
    try { await p.copy(text); say(t('Link copied')); } catch { say(t('The link could not be copied: select it and copy it by hand.')); }
  };
  const openWeb = async () => {
    setBusy('web');
    try { await p.openWeb(); say(t('The full library opens in your browser.')); } catch (e) { failed(e); } finally { setBusy(null); }
  };
  const edit = async (item: Publication) => {
    setBusy(item.id);
    try { await p.openDocument(item); } catch (e) { failed(e); } finally { setBusy(null); }
  };
  const askLink = async (e: FormEvent) => {
    e.preventDefault();
    const address = email.trim();
    if (!address) return;
    setSignIn({ state: 'sending' });
    try {
      const r = await p.signIn(address);
      setSignIn({ state: 'waiting', request: r.request, code: r.code, email: address });
    } catch (err) { setSignIn({ state: 'idle' }); failed(err); }
  };
  const cancelLink = () => {
    if (signIn.state === 'waiting') void p.cancelSignIn(signIn.request).catch(() => {});
    setSignIn({ state: 'idle' });
  };
  const signOut = async () => {
    try { if (await p.signOut()) { say(t('Signed out. Pictures shared from now on start a new list on this device.')); refresh(); } } catch (e) { failed(e); }
  };
  const billing = async (interval: 'month' | 'year' | null, plan: string | null = null) => {
    try {
      await p.billing(interval, plan);
      setPaying(true);
      say(interval ? t('Finish the payment in your browser. Your plan changes here a moment later.') : t('Your subscription opens in your browser.'));
    } catch (e) { failed(e); }
  };

  const items = load.state === 'ready' ? libraryPreview(load.items) : [];
  const more = load.state === 'ready' ? load.items.length - items.length : 0;
  const a = account;
  const used = a ? Math.min(1, a.storage.used / Math.max(1, a.storage.limit)) : 0;
  const offers = a ? planOffers(a, config) : [];
  void closed; // re-read the closed notices after one is closed
  const notices = visibleNotices(config, a);

  return (
    <div className="overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) p.onClose(); }}>
      <div ref={root} tabIndex={-1} className="sheet dlg dlg-links" role="dialog" aria-modal="true" aria-labelledby="links-title">
        <header className="sheet-head">
          <h2 id="links-title">{t('Shared links')}</h2>
          <button type="button" className="icon-btn small" onClick={p.onClose} aria-label={t('Close')}><CloseIcon /></button>
        </header>
        <div className="dlg-body">
          {notices.map((n) => (
            <p key={n.id} className={`links-notice links-notice-${n.level}`} role={n.level === 'info' ? 'status' : 'alert'}>
              <span>{n.text}</span>
              {n.action && <button type="button" className="dlg-btn" onClick={() => p.open(n.action!.url)}>{n.action.label}</button>}
              <button type="button" className="icon-btn small" aria-label={t('Close')} onClick={() => { closeNotice(n.id); setClosed((x) => x + 1); }}><CloseIcon /></button>
            </p>
          ))}
          <section className="links-account" aria-label={t('Account')}>
            {a?.signedIn ? (
              <p className="links-who">
                <span>{t('Signed in as {email}', { email: a.email ?? '' })}{a.devices > 1 ? ` · ${t('{n} devices', { n: a.devices })}` : ''}</span>
                <button type="button" className="dlg-btn" onClick={() => void signOut()}>{t('Sign out')}</button>
              </p>
            ) : signIn.state === 'waiting' ? (
              <div className="links-signin" role="status">
                <p>{t('We sent a sign-in link to {email}. Open it, check that the page shows the code {code}, and confirm.', { email: signIn.email, code: signIn.code })}</p>
                <p className="links-code" aria-label={t('Code')}>{signIn.code}</p>
                <p className="links-meta">{t('Waiting for you to confirm…')} <button type="button" className="dlg-btn" onClick={cancelLink}>{t('Cancel')}</button></p>
              </div>
            ) : (
              <form className="links-signin" onSubmit={(e) => void askLink(e)}>
                <p>{signIn.state === 'expired' ? t('The sign-in link expired. Ask for a new one.') : t('Sign in to see your pictures from every device, and to move to Pro.')}</p>
                <div className="links-row">
                  <input type="email" required autoComplete="email" placeholder={t('E-mail address')} aria-label={t('E-mail address')} value={email}
                    onChange={(e) => setEmail(e.target.value)} disabled={signIn.state === 'sending'} />
                  <button type="submit" className="dlg-btn primary" disabled={signIn.state === 'sending'}>{t('Send sign-in link')}</button>
                </div>
              </form>
            )}
            {a && (
              <div className="links-plan">
                <p className="links-row">
                  <strong>{a.planLabel}</strong>
                  <span className="links-meta">{a.storage.limit > 0
                    ? t('{used} of {limit} used', { used: sizeText(a.storage.used), limit: sizeText(a.storage.limit) })
                    : t('{used} used', { used: sizeText(a.storage.used) })}</span>
                </p>
                {a.storage.limit > 0 && <progress className="links-storage" max={1} value={used} aria-label={t('Storage used')} />}
                {a.planRank > 0 && a.subscription?.periodEnd && (
                  <p className="links-meta">{a.subscription.cancelAtPeriodEnd
                    ? t('{plan} ends on {date}.', { plan: a.planLabel, date: dateOf(a.subscription.periodEnd) })
                    : t('Renews on {date}.', { date: dateOf(a.subscription.periodEnd) })}</p>
                )}
                {a.stripPending > 0 && !a.watermark && <p className="links-meta" role="status">{t('Removing the strip from {n} pictures…', { n: a.stripPending })}</p>}
                {(a.watermark || a.retentionDays !== null) && (
                  <p className="links-meta">
                    {a.watermark ? t('New pictures get a thin “Made with SkitchCraft” strip under them.') : ''}
                    {a.watermark && a.retentionDays !== null ? ' ' : ''}
                    {a.retentionDays !== null ? t('A picture not viewed for {time} is deleted.', { time: daysText(a.retentionDays) }) : ''}
                  </p>
                )}
                {a.storage.over && (
                  <p className="links-warn" role="alert">{a.storage.graceUntil
                    ? t('You use more than the Free storage. You can share until {date}; then delete pictures or move to Pro to share new ones. Nothing is deleted.', { date: dateOf(a.storage.graceUntil) })
                    : t('You use more than the Free storage. Delete pictures or move to Pro to share new ones. Nothing is deleted.')}</p>
                )}
                {offers.map((o) => (
                  <div key={o.id ?? 'default'} className="links-row links-upgrade">
                    <span><strong>{o.label}</strong>{planFacts(o).map((f) => ` ${f}`).join('')}</span>
                    {a.signedIn && <>
                      <button type="button" className="dlg-btn primary" onClick={() => void billing('month', o.id)}>{t('{plan} monthly · {price}', { plan: o.label, price: o.prices.month })}</button>
                      <button type="button" className="dlg-btn primary" onClick={() => void billing('year', o.id)}>{t('{plan} yearly · {price}', { plan: o.label, price: o.prices.year })}</button>
                    </>}
                  </div>
                ))}
                {offers.length > 0 && !a.signedIn && <p className="links-meta">{t('Sign in to choose a plan.')}</p>}
                {a.purchases && a.signedIn && a.subscription && (
                  <p><button type="button" className="dlg-btn" onClick={() => void billing(null)}>{t('Manage subscription')}</button></p>
                )}
              </div>
            )}
          </section>

          <div className="links-row links-tools">
            <h3 className="links-recent">{t('Recent links')}</h3>
            <button type="button" className="dlg-btn primary" disabled={busy === 'web' || load.state !== 'ready' || load.items.length === 0} onClick={() => void openWeb()}>{t('Open the full library')}</button>
          </div>
          {load.state === 'loading' && <p className="links-state" role="status">{t('Loading…')}</p>}
          {load.state === 'error' && (
            <p className="links-state" role="alert">{load.message} {fixButton(load.fix) ?? <button type="button" className="dlg-btn" onClick={refresh}>{t('Try again')}</button>}</p>
          )}
          {load.state === 'ready' && load.items.length === 0 && <p className="links-state">{t('Nothing shared yet. Use Share link to publish a picture.')}</p>}

          {items.length > 0 && (
            <ul className="links-grid">
              {items.map((x) => (
                <li key={x.id} className="links-card">
                  {thumbnailOf(x) ? <img className="links-thumb" src={thumbnailOf(x)!} alt="" loading="lazy" /> : <span className="links-thumb links-thumb-generic" aria-hidden="true" />}
                  <span className="links-title" title={x.title}>{x.title || t('Untitled')}</span>
                  <span className="links-meta">
                    {dateOf(x.createdAt)} · {t('{n} views', { n: x.views })}
                    {x.editable && ` · ${t('Full sync')}`}
                  </span>
                  <div className="links-actions">
                    <button type="button" className="dlg-btn" onClick={() => void copy(x.url)}>{t('Copy link')}</button>
                    <button type="button" className="dlg-btn" onClick={() => p.open(x.url)}>{t('Open')}</button>
                    {x.editable && (
                      <button type="button" className="dlg-btn" disabled={busy === x.id} title={t('Download the editable file and open it here')} onClick={() => void edit(x)}>{t('Edit')}</button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {more > 0 && <p className="links-state">{t('{n} more in the full library on skitchcraft.com.', { n: more })}</p>}
          <p className="links-intro">{t('Anyone with a link can see its picture. The full library lists every picture with its details, and lets you rename, delete and download them. Editable files of full-sync links are private to you.')}</p>
          {note && <p className="links-note" role="status">{note}{noteFix && runFix && <> {fixButton(noteFix)}</>}</p>}
        </div>
      </div>
    </div>
  );
}
