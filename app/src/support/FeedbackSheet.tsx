// "Send feedback": a short message to the SkitchCraft team, with the diagnostics the person can read before sending
// and, if they want, a screenshot of the window they annotated in SkitchCraft itself. The draft lives in useSupport,
// so it survives while the sheet is hidden for the screenshot, and until it is sent or cancelled.
import { useEffect, useRef, useState } from 'react';
import { currentLang, t } from '../i18n';
import { useModal } from '../ui/useModal';
import { FEEDBACK_KINDS, MAX_MESSAGE_LENGTH, feedbackPageUrl, feedbackPayload, platformOf, sendFeedback, type FeedbackKind, type SendResult } from './feedback';
import './support.css';

const EMAIL_KEY = 'sc.feedback.email';
export const loadEmail = () => { try { return localStorage.getItem(EMAIL_KEY) ?? ''; } catch { return ''; } };
const saveEmail = (v: string) => { try { if (v) localStorage.setItem(EMAIL_KEY, v); else localStorage.removeItem(EMAIL_KEY); } catch { /* storage off */ } };

const ERRORS: Record<Exclude<SendResult, 'sent'>, string> = {
  invalid_email: 'This e-mail address does not look right.',
  rate_limited: 'Too many messages for now. Please try again later.',
  failed: 'The message could not be sent. Check your connection and try again.',
};

export interface FeedbackDraftState {
  kind: FeedbackKind;
  message: string;
  email: string;
  attach: boolean;
  /** Base64 JPEG; null: no screenshot. */
  screenshot: string | null;
  /** Text added before the diagnostics (a crash report). */
  report?: string;
}

export function newDraft(kind: FeedbackKind, report?: string): FeedbackDraftState {
  return { kind, message: '', email: loadEmail(), attach: true, screenshot: null, report };
}

interface Props {
  /** Another dialog sits over the sheet: no keyboard, no clicks until it closes. */
  behind?: boolean;
  draft: FeedbackDraftState;
  onDraft(d: FeedbackDraftState): void;
  version: string;
  loadDiagnostics(): Promise<string>;
  /** Hide the sheet to take a screenshot of the window and annotate it, then come back. */
  onCapture(): void;
  canCapture: boolean;
  /** The message was sent: the draft can go. */
  onSent(): void;
  /** Cancel: the draft is dropped. */
  onCancel(): void;
  /** Closing (Esc, a click outside) keeps the draft for the next time the sheet opens. */
  onClose(): void;
  /** Opens a web address in the browser. */
  openUrl(url: string): Promise<void>;
}

