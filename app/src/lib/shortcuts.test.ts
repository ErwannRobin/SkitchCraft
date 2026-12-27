import { describe, expect, it } from 'vitest';
import { displayShortcut, isNativeMenuChord, keyAllowed, ownsArrowKeys, sessionKeyAction, SESSION_KEY_CATEGORY, snapshotForExport } from './shortcuts';

describe('snapshotForExport', () => {
  it('captures doc, annotations and crop together and is immune to later changes', () => {
    const ann = { annotations: [{ kind: 'redaction' }] as never[], crop: { x: 0, y: 0, width: 5, height: 5 } };
    const snap = snapshotForExport({ docId: 1 }, ann)!;
    ann.annotations = []; ann.crop = null as never;
    expect(snap).toMatchObject({ docId: 1, annotations: [{ kind: 'redaction' }], crop: { x: 0, y: 0, width: 5, height: 5 }, pad: null });
  });
  it('is null without a doc and defaults crop to null', () => {
    expect(snapshotForExport(null, { annotations: [] })).toBeNull();
    expect(snapshotForExport({ docId: 2 }, { annotations: [] })!.crop).toBeNull();
  });
  const rect = (x: number, y: number, w: number, h: number) =>
    ({ kind: 'rect', id: 'r', bounds: { x, y, width: w, height: h }, stroke: null, fill: null, cornerRadius: 0 }) as never;
  it('moves annotations and pads when the canvas has grown', () => {
    const list = [rect(-10, 5, 20, 20), rect(90, 5, 30, 20)];
    const snap = snapshotForExport({ docId: 1, width: 100, height: 50 }, { annotations: list })!;
    expect(snap.pad).toEqual({ left: 10, top: 0, right: 20, bottom: 0 });
    expect(snap.size).toEqual({ width: 130, height: 50 });
    expect(snap.annotations[0]).toMatchObject({ bounds: { x: 0, y: 5 } });
    expect(snap.pictureAnnotations).toBe(list);
    expect((list[0] as { bounds: { x: number } }).bounds.x).toBe(-10);
  });
  it('never pads with grow: false (PDF pages, animations)', () => {
    const list = [rect(-10, 5, 20, 20)];
    const snap = snapshotForExport({ docId: 1, width: 100, height: 50 }, { annotations: list }, undefined, { grow: false })!;
    expect(snap.pad).toBeNull(); expect(snap.annotations).toBe(list);
  });
  it('does not pad inside the picture or under a crop', () => {
    const inside = snapshotForExport({ docId: 1, width: 100, height: 50 }, { annotations: [rect(1, 1, 5, 5)] })!;
    expect(inside.pad).toBeNull(); expect(inside.size).toBeUndefined();
    const crop = { x: 0, y: 0, width: 10, height: 10 };
    const cropped = snapshotForExport({ docId: 1, width: 100, height: 50 }, { annotations: [rect(-50, 1, 5, 5)], crop })!;
    expect(cropped.pad).toBeNull(); expect(cropped.crop).toEqual(crop);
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
    expect(sessionKeyAction(k('E', { shiftKey: true }), true)).toBe('export');
    expect(sessionKeyAction(k('e'), true)).toBeNull();
    expect(sessionKeyAction(k('o'), true)).toBe('open');
    expect(sessionKeyAction(k('O', { shiftKey: true }), true)).toBe('openFolder');
    expect(sessionKeyAction(k('v'), true)).toBe('paste');
    expect(sessionKeyAction(k(','), true)).toBe('settings');
    expect(sessionKeyAction(k('n'), true)).toBe('newWindow');
  });
  it('leaves ⌘W to the native menu of the macOS app only', () => {
    expect(sessionKeyAction(k('w'), true)).toBeNull();
    expect(sessionKeyAction(k('w', { metaKey: false, ctrlKey: true }), false)).toBe('closeImage');
    expect(sessionKeyAction(k('w', { metaKey: false, ctrlKey: true, shiftKey: true }), false)).toBe('closeWindow');
    // a browser on a Mac has no native menu: the page closes the image
    expect(sessionKeyAction(k('w'), false)).toBe('closeImage');
  });
  it('needs a modifier; Alt only for ⌥⌘S (save an editable document); one share link shortcut (⇧⌘U)', () => {
    expect(sessionKeyAction(k('s', { metaKey: false }), true)).toBeNull();
    expect(sessionKeyAction(k('s', { altKey: true }), true)).toBe('saveDocument');
    expect(sessionKeyAction(k('o', { altKey: true }), true)).toBeNull();
    // the other share modes have no default shortcut (issue #287 §3.3): ⌥⌘U and ⌥⇧⌘U do nothing
    expect(sessionKeyAction(k('u', { altKey: true }), true)).toBeNull();
    expect(sessionKeyAction(k('U', { altKey: true, shiftKey: true }), true)).toBeNull();
    expect(sessionKeyAction({ ...k('Dead', { altKey: true }), code: 'KeyU' }, true)).toBeNull();
    expect(sessionKeyAction(k('U', { metaKey: false, ctrlKey: true, shiftKey: true }), false)).toBe('shareLink');
    // AltGr (Ctrl+Alt) typing another letter on that key is not a shortcut
    expect(sessionKeyAction({ ...k('ű', { metaKey: false, ctrlKey: true, altKey: true }), code: 'KeyU' }, false)).toBeNull();
    expect(sessionKeyAction(k('u', { shiftKey: true }), true)).toBe('shareLink');
    expect(sessionKeyAction(k('v', { shiftKey: true }), true)).toBe('pasteReplace');
  });
  it('⇧⌘P pins the picture; ⌘P alone is left to the system (print)', () => {
    expect(sessionKeyAction(k('P', { shiftKey: true }), true)).toBe('pin');
    expect(sessionKeyAction(k('p', { metaKey: false, ctrlKey: true, shiftKey: true }), false)).toBe('pin');
    expect(sessionKeyAction(k('p'), true)).toBeNull();
    expect(sessionKeyAction(k('p', { altKey: true, shiftKey: true }), true)).toBeNull();
    expect(SESSION_KEY_CATEGORY.pin).toBe('export');
  });
  it('save and paste do not fire while editing or busy; file chords always may', () => {
    const editing = { isEditing: true, busy: false, hasTextSelection: false };
    const busy = { isEditing: false, busy: true, hasTextSelection: false };
    for (const a of ['save', 'saveAs', 'export', 'paste'] as const) {
      expect(keyAllowed(SESSION_KEY_CATEGORY[a], editing)).toBe(false);
      expect(keyAllowed(SESSION_KEY_CATEGORY[a], busy)).toBe(false);
    }
    for (const a of ['open', 'settings', 'newWindow', 'closeWindow'] as const) expect(keyAllowed(SESSION_KEY_CATEGORY[a], editing)).toBe(true);
  });
});

describe('isNativeMenuChord', () => {
  const k = (key: string, o: Partial<{ metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({ key, metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, ...o });
  it('lets the macOS menu answer ⌘W, ⇧⌘W, ⌘Q, ⌘H and ⌘M', () => {
    for (const e of [k('w'), k('W', { shiftKey: true }), k('q'), k('h'), k('m')]) expect(isNativeMenuChord(e, true)).toBe(true);
  });
  it('leaves other chords, and every chord off macOS, to the page', () => {
    for (const e of [k('c'), k('j'), k('h', { shiftKey: true }), k('w', { altKey: true }), k('w', { metaKey: false, ctrlKey: true })]) expect(isNativeMenuChord(e, true)).toBe(false);
    expect(isNativeMenuChord(k('w'), false)).toBe(false);
  });
});
