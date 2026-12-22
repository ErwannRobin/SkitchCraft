// Scrolling capture, once the area is picked: the frame around the area (`rec-scroll-frame`, clicks and the wheel go
// through it) and the panel beside it (`rec-scroll`): the picture so far, Done and Cancel. The backend scrolls
// the area by itself, or the user does by hand (they moved the mouse, or Accessibility access is missing), and sends the
// picture as it grows (`scroll-progress`).
import { useEffect, useState } from 'react';
import { t } from '../i18n';
import type { Backend } from '../lib/backend';
import type { ScrollInfo } from '../lib/types';
import './record.css';

/** Also the outline of the picked area while a timed capture counts down (`rec-countdown-frame`). */
export function ScrollFrame() {
  return <div className="scroll-frame" />;
}

export function ScrollPanel({ backend }: { backend: Backend }) {
  const [info, setInfo] = useState<ScrollInfo | null>(null);
  const [ending, setEnding] = useState(false);
  useEffect(() => {
    let live = true;
    const off = backend.onScrollProgress((i) => { if (live) setInfo(i); });
    // the first state may have been sent before this window loaded
    void backend.scrollCaptureInfo().then((i) => { if (live && i) setInfo((cur) => cur ?? i); }).catch(() => {});
    return () => { live = false; void off.then((f) => f()); };
  }, [backend]);
  const done = () => { setEnding(true); void backend.scrollCaptureDone(); };
  const cancel = () => { setEnding(true); void backend.cancelCapture(); };
  return (
    <div className="scroll-panel">
      <div className="scroll-preview">{info?.preview && <img src={info.preview} alt="" draggable={false} />}</div>
      <div className="scroll-size">{info ? `${info.width} × ${info.height}` : ' '}</div>
      <p className={info?.lost ? 'scroll-hint lost' : 'scroll-hint'} role="status">
        {info?.lost
          ? t('Lost track: scroll back to where the picture ends, then go on more slowly.')
          : info?.mode === 'manual' || info?.mode === 'denied' ? t('Scroll the area slowly. The picture grows here.')
          : t('Scrolling by itself. Move the mouse to scroll by hand.')}
      </p>
      {info?.mode === 'denied' && (
        <div className="scroll-access">
          <p className="scroll-hint">{t('To scroll by itself next time, SkitchCraft needs Accessibility access.')}</p>
          <button type="button" onClick={() => { void backend.requestResizeAccess().catch(() => {}); }}>{t('Open System Settings')}</button>
        </div>
      )}
      <div className="scroll-actions">
        <button type="button" onClick={cancel} disabled={ending}>{t('Cancel')}</button>
        <button type="button" className="primary" onClick={done} disabled={ending}>{t('Done')}</button>
      </div>
    </div>
  );
}
