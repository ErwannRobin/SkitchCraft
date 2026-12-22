// "Timed capture…": the mode and the delay, then the pick and a countdown before the picture (menus, tooltips, hover states).
import { useRef, useState, type FormEvent } from 'react';
import type { CaptureMode } from '../lib/types';
import { useModal } from '../ui/useModal';
import { TIMED_DELAYS, loadTimedChoice, saveTimedChoice, type TimedChoice } from './timedCapture';
import '../edit/edit.css';
import './platform.css';
import { t } from '../i18n';

const MODE_LABEL: Record<CaptureMode, string> = { region: 'Region', window: 'Window', screen: 'Screen' };

/** `modes`: the capture modes offered here, in menu order. `picksFirst`: those picked before the countdown, not after. */
export function TimedCaptureSheet({ modes, picksFirst, onCapture, onCancel }: { modes: CaptureMode[]; picksFirst: CaptureMode[]; onCapture(c: TimedChoice): void; onCancel(): void }) {
  const title = t('Timed capture');
  const root = useRef<HTMLDivElement>(null);
  useModal(root, onCancel);
  const [choice, setChoice] = useState(() => loadTimedChoice(modes));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    saveTimedChoice(choice);
    onCapture(choice);
  };

  return (
    <div className="edit-sheet-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div ref={root} className="edit-sheet timed-capture" role="dialog" aria-modal="true" aria-label={title}>
        <form onSubmit={submit} style={{ display: 'contents' }}>
          <h2>{title}</h2>
          <div className="edit-sheet-row" role="group" aria-label={t('Capture')}>
            {modes.map((m) => (
              <button key={m} type="button" aria-pressed={choice.mode === m} onClick={() => setChoice({ ...choice, mode: m })}>{t(MODE_LABEL[m])}</button>
            ))}
          </div>
          <div className="edit-sheet-row" role="group" aria-label={t('Delay')}>
            {TIMED_DELAYS.map((d) => (
              <button key={d} type="button" aria-pressed={choice.delay === d} onClick={() => setChoice({ ...choice, delay: d })}>{t('{n} s', { n: d })}</button>
            ))}
          </div>
          <p className="set-note">{picksFirst.includes(choice.mode) && <>{t('First choose what to capture, then the countdown starts.')} </>}{t('Open the menu or hover the item during the countdown.')}</p>
          <div className="edit-sheet-row end">
            <button type="button" onClick={onCancel}>{t('Cancel')}</button>
            <button type="submit" className="edit-apply">{t('Capture')}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
