// "Send feedback": a short message to the SkitchCraft team, with the diagnostics the person can read before sending.
import { useEffect, useRef, useState } from 'react';
import { currentLang, t } from '../i18n';
import { useModal } from '../ui/useModal';
import { FEEDBACK_KINDS, MAX_MESSAGE_LENGTH, feedbackPayload, sendFeedback, type FeedbackKind, type SendResult } from './feedback';
import './support.css';

const EMAIL_KEY = 'sc.feedback.email';
const loadEmail = () => { try { return localStorage.getItem(EMAIL_KEY) ?? ''; } catch { return ''; } };
const saveEmail = (v: string) => { try { if (v) localStorage.setItem(EMAIL_KEY, v); else localStorage.removeItem(EMAIL_KEY); } catch { /* storage off */ } };

const ERRORS: Record<Exclude<SendResult, 'sent'>, string> = {
  invalid_email: 'This e-mail address does not look right.',
  rate_limited: 'Too many messages for now. Please try again later.',
  failed: 'The message could not be sent. Check your connection and try again.',
};

export interface FeedbackRequest {
  kind: FeedbackKind;
  /** Text added before the diagnostics (a crash report). */
  report?: string;
}

interface Props {
  request: FeedbackRequest;
  version: string;
  loadDiagnostics(): Promise<string>;
  onClose(): void;
}

export function FeedbackSheet({ request, version, loadDiagnostics, onClose }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const [kind, setKind] = useState<FeedbackKind>(request.kind);
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState(loadEmail);
  const [attach, setAttach] = useState(true);
  const [diagnostics, setDiagnostics] = useState<string | null>(null);
  const [state, setState] = useState<'edit' | 'sending' | 'sent'>('edit');
  const [error, setError] = useState<string | null>(null);
  useModal(root, onClose);

  useEffect(() => {
    let live = true;
    const withReport = (d: string) => (request.report ? `${request.report.trim()}\n\n${d}` : d);
    loadDiagnostics().then((d) => { if (live) setDiagnostics(withReport(d)); }, () => { if (live) setDiagnostics(withReport(`SkitchCraft ${version}`)); });
    return () => { live = false; };
  }, [loadDiagnostics, request.report, version]);

  const kinds = request.kind === 'crash' ? [{ id: 'crash' as const, label: 'Crash' }, ...FEEDBACK_KINDS] : FEEDBACK_KINDS;
  const canSend = state === 'edit' && message.trim() !== '';

  const send = async () => {
    if (!canSend) return;
    setState('sending'); setError(null);
    const payload = feedbackPayload({ kind, message, email, diagnostics: attach ? diagnostics : null }, { version, userAgent: navigator.userAgent, locale: currentLang() });
    const result = await sendFeedback(payload);
    if (result === 'sent') { saveEmail(email.trim()); setState('sent'); return; }
    setState('edit'); setError(ERRORS[result]);
  };

  return (
    <div className="overlay about-overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={root} className="about-card support-card" role="dialog" aria-modal="true" aria-labelledby="fb-title">
        <h2 id="fb-title">{t('Send feedback')}</h2>
        {state === 'sent' ? (<>
          <p className="support-done" role="status">{t('Thank you! Your message was sent.')}</p>
          <div className="about-actions"><button type="button" className="ctx-btn primary" onClick={onClose} autoFocus>{t('Close')}</button></div>
        </>) : (
          <form className="support-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
            <div className="set-seg support-kinds" role="radiogroup" aria-label={t('What is it about?')}>
              {kinds.map((k) => (
                <button key={k.id} type="button" role="radio" aria-checked={kind === k.id} className="seg-btn" onClick={() => setKind(k.id)}>{t(k.label)}</button>
              ))}
            </div>
            <textarea className="support-message" value={message} maxLength={MAX_MESSAGE_LENGTH} rows={6} autoFocus
              aria-label={t('Message')} placeholder={t('Tell us what happened, or what you would like.')}
              onChange={(e) => setMessage(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void send(); } }} />
            <input className="support-email" type="email" value={email} autoComplete="email" spellCheck={false}
              aria-label={t('Your e-mail (optional, so we can answer)')} placeholder={t('Your e-mail (optional, so we can answer)')}
              onChange={(e) => setEmail(e.target.value)} />
            <label className="set-check"><input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} />{t('Attach diagnostics (version, system and recent log)')}</label>
            {attach && (
              <details className="support-diag">
                <summary>{t('See what is attached')}</summary>
                <pre>{diagnostics ?? '…'}</pre>
              </details>
            )}
            <p className="set-note">{t('Only what you see here is sent, to the SkitchCraft team.')}</p>
            {error && <p className="set-error" role="alert">{t(error)}</p>}
            <div className="about-actions support-actions">
              <button type="button" className="ctx-btn" onClick={onClose}>{t('Cancel')}</button>
              <button type="submit" className="ctx-btn primary" disabled={!canSend}>{state === 'sending' ? t('Sending…') : t('Send')}</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
