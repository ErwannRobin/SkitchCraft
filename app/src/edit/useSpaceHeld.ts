import { useEffect, useRef, type MutableRefObject } from 'react';

/** Tracks whether Space is held (Space + drag pans the canvas, so overlays must not consume that press). */
export function useSpaceHeld(): MutableRefObject<boolean> {
  const held = useRef(false);
  useEffect(() => {
    const down = (e: KeyboardEvent) => { if (e.code === 'Space') held.current = true; };
    const up = (e: KeyboardEvent) => { if (e.code === 'Space') held.current = false; };
    const blur = () => { held.current = false; };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', blur);
    };
  }, []);
  return held;
}
