import { useEffect, useRef, type RefObject } from 'react';

/**
 * Modal behaviour shared by the palette, sheets and menus: moves focus into `root`, traps Tab inside it, closes on Esc
 * (capture phase, so nothing underneath sees the key) and returns focus to whatever had it before.
 * `onKey` may consume further keys by returning true.
 */
export function useModal(root: RefObject<HTMLElement | null>, onClose: () => void, onKey?: (e: KeyboardEvent) => boolean, active = true) {
  const close = useRef(onClose); close.current = onClose;
  const keys = useRef(onKey); keys.current = onKey;
  // Read during the first render: React applies `autoFocus` while committing, before any effect (even a layout effect)
  // of this component runs, so an effect would see the modal's own button instead of the control that opened it.
  const prev = useRef<HTMLElement | null | undefined>(undefined);
  if (prev.current === undefined) prev.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  useEffect(() => {
    if (!active) return;
    const handler = (e: KeyboardEvent) => {
      const el = root.current; if (!el) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close.current(); return; }
      if (e.key === 'Tab') {
        // every control a Tab reaches: fields, selects, buttons, links; roving items (tabindex -1) are reached by arrow keys
        const f = [...el.querySelectorAll<HTMLElement>('input:not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(:disabled), a[href], [tabindex="0"], [data-item]')]
          .filter((x) => (x.tabIndex >= 0 || x.hasAttribute('data-item')) && x.getClientRects().length > 0);
        e.preventDefault(); e.stopPropagation();
        if (!f.length) return;
        const i = f.indexOf(document.activeElement as HTMLElement);
        f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
        return;
      }
      if (keys.current?.(e)) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener('keydown', handler, true);
    return () => { window.removeEventListener('keydown', handler, true); };
  }, [root, active]);
  // Focus goes back when the modal is really gone, and only if nobody took it meanwhile (another modal, a click).
  // The check waits a task: StrictMode's trial unmount and a re-render leave the modal in the page, so nothing moves.
  useEffect(() => {
    const el = root.current;
    return () => {
      setTimeout(() => {
        const back = prev.current;
        const lost = !document.activeElement || document.activeElement === document.body || !!el?.contains(document.activeElement);
        if (el?.isConnected || !lost || !back?.isConnected) return;
        back.focus();
      }, 0);
    };
  }, [root]);
}
