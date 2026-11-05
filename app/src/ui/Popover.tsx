import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

/** Open/close state plus outside-click and Esc dismissal. Esc returns focus to the trigger. */
export function usePopover() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const close = useCallback((refocus = true) => {
    setOpen(false);
    if (refocus) requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('[data-trigger]')?.focus());
  }, []);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('pointerdown', down, true); window.removeEventListener('keydown', key, true); };
  }, [open, close]);
  return { open, setOpen, root, close };
}

/** A list of `data-item` buttons with roving arrow-key navigation (cols > 1 makes it a grid). */
export function PopList({ children, cols = 1, className = '', label, up = false, align = 'start' }: { children: ReactNode; cols?: number; className?: string; label: string; up?: boolean; align?: 'start' | 'end' | 'center' }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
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
    <div ref={ref} className={`pop ${up ? 'up' : ''} ${align} ${className}`} role="menu" aria-label={label} onKeyDown={onKey} style={cols > 1 ? { gridTemplateColumns: `repeat(${cols}, auto)` } : undefined}>
      {children}
    </div>
  );
}
