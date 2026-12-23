// "Capture sized window" and "Record sized window" (advanced mode): the window and the size of the picture or
// the video. The window is clicked on the capture picker (record/RegionPicker.tsx), or chosen by name (one that others
// cover cannot be clicked); the app resizes it, captures or records it and gives it its size back.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { errorMessage, type Backend, type SizedRecord } from '../lib/backend';
import type { SizableWindow } from '../lib/types';
import { useModal } from '../ui/useModal';
import { MAX_SIDE, SIZE_PRESETS, loadChoice, orientationOf, oriented, parseSide, saveChoice, type Orientation } from './sizedCapture';
import '../edit/edit.css';
import './platform.css';
import { t } from '../i18n';

/** `picker`: the window can be clicked on the screen (else it is chosen by name only). `record`: the window is recorded
 *  (a video), not captured. */
export function SizedCaptureSheet({ backend, picker, record = false, onCapture, onCancel }: { backend: Backend; picker: boolean; record?: boolean; onCapture(r: SizedRecord): void; onCancel(): void }) {
  const title = record ? t('Record sized window') : t('Capture sized window');
  const root = useRef<HTMLDivElement>(null);
  useModal(root, onCancel);
  const [first] = useState(loadChoice);
  const [width, setWidth] = useState(String(first.width));
  const [height, setHeight] = useState(String(first.height));
  const [restore, setRestore] = useState(first.restore);
  // kept for square sizes, which have none: the presets follow it
  const [chosenOrientation, setOrientation] = useState<Orientation>(orientationOf(first.width, first.height) ?? 'landscape');
  const [windows, setWindows] = useState<SizableWindow[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  /** The window chosen by name, null: the one clicked on the screen. */
  const [picked, setPicked] = useState<number | null>(null);

  const refresh = useCallback(() => {
    setWindows(null); setListError(null);
    void backend.sizableWindows().then((list) => {
      setWindows(list);
      setPicked((cur) => (cur !== null && list.some((x) => x.id === cur) ? cur : picker ? null : list[0]?.id ?? null));
    }).catch((e) => { setWindows([]); setPicked(null); setListError(errorMessage(e).message); });
  }, [backend, picker]);
  useEffect(refresh, [refresh]);

  const w = parseSide(width);
  const h = parseSide(height);
  const ready = w !== null && h !== null && (picker || picked !== null);
  const orientation = (w !== null && h !== null ? orientationOf(w, h) : null) ?? chosenOrientation;
  const setSize = (s: { w: number; h: number }) => { setWidth(String(s.w)); setHeight(String(s.h)); };
  const turn = (o: Orientation) => {
    setOrientation(o);
    if (w !== null && h !== null) setSize(oriented({ w, h }, o));
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (w === null || h === null || !ready) return;
    saveChoice({ width: w, height: h, restore });
    onCapture({ id: picked, width: w, height: h, restore });
  };

  return (
    <div className="edit-sheet-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div ref={root} className="edit-sheet sized-capture" role="dialog" aria-modal="true" aria-label={title}>
        <form onSubmit={submit} style={{ display: 'contents' }}>
          <h2>{title}</h2>
          <div className="sized-window">
            <select aria-label={t('Window')} value={picked ?? ''} disabled={!picker && !windows?.length} onChange={(e) => setPicked(e.currentTarget.value === '' ? null : Number(e.currentTarget.value))}>
              {picker && <option value="">{t('Click it on the screen')}</option>}
              {windows === null && <option value="" disabled={picker}>{t('Loading windows…')}</option>}
              {windows?.length === 0 && <option value="" disabled={picker}>{t('No other window is open')}</option>}
              {windows?.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
            </select>
            <button type="button" onClick={refresh} disabled={windows === null}>{t('Refresh')}</button>
          </div>
          {listError && <div className="edit-sheet-error" role="alert">{listError}</div>}
          <div className="edit-sheet-grid sized-grid">
            <span>{t('Width')}</span>
            <input type="text" inputMode="numeric" value={width} onChange={(e) => setWidth(e.currentTarget.value)} aria-label={t('Width in pixels')} aria-invalid={w === null} />
            <span>{t('Height')}</span>
            <input type="text" inputMode="numeric" value={height} onChange={(e) => setHeight(e.currentTarget.value)} aria-label={t('Height in pixels')} aria-invalid={h === null} />
          </div>
          <div className="edit-sheet-row" role="group" aria-label={t('Orientation')}>
            {(['landscape', 'portrait'] as const).map((o) => (
              <button key={o} type="button" aria-pressed={orientation === o} onClick={() => turn(o)}>
                <span className={`sized-orientation ${o}`} aria-hidden="true" />
                {o === 'landscape' ? t('Landscape') : t('Portrait')}
              </button>
            ))}
          </div>
          <div className="edit-sheet-row">
            {SIZE_PRESETS.map((preset) => oriented(preset, orientation)).map((p) => (
              <button key={`${p.w}x${p.h}`} type="button" aria-pressed={w === p.w && h === p.h} onClick={() => setSize(p)}>{p.w} × {p.h}</button>
            ))}
          </div>
          <label className="set-check">
            <input type="checkbox" checked={restore} onChange={(e) => setRestore(e.currentTarget.checked)} />
            {t('Give the window its size back after')}
          </label>
          <div className="edit-sheet-error" role="alert">{w === null || h === null ? t('Each side must be between 1 and {max} px', { max: MAX_SIDE }) : ''}</div>
          <div className="edit-sheet-row end">
            <button type="button" onClick={onCancel}>{t('Cancel')}</button>
            <button type="submit" className="edit-apply" disabled={!ready}>{picked === null && picker ? t('Choose window…') : record ? t('Record') : t('Capture')}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
