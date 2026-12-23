// The menus of the Cloud library (docs/ui/cloud.md §4.11): the context menu of a picture, a folder or a tag, and the
// folder and tag pickers they lead to. One menu at a time: "Move to…" replaces the menu by the picker (Left goes back).
// Arrows move, letters jump, Enter or Space chooses; Esc (the library's) closes. It opens at a point or under a button,
// always inside the window.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { TagDot } from './Items';
import { BackIcon, CheckIcon, ChevronIcon } from './icons';

export type MenuEntry = '-' | { head: string } | {
  label: string;
  icon?: ReactNode;
  /** A colour dot (a tag). */
  dot?: string | null;
  /** A choice: ticked, not, or on some of the pictures only. */
  check?: boolean | 'mixed';
  /** One choice among several (else each is on or off alone). */
  radio?: boolean;
  /** Depth in the folder tree. */
  indent?: number;
  danger?: boolean;
  disabled?: boolean;
  /** Why it is disabled. */
  why?: string;
  /** The key that does the same. */
  kbd?: string;
  /** Opens another menu in place of this one. */
  more?: boolean;
  /** The menu stays open (tags are ticked one after the other). */
  keep?: boolean;
  run(): void;
};
export interface MenuPoint { x: number; y: number }

export function PopMenu({ label, entries, at, rtl, onBack, onClose }: {
  label: string; entries: readonly MenuEntry[]; at: MenuPoint; rtl: boolean;
  /** Back to the menu this one replaced. */
  onBack?(): void;
  /** `refocus`: give the focus back to where the menu was opened from. */
  onClose(refocus: boolean): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [active, setActive] = useState(0);
  const all = () => [...(ref.current?.querySelectorAll<HTMLElement>('.sc-menu-item') ?? [])];
  // Placed before the first paint; never `visibility: hidden` meanwhile, as a hidden element takes no focus.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth, h = el.offsetHeight;
    setPos({
      left: Math.max(6, Math.min(rtl ? at.x - w : at.x, window.innerWidth - w - 6)),
      top: Math.max(6, Math.min(at.y, window.innerHeight - h - 6)),
    });
  }, [at, rtl, entries.length]);
  // The current choice has the focus first, else the first item.
  useLayoutEffect(() => {
    const list = all();
    const i = Math.max(0, list.findIndex((x) => x.getAttribute('role') === 'menuitemradio' && x.getAttribute('aria-checked') === 'true'));
    setActive(i);
    list[i]?.focus();
  }, []);
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) close.current(false); };
    window.addEventListener('mousedown', down, true);
    return () => window.removeEventListener('mousedown', down, true);
  }, []);
  const typed = useRef({ text: '', at: 0 });
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const list = all();
    const i = list.indexOf(document.activeElement as HTMLElement);
    let to = -1;
    if (e.key === 'ArrowDown') to = (i + 1) % list.length;
    else if (e.key === 'ArrowUp') to = (i + list.length - 1) % list.length;
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = list.length - 1;
    else if (e.key === (rtl ? 'ArrowRight' : 'ArrowLeft')) { if (onBack) onBack(); }
    else if (e.key === (rtl ? 'ArrowLeft' : 'ArrowRight')) { if (list[i]?.hasAttribute('data-more')) list[i].click(); }
    else if (e.key.length === 1 && e.key !== ' ' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : '') + e.key.toLocaleLowerCase(), at: now };
      const from = typed.current.text.length === 1 ? i + 1 : i;
      for (let k = 0; k < list.length && to < 0; k++) {
        const j = (from + k) % list.length;
        if ((list[j].querySelector('.lw-mlabel')?.textContent ?? '').toLocaleLowerCase().startsWith(typed.current.text)) to = j;
      }
    } else return;
    e.preventDefault();
    e.stopPropagation();
    if (to >= 0) { setActive(to); list[to]?.focus(); }
  };
  let n = -1;
  return (
    <div ref={ref} className="sc-chip-menu lw-pop" role="menu" aria-label={label} onKeyDown={key} onContextMenu={(e) => e.preventDefault()}
      style={pos ?? { left: 0, top: 0 }}>
      {onBack && <button type="button" role="menuitem" tabIndex={-1} className="sc-menu-item lw-mback" onClick={onBack}><span className={rtl ? 'lw-abs-right' : 'lw-abs-left'} aria-hidden="true"><BackIcon /></span><span className="lw-mlabel">{label}</span></button>}
      {entries.map((it, k) => {
        if (it === '-') return <div key={k} className="sc-menu-sep" role="separator" />;
        if ('head' in it) return <div key={k} className="lw-mhead" role="presentation">{it.head}</div>;
        n++;
        const role = it.check === undefined ? 'menuitem' : it.radio ? 'menuitemradio' : 'menuitemcheckbox';
        return (
            <button key={k} type="button" role={role} aria-checked={it.check} aria-disabled={it.disabled || undefined} aria-haspopup={it.more ? 'menu' : undefined} data-more={it.more || undefined}
              tabIndex={n + (onBack ? 1 : 0) === active ? 0 : -1} className={`sc-menu-item${it.danger ? ' danger' : ''}`} style={it.indent ? { paddingInlineStart: 10 + it.indent * 14 } : undefined}
              onClick={() => {
                if (it.disabled) return;
                // The focus is back before the action, so what it opens (a dialog, a field) returns it to the right place.
                if (!it.keep && !it.more) onClose(true);
                it.run();
              }}>
              {it.check !== undefined && <span className="lw-mcheck" aria-hidden="true">{it.check === true ? <CheckIcon /> : it.check === 'mixed' ? '–' : null}</span>}
              {it.icon}{it.dot !== undefined && <TagDot color={it.dot} />}
              <span className="lw-mlabel">{it.label}</span>
              {it.disabled && it.why ? <span className="sc-why">{it.why}</span> : it.more ? <span className="lw-mmore"><ChevronIcon /></span> : it.kbd ? <kbd>{it.kbd}</kbd> : null}
            </button>
        );
      })}
    </div>
  );
}
