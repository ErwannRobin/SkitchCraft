import { describe, expect, it } from 'vitest';
import { displayShortcut, keyAllowed, ownsArrowKeys, sessionKeyAction, SESSION_KEY_CATEGORY, snapshotForExport } from './shortcuts';

describe('snapshotForExport', () => {
  it('captures doc, annotations and crop together and is immune to later changes', () => {
    const ann = { annotations: [{ kind: 'redaction' }] as never[], crop: { x: 0, y: 0, width: 5, height: 5 } };
    const snap = snapshotForExport({ docId: 1 }, ann)!;
    ann.annotations = []; ann.crop = null as never;
    expect(snap).toEqual({ docId: 1, annotations: [{ kind: 'redaction' }], crop: { x: 0, y: 0, width: 5, height: 5 } });
  });
  it('is null without a doc and defaults crop to null', () => {
    expect(snapshotForExport(null, { annotations: [] })).toBeNull();
    expect(snapshotForExport({ docId: 2 }, { annotations: [] })!.crop).toBeNull();
  });
});

describe('keyAllowed', () => {
  const g = { isEditing: false, busy: false, hasTextSelection: false };
  it('editing blocks tool letters, navigation, export and copy', () => {
    const e = { ...g, isEditing: true };
    expect(keyAllowed('toolOrNav', e)).toBe(false);
    expect(keyAllowed('export', e)).toBe(false);
    expect(keyAllowed('copy', e)).toBe(false);
    expect(keyAllowed('global', e)).toBe(true);
  });
  it('busy blocks export and copy; a text selection blocks copy', () => {
    expect(keyAllowed('export', { ...g, busy: true })).toBe(false);
    expect(keyAllowed('copy', { ...g, busy: true })).toBe(false);
    expect(keyAllowed('copy', { ...g, hasTextSelection: true })).toBe(false);
    expect(keyAllowed('copy', g)).toBe(true);
  });
});

describe('ownsArrowKeys', () => {
  it('detects popover triggers', () => {
    expect(ownsArrowKeys({ closest: () => ({}) })).toBe(true);
    expect(ownsArrowKeys({ closest: () => null })).toBe(false);
    expect(ownsArrowKeys(null)).toBe(false);
  });
});

describe('selection keys', () => {
  it('are blocked only while editing', () => {
    expect(keyAllowed('selection', { isEditing: true, busy: false, hasTextSelection: false })).toBe(false);
    expect(keyAllowed('selection', { isEditing: false, busy: true, hasTextSelection: false })).toBe(true);
  });
});

describe('displayShortcut', () => {
  it('keeps symbols on macOS and spells modifiers elsewhere', () => {
    expect(displayShortcut('⇧⌘O', true)).toBe('⇧⌘O');
    expect(displayShortcut('⇧⌘O', false)).toBe('Ctrl+Shift+O');
    expect(displayShortcut('⌘↩', false)).toBe('Ctrl+Enter');
    expect(displayShortcut('⌘K', false)).toBe('Ctrl+K');
  });
});

describe('sessionKeyAction', () => {
  const k = (key: string, o: Partial<{ metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({ key, metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, ...o });
  it('maps the file and window chords', () => {
    expect(sessionKeyAction(k('s'), true)).toBe('save');
    expect(sessionKeyAction(k('S', { shiftKey: true }), true)).toBe('saveAs');
    expect(sessionKeyAction(k('o'), true)).toBe('open');
    expect(sessionKeyAction(k('O', { shiftKey: true }), true)).toBe('openFolder');
    expect(sessionKeyAction(k('v'), true)).toBe('paste');
    expect(sessionKeyAction(k(','), true)).toBe('settings');
    expect(sessionKeyAction(k('n'), true)).toBe('newWindow');
  });
  it('closes the window with the keyboard on non-macOS only', () => {
    expect(sessionKeyAction(k('w'), true)).toBeNull();
    expect(sessionKeyAction(k('w', { metaKey: false, ctrlKey: true }), false)).toBe('closeImage');
    expect(sessionKeyAction(k('w', { metaKey: false, ctrlKey: true, shiftKey: true }), false)).toBe('closeWindow');
  });
  it('needs a modifier; Alt only for ⌥⌘S (save an editable document)', () => {
    expect(sessionKeyAction(k('s', { metaKey: false }), true)).toBeNull();
    expect(sessionKeyAction(k('s', { altKey: true }), true)).toBe('saveDocument');
    expect(sessionKeyAction(k('o', { altKey: true }), true)).toBeNull();
    expect(sessionKeyAction(k('v', { shiftKey: true }), true)).toBeNull();
  });
  it('save and paste do not fire while editing or busy; file chords always may', () => {
    const editing = { isEditing: true, busy: false, hasTextSelection: false };
    const busy = { isEditing: false, busy: true, hasTextSelection: false };
    for (const a of ['save', 'saveAs', 'paste'] as const) {
      expect(keyAllowed(SESSION_KEY_CATEGORY[a], editing)).toBe(false);
      expect(keyAllowed(SESSION_KEY_CATEGORY[a], busy)).toBe(false);
    }
    for (const a of ['open', 'settings', 'newWindow', 'closeWindow'] as const) expect(keyAllowed(SESSION_KEY_CATEGORY[a], editing)).toBe(true);
  });
});
