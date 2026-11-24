// Switches drawn in the background around the image, behind the picture (not in a bar): Show shortcuts and Show labels
// at the bottom right (advanced mode). The Advanced switch is at the right of the band above the image (`StageBand`). The picture covers them; where the background shows, a click reaches them through the
// canvas (`useBackgroundControls`).
import { useCallback, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { t } from '../i18n';
import { useAdvanced } from './advancedMode';
import { setLabelsShown, setShowKeysPref, showKeysPref, useKeysShown, useLabelsShown } from './shortcutHints';
import { SparkleIcon } from './icons';

/** The Advanced switch. */
export function AdvancedSwitch() {
  const [advanced, setAdvanced] = useAdvanced();
  return (
    <button type="button" className={`adv-switch${advanced ? ' on' : ''}`} role="switch" aria-checked={advanced}
      onClick={() => setAdvanced(!advanced)}
      title={t(advanced ? 'Hide advanced tools and panels' : 'Show advanced tools and panels')} aria-label={t('Advanced image tools')}>
      <SparkleIcon /><span>{t('Advanced')}</span><span className="adv-knob" aria-hidden="true" />
    </button>
  );
}

export function StageCorners() {
  const [advanced] = useAdvanced();
  useKeysShown(); // re-render when the switches change
  const labels = useLabelsShown();
  // advanced mode: Show shortcuts, and Show labels under it (the Advanced switch itself is in the band above the image)
  return advanced ? (
    <div className="stage-keys">
      <label data-bg-control="" title={t('Show keyboard shortcuts on buttons, in tooltips and beside the image')}>
        <input type="checkbox" checked={showKeysPref()} onChange={(e) => setShowKeysPref(e.target.checked)} />{t('Show shortcuts')}
      </label>
      <label data-bg-control="" title={t('Show text labels on buttons')}>
        <input type="checkbox" checked={labels} onChange={(e) => setLabelsShown(e.target.checked)} />{t('Show labels')}
      </label>
    </div>
  ) : null;
}

/** A rectangle in client px: what the canvas draws; a press inside it stays with the canvas. */
export type PictureRect = { left: number; top: number; right: number; bottom: number } | null;
/** What the canvas draws, in px from the canvas area's top left (null: nothing drawn). */
export type LocalRect = { x: number; y: number; width: number; height: number } | null;

/** The background control under a point, unless the picture covers it there. */
export function bgControlAt(stage: Element, x: number, y: number, picture: PictureRect): HTMLElement | null {
  if (picture && x >= picture.left && x <= picture.right && y >= picture.top && y <= picture.bottom) return null;
  for (const el of stage.querySelectorAll<HTMLElement>('[data-bg-control]')) {
    const r = el.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return el;
  }
  return null;
}

/**
 * Background controls sit behind the canvas, so presses reach the canvas first. Catch them in the capture phase on the
 * stage: a press on the bare background over a control clicks it (and hovering shows it).
 */
export function useBackgroundControls(picture: RefObject<LocalRect>) {
  const hit = (e: ReactPointerEvent<HTMLElement>): HTMLElement | null => {
    const target = e.target as Element;
    // only presses that land on the canvas or the bare stage (not on a bar, a field or a button above it)
    if (target.closest('[data-bg-control]') || (!target.closest('.canvas-wrap') && target !== e.currentTarget && !target.classList.contains('empty-state'))) return null;
    const p = picture.current, wrap = e.currentTarget.querySelector('.canvas-wrap')?.getBoundingClientRect();
    const pic: PictureRect = p && wrap ? { left: wrap.left + p.x, top: wrap.top + p.y, right: wrap.left + p.x + p.width, bottom: wrap.top + p.y + p.height } : null;
    return bgControlAt(e.currentTarget, e.clientX, e.clientY, pic);
  };
  const onPointerDownCapture = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const c = hit(e); if (!c) return;
    e.preventDefault(); e.stopPropagation();
    c.click();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const onPointerMoveCapture = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const c = e.buttons ? null : hit(e);
    for (const el of e.currentTarget.querySelectorAll<HTMLElement>('[data-bg-control]')) el.classList.toggle('bg-hover', el === c);
    // the hand cursor over a control, as over any switch (the canvas above it has its own cursor otherwise)
    e.currentTarget.classList.toggle('over-bg-control', !!c);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const onPointerLeave = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    e.currentTarget.classList.remove('over-bg-control');
    for (const el of e.currentTarget.querySelectorAll<HTMLElement>('.bg-hover')) el.classList.remove('bg-hover');
  }, []);
  return { onPointerDownCapture, onPointerMoveCapture, onPointerLeave };
}
