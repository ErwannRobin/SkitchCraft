import { describe, expect, it } from 'vitest';
import type { Backend } from '../lib/backend';
import type { Command } from '../ui/commands';
import { acceleratorToCommandShortcut, formatAccelerator, keyName, parseAccelerator, recordKey, type KeyLike } from './accelerator';
import { isTextField, menuCommandId, routeMenuCommand } from './menuRouting';
import { LEGACY_RECENTS_KEY, migrateLegacyRecents, readLegacyRecents } from './recents';

const key = (over: Partial<KeyLike>): KeyLike => ({ key: '', code: '', metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...over });

describe('recordKey', () => {
  it('records ⌘⇧2 on macOS and Ctrl+Shift+2 elsewhere as CommandOrControl+Shift+2', () => {
    expect(recordKey(key({ key: '@', code: 'Digit2', metaKey: true, shiftKey: true }), true)).toEqual({ kind: 'set', accelerator: 'CommandOrControl+Shift+2' });
    expect(recordKey(key({ key: '@', code: 'Digit2', ctrlKey: true, shiftKey: true }), false)).toEqual({ kind: 'set', accelerator: 'CommandOrControl+Shift+2' });
  });
  it('keeps Control apart from Command on macOS and uses Super for the Windows key', () => {
    expect(recordKey(key({ key: 'a', code: 'KeyA', metaKey: true, ctrlKey: true, altKey: true }), true)).toEqual({ kind: 'set', accelerator: 'CommandOrControl+Control+Alt+A' });
    expect(recordKey(key({ key: 'a', code: 'KeyA', metaKey: true }), false)).toEqual({ kind: 'set', accelerator: 'Super+A' });
  });
  it('Esc cancels, Backspace clears, a lone modifier waits', () => {
    expect(recordKey(key({ key: 'Escape', code: 'Escape' }), true)).toEqual({ kind: 'cancel' });
    expect(recordKey(key({ key: 'Backspace', code: 'Backspace' }), true)).toEqual({ kind: 'clear' });
    expect(recordKey(key({ key: 'Shift', code: 'ShiftLeft', shiftKey: true }), true)).toEqual({ kind: 'wait' });
    expect(recordKey(key({ key: 'Meta', code: 'MetaRight', metaKey: true }), true)).toEqual({ kind: 'wait' });
  });
  it('allows F-keys and PrintScreen alone, rejects other bare keys and unknown keys', () => {
    expect(recordKey(key({ key: 'PrintScreen', code: 'PrintScreen', shiftKey: true }), false)).toEqual({ kind: 'set', accelerator: 'Shift+PrintScreen' });
    expect(recordKey(key({ key: 'PrintScreen', code: 'PrintScreen' }), false)).toEqual({ kind: 'set', accelerator: 'PrintScreen' });
    expect(recordKey(key({ key: 'F5', code: 'F5' }), true)).toEqual({ kind: 'set', accelerator: 'F5' });
    expect(recordKey(key({ key: 'a', code: 'KeyA' }), true).kind).toBe('invalid');
    expect(recordKey(key({ key: 'Dead', code: 'IntlBackslash', metaKey: true }), true).kind).toBe('invalid');
  });
  it('maps physical keys to Tauri key names', () => {
    expect([keyName('KeyQ'), keyName('Digit0'), keyName('F12'), keyName('ArrowUp'), keyName('Backquote'), keyName('F25'), keyName('Escape')]).toEqual(['Q', '0', 'F12', 'Up', 'Backquote', null, null]);
  });
});

describe('formatAccelerator', () => {
  it('formats for macOS and other platforms', () => {
    expect(formatAccelerator('CommandOrControl+Shift+1', true)).toBe('⇧⌘1');
    expect(formatAccelerator('CommandOrControl+Shift+1', false)).toBe('Ctrl+Shift+1');
    expect(formatAccelerator('CommandOrControl+Control+Alt+A', true)).toBe('⌃⌥⌘A');
    expect(formatAccelerator('Shift+PrintScreen', false)).toBe('Shift+PrintScreen');
    expect(formatAccelerator('Ctrl+PrintScreen', false)).toBe('Ctrl+PrintScreen');
    expect(formatAccelerator('CommandOrControl+Up', true)).toBe('⌘↑');
    expect(formatAccelerator(null, true)).toBe('');
  });
  it('parses aliases and rejects strings without a key', () => {
    expect(parseAccelerator('CmdOrCtrl+Option+x')).toMatchObject({ cmd: true, alt: true, key: 'x' });
    expect(parseAccelerator('Shift')).toBeNull();
    expect(parseAccelerator('')).toBeNull();
  });
  it('writes the command-registry form', () => {
    expect(acceleratorToCommandShortcut('CommandOrControl+Shift+2')).toBe('⇧⌘2');
    expect(acceleratorToCommandShortcut('Shift+PrintScreen')).toBe('⇧PrintScreen');
    expect(acceleratorToCommandShortcut(null)).toBeUndefined();
  });
});

const cmd = (id: string, disabled: string | null = null): Command => ({ id, title: id, group: 'File', keywords: [], disabled, run() {} });

