// Side-by-side comparison with synchronized zoom (PRD P1 "Image comparison"). Contract: docs/p1-foundations.md "UI (viewer)".
// Two independent ImageCanvas instances (own tile renderer and cache each). In the browser mock both sides may be the same
// document (openImage always returns docId 1); that still renders, it just shows the same image twice.
import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import type { Backend } from '../lib/backend';
import type { ImageSummary } from '../lib/types';
import { ImageCanvas, type CanvasHandle } from '../viewer/ImageCanvas';
import type { NormView } from '../viewer/viewport';
import { syncTargetView } from './sync';
import './compare.css';
import { keyTip, useKeysShown } from '../ui/shortcutHints';

export type { NormView };

export interface CompareViewProps {
  backend: Backend;
  left: ImageSummary;
  right: ImageSummary;
  onClose(): void;
  onSwap(): void;
}

const noop = () => {};
const isField = (t: EventTarget | null) => t instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);

export function CompareView({ backend, left, right, onClose, onSwap }: CompareViewProps) {
  useKeysShown(); // tooltips follow the "Show shortcuts" switch
  const leftRef = useRef<CanvasHandle>(null), rightRef = useRef<CanvasHandle>(null);
  const [sync, setSync] = useState(true);
  const syncR = useRef(sync); syncR.current = sync;
  // Set while a bulk action (Fit both, 100 % both) drives both canvases, so they do not pull each other around.
  const muted = useRef(false);
  const [error, setError] = useState<string | null>(null);

  const follow = useCallback((to: React.RefObject<CanvasHandle | null>, v: NormView) => {
    if (muted.current) return;
    const target = to.current;
    const next = target ? syncTargetView(v, target.getView(), syncR.current) : null;
    if (next) target!.setView(next); // programmatic: does not call onViewChange, so no echo
  }, []);
  const onLeftView = useCallback((v: NormView) => follow(rightRef, v), [follow]);
  const onRightView = useCallback((v: NormView) => follow(leftRef, v), [follow]);

  const both = (fn: (h: CanvasHandle) => void) => {
    muted.current = true;
    try { for (const h of [leftRef.current, rightRef.current]) if (h) fn(h); } finally { muted.current = false; }
  };
  const toggleSync = () => {
    const on = !sync;
    setSync(on);
    const v = leftRef.current?.getView();
    if (on && v) { const next = syncTargetView(v, rightRef.current?.getView() ?? null, true); if (next) rightRef.current?.setView(next); }
  };

  useEffect(() => {
    const kd = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || isField(e.target)) return;
      e.preventDefault(); onClose();
    };
    window.addEventListener('keydown', kd);
    return () => window.removeEventListener('keydown', kd);
  }, [onClose]);

  const pane = (doc: ImageSummary, side: 'left' | 'right', ref: React.RefObject<CanvasHandle | null>, onViewChange: (v: NormView) => void) => (
    <section className="compare-pane" aria-label={`${side === 'left' ? 'Left' : 'Right'} image: ${doc.fileName}`}>
      <div className="compare-label" title={doc.path}>{doc.fileName}<span className="compare-dims">{doc.width} × {doc.height}</span></div>
      <div className="compare-stage">
        <ImageCanvas
          ref={ref} doc={doc} backend={backend} wheelMode="auto"
          onToolDown={noop} onToolMove={noop} onToolUp={noop} onToolCancel={noop}
          onZoom={noop} onError={setError} onViewChange={onViewChange}
        />
      </div>
    </section>
  );

  return (
    <div className="compare-view" role="region" aria-label={t('Compare images')}>
      <div className="compare-toolbar" role="toolbar" aria-label={t('Compare tools')}>
        <button type="button" className="compare-btn" aria-pressed={sync} onClick={toggleSync} title={t('Keep zoom and position the same on both sides')}>
          <span className="compare-check" aria-hidden="true">{sync ? '✓' : ''}</span>Sync zoom and position
        </button>
        <span className="compare-sep" aria-hidden="true" />
        <button type="button" className="compare-btn" onClick={() => both((h) => h.fit())}>{t('Fit both')}</button>
        <button type="button" className="compare-btn" onClick={() => both((h) => h.actual())}>{t('100% both')}</button>
        <button type="button" className="compare-btn" onClick={onSwap} title={t('Swap left and right')}>{t('Swap')}</button>
        <span className="compare-spacer" />
        {error && <span className="compare-error" role="alert">{error}</span>}
        <button type="button" className="compare-btn" onClick={onClose} title={keyTip(t('Close'), 'Esc')}>{t('Close')}</button>
      </div>
      <div className="compare-panes">
        {pane(left, 'left', leftRef, onLeftView)}
        {pane(right, 'right', rightRef, onRightView)}
      </div>
    </div>
  );
}
