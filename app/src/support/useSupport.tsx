// Beta support in a workspace window: the feedback, update and release notes sheets, the beta surveys, the crash
// report of an earlier run, the automatic update check, and interface errors kept in the log.
import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import type { Backend } from '../lib/backend';
import { BUILD_COMMIT, BUILD_DATE } from '../lib/buildInfo';
import type { ImageSummary, UpdateInfo } from '../lib/types';
import type { NotifyType } from '../ui/notifications';
import type { ToastAction } from '../ui/Toasts';
import { FeedbackSheet, ScreenshotBar, newDraft, type FeedbackDraftState } from './FeedbackSheet';
import { failureTitle, NOTES_FAILED, ReleaseNotesSheet } from './ReleaseNotesSheet';
import { UPDATE_FAILED, UpdateSheet } from './UpdateSheet';
import { useRating } from './useRating';
import { useSurveys } from './useSurveys';
import { appendOnce, errorReportMessage, withBuild, type FeedbackKind } from './feedback';

type Notify = (type: NotifyType, title: string, detail?: string, action?: ToastAction) => void;

/** Preference (session store): false turns the automatic check off. */
export const AUTO_UPDATE_PREF = 'updates.auto';
/** When the last automatic check ran (localStorage, shared by every window of the app). */
const LAST_CHECK_KEY = 'sc.update.lastCheck';
export const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
/** Let the app settle before asking the network. */
const FIRST_CHECK_DELAY_MS = 20_000;

/** Whether an automatic check is due, given the time of the last one (ms, or null). */
export function checkDue(last: number | null, now: number): boolean {
  return last == null || !Number.isFinite(last) || now - last >= CHECK_INTERVAL_MS || now < last;
}

function lastCheck(): number | null {
  try { const v = localStorage.getItem(LAST_CHECK_KEY); return v == null ? null : Number(v); } catch { return null; }
}
function markChecked(now: number) {
  try { localStorage.setItem(LAST_CHECK_KEY, String(now)); } catch { /* storage off: checks at each start */ }
}

/** localStorage: a report and its screenshot, handed from a window with a picture open to the new window that takes
 * the screenshot, so the picture is not replaced. */
const HANDOFF_KEY = 'sc.bugReport.handoff';
/** A handoff older than this is left over from an earlier run: dropped. */
const HANDOFF_MAX_AGE_MS = 60_000;
interface Handoff { summary: ImageSummary; draft: FeedbackDraftState; at: number }

export function handOff(summary: ImageSummary, draft: FeedbackDraftState): boolean {
  try { localStorage.setItem(HANDOFF_KEY, JSON.stringify({ summary, draft, at: Date.now() } satisfies Handoff)); return true; } catch { return false; }
}
/** The report handed to this window, if any (read once: it is removed). */
export function takeHandoff(now = Date.now()): Handoff | null {
  try {
    const raw = localStorage.getItem(HANDOFF_KEY);
    if (raw == null) return null;
    localStorage.removeItem(HANDOFF_KEY);
    const h = JSON.parse(raw) as Handoff;
    return h?.summary && h.draft && now - h.at >= 0 && now - h.at <= HANDOFF_MAX_AGE_MS ? h : null;
  } catch { return null; }
}
/** One read per process (StrictMode runs effects twice). */
let handoffTaken = false;

/** Resolves once the next frame is on screen. */
function afterPaint(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 30))));
}

/** One read per process: the report is removed when read, and StrictMode runs effects twice. */
let crashReport: Promise<string | null> | null = null;
let errorsHooked = false;

/** The error as one log line (with its stack when there is one). */
export function describeError(reason: unknown): string {
  if (reason instanceof Error) return reason.stack || `${reason.name}: ${reason.message}`;
  try { return typeof reason === 'string' ? reason : JSON.stringify(reason); } catch { return String(reason); }
}

