// One transparent full-screen window per monitor (label `rec-screen-<n>`) when the screen to record or to capture is
// chosen among several. Clicking one takes that screen; Esc or a right click cancels.
import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import type { Backend } from '../lib/backend';
import './record.css';

/** The monitor index in a screen picker window label, null for other labels. */
export function screenIndex(label: string): number | null {
  const m = /^rec-screen-(\d+)$/.exec(label);
  return m ? Number(m[1]) : null;
}

export function ScreenPicker({ backend, index }: { backend: Backend; index: number }) {
  const done = useRef(false);
  // the backend says which screen the pointer is on (CSS hover only works in the focused window, and sticks)
  const [here, setHere] = useState(false);
  useEffect(() => {
    const off = backend.onRecordHover((i) => setHere(i === index));
    return () => { void off.then((f) => f()); };
  }, [backend, index]);
  // what the screen is for (null while unknown: no hint yet)
  const [capture, setCapture] = useState<boolean | null>(null);
  useEffect(() => { void backend.regionOffer().then((o) => setCapture(o.capture)).catch(() => setCapture(false)); }, [backend]);
  const finish = (chosen: boolean) => {
    if (done.current) return;
    done.current = true;
    void backend.recordScreenPicked(chosen);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') finish(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const w = Math.round(window.screen.width * devicePixelRatio);
  const h = Math.round(window.screen.height * devicePixelRatio);
  return (
    <div className={`rec-screen${here ? ' here' : ''}${capture ? ' capture' : ''}`}
      onContextMenu={(e) => { e.preventDefault(); finish(false); }}
      onPointerUp={(e) => { if (e.button === 0) finish(true); }}>
      <div className="rec-screen-card">
        {capture === false && <span className="record-dot" />}
        <div>
          <div className="rec-screen-name">{t('Screen {n}', { n: index + 1 })} <span className="rec-screen-size">{w} × {h}</span></div>
          {capture !== null && <div>{capture ? t('Click to capture this screen. Esc cancels.') : t('Click to record this screen. Esc cancels.')}</div>}
        </div>
      </div>
    </div>
  );
}
