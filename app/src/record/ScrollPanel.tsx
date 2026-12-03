// Scrolling capture, once the area is picked: the frame around the area (`rec-scroll-frame`, clicks and the wheel go
// through it) and the panel beside it (`rec-scroll`): the picture so far, Done and Cancel. The user scrolls the area by
// hand; the backend grabs it and sends the picture as it grows (`scroll-progress`).
import { useEffect, useState } from 'react';
import { t } from '../i18n';
import type { Backend } from '../lib/backend';
import type { ScrollInfo } from '../lib/types';
import './record.css';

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
          : t('Scroll the area slowly. The picture grows here.')}
      </p>
      <div className="scroll-actions">
        <button type="button" onClick={cancel} disabled={ending}>{t('Cancel')}</button>
        <button type="button" className="primary" onClick={done} disabled={ending}>{t('Done')}</button>
      </div>
    </div>
  );
}
