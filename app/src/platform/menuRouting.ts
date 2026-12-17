// Pure routing of native menu ids (docs/p0-completion.md "Menu routing") and focus helpers for clipboard handling.
import type { Command } from '../ui/commands';

export type MenuAction =
  | { kind: 'execCommand'; name: 'undo' | 'redo' }
  | { kind: 'hostUndo' }
  | { kind: 'hostRedo' }
  | { kind: 'run'; command: Command }
  | { kind: 'disabled'; command: Command; reason: string }
  | { kind: 'open'; path: string }
  | { kind: 'unknown'; id: string };

/**
 * Items shown twice in the native menu (File and Share) carry a second id in the Share menu, so each menu item keeps its
 * own id: the command of the registry each one stands for. See `share_items` in `app/src-tauri/src/menu.rs`.
 */
export const MENU_ALIASES: Readonly<Record<string, string>> = {
  'share.@link': 'file.shareLink', 'share.@linkPicture': 'file.shareLinkPicture',
  'share.@linkFull': 'file.shareLinkFull', 'share.@sharedLinks': 'file.sharedLinks',
};
/** The registry id of a menu id (the same id, but for an alias of `MENU_ALIASES`). */
export const menuCommandId = (id: string): string => MENU_ALIASES[id] ?? id;

/**
 * What a `menu-command` id does. `textFieldFocused`: a text field or contentEditable has focus, so Undo / Redo belong to it.
 * `recent.<path>` opens the path (it may not be among the ten recent commands of the registry).
 */
export function routeMenuCommand(id: string, commands: readonly Command[], textFieldFocused: boolean): MenuAction {
  if (id === 'edit.undo' || id === 'edit.redo') {
    const undo = id === 'edit.undo';
    if (textFieldFocused) return { kind: 'execCommand', name: undo ? 'undo' : 'redo' };
    return { kind: undo ? 'hostUndo' : 'hostRedo' };
  }
  if (id.startsWith('recent.')) return { kind: 'open', path: id.slice('recent.'.length) };
  const command = commands.find((c) => c.id === id);
  if (!command) return { kind: 'unknown', id };
  if (command.disabled) return { kind: 'disabled', command, reason: command.disabled };
  return { kind: 'run', command };
}

const NON_TEXT_INPUTS = new Set(['button', 'checkbox', 'radio', 'range', 'color', 'file', 'image', 'reset', 'submit']);

/** An element that takes typed text: text-like input, textarea, or contentEditable. */
export function isTextField(el: { tagName?: string; type?: string; isContentEditable?: boolean } | null | undefined): boolean {
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName?.toUpperCase();
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') return !NON_TEXT_INPUTS.has((el.type ?? 'text').toLowerCase());
  return false;
}
