// The account panel (issue #287 §3.7, mock-up docs/mockups/cloud/account-panel.html), drawn from its props with no
// effects (AccountSheet runs it): the account, the plan with the storage meter, the devices, and the deletion alone at
// the end; and the questions it asks (sign out, disconnect a device, delete the account in two steps). Where purchases
// are off (the Mac App Store build, D21) it names no plan to buy. Every figure comes from the service (C3).
import type { ReactNode } from 'react';
import { t } from '../../i18n';
import { cloudFixLabel, type CloudAccount, type CloudConfig, type CloudDevice, type CloudFix, type CloudNotice } from '../../lib/cloud';
import { textDirection } from '../FirstShareSheet';
import { CloseIcon, ErrorIcon, OfflineIcon, ProIcon, RetryIcon, TrashIcon } from '../library/icons';
import { dayText, planStatus } from '../plans/planModel';
import { storageMeter } from './accountModel';
import { DeviceIcon, InfoIcon } from './icons';

export interface Problem { message: string; fix: CloudFix | null }

/** A sheet of the account: its title, the body and the buttons. */
export function Sheet({ title, busy, wide, foot, onClose, children }: { title: string; busy?: boolean; wide?: boolean; foot?: ReactNode; onClose(): void; children: ReactNode }) {
  return (
    <div className={`sc-sheet ac-sheet${wide ? ' wide' : ''}`} dir={textDirection()} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="account-title" aria-busy={busy || undefined}>
      <header className="sc-sheet-head">
        <h2 id="account-title">{title}</h2>
        <button type="button" className="sc-close" aria-label={t('Close')} onClick={onClose}><CloseIcon /></button>
      </header>
      <div className="sc-sheet-body">{children}</div>
      {foot && <footer className="sc-sheet-foot">{foot}</footer>}
    </div>
  );
}

/** A refusal, with its next step when the service offers one. */
export const ProblemBanner = ({ problem, onFix }: { problem: Problem | null; onFix?(f: CloudFix): void }) => problem && (
  <div className="sc-banner danger" role="alert">
    <ErrorIcon />
    <div className="sc-grow"><p>{problem.message}</p></div>
    {problem.fix && onFix && <button type="button" className="sc-btn quiet small" onClick={() => onFix(problem.fix!)}>{cloudFixLabel(problem.fix)}</button>}
  </div>
);

/** The notices of the service (5.3 I); a level this version does not know came as information. */
export const Notices = ({ notices, onOpen, onDismiss }: { notices: readonly CloudNotice[]; onOpen(url: string): void; onDismiss(id: string): void }) => notices.map((n) => (
  <div key={n.id} className={`sc-banner ${n.level === 'error' ? 'danger' : n.level === 'warning' ? 'warning' : ''}`} role={n.level === 'error' ? 'alert' : 'status'}>
    {n.level === 'info' ? <InfoIcon /> : <ErrorIcon />}
    <div className="sc-grow"><p>{n.text}</p></div>
    {n.action && <button type="button" className="sc-btn quiet small" onClick={() => onOpen(n.action!.url)}>{n.action.label}</button>}
    <button type="button" className="sc-close" aria-label={t('Close')} onClick={() => onDismiss(n.id)}><CloseIcon /></button>
  </div>
));

export interface AccountPanelProps {
  account: CloudAccount;
  /** Null: the service does not list them (an older one). */
  devices: CloudDevice[] | null;
  config: CloudConfig;
  online: boolean;
  /** The last known account, not a fresh answer. */
  stale: boolean;
  problem: Problem | null;
  notices: readonly CloudNotice[];
  /** Said politely after an action ("Device disconnected"). */
  message: string;
  onFix?(f: CloudFix): void;
  onNotice(url: string): void;
  onDismiss(id: string): void;
  onSignOut(): void;
  onPlans(): void;
  onManage(): void;
  onFreeUp(): void;
  onWeb(): void;
  onDisconnect(d: CloudDevice): void;
  onDelete(): void;
  onClose(): void;
}

export const deviceName = (d: CloudDevice) => d.label || t('Device');

