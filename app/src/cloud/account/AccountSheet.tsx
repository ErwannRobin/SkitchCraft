// The account of SkitchCraft Cloud (issue #287 §3.7): the sign-in sheet while this device has no account, the account
// panel once it does, one component so a sign-in, a sign-out and a deletion move from one to the other in place. It
// opens from the Cloud library, the plan sheet, a revoked key and the skitchcraft://cloud/account link, which also reads
// the account again (`reload`). The panel draws the last known account when offline (accountModel.ts).
import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { useModal } from '../../ui/useModal';
import {
  closeNotice, cloudErrorFix, cloudErrorMessage, codeDigits, currentConfig, pollSignIn, visibleNotices,
  type CloudAccount, type CloudConfig, type CloudDevice, type CloudFix, type CodeResult, type SignInStart, type SignInStatus,
} from '../../lib/cloud';
import { useOnline } from '../FirstShareSheet';
import { isOffline } from '../library/paging';
import {
  AccountDeleted, AccountError, AccountLoading, AccountPanel, DeleteConfirm, DeleteFacts, DisconnectQuestion, SignOutQuestion, type Problem,
} from './AccountPanel';
import { clearAccountCopy, keepAccountCopy, looksLikeEmail, mergeText, readAccountCopy, type AccountCopy } from './accountModel';
import { SignInView, type CodeState } from './SignInSheet';
import '../cloud.css';
import './account.css';

export interface AccountSheetProps {
  /** Changed to read the account again (a skitchcraft://cloud/account link: back from a sign-in or a payment). */
  reload?: number;
  account(): Promise<CloudAccount>;
  /** The service configuration (never fails: the last good copy or the defaults). */
  config(): Promise<CloudConfig>;
  /** The devices of the account; null when the service does not list them. */
  devices(): Promise<CloudDevice[] | null>;
  disconnect(id: string): Promise<void>;
  /** Mails a link and a code (the app never sees the code). */
  signIn(email: string): Promise<SignInStart>;
  signInStatus(request: string): Promise<{ status: SignInStatus; pollAfterMs: number }>;
  /** The code of the mail, as the person typed it. */
  signInCode(request: string, code: string): Promise<CodeResult>;
  cancelSignIn(request: string): Promise<void>;
  /** Signs this device out (the panel asks before); works offline. */
  signOut(): Promise<void>;
  /** Deletes the account (the panel asks twice before). */
  deleteAccount(): Promise<void>;
  /** Opens the customer portal in the browser. */
  manage(): Promise<void>;
  /** Opens the web library in the browser, signed in. */
  openWeb(): Promise<void>;
  open(url: string): void;
  onPlans(): void;
  onLibrary(): void;
  /** The library, largest pictures first. */
  onFreeUp(): void;
  /** Another account on this device, or none: what shows its pictures reads them again. */
  onChanged(): void;
  /** The next step of a refusal: update the app, reconnect this device (revoked key), or open the service's address. */
  fix(f: CloudFix): Promise<void>;
  /** Another sheet is open over this one: it gets the keys. */
  covered?: boolean;
  onClose(): void;
}

type Load = { kind: 'loading'; skeleton: boolean } | { kind: 'error'; problem: Problem; offline: boolean } | { kind: 'ready'; copy: AccountCopy; stale: boolean };
type SignIn = { kind: 'form'; invalid: boolean } | { kind: 'sending' } | { kind: 'waiting'; start: SignInStart; email: string; sentAt: number } | { kind: 'done'; email: string; moved: string | null };
type Question = { kind: 'signout' } | { kind: 'device'; device: CloudDevice } | { kind: 'delete' } | { kind: 'confirm' } | { kind: 'deleted' };
const SKELETON_DELAY = 150;
const FORM: SignIn = { kind: 'form', invalid: false };
const problemOf = (e: unknown): Problem => ({ message: cloudErrorMessage(e), fix: cloudErrorFix(e) });