/** What the window offers the feedback sheet for its screenshot (given at render time). */
export interface SupportHost {
  /** A picture is open (the annotated screenshot is taken from it). */
  hasPicture: boolean;
  /** Something is open (a picture, a video, a PDF): the screenshot opens in a new window instead of replacing it. */
  occupied: boolean;
  /** Screen capture works on this system. */
  canCapture: boolean;
  /** Screenshot of this window as it is now, as a new document not shown yet; null when none was taken. */
  captureWindow(): Promise<ImageSummary | null>;
  /** Shows the screenshot in this window, to annotate; resolves true when it shows. */
  openCapture(summary: ImageSummary): Promise<boolean>;
  /** Opens a new, empty workspace window (it picks up the report handed over in localStorage). */
  openWindow(): void;
  /** The open picture with its annotations, as a base64 JPEG; null when there is none. */
  snapshot(): Promise<string | null>;
  /** Another dialog (About) sits over the feedback sheet: the sheet leaves the keyboard to it. */
  covered?: boolean;
  /** A dialog, menu or capture is on screen: a survey offer waits. */
  busy?: boolean;
  /** An edit is in progress (text being typed, a crop, an image edit, a save or a copy that runs): with `busy`, no
   * request to rate the app shows. */
  editing?: boolean;
}