describe('menuCommandId', () => {
  it('maps the Share menu copies of the share link items to their File menu commands', () => {
    expect(menuCommandId('share.@link')).toBe('file.shareLink');
    expect(menuCommandId('share.@linkFull')).toBe('file.shareLinkFull');
    expect(menuCommandId('share.@desktop')).toBe('share.@desktop');
    expect(menuCommandId('file.save')).toBe('file.save');
  });
});

describe('routeMenuCommand', () => {
  const cmds = [cmd('file.save'), cmd('file.saveAs', 'Open an image first'), cmd('capture.region'), cmd('edit.undo')];
  it('runs an enabled registry command by id', () => {
    expect(routeMenuCommand('file.save', cmds, false)).toEqual({ kind: 'run', command: cmds[0] });
    expect(routeMenuCommand('capture.region', cmds, true)).toEqual({ kind: 'run', command: cmds[2] });
  });
  it('reports the reason of a disabled command', () => {
    expect(routeMenuCommand('file.saveAs', cmds, false)).toEqual({ kind: 'disabled', command: cmds[1], reason: 'Open an image first' });
  });
  it('sends undo and redo to the focused text field, else to the annotator', () => {
    expect(routeMenuCommand('edit.undo', cmds, true)).toEqual({ kind: 'execCommand', name: 'undo' });
    expect(routeMenuCommand('edit.redo', cmds, true)).toEqual({ kind: 'execCommand', name: 'redo' });
    expect(routeMenuCommand('edit.undo', cmds, false)).toEqual({ kind: 'hostUndo' });
    expect(routeMenuCommand('edit.redo', [], false)).toEqual({ kind: 'hostRedo' });
  });
  it('opens recent.<path>, keeping colons and slashes in the path', () => {
    expect(routeMenuCommand('recent./Users/a/b c.png', cmds, false)).toEqual({ kind: 'open', path: '/Users/a/b c.png' });
    expect(routeMenuCommand('recent.C:\\Pics\\x.png', cmds, false)).toEqual({ kind: 'open', path: 'C:\\Pics\\x.png' });
  });
  it('ignores unknown ids', () => {
    expect(routeMenuCommand('nope', cmds, false)).toEqual({ kind: 'unknown', id: 'nope' });
  });
});

describe('isTextField', () => {
  it('is true for text inputs, textareas and contentEditable only', () => {
    expect(isTextField({ tagName: 'INPUT', type: 'text' })).toBe(true);
    expect(isTextField({ tagName: 'input' })).toBe(true);
    expect(isTextField({ tagName: 'TEXTAREA' })).toBe(true);
    expect(isTextField({ tagName: 'DIV', isContentEditable: true })).toBe(true);
    expect(isTextField({ tagName: 'INPUT', type: 'checkbox' })).toBe(false);
    expect(isTextField({ tagName: 'INPUT', type: 'range' })).toBe(false);
    expect(isTextField({ tagName: 'BUTTON' })).toBe(false);
    expect(isTextField(null)).toBe(false);
  });
});

function fakeStore(initial: Record<string, string>) {
  const m = new Map(Object.entries(initial));
  return { m, getItem: (k: string) => m.get(k) ?? null, removeItem: (k: string) => { m.delete(k); } };
}

describe('legacy recents migration', () => {
  it('adds oldest first so the newest ends on top, then removes the key', async () => {
    const added: string[] = [];
    const store = fakeStore({ [LEGACY_RECENTS_KEY]: JSON.stringify(['/a/new.png', '/a/mid.png', '/a/old.png']) });
    const n = await migrateLegacyRecents({ recentAdd: async (p) => { added.push(p); } } as Pick<Backend, 'recentAdd'>, store);
    expect(n).toBe(3);
    expect(added).toEqual(['/a/old.png', '/a/mid.png', '/a/new.png']);
    expect(store.m.has(LEGACY_RECENTS_KEY)).toBe(false);
  });
  it('does nothing without the key and ignores malformed data', async () => {
    let calls = 0;
    const b = { recentAdd: async () => { calls++; } } as unknown as Pick<Backend, 'recentAdd'>;
    expect(await migrateLegacyRecents(b, fakeStore({}))).toBe(0);
    expect(readLegacyRecents(fakeStore({ [LEGACY_RECENTS_KEY]: '{oops' }))).toEqual([]);
    expect(readLegacyRecents(fakeStore({ [LEGACY_RECENTS_KEY]: JSON.stringify(['/x.png', 3, '']) }))).toEqual(['/x.png']);
    expect(calls).toBe(0);
  });
  it('keeps the key when an add fails, to retry on the next start', async () => {
    const store = fakeStore({ [LEGACY_RECENTS_KEY]: JSON.stringify(['/a.png']) });
    const n = await migrateLegacyRecents({ recentAdd: async () => { throw new Error('db unavailable'); } } as Pick<Backend, 'recentAdd'>, store);
    expect(n).toBe(0);
    expect(store.m.has(LEGACY_RECENTS_KEY)).toBe(true);
  });
});
