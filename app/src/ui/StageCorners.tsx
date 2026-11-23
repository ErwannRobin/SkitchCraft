// Switches drawn in the background around the image, behind the picture (not in a bar): Advanced at the top right
// (simple mode; advanced mode moves it into the second line of the top bar, at the same place), Show shortcuts at the
// bottom right (advanced mode). The picture covers them; where the background shows, a click reaches them through the
// canvas (`useBackgroundControls`).
import { useCallback, useEffect, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { t } from '../i18n';
import { useAdvanced } from './advancedMode';
import { setShowKeysPref, showKeysPref, useKeysShown } from './shortcutHints';
import { SparkleIcon } from './icons';

/** The Advanced switch (`bg`: drawn behind the picture, in the background). */
export function AdvancedSwitch({ bg = false }: { bg?: boolean }) {
  const [advanced, setAdvanced] = useAdvanced();
  return (
    <button type="button" className={`adv-switch${bg ? ' stage-adv' : ''}${advanced ? ' on' : ''}`} role="switch" aria-checked={advanced}
      data-bg-control={bg ? '' : undefined} onClick={() => setAdvanced(!advanced)}
      title={t(advanced ? 'Hide advanced tools and panels' : 'Show advanced tools and panels')} aria-label={t('Advanced image tools')}>
      <SparkleIcon /><span>{t('Advanced')}</span><span className="adv-knob" aria-hidden="true" />
    </button>
  );
}

export function StageCorners() {
  const [advanced] = useAdvanced();
  useKeysShown(); // re-render when the switch changes
  return advanced ? (
    <label className="stage-keys" data-bg-control="" title={t('Show keyboard shortcuts on buttons, in tooltips and beside the image')}>
      <input type="checkbox" checked={showKeysPref()} onChange={(e) => setShowKeysPref(e.target.checked)} />{t('Show shortcuts')}
    </label>
  ) : <AdvancedSwitch bg />;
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
 * stage: a press on the bare background over a control clicks it (and hovering shows it). Also keeps `--stage-right`
 * (the room right of the stage) so the Advanced switch keeps its place when it moves into the top bar.
 */
export function useBackgroundControls(stage: RefObject<HTMLElement | null>, picture: RefObject<LocalRect>) {
  useEffect(() => {
    const el = stage.current; if (!el || typeof ResizeObserver === 'undefined') return;
    const set = () => document.documentElement.style.setProperty('--stage-right', `${Math.max(0, window.innerWidth - el.getBoundingClientRect().right)}px`);
    const ro = new ResizeObserver(set); ro.observe(el); window.addEventListener('resize', set); set();
    return () => { ro.disconnect(); window.removeEventListener('resize', set); };
  }, [stage]);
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
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { onPointerDownCapture, onPointerMoveCapture };
}
