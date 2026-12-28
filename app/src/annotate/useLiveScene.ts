import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { patchesHeld, patchesLoaded } from './patchPending';

/** How long nothing may change before the annotation layer takes over again (ms). */
const QUIET_MS = 200;
/** Longest wait for its pictures then (ms). */
const LOAD_MS = 2000;

/**
 * Who draws the magnifiers, and what is over them:
 * - `layer`: the annotation layer, one SVG (exact, and what the web build exports), while nothing changes;
 * - `live`: the live scene (annotate/LiveScene.tsx), from the very frame something changes;
 * - `back`: still the live scene, while the layer loads its pictures out of sight, so nothing flickers.
 */
export type Phase = 'layer' | 'live' | 'back';

/** `parts`: all that decides what is drawn and where; `busy`: a drag or a view change goes on, even while it stands still. */
export function useLiveScene(able: boolean, busy: boolean, parts: readonly unknown[]): Phase {
  const [phase, setPhase] = useState<Phase>('layer'), [seen, setSeen] = useState(parts);
  let now = able ? phase : 'layer';
  if (parts.length !== seen.length || parts.some((p, i) => !Object.is(p, seen[i]))) {
    setSeen(parts);
    if (able) now = 'live';
  }
  if (able && busy) now = 'live';
  if (now !== phase) setPhase(now);
  const at = useRef(0);
  useEffect(() => {
    if (now !== 'live' || busy) return;
    at.current = window.setTimeout(() => setPhase('back'), QUIET_MS);
    return () => window.clearTimeout(at.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, busy, ...parts]);
  useEffect(() => {
    if (now !== 'back') return;
    let on = true;
    void patchesLoaded(LOAD_MS).then(() => { if (on) setPhase((p) => (p === 'back' ? 'layer' : p)); });
    return () => { on = false; };
  }, [now]);
  // an export of the layer waits until it holds its magnifiers again
  const held = now !== 'layer';
  useLayoutEffect(() => (held ? patchesHeld() : undefined), [held]);
  return now;
}
