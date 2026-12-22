// The plan sheet (issue #287 §3.8, docs/ui/cloud.md §4.9, mock-up docs/mockups/cloud/plan-sheet.html): the service's
// plans side by side, the period switch with the saving of a year, a short FAQ; then the checkout in the browser
// ("Waiting for the payment", asked again until the plan changes), the celebration with the strip removal going down,
// the state of a paid plan (renews, ends, payment failed) with "Manage subscription", and the leaving timeline. Where
// purchases are off (the Mac App Store build, D21) it shows the plans and the account's state only: no price, no button.

import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { t } from '../../i18n';
import { useModal } from '../../ui/useModal';
import { cloudErrorMessage, DEFAULT_CONFIG, type CloudAccount, type CloudConfig } from '../../lib/cloud';
import { textDirection, useOnline } from '../FirstShareSheet';
import { CheckIcon, CloseIcon, ErrorIcon, OfflineIcon, ProIcon, RetryIcon } from '../library/icons';
import {
  CHECKOUT_POLL_MAX_MS, CHECKOUT_POLL_MS, checkoutDone, dayText, leavingSteps, periodSaving, planCards, planFaq, planStatus, savingText,
  stripProgress, type Period,
} from './planModel';
import '../cloud.css';
import './plans.css';

export type PlanSheetState =
  | { kind: 'loading'; skeleton: boolean }
  | { kind: 'error'; offline: boolean }
  | { kind: 'plans' }
  | { kind: 'waiting'; plan: string | null; period: Period }
  | { kind: 'celebrate'; startPending: number }
  | { kind: 'leaving' };

export interface PlanSheetViewProps {
  state: PlanSheetState;
  account: CloudAccount | null;
  config: CloudConfig;
  period: Period;
  online: boolean;
  /** A billing page could not be opened: the reason, shown over the cards. */
  problem: string | null;
  onPeriod(p: Period): void;
  onBuy(plan: string | null): void;
  onSignIn(): void;
  /** The Stripe customer portal ("Manage subscription", "Update your card", "Keep Pro"). */
  onManage(): void;
  onReopen(): void;
  onStopWaiting(): void;
  onLeaving(): void;
  onBack(): void;
  onRetry(): void;
  onClose(): void;
}

const PERIODS: Period[] = ['month', 'year'];

