// The sign-in sheet (issue #287 §3.7, 5.3 J; docs/ui/cloud.md §4.10; mock-up docs/mockups/cloud/sign-in.html), drawn
// from its props with no effects (AccountSheet runs it): the address, then "Check your mail" with the 6-digit code, one
// input drawn as six boxes (paste, autofill and screen readers just work), and the moment of the sign-in.
import { t } from '../../i18n';
import { countdownText, type CloudFix, type CloudNotice } from '../../lib/cloud';
import { CheckIcon, ErrorIcon, OfflineIcon } from '../library/icons';
import { Notices, ProblemBanner, Sheet, type Problem } from './AccountPanel';
import { MailIcon } from './icons';

/** The typed code: being typed, checked, wrong (tries left, when the service says), or expired (time or tries). */
export type CodeState = { state: 'typing' } | { state: 'checking' } | { state: 'wrong'; left: number | null } | { state: 'expired' };
export type SignInState =
  | { kind: 'form'; invalid: boolean }
  | { kind: 'sending' }
  /** Times in ms since 1970; `expiresAt` null when the service does not say. */
  | { kind: 'waiting'; email: string; expiresAt: number | null; resendAt: number; code: CodeState }
  | { kind: 'done'; email: string; moved: string | null };

export interface SignInViewProps {
  state: SignInState;
  email: string;
  code: string;
  now: number;
  online: boolean;
  /** This device shared pictures without an account (or it is not known): they move into it. */
  moves: boolean;
  problem: Problem | null;
  /** Said over the form ("Signed out…"). */
  note: string | null;
  notices: readonly CloudNotice[];
  onFix?(f: CloudFix): void;
  onNotice(url: string): void;
  onDismiss(id: string): void;
  onEmail(text: string): void;
  onSend(): void;
  onCode(text: string): void;
  onOther(): void;
  onResend(): void;
  onLibrary(): void;
  onClose(): void;
}

const Spin = () => <span className="ac-spin" aria-hidden="true" />;
const Offline = () => <div className="sc-banner warning" role="status"><OfflineIcon /><div className="sc-grow"><p>{t('You are offline. Signing in needs a connection.')}</p></div></div>;

function CodeField({ value, state, onChange }: { value: string; state: CodeState; onChange(text: string): void }) {
  const cur = Math.min(value.length, 5);
  return (
    <div className={`ac-code ${state.state}`} dir="ltr">
      <input id="ac-code" type="text" inputMode="numeric" autoComplete="one-time-code" dir="ltr" data-focus maxLength={24}
        aria-describedby="ac-code-state" aria-invalid={state.state === 'wrong' || undefined} readOnly={state.state === 'checking'}
        value={value} onChange={(e) => onChange(e.target.value)}
        // the boxes show no caret: typing always goes on at the end
        onSelect={(e) => { const i = e.currentTarget; if (i.selectionStart === i.selectionEnd && i.selectionStart !== i.value.length) i.setSelectionRange(i.value.length, i.value.length); }} />
      <div className="ac-boxes" aria-hidden="true">{[0, 1, 2, 3, 4, 5].map((i) => <span key={i} className={i === cur ? 'cur' : undefined}>{value[i] ?? ''}</span>)}</div>
    </div>
  );
}

