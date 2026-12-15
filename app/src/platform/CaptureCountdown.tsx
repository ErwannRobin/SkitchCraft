// The countdown window of a timed capture: the seconds left, big; a click cancels (Escape too, a global shortcut).
import { useEffect, useState } from 'react';
import type { Backend } from '../lib/backend';
import { t } from '../i18n';
import '../record/record.css';
import './platform.css';

/** The end of the countdown, in ms since the epoch: set by the backend before the page loads. */
declare global { interface Window { __scCountdownUntil?: number } }
const secondsLeft = () => Math.max(1, Math.ceil(((window.__scCountdownUntil ?? Date.now()) - Date.now()) / 1000));

export function CaptureCountdown({ backend }: { backend: Backend }) {
  const [left, setLeft] = useState(secondsLeft);
  useEffect(() => {
    const timer = window.setInterval(() => setLeft(secondsLeft()), 250);
    return () => window.clearInterval(timer);
  }, []);
  const label = t('Capture in {n} s. Click or press Escape to cancel.', { n: left });
  return (
    <button type="button" className="capture-countdown" aria-label={label} title={label} onClick={() => { void backend.cancelCapture().catch(() => {}); }}>
      <span aria-hidden="true">{left}</span>
    </button>
  );
}
