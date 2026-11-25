// Beta support in a workspace window: the feedback and update sheets, the crash report of an earlier run, the
// automatic update check, and interface errors kept in the log.
import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import type { Backend } from '../lib/backend';
import type { UpdateInfo } from '../lib/types';
import type { NotifyType } from '../ui/notifications';
import type { ToastAction } from '../ui/Toasts';
import { FeedbackSheet, type FeedbackRequest } from './FeedbackSheet';
import { UpdateSheet } from './UpdateSheet';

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

/** One read per process: the report is removed when read, and StrictMode runs effects twice. */
let crashReport: Promise<string | null> | null = null;
let errorsHooked = false;

/** The error as one log line (with its stack when there is one). */
export function describeError(reason: unknown): string {
  if (reason instanceof Error) return reason.stack || `${reason.name}: ${reason.message}`;
  try { return typeof reason === 'string' ? reason : JSON.stringify(reason); } catch { return String(reason); }
}

export function useSupport({ backend, version, notify }: { backend: Backend; version: string; notify: Notify }) {
  const [feedback, setFeedback] = useState<FeedbackRequest | null>(null);
  const [update, setUpdate] = useState<{ found: UpdateInfo | null } | null>(null);
  const notifyRef = useRef(notify); notifyRef.current = notify;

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
        { label: 'Send report', run: () => setFeedback({ kind: 'crash', report }) });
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
          { label: 'Update…', run: () => setUpdate({ found }) });
      } catch { /* offline or server down: try again next time */ }
    }, FIRST_CHECK_DELAY_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [backend]);

  const sendFeedback = useCallback(() => setFeedback({ kind: 'bug' }), []);
  const checkUpdates = useCallback(() => setUpdate({ found: null }), []);
  const copyDiagnostics = useCallback(async () => {
    try {
      await backend.writeClipboardText(await backend.diagnostics());
      notifyRef.current('clipboard', 'Diagnostics copied');
    } catch (e) { notifyRef.current('error', 'Copy failed', describeError(e)); }
  }, [backend]);
  const showLog = useCallback(async () => {
    try { await backend.revealInFolder(await backend.logPath()); } catch (e) { notifyRef.current('error', 'The log file could not be shown', describeError(e)); }
  }, [backend]);
  const loadDiagnostics = useCallback(() => backend.diagnostics(), [backend]);

  const ui = (<>
    {feedback && <FeedbackSheet request={feedback} version={version} loadDiagnostics={loadDiagnostics} onClose={() => setFeedback(null)} />}
    {update && <UpdateSheet backend={backend} version={version} found={update.found} onClose={() => setUpdate(null)} />}
  </>);
  return { ui, sendFeedback, checkUpdates, copyDiagnostics, showLog };
}
