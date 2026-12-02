import { useLayoutEffect, useRef, useState } from 'react';
import { t as tr } from '../i18n';
import { useModal } from './useModal';

/** `raw`: the label is shown as is (a file name), not translated. */
export type MenuEntry = { separator: true } | { label: string; raw?: boolean; shortcut?: string; disabled?: string | null; run(): void };
const isItem = (e: MenuEntry): e is Exclude<MenuEntry, { separator: true }> => !('separator' in e);

export function ContextMenu({ x, y, entries, onClose }: { x: number; y: number; entries: MenuEntry[]; onClose(): void }) {
  const root = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [active, setActive] = useState(-1);
  const enabled = entries.map((e, i) => (isItem(e) && !e.disabled ? i : -1)).filter((i) => i >= 0);
  const state = useRef({ active, enabled, entries }); state.current = { active, enabled, entries };

  useLayoutEffect(() => {
    const el = root.current; if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ left: Math.max(4, Math.min(x, window.innerWidth - r.width - 4)), top: Math.max(4, Math.min(y, window.innerHeight - r.height - 4)) });
    el.focus(); el.scrollTop = 0; setActive(-1);
  }, [x, y, entries]); // new entries (a menu opened from a menu) re-place it

  const pick = (e: MenuEntry | undefined) => { if (e && isItem(e) && !e.disabled) { onClose(); e.run(); } };
  useModal(root, onClose, (e) => {
    const s = state.current;
    const move = (d: number) => { const at = s.enabled.indexOf(s.active); setActive(s.enabled[(at + d + s.enabled.length) % s.enabled.length] ?? -1); };
    if (e.key === 'ArrowDown') move(1);
    else if (e.key === 'ArrowUp') move(-1);
    else if (e.key === 'Enter' || e.key === ' ') pick(s.entries[s.active]);
    else return false;
    return true;
  });
  useLayoutEffect(() => {
    const away = (e: PointerEvent) => {
      if (root.current?.contains(e.target as Node)) return;
      e.stopPropagation(); e.preventDefault(); // the dismissing click must not reach the canvas
      onClose();
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('blur', onClose);
    return () => { window.removeEventListener('pointerdown', away, true); window.removeEventListener('blur', onClose); };
  }, [onClose]);

  return (
    <div ref={root} className="ctx-menu" role="menu" tabIndex={-1} style={pos} onContextMenu={(e) => e.preventDefault()}>
      {entries.map((e, i) => isItem(e) ? (
        <button key={`${i}:${e.label}`} type="button" role="menuitem" className={`pop-item${e.raw ? ' raw' : ''}${i === active ? ' active' : ''}`} disabled={!!e.disabled} title={e.disabled ? tr(e.disabled) : e.raw ? e.label : undefined}
          onPointerMove={() => setActive(i)} onClick={() => pick(e)}>
          {e.raw ? e.label : tr(e.label)}{e.shortcut && <kbd>{e.shortcut}</kbd>}
        </button>
      ) : <hr key={`s${i}`} className="menu-sep" />)}
    </div>
  );
}
