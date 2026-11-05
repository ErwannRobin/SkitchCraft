// Pure parsing and formatting of Tauri accelerator strings ("CommandOrControl+Shift+2") for the shortcut recorder.

/** The parts of a KeyboardEvent the recorder needs. */
export interface KeyLike { key: string; code: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }

export type RecordResult =
  | { kind: 'set'; accelerator: string }
  | { kind: 'cancel' }
  | { kind: 'clear' }
  | { kind: 'wait' }
  | { kind: 'invalid'; message: string };

const MODIFIER_CODES = /^(Meta|Control|Shift|Alt|AltGraph|OS)(Left|Right)?$/;

const NAMED: Record<string, string> = {
  Space: 'Space', Enter: 'Enter', NumpadEnter: 'Enter', Tab: 'Tab', Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End',
  PageUp: 'PageUp', PageDown: 'PageDown', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', PrintScreen: 'PrintScreen',
  Minus: 'Minus', Equal: 'Equal', Comma: 'Comma', Period: 'Period', Slash: 'Slash', Backslash: 'Backslash', Semicolon: 'Semicolon',
  Quote: 'Quote', Backquote: 'Backquote', BracketLeft: 'BracketLeft', BracketRight: 'BracketRight',
};

/** Key name Tauri accepts for a physical key (`KeyboardEvent.code`), or null when the key cannot be a shortcut. */
export function keyName(code: string): string | null {
  let m = /^Key([A-Z])$/.exec(code); if (m) return m[1];
  m = /^Digit([0-9])$/.exec(code); if (m) return m[1];
  m = /^Numpad([0-9])$/.exec(code); if (m) return `Num${m[1]}`;
  m = /^F([0-9]{1,2})$/.exec(code); if (m && +m[1] >= 1 && +m[1] <= 24) return `F${m[1]}`;
  return NAMED[code] ?? null;
}

const isPlain = (name: string) => /^F\d{1,2}$/.test(name) || name === 'PrintScreen';

/**
 * Interprets one keydown while recording. Esc cancels, Backspace (or Delete) with no modifier clears, a lone modifier waits,
 * and a key needs at least one modifier unless it is an F-key or PrintScreen. `mac`: ⌘ is CommandOrControl and ⌃ stays Control;
 * elsewhere Ctrl is CommandOrControl and the Windows key is Super.
 */
export function recordKey(e: KeyLike, mac: boolean): RecordResult {
  const anyMod = e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;
  if (e.key === 'Escape' && !anyMod) return { kind: 'cancel' };
  if ((e.key === 'Backspace' || e.key === 'Delete') && !anyMod) return { kind: 'clear' };
  if (MODIFIER_CODES.test(e.code) || ['Meta', 'Control', 'Shift', 'Alt', 'AltGraph', 'OS'].includes(e.key)) return { kind: 'wait' };
  const name = keyName(e.code);
  if (!name) return { kind: 'invalid', message: 'This key cannot be used in a shortcut' };
  const mods: string[] = [];
  if (mac ? e.metaKey : e.ctrlKey) mods.push('CommandOrControl');
  if (mac ? e.ctrlKey : e.metaKey) mods.push(mac ? 'Control' : 'Super');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (!mods.length && !isPlain(name)) return { kind: 'invalid', message: 'Include ⌘/Ctrl, Alt or Shift (F-keys and PrintScreen work alone)' };
  return { kind: 'set', accelerator: [...mods, name].join('+') };
}

interface Parsed { cmd: boolean; control: boolean; alt: boolean; shift: boolean; sup: boolean; key: string }

/** Splits an accelerator string; null when it is empty or has no key. */
export function parseAccelerator(acc: string | null | undefined): Parsed | null {
  if (!acc) return null;
  const p: Parsed = { cmd: false, control: false, alt: false, shift: false, sup: false, key: '' };
  for (const raw of acc.split('+')) {
    const t = raw.trim(); if (!t) continue;
    switch (t.toLowerCase()) {
      case 'commandorcontrol': case 'commandorctrl': case 'cmdorctrl': case 'cmdorcontrol': p.cmd = true; break;
      case 'command': case 'cmd': p.cmd = true; break;
      case 'control': case 'ctrl': p.control = true; break;
      case 'alt': case 'option': p.alt = true; break;
      case 'shift': p.shift = true; break;
      case 'super': case 'meta': p.sup = true; break;
      default: p.key = t;
    }
  }
  return p.key ? p : null;
}

const KEY_SYMBOL_MAC: Record<string, string> = { Up: '↑', Down: '↓', Left: '←', Right: '→', Enter: '↩', Delete: '⌦', Tab: '⇥', Space: 'Space', Minus: '−', Equal: '=', Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Semicolon: ';', Quote: "'", Backquote: '`', BracketLeft: '[', BracketRight: ']' };

/** Human-readable form: "⇧⌘2" on macOS, "Ctrl+Shift+2" elsewhere. Empty string for null. */
export function formatAccelerator(acc: string | null | undefined, mac: boolean): string {
  const p = parseAccelerator(acc); if (!p) return '';
  if (mac) {
    const key = KEY_SYMBOL_MAC[p.key] ?? p.key;
    return `${p.control ? '⌃' : ''}${p.alt ? '⌥' : ''}${p.shift ? '⇧' : ''}${p.sup ? '❖' : ''}${p.cmd ? '⌘' : ''}${key.length === 1 ? key.toUpperCase() : key}`;
  }
  return [p.cmd || p.control ? 'Ctrl' : '', p.alt ? 'Alt' : '', p.shift ? 'Shift' : '', p.sup ? 'Win' : '', p.key].filter(Boolean).join('+');
}

/**
 * The accelerator written the way the command registry writes shortcuts (⌘ = CommandOrControl; displayShortcut translates for
 * other platforms). Undefined for null.
 */
export function acceleratorToCommandShortcut(acc: string | null | undefined): string | undefined {
  const p = parseAccelerator(acc); if (!p) return undefined;
  return `${p.control ? '⌃' : ''}${p.alt ? '⌥' : ''}${p.shift ? '⇧' : ''}${p.cmd ? '⌘' : ''}${p.key.length === 1 ? p.key.toUpperCase() : p.key}`;
}
