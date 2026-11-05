import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * Modal behaviour shared by the palette, sheets and menus: moves focus into `root`, traps Tab inside it, closes on Esc
 * (capture phase, so nothing underneath sees the key) and returns focus to whatever had it before.
 * `onKey` may consume further keys by returning true.
 */
export function useModal(root: RefObject<HTMLElement | null>, onClose: () => void, onKey?: (e: KeyboardEvent) => boolean) {
  const close = useRef(onClose); close.current = onClose;
  const keys = useRef(onKey); keys.current = onKey;
  // layout effect: runs before any child effect or autoFocus can move focus into the modal
  const prev = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => { prev.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }, []);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const el = root.current; if (!el) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close.current(); return; }
      if (e.key === 'Tab') {
        const f = [...el.querySelectorAll<HTMLElement>('input, button:not(:disabled), [tabindex="0"], [data-item]')];
        e.preventDefault(); e.stopPropagation();
        if (!f.length) return;
        const i = f.indexOf(document.activeElement as HTMLElement);
        f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
        return;
      }
      if (keys.current?.(e)) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener('keydown', handler, true);
    return () => { window.removeEventListener('keydown', handler, true); if (prev.current?.isConnected) prev.current.focus(); };
  }, [root]);
}