export function AccountSheet(p: AccountSheetProps) {
  const root = useRef<HTMLDivElement>(null);
  const props = useRef(p); props.current = p;
  const online = useOnline();
  const [load, setLoad] = useState<Load>({ kind: 'loading', skeleton: false });
  const [config, setConfig] = useState<CloudConfig>(currentConfig);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [message, setMessage] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState('');
  const [signIn, setSignIn] = useState<SignIn>(FORM);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [codeState, setCodeState] = useState<CodeState>({ state: 'typing' });
  const [now, setNow] = useState(() => Date.now());
  const [closedNotices, setClosedNotices] = useState(0);
  const account = load.kind === 'ready' ? load.copy.account : null;
  /** The pictures this device had shared with no account, before the sign-in (null: not known). */
  const before = useRef<number | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  // ---------- reading the account ----------
  const reading = useRef(0);
  const signInRef = useRef(signIn); signInRef.current = signIn;
  /** The sign-in request already finished. */
  const ended = useRef<string | null>(null);
  const finish = useRef<(a?: CloudAccount) => Promise<void>>(async () => {});
  const read = useCallback(async () => {
    const turn = ++reading.current;
    const fresh = () => live.current && turn === reading.current;
    void props.current.config().then((c) => { if (live.current) setConfig(c); }, () => {});
    try {
      const a = await props.current.account();
      // The devices are a detail of the panel: without them it shows the rest.
      const devices = a.signedIn ? await props.current.devices().catch(() => null) : null;
      if (!fresh()) return;
      keepAccountCopy({ account: a, devices });
      setLoad({ kind: 'ready', copy: { account: a, devices }, stale: false });
      // The link of the mail was opened, and the browser came back before the next poll.
      if (a.signedIn && signInRef.current.kind === 'waiting') void finish.current(a);
    } catch (e) {
      if (!fresh()) return;
      const known = isOffline(e) ? readAccountCopy() : null;
      setLoad((cur) => (known ? { kind: 'ready', copy: known, stale: true } : cur.kind === 'ready' && isOffline(e) ? cur : { kind: 'error', problem: problemOf(e), offline: isOffline(e) }));
    }
  }, []);
  const { reload } = p;
  useEffect(() => { void read(); }, [read, reload]);
  const loading = load.kind === 'loading';
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setLoad((s) => (s.kind === 'loading' ? { kind: 'loading', skeleton: true } : s)), SKELETON_DELAY);
    return () => clearTimeout(timer);
  }, [loading]);
  // Back online, or back from the customer portal in the browser: the account may have changed.
  const portal = useRef(false);
  useEffect(() => {
    const again = () => void read();
    const back = () => { if (portal.current) again(); };
    window.addEventListener('online', again);
    window.addEventListener('focus', back);
    return () => { window.removeEventListener('online', again); window.removeEventListener('focus', back); };
  }, [read]);
  const retry = () => { setLoad({ kind: 'loading', skeleton: false }); void read(); };

  // ---------- signing in ----------
  const waiting = signIn.kind === 'waiting' ? signIn : null;
  const expiresAt = waiting?.start.expiresAt ?? null;
  const expired = codeState.state === 'expired' || (expiresAt !== null && now >= expiresAt);
  finish.current = async (known) => {
    const cur = signInRef.current;
    // the code, the poll and the link may all say "done"
    if (cur.kind !== 'waiting' || ended.current === cur.start.request) return;
    ended.current = cur.start.request;
    const address = cur.email;
    const a = known ?? await props.current.account().catch(() => null);
    if (!live.current) return;
    setSignIn({ kind: 'done', email: a?.email ?? address, moved: a?.signedIn ? mergeText(before.current, a.storage.count) : null });
    setCode(''); setNote(null); setProblem(null);
    props.current.onChanged();
    if (!known) void read();
  };
  const notWorked = () => { setSignIn(FORM); setProblem({ message: t('Signing in did not work. Try again.'), fix: null }); };
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [waiting]);
  // Poll at the pace the service asks until the link is confirmed on the web page, the request ends, or the service
  // answers a status this version does not know (it then stops: no endless wait).
  useEffect(() => {
    if (!waiting || expired) return;
    return pollSignIn(() => props.current.signInStatus(waiting.start.request), waiting.start.pollAfterMs, (status) => {
      if (status === 'done') void finish.current();
      else if (status === 'unknown') notWorked();
      else setCodeState({ state: 'expired' });
    });
  }, [waiting, expired]);
  const send = async (address: string) => {
    setProblem(null); setNote(null);
    // a resend keeps the code sheet until the new mail is on its way
    if (signIn.kind !== 'waiting') setSignIn({ kind: 'sending' });
    if (account && !account.signedIn) before.current = account.storage.count;
    try {
      const start = await p.signIn(address);
      if (!live.current) { void p.cancelSignIn(start.request).catch(() => {}); return; }
      setCode(''); setCodeState({ state: 'typing' }); setNow(Date.now());
      setSignIn({ kind: 'waiting', start, email: address, sentAt: Date.now() });
    } catch (e) {
      if (!live.current) return;
      if (signIn.kind !== 'waiting') setSignIn(FORM);
      setProblem(problemOf(e));
    }
  };
  const submitEmail = () => {
    const address = email.trim();
    if (!looksLikeEmail(address)) { setSignIn({ kind: 'form', invalid: true }); (root.current?.querySelector('#ac-email') as HTMLElement | null)?.focus(); return; }
    void send(address);
  };
  /** "Use another address": the request ends, the address stays typed. */
  const other = () => {
    if (waiting) void p.cancelSignIn(waiting.start.request).catch(() => {});
    setSignIn(FORM); setCode(''); setProblem(null);
  };
  const check = async (digits: string) => {
    if (!waiting) return;
    setProblem(null);
    setCodeState({ state: 'checking' });
    try {
      const r = await p.signInCode(waiting.start.request, digits);
      if (!live.current) return;
      if (r.state === 'done') void finish.current();
      // wrong: the boxes empty when typing starts again
      else if (r.state === 'wrong') setCodeState({ state: 'wrong', left: r.attemptsLeft });
      else if (r.state === 'expired') setCodeState({ state: 'expired' });
      else notWorked();
    } catch (e) { if (live.current) { setCodeState({ state: 'typing' }); setProblem(problemOf(e)); } }
  };
  const typeCode = (text: string) => {
    if (codeState.state === 'checking') return;
    let digits = codeDigits(text);
    if (codeState.state === 'wrong') {
      // a new digit after a wrong code starts again; Backspace corrects it
      const all = text.length > code.length && text.startsWith(code) ? codeDigits(text.slice(code.length)) : digits;
      digits = all;
      setCodeState({ state: 'typing' });
    }
    setCode(digits);
    if (digits.length === 6 && digits !== code) void check(digits);
  };

  // ---------- the panel's actions ----------
  const act = async (run: () => Promise<void>) => { setProblem(null); try { await run(); } catch (e) { if (live.current) setProblem(problemOf(e)); } };
  /** An action a question confirmed: the question stays, with the reason, when it fails. */
  const confirm = async (run: () => Promise<void>, then: () => void) => {
    if (busy) return;
    setBusy(true); setProblem(null);
    try { await run(); if (live.current) then(); } catch (e) { if (live.current) setProblem(problemOf(e)); } finally { if (live.current) setBusy(false); }
  };
  /** No account on this device any more: a fresh sign-in sheet, then what the service knows of it. */
  const gone = () => { reading.current++; clearAccountCopy(); before.current = null; setSignIn(FORM); setEmail(''); setTyped(''); props.current.onChanged(); };
  const ask = (q: Question | null) => { if (busy) return; setQuestion(q); setProblem(null); setTyped(''); };
  const applyFix = (f: CloudFix) => void act(async () => {
    await p.fix(f);
    if (f.kind === 'reconnect') { gone(); setQuestion(null); retry(); }
  });
  const closed = () => (question && question.kind !== 'deleted' ? ask(null) : p.onClose());
  useModal(root, closed, undefined, !p.covered);

  // ---------- focus ----------
  // Each step gives the focus to its field or its safe button, else to the sheet; back from a question, to its button.
  const step = question?.kind ?? (signIn.kind === 'done' ? 'done' : load.kind === 'ready' && !account?.signedIn ? (waiting ? (expired ? 'expired' : 'code') : 'form') : load.kind);
  const from = useRef<string | null>(null);
  useEffect(() => {
    const el = root.current;
    if (!el || props.current.covered) return;
    const back = !question && from.current ? el.querySelector<HTMLElement>(`[data-act="${from.current}"]`) : null;
    from.current = question ? (question.kind === 'device' ? `device-${question.device.id}` : question.kind === 'signout' ? 'signout' : 'delete') : null;
    (back ?? el.querySelector<HTMLElement>('[data-focus]') ?? el.querySelector<HTMLElement>('[role="dialog"]'))?.focus();
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- what is shown ----------
  void closedNotices; // read again after one is closed
  const notices = visibleNotices(config, account);
  const dismiss = (id: string) => { closeNotice(id); setClosedNotices((n) => n + 1); };
  const known = load.kind === 'error' ? readAccountCopy()?.account.email ?? null : null;

  const shown = () => {
    const q = question;
    if (q?.kind === 'deleted') return <AccountDeleted onClose={p.onClose} />;
    const common = { busy, problem, onCancel: () => ask(null) };
    if (q?.kind === 'signout') {
      return <SignOutQuestion {...common} onConfirm={() => void confirm(p.signOut, () => {
        gone(); setQuestion(null); setNote(t('Signed out. Pictures shared from now on start a new list on this device.')); retry();
      })} />;
    }
    if (q?.kind === 'device') {
      return <DisconnectQuestion {...common} device={q.device} onConfirm={() => void confirm(() => p.disconnect(q.device.id), () => {
        setLoad((s) => (s.kind === 'ready' && s.copy.devices ? { ...s, copy: { ...s.copy, devices: s.copy.devices.filter((d) => d.id !== q.device.id) } } : s));
        setQuestion(null); setMessage(t('Device disconnected')); void read();
      })} />;
    }
    if (q && account) {
      return q.kind === 'delete' ? <DeleteFacts account={account} onCancel={() => ask(null)} onContinue={() => ask({ kind: 'confirm' })} />
        : <DeleteConfirm {...common} email={account.email ?? ''} typed={typed} onType={setTyped} onConfirm={() => void confirm(p.deleteAccount, () => { gone(); setQuestion({ kind: 'deleted' }); })} />;
    }
    if (signIn.kind !== 'done') {
      if (load.kind === 'loading') return <AccountLoading skeleton={load.skeleton} onClose={p.onClose} />;
      if (load.kind === 'error') return <AccountError problem={problem ?? load.problem} offline={load.offline} email={known} onFix={applyFix} onRetry={retry} onSignOut={() => ask({ kind: 'signout' })} onClose={p.onClose} />;
      if (load.copy.account.signedIn && signIn.kind !== 'waiting') {
        return <AccountPanel account={load.copy.account} devices={load.copy.devices} config={config} online={online} stale={load.stale} problem={problem} notices={notices} message={message}
          onFix={applyFix} onNotice={p.open} onDismiss={dismiss} onSignOut={() => ask({ kind: 'signout' })} onPlans={p.onPlans} onFreeUp={p.onFreeUp}
          onManage={() => void act(async () => { await p.manage(); portal.current = true; })} onWeb={() => void act(p.openWeb)}
          onDisconnect={(device) => ask({ kind: 'device', device })} onDelete={() => ask({ kind: 'delete' })} onClose={p.onClose} />;
      }
    }
    return <SignInView state={waiting ? { kind: 'waiting', email: waiting.email, expiresAt, resendAt: waiting.sentAt + waiting.start.resendAfterMs, code: codeState } : signIn as Exclude<SignIn, { kind: 'waiting' }>}
      email={email} code={code} now={now} online={online} moves={!account || account.storage.count > 0} problem={problem} note={note} notices={notices}
      onFix={applyFix} onNotice={p.open} onDismiss={dismiss} onEmail={(text) => { setEmail(text); if (signIn.kind === 'form' && signIn.invalid) setSignIn(FORM); }}
      onSend={submitEmail} onCode={typeCode} onOther={other} onResend={() => { if (waiting) void send(waiting.email); }} onLibrary={p.onLibrary} onClose={p.onClose} />;
  };
  return <div ref={root} className="sc-scrim ac-scrim" onPointerDown={(e) => { if (e.target === e.currentTarget && !question) p.onClose(); }}>{shown()}</div>;
}