export function FeedbackSheet({ draft, onDraft, version, loadDiagnostics, onCapture, canCapture, onSent, onCancel, onClose, openUrl, behind = false }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const [diagnostics, setDiagnostics] = useState<string | null>(null);
  const [state, setState] = useState<'edit' | 'sending' | 'sent'>('edit');
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<FeedbackDraftState>) => onDraft({ ...draft, ...patch });
  // Stays open while sending, so a failure is shown in the form rather than lost. Once sent, closing discards the
  // draft (onSent), so reopening starts a new message instead of the one already sent.
  const close = () => { if (state === 'sent') onSent(); else if (state !== 'sending') onClose(); };
  useModal(root, close, undefined, !behind);
  // the caret after the text already there (an error quoted from the notification centre), to go on writing
  const message = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { const m = message.current; if (m) m.setSelectionRange(m.value.length, m.value.length); }, []);

  useEffect(() => {
    let live = true;
    const withReport = (d: string) => (draft.report ? `${draft.report.trim()}\n\n${d}` : d);
    loadDiagnostics().then((d) => { if (live) setDiagnostics(withReport(d)); }, () => { if (live) setDiagnostics(withReport(`SkitchCraft ${version}`)); });
    return () => { live = false; };
  }, [loadDiagnostics, draft.report, version]);

  const kinds = draft.report ? [{ id: 'crash' as const, label: 'Crash' }, ...FEEDBACK_KINDS] : FEEDBACK_KINDS;
  const canSend = state === 'edit' && draft.message.trim() !== '';

  const send = async () => {
    if (!canSend) return;
    setState('sending'); setError(null);
    const payload = feedbackPayload({ ...draft, diagnostics: draft.attach ? diagnostics : null }, { version, userAgent: navigator.userAgent, locale: currentLang() });
    const result = await sendFeedback(payload);
    if (result === 'sent') { saveEmail(draft.email.trim()); setState('sent'); return; }
    setState('edit'); setError(ERRORS[result]);
  };

  /** The same form on the site, filled with this draft and the diagnostics; the sheet closes and keeps the draft. */
  const continueInBrowser = async () => {
    if (state !== 'edit') return;
    setError(null);
    try {
      await openUrl(await feedbackPageUrl({
        kind: draft.kind, message: draft.message, email: draft.email.trim(), attach: draft.attach,
        diagnostics: diagnostics ?? `SkitchCraft ${version}`, shot: draft.screenshot != null,
        version, platform: platformOf(navigator.userAgent), locale: currentLang(),
      }));
      onClose();
    } catch {
      setError('The feedback page could not be opened.');
    }
  };

  return (
    <div className="overlay about-overlay" inert={behind} onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div ref={root} className="about-card support-card" role="dialog" aria-modal="true" aria-labelledby="fb-title">
        <h2 id="fb-title">{t('Send feedback')}</h2>
        {state === 'sent' && (<>
          <p role="status">{t('Thank you! Your message was sent.')}</p>
          <div className="about-actions"><button type="button" className="ctx-btn primary" onClick={onSent} autoFocus>{t('Close')}</button></div>
        </>)}
        {state !== 'sent' && (
          <form className="support-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
            <div className="set-seg support-kinds" role="radiogroup" aria-label={t('What is it about?')}>
              {kinds.map((k) => (
                <button key={k.id} type="button" role="radio" aria-checked={draft.kind === k.id} className="seg-btn" onClick={() => set({ kind: k.id })}>{t(k.label)}</button>
              ))}
            </div>
            <textarea ref={message} className="support-message" value={draft.message} maxLength={MAX_MESSAGE_LENGTH} rows={5} autoFocus
              aria-label={t('Message')} placeholder={t('Tell us what happened, or what you would like.')}
              onChange={(e) => set({ message: e.target.value })}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void send(); } }} />
            {(draft.screenshot || canCapture) && <div className="support-shot">
              {draft.screenshot ? (<>
                <img src={`data:image/jpeg;base64,${draft.screenshot}`} alt={t('Attached screenshot')} />
                <button type="button" className="ctx-btn" onClick={() => set({ screenshot: null })}>{t('Remove')}</button>
              </>) : (<>
                <span className="support-shot-label">{t('Show us with a picture:')}</span>
                <button type="button" className="ctx-btn" onClick={onCapture}>{t('Capture this window…')}</button>
              </>)}
            </div>}
            <input className="support-email" type="email" value={draft.email} autoComplete="email" spellCheck={false}
              aria-label={t('Your e-mail (optional, so we can answer)')} placeholder={t('Your e-mail (optional, so we can answer)')}
              onChange={(e) => set({ email: e.target.value })} />
            <label className="set-check"><input type="checkbox" checked={draft.attach} onChange={(e) => set({ attach: e.target.checked })} />{t('Attach diagnostics (version, system and recent log)')}</label>
            {draft.attach && (
              <details className="support-diag">
                <summary>{t('See what is attached')}</summary>
                <pre>{diagnostics ?? '…'}</pre>
              </details>
            )}
            <p className="set-note">{t('Only what you see here is sent. Bug reports and ideas become public GitHub issues; your e-mail stays private.')}</p>
            <button type="button" className="link-btn support-web" disabled={state !== 'edit'} onClick={() => void continueInBrowser()}
              title={t('Opens this form on skitchcraft.com, with your message and the diagnostics. The screenshot stays here.')}>
              {t('Continue in your browser')}
            </button>
            {error && <p className="set-error" role="alert">{t(error)}</p>}
            <div className="about-actions support-actions">
              <button type="button" className="ctx-btn" disabled={state === 'sending'} onClick={onCancel}>{t('Cancel')}</button>
              <button type="submit" className="ctx-btn primary" disabled={!canSend}>{state === 'sending' ? t('Sending…') : t('Send')}</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

/** Shown while the sheet is hidden: annotate the picture with the usual tools, then attach it. */
export function ScreenshotBar({ hasPicture, busy, onAttach, onBack }: { hasPicture: boolean; busy: boolean; onAttach(): void; onBack(): void }) {
  return (
    <div className="support-bar" role="region" aria-label={t('Send feedback')}>
      <span>{hasPicture ? t('Mark what is wrong with the tools, then attach the picture.') : t('The screenshot was closed.')}</span>
      <button type="button" className="ctx-btn" onClick={onBack}>{t('Back to feedback')}</button>
      <button type="button" className="ctx-btn primary" disabled={!hasPicture || busy} onClick={onAttach}>{t('Attach to feedback')}</button>
    </div>
  );
}