export function useSupport({ backend, version, notify }: { backend: Backend; version: string; notify: Notify }) {
  /** The feedback being written: kept while the sheet is hidden, and after Cancel, until it is sent. */
  const [draft, setDraft] = useState<FeedbackDraftState | null>(null);
  /** 'sheet': the sheet shows; 'capturing': nothing shows while the window is captured; 'picture': hidden while the
   * person annotates the screenshot. */
  const [feedbackView, setFeedbackView] = useState<'closed' | 'sheet' | 'capturing' | 'picture'>('closed');
  /** The window's screenshot tools, as of its last render. */
  const hostRef = useRef<SupportHost | null>(null);
  const viewRef = useRef(feedbackView); viewRef.current = feedbackView;
  const [attaching, setAttaching] = useState(false);
  const [update, setUpdate] = useState<{ found: UpdateInfo | null } | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  /** One of these sheets is open: a survey offer waits. */
  const sheetsRef = useRef(false);
  sheetsRef.current = feedbackView !== 'closed' || update != null || notesOpen;
  const notifyRef = useRef(notify); notifyRef.current = notify;
  /** The card that asks for a star is on screen: a survey offer waits. */
  const ratingOpen = useRef(false);
  const surveys = useSurveys({ backend, version, busy: () => sheetsRef.current || !!hostRef.current?.busy || ratingOpen.current });
  const rating = useRating({
    backend, surveyOffered: surveys.offered,
    busy: () => sheetsRef.current || !!hostRef.current?.busy || !!hostRef.current?.editing,
    onError: (e) => notifyRef.current('error', t('The App Store could not be opened'), describeError(e)),
  });
  ratingOpen.current = rating.open;

  // interface errors go to the log, so a bug report's diagnostics show them
  useEffect(() => {
    if (errorsHooked) return;
    errorsHooked = true;
    const log = (text: string) => { void backend.logUiError(text).catch(() => {}); };
    window.addEventListener('error', (e) => log(`${describeError(e.error ?? e.message)} (${e.filename}:${e.lineno}:${e.colno})`));
    window.addEventListener('unhandledrejection', (e) => log(`unhandled rejection: ${describeError(e.reason)}`));
  }, [backend]);

  // a crash in an earlier run: offer to send its report
  useEffect(() => {
    crashReport ??= backend.takeCrashReport().catch(() => null);
    let live = true;
    void crashReport.then((report) => {
      if (!live || !report) return;
      crashReport = Promise.resolve(null); // offered once
      notifyRef.current('app', 'SkitchCraft had a problem last time', 'Sending a report helps us fix it.',
        { label: 'Send report', run: () => { setDraft(newDraft('crash', report)); setFeedbackView('sheet'); } });
    });
    return () => { live = false; };
  }, [backend]);

  // automatic update check: once a day, a while after start, unless turned off in Settings
  useEffect(() => {
    let live = true;
    const timer = setTimeout(async () => {
      try {
        if (!(await backend.updateSupported())) return;
        if ((await backend.prefGet<boolean>(AUTO_UPDATE_PREF)) === false) return;
        const now = Date.now();
        if (!live || !checkDue(lastCheck(), now)) return;
        markChecked(now);
        const found = await backend.updateCheck();
        if (!live || !found) return;
        notifyRef.current('app', t('SkitchCraft {v} is available', { v: found.version }), 'Restart to install it.',
          { label: 'Update…', run: () => { setNotesOpen(false); setUpdate({ found }); } });
      } catch { /* offline or server down: try again next time */ }
    }, FIRST_CHECK_DELAY_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [backend]);

  /** Captures the window without the sheet over it, then shows the picture to annotate with the bar to attach it:
   * here when nothing is open, else in a new window that takes the report over (the open picture stays). */
  const captureWindow = useCallback(async (report: FeedbackDraftState) => {
    const host = hostRef.current;
    if (!host?.canCapture) { setFeedbackView('sheet'); return; }
    setFeedbackView('capturing');
    await afterPaint(); // the sheet and the bar are gone from the screen
    const shot = await host.captureWindow().catch(() => null);
    if (!shot) { setFeedbackView('sheet'); return; }
    if (host.occupied) {
      if (!handOff(shot, report)) { notifyRef.current('error', 'The screenshot could not be opened'); setFeedbackView('sheet'); return; }
      host.openWindow();
      setDraft(null); setFeedbackView('closed');
      return;
    }
    const shown = await host.openCapture(shot).catch(() => false);
    setFeedbackView(shown ? 'picture' : 'sheet');
  }, []);
  /** The bug button: starts a report with a screenshot of the window; while one is in progress, shows or hides it. */
  const reportBug = useCallback(() => {
    if (viewRef.current === 'capturing') return;
    if (draft) { setFeedbackView((v) => (v === 'sheet' ? 'closed' : 'sheet')); return; }
    const report = newDraft('bug');
    setDraft(report);
    void captureWindow(report);
  }, [draft, captureWindow]);
  /** Help menu, About: opens the feedback sheet on `kind`, without a screenshot (a report in progress keeps its text). */
  const sendFeedback = useCallback((kind: FeedbackKind) => {
    if (viewRef.current === 'capturing') return;
    setDraft((d) => (d ? { ...d, kind: d.kind === 'crash' ? d.kind : kind } : newDraft(kind)));
    setFeedbackView('sheet');
  }, []);

  /** Notification centre, on an error: opens the feedback sheet on a bug report that quotes the error (added to a
   * report in progress). Nothing is sent before the person presses Send. */
  const reportError = useCallback((text: string, detail?: string) => {
    if (viewRef.current === 'capturing') return;
    const block = errorReportMessage(text, detail, t);
    setDraft((d) => (d
      ? { ...d, kind: d.kind === 'crash' ? d.kind : 'bug', message: appendOnce(d.message, block) }
      : { ...newDraft('bug'), message: block }));
    setFeedbackView('sheet');
  }, []);

  /** Opens the bug report over the sheets of a failure, which close. */
  const reportFailure = useCallback((title: string, reason: string) => {
    setNotesOpen(false); setUpdate(null);
    reportError(failureTitle(title, reason), reason);
  }, [reportError]);
  /** A failure shown in a sheet is kept as a notification too, so it can still be reported once the sheet is closed. */
  const notifyFailure = useCallback((title: string, reason: string) => {
    void backend.logUiError(`${title} ${reason}`).catch(() => {});
    notifyRef.current('error', failureTitle(title, reason), reason, { label: 'Report this error', run: () => reportFailure(title, reason) });
  }, [backend, reportFailure]);

  // a report handed over by another window: show its screenshot here, to annotate
  useEffect(() => {
    if (handoffTaken) return;
    handoffTaken = true;
    const h = takeHandoff();
    if (!h) return;
    setDraft(h.draft);
    setFeedbackView('capturing');
    // let the new window finish starting before the screenshot becomes its document
    setTimeout(() => {
      const host = hostRef.current;
      void (host ? host.openCapture(h.summary).catch(() => false) : Promise.resolve(false))
        .then((shown) => setFeedbackView(shown ? 'picture' : 'sheet'));
    }, 300);
  }, []);
  /** Cancel: the report is dropped. */
  const discard = useCallback(() => { setDraft(null); setFeedbackView('closed'); }, []);
  const sent = useCallback(() => { setDraft(null); setFeedbackView('closed'); }, []); // after the sheet's "Thank you"
  /** Opens the update window on top: a release notes window over it is closed, or the update window would open
   * hidden behind it. */
  const checkUpdates = useCallback(() => { setNotesOpen(false); setUpdate((u) => u ?? { found: null }); }, []);
  const showReleaseNotes = useCallback(() => setNotesOpen(true), []);
  const copyDiagnostics = useCallback(async () => {
    try {
      await backend.writeClipboardText(withBuild(await backend.diagnostics(), BUILD_DATE, BUILD_COMMIT));
      notifyRef.current('clipboard', 'Diagnostics copied');
    } catch (e) { notifyRef.current('error', 'Copy failed', describeError(e)); }
  }, [backend]);
  const showLog = useCallback(async () => {
    try { await backend.revealInFolder(await backend.logPath()); } catch (e) { notifyRef.current('error', 'The log file could not be shown', describeError(e)); }
  }, [backend]);
  // the build's date and commit are known here (vite.config.ts), not in Rust
  const loadDiagnostics = useCallback(() => backend.diagnostics().catch(() => `SkitchCraft ${version}`).then((d) => withBuild(d, BUILD_DATE, BUILD_COMMIT)), [backend, version]);
  const openUrl = useCallback((url: string) => backend.openUrl(url), [backend]);

  const render = (host: SupportHost) => { hostRef.current = host; return (<>
    {draft && feedbackView === 'sheet' && (
      <FeedbackSheet draft={draft} onDraft={setDraft} behind={host.covered || notesOpen || update != null} version={version} loadDiagnostics={loadDiagnostics}
        canCapture={host.canCapture} onCapture={() => void captureWindow(draft)}
        onSent={sent} onCancel={discard} onClose={() => setFeedbackView('closed')} openUrl={openUrl} />
    )}
    {draft && feedbackView === 'picture' && (
      <ScreenshotBar hasPicture={host.hasPicture} busy={attaching} onBack={() => setFeedbackView('sheet')}
        onAttach={() => {
          setAttaching(true);
          host.snapshot().then(
            (shot) => { if (shot) setDraft((d) => (d ? { ...d, screenshot: shot } : d)); setFeedbackView('sheet'); },
            (e) => notifyRef.current('error', 'The picture could not be attached', describeError(e)),
          ).finally(() => setAttaching(false));
        }} />
    )}
    {update && <UpdateSheet backend={backend} version={version} found={update.found} behind={notesOpen}
      onReleaseNotes={showReleaseNotes} onFailed={(m) => notifyFailure(UPDATE_FAILED, m)} onReport={(m) => reportFailure(UPDATE_FAILED, m)} onClose={() => setUpdate(null)} />}
    {notesOpen && <ReleaseNotesSheet version={version} siteCheck={() => backend.siteCheck()}
      onFailed={(m) => notifyFailure(NOTES_FAILED, m)} onReport={(m) => reportFailure(NOTES_FAILED, m)} onClose={() => setNotesOpen(false)} />}
    {surveys.render()}
    {rating.render()}
  </>); };
  /** A report is in progress, from its start until it is sent or cancelled (the bug button shows it). */
  const reporting = draft != null;
  return {
    render, reportBug, sendFeedback, reportError, reporting, checkUpdates,
    copyDiagnostics, showLog, showReleaseNotes, openSurvey: surveys.openSurvey,
    /** Help ▸ Rate SkitchCraft… / Star on GitHub…; and what the window reports after a successful export, copy or share. */
    rate: rating.rate, rateInStore: rating.store, succeeded: rating.success,
  };
}