export function AccountPanel(p: AccountPanelProps) {
  const a = p.account;
  const off = p.stale || !p.online;
  const status = planStatus(a);
  const manage = a.purchases && !!a.subscription;
  const m = storageMeter(a, p.config);
  /** An action that needs the service: said as disabled, and still reachable, when offline. */
  const needs = (run: () => void) => ({ 'aria-disabled': off || undefined, onClick: () => { if (!off) run(); } });
  return (
    <Sheet title={t('Account')} wide onClose={p.onClose}>
      <Notices notices={p.notices} onOpen={p.onNotice} onDismiss={p.onDismiss} />
      {off && <div className="sc-banner warning" role="status"><OfflineIcon /><div className="sc-grow"><p>{t('You are offline. This is what we knew last time.')}</p></div></div>}
      <ProblemBanner problem={p.problem} onFix={p.onFix} />
      {status?.kind === 'past_due' && (
        <div className="sc-banner danger" role="alert">
          <ErrorIcon />
          <div className="sc-grow"><p>{t('Your last payment did not go through.')}</p><p>{t('Update your card to keep {plan}.', { plan: a.planLabel })}</p></div>
          {manage && <button type="button" className="sc-btn secondary small" {...needs(p.onManage)}>{t('Update your card')}</button>}
        </div>
      )}

      <section className="ac-card" aria-labelledby="ac-account">
        <h3 id="ac-account">{t('Account')}</h3>
        <div className="ac-row">
          <span className="sc-grow ac-strong ac-email">{a.email ?? ''}</span>
          <button type="button" className="sc-btn secondary small" data-act="signout" onClick={p.onSignOut}>{t('Sign out')}</button>
        </div>
      </section>

      <section className="ac-card" aria-labelledby="ac-plan">
        <h3 id="ac-plan">{t('Plan')}</h3>
        <div className="ac-row">
          <span className={`sc-chip${a.planRank > 0 ? ' accent' : ''}`}>{a.planRank > 0 && <ProIcon />}<span>{a.planLabel}</span></span>
          {status?.kind === 'renews' && <span className="ac-muted">{t('Renews on {date}', { date: dayText(status.date) })}</span>}
          {status?.kind === 'ends' && <span className="ac-muted">{t('Ends on {date}', { date: dayText(status.date) })}</span>}
          <span className="sc-grow" />
          {!m.act && <button type="button" className="sc-btn quiet link small" {...needs(p.onPlans)}>{t('See plans')}</button>}
          {manage && status?.kind !== 'past_due' && <button type="button" className="sc-btn secondary small" {...needs(p.onManage)}>{t('Manage subscription')}</button>}
        </div>
        <div className={`ac-meter ${m.tone}`}>
          <div className="ac-meter-top"><b>{t('Storage')}</b>{m.state && <span className="ac-meter-state"><ErrorIcon size={14} />{m.state}</span>}</div>
          {m.percent !== null && (
            <div className="ac-bar" role="meter" aria-label={t('Storage')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={m.percent} aria-valuetext={m.state ? `${m.figures} · ${m.state}` : m.figures}>
              <i style={{ width: `${m.percent}%` }} />
            </div>
          )}
          <span className="ac-figures">{m.figures}</span>
          {m.hint && <p className="ac-muted">{m.hint}</p>}
          {m.act && (
            <div className="ac-row">
              <button type="button" className="sc-btn secondary small" {...needs(p.onFreeUp)}>{t('Free up space')}</button>
              <button type="button" className="sc-btn quiet link small" {...needs(p.onPlans)}>{t('See plans')}</button>
            </div>
          )}
        </div>
        {a.stripPending > 0 && !a.watermark && <p className="ac-muted" role="status">{t('Removing the strip from {n} pictures…', { n: a.stripPending })}</p>}
      </section>

      {(p.devices ? p.devices.length > 0 : a.devices > 1) && (
        <section className="ac-card" aria-labelledby="ac-devices">
          <h3 id="ac-devices">{t('Devices')}</h3>
          {p.devices ? (
            <ul className="ac-list">
              {p.devices.map((d) => (
                <li key={d.id}>
                  <DeviceIcon size={20} />
                  <div className="sc-grow">
                    <div className="ac-strong" id={`ac-device-${d.id}`}>{deviceName(d)}</div>
                    <div className="ac-caption">{d.current ? t('This device') : d.lastUsedAt ? t('Last used {date}', { date: dayText(d.lastUsedAt) }) : ''}</div>
                  </div>
                  {!d.current && <button type="button" className="sc-btn quiet small" id={`ac-disconnect-${d.id}`} aria-labelledby={`ac-disconnect-${d.id} ac-device-${d.id}`} data-act={`device-${d.id}`} {...needs(() => p.onDisconnect(d))}>{t('Disconnect')}</button>}
                </li>
              ))}
            </ul>
          ) : <p className="ac-muted">{t('{n} devices', { n: a.devices })}</p>}
        </section>
      )}

      <div className="ac-row">
        <button type="button" className="sc-btn quiet link small" {...needs(p.onWeb)}>{t('Open the library on the web')}</button>
        <span className="sc-grow" />
        <button type="button" className="sc-btn quiet danger small" data-act="delete" {...needs(p.onDelete)}><TrashIcon /><span>{t('Delete account')}</span></button>
      </div>
      <p className="sc-visually-hidden" role="status">{p.message}</p>
    </Sheet>
  );
}

/** Before the first answer: blocks the size of the content, after a moment. */
export const AccountLoading = ({ skeleton, onClose }: { skeleton: boolean; onClose(): void }) => (
  <Sheet title={t('Account')} wide busy onClose={onClose}>
    <div className="ac-loading" role="status">
      {skeleton && [64, 128, 104].map((h) => <div key={h} className="sc-skel" style={{ height: h }} aria-hidden="true" />)}
      <span className="sc-visually-hidden">{t('Loading…')}</span>
    </div>
  </Sheet>
);

export interface AccountErrorProps {
  problem: Problem;
  offline: boolean;
  /** The address of the last known account: signing out still works, it is local. Null: not known to be signed in. */
  email: string | null;
  onFix?(f: CloudFix): void;
  onRetry(): void;
  onSignOut(): void;
  onClose(): void;
}
export const AccountError = (p: AccountErrorProps) => (
  <Sheet title={t('Account')} wide onClose={p.onClose}>
    <div className={`sc-banner ${p.offline ? 'warning' : 'danger'}`} role="alert">
      {p.offline ? <OfflineIcon /> : <ErrorIcon />}
      <div className="sc-grow"><p>{t('Your account could not be loaded.')}</p><p>{p.offline ? t('Check your connection, then try again.') : p.problem.message}</p></div>
      {p.problem.fix && p.onFix
        ? <button type="button" className="sc-btn quiet small" onClick={() => p.onFix!(p.problem.fix!)}>{cloudFixLabel(p.problem.fix)}</button>
        : <button type="button" className="sc-btn quiet small" onClick={p.onRetry}><RetryIcon /><span>{t('Try again')}</span></button>}
    </div>
    {p.email && (
      <section className="ac-card" aria-labelledby="ac-account">
        <h3 id="ac-account">{t('Account')}</h3>
        <div className="ac-row">
          <span className="sc-grow ac-strong ac-email">{p.email}</span>
          <button type="button" className="sc-btn secondary small" data-act="signout" onClick={p.onSignOut}>{t('Sign out')}</button>
        </div>
      </section>
    )}
  </Sheet>
);

// ---------- The questions ----------

interface QuestionProps { busy: boolean; problem: Problem | null; onCancel(): void; onConfirm(): void }

export const SignOutQuestion = (p: QuestionProps) => (
  <Sheet title={t('Sign out of this device?')} busy={p.busy} onClose={p.onCancel} foot={<>
    <span className="sc-grow" />
    <button type="button" className="sc-btn quiet" data-focus onClick={p.onCancel}>{t('Cancel')}</button>
    <button type="button" className="sc-btn primary" aria-disabled={p.busy || undefined} onClick={() => { if (!p.busy) p.onConfirm(); }}>{t('Sign out')}</button>
  </>}>
    <ProblemBanner problem={p.problem} />
    <p className="ac-text">{t('Your pictures and links stay in your account. This device stops showing them until you sign in again.')}</p>
  </Sheet>
);

export const DisconnectQuestion = (p: QuestionProps & { device: CloudDevice }) => (
  <Sheet title={t('Disconnect this device: {device}?', { device: deviceName(p.device) })} busy={p.busy} onClose={p.onCancel} foot={<>
    <span className="sc-grow" />
    <button type="button" className="sc-btn quiet" data-focus onClick={p.onCancel}>{t('Cancel')}</button>
    <button type="button" className="sc-btn primary" aria-disabled={p.busy || undefined} onClick={() => { if (!p.busy) p.onConfirm(); }}>{t('Disconnect')}</button>
  </>}>
    <ProblemBanner problem={p.problem} />
    <p className="ac-text">{t('SkitchCraft on it asks to sign in again. Its pictures stay in your account.')}</p>
  </Sheet>
);

/** First ask: what is erased, when, and the subscription that ends. */
export const DeleteFacts = ({ account: a, onCancel, onContinue }: { account: CloudAccount; onCancel(): void; onContinue(): void }) => (
  <Sheet title={t('Delete your account?')} onClose={onCancel} foot={<>
    <span className="sc-grow" />
    <button type="button" className="sc-btn quiet" data-focus onClick={onCancel}>{t('Cancel')}</button>
    <button type="button" className="sc-btn secondary" onClick={onContinue}>{t('Continue')}</button>
  </>}>
    <p className="ac-text">{t('This erases, for good:')}</p>
    <ul className="ac-facts">
      <li>{t('Your {n} pictures, their links and editable copies', { n: a.storage.count })}</li>
      <li>{t('Your folders and tags')}</li>
      {a.subscription && a.subscription.status !== 'canceled' && <li>{t('Your subscription, which ends today')}</li>}
    </ul>
    <p className="ac-muted">{t('Links stop working at once. Copies in our backups are erased within 30 days.')}</p>
  </Sheet>
);

export interface DeleteConfirmProps extends QuestionProps { email: string; typed: string; onType(text: string): void }
/** Second ask: the address typed turns the button on. */
export function DeleteConfirm(p: DeleteConfirmProps) {
  const matches = p.email !== '' && p.typed.trim().toLowerCase() === p.email.toLowerCase();
  const on = matches && !p.busy;
  return (
    <Sheet title={t('Delete your account?')} busy={p.busy} onClose={p.onCancel} foot={<>
      <span className="sc-grow" />
      <button type="button" className="sc-btn quiet" onClick={p.onCancel}>{t('Cancel')}</button>
      <button type="submit" form="ac-delete" className="sc-btn danger-fill" aria-disabled={!on || undefined}>{p.busy && <span className="ac-spin" aria-hidden="true" />}<span>{t('Delete my account')}</span></button>
    </>}>
      <ProblemBanner problem={p.problem} />
      <form id="ac-delete" className="ac-field" noValidate onSubmit={(e) => { e.preventDefault(); if (on) p.onConfirm(); }}>
        <label htmlFor="ac-delete-email">{t('Type your e-mail address to confirm')}</label>
        <input id="ac-delete-email" className="sc-input" type="email" autoComplete="off" spellCheck={false} dir="ltr" data-focus aria-describedby="ac-delete-hint" readOnly={p.busy} value={p.typed} onChange={(e) => p.onType(e.target.value)} />
        <p id="ac-delete-hint" className="ac-caption"><bdi>{p.email}</bdi></p>
      </form>
    </Sheet>
  );
}

export const AccountDeleted = ({ onClose }: { onClose(): void }) => (
  <Sheet title={t('Account deleted')} onClose={onClose} foot={<><span className="sc-grow" /><button type="button" className="sc-btn primary" data-focus onClick={onClose}>{t('Done')}</button></>}>
    <p className="ac-text" role="status">{t('Your account is deleted. Copies in our backups are erased within 30 days.')}</p>
  </Sheet>
);
