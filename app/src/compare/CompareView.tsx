// Side-by-side comparison with synchronized zoom (PRD P1 "Image comparison"). Contract: docs/p1-foundations.md "UI (viewer)".
// Overlay mode stacks the two pictures (right on top) with an opacity slider for the top one; both canvases stay mounted
// when switching modes, so each keeps its view.
// Two independent ImageCanvas instances (own tile renderer and cache each). In the browser mock both sides may be the same
// document (openImage always returns docId 1); that still renders, it just shows the same image twice.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../i18n';
import type { Backend } from '../lib/backend';
import type { ImageSummary } from '../lib/types';
import { ImageCanvas, type CanvasHandle } from '../viewer/ImageCanvas';
import type { NormView } from '../viewer/viewport';
import type { WheelMode } from '../ui/commands';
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
  /** The mouse wheel setting (zoom, pan or automatic), as on the stage. */
  wheelMode?: WheelMode;
  /** Where to put the toolbar instead of its own line (simple mode: the line of the Advanced switch). */
  toolbarHost?: HTMLElement | null;
}

export type CompareMode = 'side' | 'overlay';

const noop = () => {};
const isField = (t: EventTarget | null) => t instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);

export function CompareView({ backend, left, right, onClose, onSwap, toolbarHost, wheelMode = 'auto' }: CompareViewProps) {
  useKeysShown(); // tooltips follow the "Show shortcuts" switch
  const leftRef = useRef<CanvasHandle>(null), rightRef = useRef<CanvasHandle>(null);
  const [sync, setSync] = useState(true);
  const [mode, setMode] = useState<CompareMode>('side');
  /** Opacity of the top picture in overlay mode, 0..100. */
  const [opacity, setOpacity] = useState(50);
  const overlay = mode === 'overlay';
  // stacked pictures always move together
  const linked = sync || overlay;
  const syncR = useRef(linked); syncR.current = linked;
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
  const pickMode = (m: CompareMode) => {
    if (m === mode) return;
    setMode(m);
    // stacking: the bottom picture (left) takes the view of the top one (right)
    const v = rightRef.current?.getView();
    if (m === 'overlay' && v) { const next = syncTargetView(v, leftRef.current?.getView() ?? null, true); if (next) leftRef.current?.setView(next); }
  };

  useEffect(() => {
    const kd = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || isField(e.target)) return;
      e.preventDefault(); onClose();
    };
    window.addEventListener('keydown', kd);
    return () => window.removeEventListener('keydown', kd);
  }, [onClose]);

  const label = (doc: ImageSummary) => <span className="compare-name" title={doc.path}>{doc.fileName}<span className="compare-dims">{doc.width} × {doc.height}</span></span>;
  const pane = (doc: ImageSummary, side: 'left' | 'right', ref: React.RefObject<CanvasHandle | null>, onViewChange: (v: NormView) => void) => (
    <section className={`compare-pane ${side}`} aria-label={`${side === 'left' ? 'Left' : 'Right'} image: ${doc.fileName}`}
      style={overlay && side === 'right' ? { opacity: opacity / 100 } : undefined}>
      {!overlay && <div className="compare-label">{label(doc)}</div>}
      <div className="compare-stage">
        <ImageCanvas
          ref={ref} doc={doc} backend={backend} wheelMode={wheelMode}
          onToolDown={noop} onToolMove={noop} onToolUp={noop} onToolCancel={noop}
          onZoom={noop} onError={setError} onViewChange={onViewChange}
        />
      </div>
    </section>
  );

  const toolbar = (
    <div className={`compare-toolbar${toolbarHost ? ' in-band' : ''}`} role="toolbar" aria-label={t('Compare tools')}>
      <span className="compare-modes" role="group" aria-label={t('Compare mode')}>
        <button type="button" className="compare-btn" aria-pressed={!overlay} onClick={() => pickMode('side')} title={t('Show the two pictures next to each other')}>{t('Side by side')}</button>
        <button type="button" className="compare-btn" aria-pressed={overlay} onClick={() => pickMode('overlay')} title={t('Stack the two pictures and fade the top one')}>{t('Overlay')}</button>
      </span>
      <span className="compare-sep" aria-hidden="true" />
      {!overlay && (
        <button type="button" className="compare-btn" aria-pressed={sync} onClick={toggleSync} title={t('Keep zoom and position the same on both sides')}>
          <span className="compare-check" aria-hidden="true">{sync ? '✓' : ''}</span>{t('Sync zoom and position')}
        </button>
      )}
      <button type="button" className="compare-btn" onClick={() => both((h) => h.fit())}>{t('Fit both')}</button>
      <button type="button" className="compare-btn" onClick={() => both((h) => h.actual())}>{t('100% both')}</button>
      <button type="button" className="compare-btn" onClick={onSwap} title={overlay ? t('Swap top and bottom') : t('Swap left and right')}>{t('Swap')}</button>
      <span className="compare-spacer" />
      {error && <span className="compare-error" role="alert">{error}</span>}
      <button type="button" className="compare-btn" onClick={onClose} title={keyTip(t('Close'), 'Esc')}>{t('Close')}</button>
    </div>
  );

  return (
    <div className="compare-view" role="region" aria-label={t('Compare images')}>
      {toolbarHost ? createPortal(toolbar, toolbarHost) : toolbar}
      {overlay && (
        <div className="compare-label compare-fade">
          {label(left)}
          <input type="range" className="compare-opacity" min={0} max={100} step={1} value={opacity}
            onChange={(e) => setOpacity(Number(e.target.value))} aria-label={t('Top picture opacity')} aria-valuetext={`${opacity}%`} />
          <span className="compare-pct" aria-hidden="true">{opacity}%</span>
          {label(right)}
        </div>
      )}
      <div className={`compare-panes${overlay ? ' overlay' : ''}`}>
        {pane(left, 'left', leftRef, onLeftView)}
        {pane(right, 'right', rightRef, onRightView)}
      </div>
    </div>
  );
}