/** The sheet as it looks in each state (no effects: PlanSheet runs it). */
export function PlanSheetView(p: PlanSheetViewProps) {
  const s = p.state, a = p.account;
  const head = (title: string) => (
    <header className="sc-sheet-head">
      <h2 id="plans-title">{title}</h2>
      <button type="button" className="sc-close" aria-label={t('Close')} onClick={p.onClose}><CloseIcon /></button>
    </header>
  );
  const wrap = (title: string, body: ReactNode, foot?: ReactNode) => (
    <div className="sc-sheet pl-sheet" dir={textDirection()} role="dialog" aria-modal="true" aria-labelledby="plans-title" aria-busy={s.kind === 'loading' || undefined}>
      {head(title)}
      <div className="sc-sheet-body">{body}</div>
      {foot && <footer className="sc-sheet-foot">{foot}</footer>}
    </div>
  );

  if (s.kind === 'loading') {
    return wrap(t('SkitchCraft Cloud plans'), (
      <div className="pl-loading" role="status">
        {s.skeleton && <div className="pl-cards" aria-hidden="true">{[0, 1].map((i) => <div key={i} className="pl-card sc-skel pl-skel" />)}</div>}
        <span className="sc-visually-hidden">{t('Loading…')}</span>
      </div>
    ));
  }
  if (s.kind === 'error' || !a) {
    const offline = s.kind === 'error' ? s.offline || !p.online : !p.online;
    return wrap(t('SkitchCraft Cloud plans'), (
      <div className={`sc-banner ${offline ? 'warning' : 'danger'}`} role="alert">
        {offline ? <OfflineIcon /> : <ErrorIcon />}
        <div className="sc-grow"><p>{t('The plans could not be loaded.')}</p><p>{offline ? t('Check your connection, then try again.') : t('Try again in a moment.')}</p></div>
        <button type="button" className="sc-btn quiet small" aria-disabled={!p.online || undefined} onClick={() => { if (p.online) p.onRetry(); }}><RetryIcon /><span>{t('Try again')}</span></button>
      </div>
    ));
  }

  if (s.kind === 'waiting') {
    return wrap(t('Waiting for the payment'), (
      <div className="pl-wait" role="status">
        <span className="pl-spin" aria-hidden="true" />
        <p>{t('Finish the payment in your browser.')}</p>
        <p className="pl-muted">{t('This window updates by itself when it is done.')}</p>
      </div>
    ), <>
      <button type="button" className="sc-btn quiet" onClick={p.onReopen}>{t('Open the payment page again')}</button>
      <span className="sc-grow" />
      <button type="button" className="sc-btn secondary" onClick={p.onStopWaiting}>{t('Cancel')}</button>
    </>);
  }

  if (s.kind === 'celebrate') {
    const left = a.watermark ? 0 : a.stripPending;
    const done = left === 0;
    const progress = stripProgress(s.startPending, left);
    return wrap(t('SkitchCraft Cloud'), (
      <div className="pl-celebrate">
        <span className="pl-badge" aria-hidden="true"><ProIcon size={28} /></span>
        <span className="pl-sparkles" aria-hidden="true"><i /><i /><i /><i /><i /></span>
        <h3>{t('You are on {plan}.', { plan: a.planLabel })}</h3>
        {s.startPending > 0 && <>
          <p role="status">{done ? t('The strip is gone from all your pictures.') : t('Removing the strip from {n} pictures…', { n: left })}</p>
          <div className="sc-progress pl-progress" role="progressbar" aria-label={t('Removing the strip')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
            <i style={{ width: `${progress * 100}%` }} />
          </div>
        </>}
      </div>
    ), <>
      <span className="sc-grow" />
      <button type="button" className="sc-btn primary" autoFocus onClick={p.onClose}>{t('Done')}</button>
    </>);
  }

  if (s.kind === 'leaving') {
    const steps = leavingSteps(a, p.config) ?? [];
    return wrap(t('Your {plan} plan ends', { plan: a.planLabel }), (
      <ol className="pl-timeline">
        {steps.map((x, i) => <li key={i} className={i === 0 ? 'now' : i === steps.length - 1 ? 'ok' : undefined}><b>{x.when}</b>{x.what && <span>{x.what}</span>}</li>)}
      </ol>
    ), <>
      <button type="button" className="sc-btn quiet" onClick={p.onBack}>{t('Close')}</button>
      <span className="sc-grow" />
      {a.purchases && a.signedIn && <button type="button" className="sc-btn primary" onClick={p.onManage}>{t('Keep {plan}', { plan: a.planLabel })}</button>}
    </>);
  }

  // The plans.
  const cards = planCards(a, p.config, p.period);
  const status = planStatus(a);
  const save = a.purchases ? periodSaving(a, p.config) : null;
  const priced = cards.some((c) => c.price);
  const manage = a.purchases && a.signedIn && !!a.subscription;
  const radio = (e: ReactKeyboardEvent) => {
    const i = PERIODS.indexOf(p.period);
    const back = textDirection() === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
    const next = e.key === 'ArrowDown' || e.key === (back === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft') ? 1 : e.key === 'ArrowUp' || e.key === back ? -1 : 0;
    if (!next) return;
    e.preventDefault();
    const to = PERIODS[(i + next + PERIODS.length) % PERIODS.length];
    p.onPeriod(to);
    (e.currentTarget.querySelector(`[data-period="${to}"]`) as HTMLElement | null)?.focus();
  };
  return wrap(t('SkitchCraft Cloud plans'), <>
    {status?.kind === 'past_due' && (
      <div className="sc-banner danger" role="alert">
        <ErrorIcon />
        <div className="sc-grow"><p>{t('Your last payment did not go through.')}</p><p>{t('Update your card to keep {plan}.', { plan: a.planLabel })}</p></div>
        {manage && <button type="button" className="sc-btn secondary small" onClick={p.onManage}>{t('Update your card')}</button>}
      </div>
    )}
    {p.problem && <div className="sc-banner danger" role="alert"><ErrorIcon /><div className="sc-grow"><p>{p.problem}</p></div></div>}
    {a.planRank > 0 && (
      <div className="pl-status">
        <span className="sc-chip accent"><ProIcon /><span>{a.planLabel}</span></span>
        {status?.kind === 'renews' && <span className="pl-muted">{t('Renews on {date}', { date: dayText(status.date) })}</span>}
        {status?.kind === 'ends' && <button type="button" className="sc-btn link small" onClick={p.onLeaving}>{t('Ends on {date}', { date: dayText(status.date) })}</button>}
        <span className="sc-grow" />
        {manage && status?.kind !== 'past_due' && <button type="button" className="sc-btn secondary small" onClick={p.onManage}>{t('Manage subscription')}</button>}
      </div>
    )}
    {priced && (
      <div className="pl-period" role="radiogroup" aria-label={t('Billing period')} onKeyDown={radio}>
        {PERIODS.map((x) => (
          <button key={x} type="button" role="radio" data-period={x} aria-checked={p.period === x} tabIndex={p.period === x ? 0 : -1} onClick={() => p.onPeriod(x)}>
            <span>{x === 'month' ? t('Monthly') : t('Yearly')}</span>
            {x === 'year' && save !== null && <span className="pl-save">{savingText(save)}</span>}
          </button>
        ))}
      </div>
    )}
    <ul className="pl-cards" aria-label={t('Plans')}>
      {cards.map((c) => (
        <li key={c.id ?? 'pro'} className={`pl-card${c.highlight ? ' hl' : ''}`}>
          <h3>{c.label}{c.current && <span className="sc-chip">{t('Your plan')}</span>}</h3>
          {c.price && <p className="pl-price">{c.price}</p>}
          {c.facts.length > 0 && <ul className="pl-facts">{c.facts.map((f) => <li key={f}><CheckIcon size={12} /><span>{f}</span></li>)}</ul>}
          {c.action === 'buy' && <button type="button" className={`sc-btn ${c.highlight ? 'primary' : 'secondary'}`} onClick={() => p.onBuy(c.id)}>{t('Get {plan}', { plan: c.label })}</button>}
          {c.action === 'signin' && <button type="button" className="sc-btn secondary" onClick={p.onSignIn}>{t('Sign in to choose a plan')}</button>}
        </li>
      ))}
    </ul>
    {a.purchases && priced && <p className="pl-muted pl-note">{t('Cancel at any time. Nothing is deleted if you leave.')}</p>}
    <div className="pl-faq">
      {planFaq(a, p.config).map((x, i) => <details key={x.q} open={i === 0}><summary>{x.q}</summary><p>{x.a}</p></details>)}
    </div>
  </>);
}

export interface PlanSheetProps {
  account(): Promise<CloudAccount>;
  config(): Promise<CloudConfig>;
  /** Opens a Stripe page in the browser: checkout of `plan` (null: Pro) for `period`, or the customer portal (null). */
  billing(period: Period | null, plan: string | null): Promise<void>;
  /** Changed when the browser comes back through skitchcraft://cloud/account (/account/done): ask the account again. */
  reload?: number;
  /** The account must sign in first (the sign-in sheet). */
  onSignIn(): void;
  /** Another sheet is open over this one: it gets the keys. */
  covered?: boolean;
  onClose(): void;
}

const SKELETON_DELAY = 150;

export function PlanSheet(p: PlanSheetProps) {
  const root = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<PlanSheetState>({ kind: 'loading', skeleton: false });
  const [account, setAccount] = useState<CloudAccount | null>(null);
  const [config, setConfig] = useState<CloudConfig | null>(null);
  const [period, setPeriod] = useState<Period>('year');
  const [problem, setProblem] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  /** The portal was opened: coming back with a plan that now ends shows the leaving timeline. */
  const portal = useRef<{ ending: boolean } | null>(null);
  const checkout = useRef<{ plan: string; rank: number; since: number } | null>(null);
  const online = useOnline();
  const props = useRef(p); props.current = p;
  useModal(root, p.onClose, undefined, !p.covered);

  // A new account answer moves the sheet on: the checkout is over, or the plan now ends after the portal.
  const take = useCallback((a: CloudAccount) => {
    setAccount(a);
    const c = checkout.current;
    if (c && checkoutDone(c, a)) {
      checkout.current = null;
      setState({ kind: 'celebrate', startPending: a.watermark ? 0 : a.stripPending });
      return;
    }
    const was = portal.current;
    if (was) {
      const ends = planStatus(a)?.kind === 'ends';
      if (ends && !was.ending) { portal.current = null; setState({ kind: 'leaving' }); }
      else portal.current = { ending: ends };
    }
  }, []);
  const ask = useCallback(() => props.current.account().then(take, () => {}), [take]);

  // The first answers.
  useEffect(() => {
    let live = true;
    setState({ kind: 'loading', skeleton: false });
    const timer = setTimeout(() => { if (live) setState((s) => (s.kind === 'loading' ? { kind: 'loading', skeleton: true } : s)); }, SKELETON_DELAY);
    Promise.all([props.current.account(), props.current.config()]).then(
      ([a, c]) => { if (!live) return; setAccount(a); setConfig(c); setState({ kind: 'plans' }); },
      () => { if (live) setState({ kind: 'error', offline: typeof navigator !== 'undefined' && navigator.onLine === false }); },
    ).finally(() => clearTimeout(timer));
    return () => { live = false; clearTimeout(timer); };
  }, [attempt]);

  // Back from the browser (the deep link of /account/done, or the window comes to the front): the plan may have changed.
  useEffect(() => { if (p.reload) void ask(); }, [p.reload, ask]);
  // The account sheet over this one closed (a sign-in, maybe): the account may have changed.
  const wasCovered = useRef(!!p.covered);
  useEffect(() => { if (wasCovered.current && !p.covered) void ask(); wasCovered.current = !!p.covered; }, [p.covered, ask]);
  useEffect(() => {
    const again = () => { if (checkout.current || portal.current) void ask(); };
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, [ask]);

  // Waiting for the payment: the account is asked until the plan changes (at most half an hour).
  const waiting = state.kind === 'waiting';
  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(() => {
      const c = checkout.current;
      if (c && Date.now() - c.since > CHECKOUT_POLL_MAX_MS) { clearInterval(id); return; }
      void ask();
    }, CHECKOUT_POLL_MS);
    return () => clearInterval(id);
  }, [waiting, ask]);

  // The celebration: the strip removal count goes down.
  const removing = state.kind === 'celebrate' && !!account && !account.watermark && account.stripPending > 0;
  useEffect(() => {
    if (!removing) return;
    const id = setInterval(() => { void ask(); }, CHECKOUT_POLL_MS);
    return () => clearInterval(id);
  }, [removing, ask]);

  const buy = async (plan: string | null, per: Period = period) => {
    if (!account) return;
    setProblem(null);
    try {
      await p.billing(per, plan);
      checkout.current = { plan: account.plan, rank: account.planRank, since: Date.now() };
      setState({ kind: 'waiting', plan, period: per });
    } catch (e) { setProblem(cloudErrorMessage(e)); }
  };
  const manage = async () => {
    setProblem(null);
    try {
      await p.billing(null, null);
      portal.current = { ending: !!account && planStatus(account)?.kind === 'ends' };
      setState({ kind: 'plans' });
    } catch (e) { setProblem(cloudErrorMessage(e)); }
  };

  return (
    <div ref={root} className="sc-scrim" onPointerDown={(e) => { if (e.target === e.currentTarget) p.onClose(); }}>
      <PlanSheetView state={state} account={account} config={config ?? DEFAULT_CONFIG} period={period} online={online} problem={problem}
        onPeriod={setPeriod} onBuy={(plan) => void buy(plan)} onSignIn={p.onSignIn} onManage={() => void manage()}
        onReopen={() => { if (state.kind === 'waiting') void buy(state.plan, state.period); }}
        onStopWaiting={() => { checkout.current = null; setState({ kind: 'plans' }); }}
        onLeaving={() => setState({ kind: 'leaving' })} onBack={() => setState({ kind: 'plans' })}
        onRetry={() => setAttempt((n) => n + 1)} onClose={p.onClose} />
    </div>
  );
}
