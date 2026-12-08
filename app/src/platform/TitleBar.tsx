// Windows and Linux title bar: the window has no system frame (it is transparent below the status bar, so the drag tab
// hangs out of it, as on macOS), so the app draws its own title bar in the window's colours, with the menus and the minimize,
// maximize and close buttons. The menus are the macOS menu bar's (windowsMenu.ts) and run through `menuCommand`.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { t } from '../i18n';
import type { Command } from '../ui/commands';
import { isTextField } from './menuRouting';
import { menuLines, windowsMenus, type MenuAct, type MenuLine } from './windowsMenu';
import appIcon from '../assets/app-icon.png';

type Item = Exclude<MenuLine, { separator: true }>;
const isItem = (l: MenuLine): l is Item => !('separator' in l);
const enabledAt = (lines: MenuLine[]) => lines.map((l, i) => (isItem(l) && !l.disabled ? i : -1)).filter((i) => i >= 0);

const win = () => import('@tauri-apps/api/window').then((m) => m.getCurrentWindow());

/** Whether this window is maximized or in full screen, kept up to date as it is resized. */
export function useWindowState(enabled: boolean): { maximized: boolean; fullscreen: boolean } {
  const [state, setState] = useState({ maximized: false, fullscreen: false });
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let off: (() => void) | null = null;
    const read = () => {
      void win().then(async (w) => {
        const [maximized, fullscreen] = await Promise.all([w.isMaximized(), w.isFullscreen()]);
        if (live) setState((s) => (s.maximized === maximized && s.fullscreen === fullscreen ? s : { maximized, fullscreen }));
      }).catch(() => {});
    };
    read();
    void win().then((w) => w.onResized(read)).then((u) => { if (live) off = u; else u(); }).catch(() => {});
    return () => { live = false; off?.(); };
  }, [enabled]);
  return state;
}

export interface TitleBarProps {
  /** The command registry now (titles, shortcuts and why an item is disabled). */
  commands(): Command[];
  /** Runs a native menu id (usePlatform's `menuCommand`). */
  run(id: string): void;
  recents: readonly string[];
  recordScreenAsks: boolean;
  maximized: boolean;
}