export function SignInView(p: SignInViewProps) {
  const s = p.state;

  if (s.kind === 'done') {
    return (
      <Sheet title={t('SkitchCraft Cloud')} onClose={p.onClose} foot={<>
        <button type="button" className="sc-btn secondary" onClick={p.onLibrary}>{t('Open the Cloud library')}</button>
        <span className="sc-grow" />
        <button type="button" className="sc-btn primary" data-focus onClick={p.onClose}>{t('Done')}</button>
      </>}>
        <div className="ac-done" role="status">
          <span className="ac-badge" aria-hidden="true"><CheckIcon size={32} /></span>
          <h3>{t('You are signed in as {email}', { email: s.email })}</h3>
          {s.moved && <p>{s.moved}</p>}
        </div>
      </Sheet>
    );
  }

  if (s.kind === 'waiting') {
    const expired = s.code.state === 'expired' || (s.expiresAt !== null && p.now >= s.expiresAt);
    const wait = s.resendAt - p.now;
    return (
      <Sheet title={t('Check your mail')} busy={s.code.state === 'checking'} onClose={p.onClose} foot={<>
        <button type="button" className="sc-btn quiet" onClick={p.onOther}>{t('Use another address')}</button>
        <span className="sc-grow" />
        {expired
          ? <button type="button" className="sc-btn primary" data-focus aria-disabled={!p.online || undefined} onClick={() => { if (p.online) p.onResend(); }}>{t('Send a new code')}</button>
          : <button type="button" className="sc-btn quiet link" aria-disabled={wait > 0 || !p.online || undefined} onClick={() => { if (wait <= 0 && p.online) p.onResend(); }}>
            {wait > 0 ? t('Send again in {time}', { time: countdownText(wait) }) : t('Send again')}</button>}
      </>}>
        {!p.online && <Offline />}
        <ProblemBanner problem={p.problem} onFix={p.onFix} />
        {expired ? (
          <div className="sc-banner warning" role="alert"><ErrorIcon /><div className="sc-grow"><p>{t('This code has expired. Send a new code to {email}.', { email: s.email })}</p></div></div>
        ) : <>
          <div className="ac-mail"><MailIcon size={20} /><p>{t('We sent a link and a code to {email}. Click the link in the mail, or type the code here.', { email: s.email })}</p></div>
          <div className="ac-field">
            <label htmlFor="ac-code">{t('Code from the mail')}</label>
            <CodeField value={p.code} state={s.code} onChange={p.onCode} />
            <p id="ac-code-state" className={s.code.state === 'wrong' ? 'sc-err' : 'ac-caption ac-live'} role={s.code.state === 'wrong' ? 'alert' : 'status'}>
              {s.code.state === 'wrong'
                ? (s.code.left === null ? t('This code is not right.') : t('This code is not right. Tries left: {n}.', { n: s.code.left }))
                : <><Spin /><span>{s.code.state === 'checking' ? t('Checking the code…') : t('Waiting for you to confirm…')}</span></>}
            </p>
          </div>
          {s.expiresAt !== null && <p className="ac-caption" role="timer" aria-live="off">{t('The code works for {time} more.', { time: countdownText(s.expiresAt - p.now) })}</p>}
        </>}
      </Sheet>
    );
  }

  const sending = s.kind === 'sending';
  const invalid = s.kind === 'form' && s.invalid;
  const off = sending || !p.online;
  return (
    <Sheet title={t('Sign in to SkitchCraft Cloud')} busy={sending} onClose={p.onClose} foot={<>
      <span className="sc-grow" />
      <button type="button" className="sc-btn quiet" onClick={p.onClose}>{t('Cancel')}</button>
      <button type="submit" form="ac-signin" className="sc-btn primary" aria-disabled={off || undefined}>{sending && <Spin />}<span>{t('Send sign-in link')}</span></button>
    </>}>
      <Notices notices={p.notices} onOpen={p.onNotice} onDismiss={p.onDismiss} />
      {!p.online && <Offline />}
      <ProblemBanner problem={p.problem} onFix={p.onFix} />
      {p.note && <div className="sc-banner" role="status"><CheckIcon size={16} /><div className="sc-grow"><p>{p.note}</p></div></div>}
      <p className="ac-text">{t('We send you a link and a code. There is no password.')}</p>
      <form id="ac-signin" className="ac-field" noValidate onSubmit={(e) => { e.preventDefault(); if (!off) p.onSend(); }}>
        <label htmlFor="ac-email">{t('E-mail address')}</label>
        <input id="ac-email" className="sc-input" type="email" autoComplete="email" spellCheck={false} dir="ltr" data-focus readOnly={sending}
          aria-invalid={invalid || undefined} aria-describedby={[invalid && 'ac-email-error', p.moves && 'ac-email-hint'].filter(Boolean).join(' ') || undefined}
          value={p.email} onChange={(e) => p.onEmail(e.target.value)} />
        {invalid && <p id="ac-email-error" className="sc-err" role="alert">{t('This does not look like an e-mail address.')}</p>}
        {p.moves && <p id="ac-email-hint" className="ac-caption">{t('The pictures you shared from this device move into your account.')}</p>}
      </form>
    </Sheet>
  );
}
