import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';

/** A text is being typed on the picture: losing the focus would end it, so its options must leave the focus there. */
export const typingOnPicture = () => !!document.activeElement?.classList.contains('text-input');
/** `onMouseDown` of a control that applies to the text being typed: a click on it does not end the typing. */
export const keepTyping = (e: { preventDefault(): void }) => { if (typingOnPicture()) e.preventDefault(); };

/** Open/close state plus outside-click, Esc, Tab and focus-out dismissal. Every keyboard close returns focus to the trigger.
 * `keepTab`: Tab moves between the controls inside (a panel with fields) instead of closing; focus leaving still closes. */
export function usePopover(keepTab = false) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const tabInside = useRef(keepTab); tabInside.current = keepTab;
  const close = useCallback((refocus = true) => {
    setOpen(false);
    if (refocus && !typingOnPicture()) requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('[data-trigger]')?.focus());
  }, []);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); }
      else if (typingOnPicture()) setOpen(false); // the typing goes on
      else if (e.key === 'Tab' && !tabInside.current) {
        // hand focus back to the trigger first so the Tab continues from it
        setOpen(false);
        root.current?.querySelector<HTMLElement>('[data-trigger]')?.focus();
      }
    };
    const out = (e: FocusEvent) => {
      const to = e.relatedTarget as Node | null;
      if (to && !root.current?.contains(to)) setOpen(false);
    };
    const el = root.current;
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
    el?.addEventListener('focusout', out);
    return () => { window.removeEventListener('pointerdown', down, true); window.removeEventListener('keydown', key, true); el?.removeEventListener('focusout', out); };
  }, [open, close]);
  return { open, setOpen, root, close };
}

/** A list of `data-item` buttons with roving arrow-key navigation (cols > 1 makes it a grid). */
export function PopList({ children, cols = 1, className = '', label, up = false, align = 'start', style }: { children: ReactNode; cols?: number; className?: string; label: string; up?: boolean; align?: 'start' | 'end' | 'center'; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current; if (!el || typingOnPicture()) return;
    const items = [...el.querySelectorAll<HTMLElement>('[data-item]')];
    (items.find((i) => i.getAttribute('aria-checked') === 'true') ?? items[0])?.focus();
  }, []);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(ref.current?.querySelectorAll<HTMLElement>('[data-item]') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowDown' ? (cols > 1 ? cols : 1) : e.key === 'ArrowUp' ? (cols > 1 ? -cols : -1) : 0;
    if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); items[e.key === 'Home' ? 0 : items.length - 1]?.focus(); return; }
    if (!step) return;
    e.preventDefault();
    let n = i + step;
    if (n < 0) n = items.length - 1;
    if (n >= items.length) n = 0;
    items[Math.max(0, Math.min(items.length - 1, n))]?.focus();
  };
  return (
    <div ref={ref} className={`pop ${up ? 'up' : ''} ${align} ${className}`} role="menu" aria-label={label} onKeyDown={onKey} style={cols > 1 ? { ...style, gridTemplateColumns: `repeat(${cols}, auto)` } : style}>
      {children}
    </div>
  );
}