export function TitleBar(p: TitleBarProps) {
  const menus = useMemo(() => windowsMenus(p.recordScreenAsks), [p.recordScreenAsks]);
  /** Open menu (index), the highlighted line, and the open submenu's highlighted line (-1: submenu closed). */
  const [open, setOpen] = useState<number | null>(null);
  const [active, setActive] = useState(-1);
  const [subActive, setSubActive] = useState(-1);
  const [subOpen, setSubOpen] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const titles = useRef<(HTMLButtonElement | null)[]>([]);
  const lineEls = useRef<(HTMLButtonElement | null)[]>([]);
  const [place, setPlace] = useState<{ drop: CSSProperties; sub: CSSProperties }>({ drop: {}, sub: {} });

  // the lines are worked out when a menu opens (commands are enabled or not at that moment)
  const lines = useMemo(() => (open == null ? [] : menuLines(menus[open], p.commands(), p.recents)),
    [open, menus, p.recents]);
  const sub = active >= 0 && isItem(lines[active]) ? (lines[active] as Item).submenu ?? null : null;

  const close = () => { setOpen(null); setActive(-1); setSubOpen(false); setSubActive(-1); };
  const openMenu = (i: number, keyboard: boolean) => {
    const next = menuLines(menus[i], p.commands(), p.recents);
    setOpen(i); setSubOpen(false); setSubActive(-1);
    setActive(keyboard ? enabledAt(next)[0] ?? -1 : -1);
  };

  const act = (a: MenuAct) => {
    close();
    if (a.kind === 'command') { p.run(a.id); return; }
    if (a.kind !== 'verb') return;
    const el = document.activeElement as HTMLElement | null;
    if (isTextField(el)) {
      // the menu kept the focus in the field (mousedown is cancelled): its own cut / copy / paste / select all
      if (a.verb === 'paste') void navigator.clipboard?.readText().then((s) => { el?.focus(); document.execCommand('insertText', false, s); }).catch(() => {});
      else document.execCommand(a.verb);
      return;
    }
    if (a.fallback) p.run(a.fallback);
    // Cut: the selected pixels, through the document's cut handler (usePlatform)
    else document.dispatchEvent(new ClipboardEvent(a.verb, { bubbles: true, cancelable: true }));
  };
  const choose = (l: MenuLine | undefined) => {
    if (!l || !isItem(l) || l.disabled) return;
    if (l.submenu) { setSubOpen(true); setSubActive(enabledAt(l.submenu)[0] ?? -1); return; }
    act(l.act);
  };

  // where the open menu and its submenu go (fixed, under the title; the submenu beside its line)
  useLayoutEffect(() => {
    if (open == null) return;
    const r = titles.current[open]?.getBoundingClientRect();
    const drop: CSSProperties = r ? { left: Math.max(4, Math.min(r.left, window.innerWidth - 260)), top: r.bottom } : {};
    const lr = active >= 0 ? lineEls.current[active]?.getBoundingClientRect() : undefined;
    const sub: CSSProperties = lr ? { left: Math.min(lr.right + 2, window.innerWidth - 240), top: lr.top - 6 } : {};
    setPlace({ drop, sub });
  }, [open, active, subOpen]);

  // keyboard: Alt alone or F10 opens the first menu; while a menu is open the arrows, Enter and Escape drive it and no
  // key reaches the app
  const state = useRef({ open, active, subActive, subOpen, lines, sub }); state.current = { open, active, subActive, subOpen, lines, sub };
  useEffect(() => {
    let altAlone = false;
    const down = (e: KeyboardEvent) => {
      const s = state.current;
      if (s.open == null) {
        if (e.key === 'Alt') { altAlone = !e.repeat; return; }
        altAlone = false;
        if (e.key === 'F10' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); openMenu(0, true); }
        return;
      }
      if (e.key === 'Alt' || e.key === 'Shift' || e.key === 'Control') return;
      e.preventDefault(); e.stopPropagation();
      const step = (list: MenuLine[], at: number, d: number) => { const en = enabledAt(list); return en.length ? en[(en.indexOf(at) + d + en.length) % en.length] : -1; };
      if (s.subOpen && s.sub) {
        if (e.key === 'ArrowDown') setSubActive(step(s.sub, s.subActive, 1));
        else if (e.key === 'ArrowUp') setSubActive(step(s.sub, s.subActive, -1));
        else if (e.key === 'ArrowLeft' || e.key === 'Escape') { setSubOpen(false); setSubActive(-1); }
        else if (e.key === 'Enter' || e.key === ' ') { const l = s.sub[s.subActive]; if (l && isItem(l) && !l.disabled) act(l.act); }
        else if (e.key === 'ArrowRight') openMenu((s.open + 1) % menus.length, true);
        return;
      }
      if (e.key === 'ArrowDown') setActive(step(s.lines, s.active, 1));
      else if (e.key === 'ArrowUp') setActive(step(s.lines, s.active, -1));
      else if (e.key === 'ArrowLeft') openMenu((s.open - 1 + menus.length) % menus.length, true);
      else if (e.key === 'ArrowRight') { if (s.sub) choose(s.lines[s.active]); else openMenu((s.open + 1) % menus.length, true); }
      else if (e.key === 'Enter' || e.key === ' ') choose(s.lines[s.active]);
      else if (e.key === 'Escape' || e.key === 'F10') close();
    };
    const up = (e: KeyboardEvent) => {
      if (e.key !== 'Alt' || !altAlone) return;
      altAlone = false;
      e.preventDefault();
      if (state.current.open == null) openMenu(0, true); else close();
    };
    const away = (e: PointerEvent) => {
      altAlone = false;
      if (state.current.open == null || (e.target as Element | null)?.closest?.('.wm-bar, .wm-drop')) return;
      e.stopPropagation(); e.preventDefault(); // the dismissing click must not reach the canvas
      close();
    };
    const blur = () => { altAlone = false; close(); };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('blur', blur);
    };
  }, [menus]);

  const lineButton = (l: Item, i: number, current: number, onHover: (i: number) => void, refs?: (HTMLButtonElement | null)[]) => (
    <button key={l.key} ref={refs ? (el) => { refs[i] = el; } : undefined} type="button" role="menuitem" tabIndex={-1}
      className={`pop-item${l.raw ? ' raw' : ''}${i === current ? ' active' : ''}`} disabled={!!l.disabled}
      aria-haspopup={l.submenu ? 'menu' : undefined} aria-expanded={l.submenu ? subOpen && i === current : undefined}
      title={l.disabled ? t(l.disabled) : l.raw ? l.key.slice('recent.'.length) : undefined}
      onPointerMove={() => onHover(i)} onClick={() => (refs ? choose(l) : act(l.act))}>
      <span className="wm-label">{l.raw ? l.label : t(l.label)}</span>
      {l.shortcut && <kbd className="kbd-keep">{l.shortcut}</kbd>}
      {l.submenu && <svg className="wm-more" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M3.5 1.5 7 5l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.3" /></svg>}
    </button>
  );

  return (
    <div className="titlebar" data-tauri-drag-region>
      <img className="tb-icon" src={appIcon} alt="" draggable={false} data-tauri-drag-region />
      {/* mousedown is cancelled so the focus stays where it was (a text field keeps its undo, cut, copy and paste) */}
      <div ref={bar} className="wm-bar" role="menubar" aria-label={t('Menu')} onMouseDown={(e) => e.preventDefault()}>
        {menus.map((m, i) => (
          <button key={m.title} ref={(el) => { titles.current[i] = el; }} type="button" role="menuitem" aria-haspopup="menu" aria-expanded={open === i}
            className={`wm-title${open === i ? ' open' : ''}`} tabIndex={-1}
            onClick={() => (open === i ? close() : openMenu(i, false))}
            onPointerEnter={() => { if (open != null && open !== i) openMenu(i, false); }}>
            {t(m.title)}
          </button>
        ))}
      </div>
      <div className="tb-drag" data-tauri-drag-region />
      <div className="win-controls">
        <button type="button" className="win-btn" tabIndex={-1} aria-label={t('Minimize window')} title={t('Minimize window')}
          onClick={() => { void win().then((w) => w.minimize()).catch(() => {}); }}>
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M0 5.5h10" stroke="currentColor" /></svg>
        </button>
        <button type="button" className="win-btn" tabIndex={-1} aria-label={t(p.maximized ? 'Restore window' : 'Maximize window')} title={t(p.maximized ? 'Restore window' : 'Maximize window')}
          onClick={() => { void win().then((w) => w.toggleMaximize()).catch(() => {}); }}>
          {p.maximized
            ? <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" fill="none" stroke="currentColor"><path d="M.5 2.5h7v7h-7z" /><path d="M2.5 2.5v-2h7v7h-2" /></svg>
            : <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" fill="none" stroke="currentColor"><path d="M.5.5h9v9h-9z" /></svg>}
        </button>
        {/* as the system's close button: the window asks first when it has unsaved changes */}
        <button type="button" className="win-btn win-close" tabIndex={-1} aria-label={t('Close')} title={t('Close')}
          onClick={() => { void win().then((w) => w.close()).catch(() => {}); }}>
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M.5.5l9 9M9.5.5l-9 9" stroke="currentColor" strokeWidth="1.1" /></svg>
        </button>
      </div>

      {open != null && lines.length > 0 && (
        <div className="ctx-menu wm-drop" role="menu" aria-label={t(menus[open].title)} style={place.drop} onMouseDown={(e) => e.preventDefault()}>
          {lines.map((l, i) => isItem(l)
            ? lineButton(l, i, active, (j) => { if (j !== active) { setActive(j); setSubOpen(!!(lines[j] as Item).submenu); setSubActive(-1); } }, lineEls.current)
            : <hr key={`s${i}`} className="menu-sep" />)}
        </div>
      )}
      {open != null && subOpen && sub && (
        <div className="ctx-menu wm-drop wm-sub" role="menu" aria-label={t((lines[active] as Item).label)} style={place.sub} onMouseDown={(e) => e.preventDefault()}>
          {sub.map((l, i) => isItem(l) ? lineButton(l, i, subActive, setSubActive) : <hr key={`s${i}`} className="menu-sep" />)}
        </div>
      )}
    </div>
  );
}
