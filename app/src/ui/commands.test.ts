import { describe, expect, it, vi } from 'vitest';
import { applyLang, loadLang } from '../i18n';
import { COVERED_REASON, buildCommands, fuzzyScore, rankCommands, type CommandHost } from './commands';
import { pushRecent } from './storage';

const noop = () => {};
const host = (over: Partial<CommandHost> = {}): CommandHost => ({
  hasDoc: true, hasSelection: false, hasAnnotations: false, hasFolder: false, canUndo: false, canRedo: false, wheelMode: 'auto', recentFiles: [], editPdfText: noop, addPdfLink: noop, pdfTextEditable: false, inPdf: false, showFind: noop, findCount: 0, findStep: noop, stepPage: noop, goToPage: noop,
  setTool: noop, openImage: noop, openFolder: noop, copy: noop, closeImage: noop, openPath: noop,
  undo: noop, redo: noop, clearAnnotations: noop, selectAll: noop, duplicate: noop, deleteSelected: noop, arrange: noop, rotateSelected: noop, resetRotation: noop,
  fit: noop, actual: noop, zoomIn: noop, zoomOut: noop, imageCommands: [{ id: 'crop', label: 'Crop', keywords: ['trim'], reason: null }], runImage: noop,
  toggleStickers: noop, toggleFilmstrip: noop, toggleGrid: noop, toggleInspector: noop, compareWith: noop, toggleFullscreen: noop, showShortcuts: noop, setWheelMode: noop,
  captureModes: [], save: noop, saveAs: noop, exportImage: noop, saveDocument: noop, about: noop, fillScreen: noop, centerWindow: noop, showNotifications: noop, showHistory: noop, share: noop, newWindow: noop, closeWindow: noop, pasteImage: noop, pasteReplace: noop, capture: noop, openSettings: noop, clearRecents: noop, ...over,
});

describe('fuzzyScore', () => {
  it('matches subsequences case-insensitively and rejects others', () => {
    expect(fuzzyScore('exp', 'Export…')).not.toBeNull();
    expect(fuzzyScore('xpt', 'Export…')).not.toBeNull();
    expect(fuzzyScore('zzz', 'Export…')).toBeNull();
    expect(fuzzyScore('', 'anything')).toBe(0);
  });
  it('prefers prefixes and consecutive runs', () => {
    expect(fuzzyScore('op', 'Open image')!).toBeGreaterThan(fuzzyScore('op', 'Stop dropping')!);
  });
});

describe('rankCommands', () => {
  const cmds = buildCommands(host());
  it('keeps registry order for an empty query', () => { expect(rankCommands(cmds, '')).toBe(cmds); });
  it('finds by title and by keyword', () => {
    expect(rankCommands(cmds, 'fullscreen')[0].id).toBe('window.fullscreen');
    expect(rankCommands(cmds, 'trim').map((c) => c.id)).toContain('image.crop');
  });
  it('returns nothing for gibberish', () => { expect(rankCommands(cmds, 'qqqqq')).toEqual([]); });
  it('finds a command by the title it shows in the interface language, and still by its English one', async () => {
    vi.stubGlobal('navigator', { languages: ['ja'] });
    await loadLang('ja');
    applyLang();
    try {
      expect(rankCommands(cmds, '操作履歴')[0].id).toBe('window.history');
      expect(rankCommands(cmds, 'Action History')[0].id).toBe('window.history');
    } finally {
      vi.unstubAllGlobals();
      applyLang();
    }
  });
});

describe('buildCommands', () => {
  it('disables document and selection commands with a reason', () => {
    const c = buildCommands(host({ hasDoc: false }));
    expect(c.find((x) => x.id === 'file.saveAs')!.disabled).toBeTruthy();
    expect(c.find((x) => x.id === 'file.save')!.disabled).toBeTruthy();
    expect(c.find((x) => x.id === 'arrange.duplicate')!.disabled).toBe('Nothing selected');
    expect(buildCommands(host({ hasSelection: true })).find((x) => x.id === 'arrange.duplicate')!.disabled).toBeNull();
  });
  it('has the Measure tool in advanced mode only', () => {
    expect(buildCommands(host()).some((x) => x.id === 'tool.measure')).toBe(false);
    expect(buildCommands(host({ advanced: true })).find((x) => x.id === 'tool.measure')!.shortcut).toBe('M');
  });
  it('has a command for smart draw where the host offers it', () => {
    let on = false;
    expect(buildCommands(host()).some((x) => x.id === 'tool.smartDraw')).toBe(false);
    buildCommands(host({ hasDoc: true, smartDraw: () => { on = true; } })).find((x) => x.id === 'tool.smartDraw')!.run();
    expect(on).toBe(true);
  });
  it('lists tools, wheel modes and at most 10 recent files', () => {
    const c = buildCommands(host({ recentFiles: Array.from({ length: 14 }, (_, i) => `/a/${i}.png`) }));
    expect(c.filter((x) => x.group === 'Tools').map((x) => x.id)).toContain('tool.marker');
    expect(c.filter((x) => x.id.startsWith('wheel.'))).toHaveLength(3);
    expect(c.filter((x) => x.group === 'Recent')).toHaveLength(10);
  });
});

describe('P0 command ids', () => {
  const ids = (h: CommandHost) => buildCommands(h).map((c) => c.id);
  it('has every id of the contract, once', () => {
    const all = ids(host());
    for (const id of ['file.save', 'file.saveAs', 'file.export', 'file.newWindow', 'file.closeWindow', 'file.newFromClipboard', 'file.clearRecents',
      'capture.region', 'capture.window', 'capture.screen', 'app.settings', 'file.open', 'file.openFolder', 'edit.undo', 'edit.redo', 'edit.clear',
      'arrange.duplicate', 'view.zoomIn', 'view.zoomOut', 'view.actual', 'view.fit', 'panel.filmstrip', 'panel.stickers', 'help.shortcuts']) expect(all).toContain(id);
    expect(new Set(all).size).toBe(all.length);
  });
  it('uses the contract shortcuts', () => {
    const c = buildCommands(host());
    const sc = (id: string) => c.find((x) => x.id === id)!.shortcut;
    expect([sc('file.save'), sc('file.saveAs'), sc('file.export'), sc('file.newWindow'), sc('file.closeWindow'), sc('app.settings')]).toEqual(['⌘S', '⇧⌘S', '⇧⌘E', '⌘N', '⇧⌘W', '⌘,']);
  });
  it('puts capture commands in the Capture group, disabled when the mode is unavailable', () => {
    const none = buildCommands(host()).filter((c) => c.group === 'Capture');
    expect(none.map((c) => c.id)).toEqual(['capture.region', 'capture.window', 'capture.screen', 'record.region', 'record.window', 'record.screen']);
    expect(none.every((c) => !!c.disabled)).toBe(true);
    const some = buildCommands(host({ captureModes: ['region', 'screen'] })).filter((c) => c.group === 'Capture');
    expect(some.map((c) => !!c.disabled)).toEqual([false, true, false, true, true, true]);
  });
  it('offers the capture at a size only when the host gives it (advanced mode)', () => {
    expect(buildCommands(host()).some((c) => c.id === 'capture.windowSized')).toBe(false);
    let runs = 0;
    const c = buildCommands(host({ captureSized: () => { runs++; } })).find((x) => x.id === 'capture.windowSized')!;
    expect(c.group).toBe('Capture');
    expect(c.disabled).toBeFalsy();
    c.run();
    expect(runs).toBe(1);
  });
  it('offers the recording at a size only when the host gives it (advanced mode)', () => {
    expect(buildCommands(host()).some((c) => c.id === 'record.windowSized')).toBe(false);
    let runs = 0;
    const c = buildCommands(host({ recordSized: () => { runs++; }, record: () => {}, videoModes: ['window'] })).find((x) => x.id === 'record.windowSized')!;
    expect(c.group).toBe('Capture');
    expect(c.disabled).toBeFalsy();
    c.run();
    expect(runs).toBe(1);
  });
  it('records a video when the mode can be recorded', () => {
    const seen: string[] = [];
    const c = buildCommands(host({ videoModes: ['screen'], record: (m) => seen.push(m) }));
    expect(c.find((x) => x.id === 'record.region')!.disabled).toBeTruthy();
    const screen = c.find((x) => x.id === 'record.screen')!;
    expect(screen.disabled).toBeFalsy();
    screen.run();
    expect(seen).toEqual(['screen']);
  });
  it('ends Record screen with "…" only when it first asks which screen', () => {
    const title = (asks: boolean) => buildCommands(host({ videoModes: ['screen'], record: () => {}, recordScreenAsks: asks })).find((x) => x.id === 'record.screen')!.title;
    expect(title(false)).toBe('Record screen');
    expect(title(true)).toBe('Record screen…');
  });
  it('keeps the record commands on when no recorder is found (they open the setup help)', () => {
    const c = buildCommands(host({ videoModes: [], record: () => {} }));
    expect(c.find((x) => x.id === 'record.region')!.disabled).toBeFalsy();
    expect(c.find((x) => x.id === 'record.screen')!.disabled).toBeFalsy();
    // a window can only be recorded where the windows are listed
    expect(c.find((x) => x.id === 'record.window')!.disabled).toBeTruthy();
  });
  it('shows the configured capture shortcut as a hint and runs the mode', () => {
    const seen: string[] = [];
    const c = buildCommands(host({ captureModes: ['region'], capture: (m) => seen.push(m), captureShortcuts: { region: 'CommandOrControl+Shift+2', window: null, screen: null } }));
    const region = c.find((x) => x.id === 'capture.region')!;
    expect(region.shortcut).toBe('⇧⌘2');
    expect(c.find((x) => x.id === 'capture.window')!.shortcut).toBeUndefined();
    region.run();
    expect(seen).toEqual(['region']);
  });
  it('shows the record shortcut on the record commands', () => {
    const c = buildCommands(host({ record: () => {}, videoModes: ['region', 'screen'], captureShortcuts: { region: null, window: null, screen: null, recordScreen: 'CommandOrControl+Alt+Shift+1' } }));
    expect(c.find((x) => x.id === 'record.screen')!.shortcut).toBe('⌥⇧⌘1');
    expect(c.find((x) => x.id === 'record.region')!.shortcut).toBeUndefined();
  });
});

describe('P1 view commands', () => {
  it('registers grid, inspector and compare with their shortcuts and runs them', () => {
    const seen: string[] = [];
    const c = buildCommands(host({ hasFolder: true, toggleGrid: () => seen.push('grid'), toggleInspector: () => seen.push('inspector'), compareWith: () => seen.push('compare') }));
    const get = (id: string) => c.find((x) => x.id === id)!;
    expect([get('view.grid').shortcut, get('view.inspector').shortcut, get('view.compare').shortcut]).toEqual(['⌘J', '⌘I', undefined]);
    for (const id of ['view.grid', 'view.inspector', 'view.compare']) { expect(get(id).disabled).toBeFalsy(); get(id).run(); }
    expect(seen).toEqual(['grid', 'inspector', 'compare']);
  });
  it('disables grid without a folder and compare without a document', () => {
    const c = buildCommands(host({ hasFolder: false, hasDoc: false }));
    expect(c.find((x) => x.id === 'view.grid')!.disabled).toBe('No folder open');
    expect(c.find((x) => x.id === 'view.compare')!.disabled).toBeTruthy();
    expect(c.find((x) => x.id === 'view.inspector')!.disabled).toBeFalsy();
  });
});

describe('covered stage', () => {
  it('disables the commands that act on the hidden document, but not the view toggles', () => {
    const c = buildCommands(host({ covered: COVERED_REASON, hasFolder: true, hasSelection: true, hasAnnotations: true, canUndo: true, captureModes: ['region'] }));
    const dis = (id: string) => c.find((x) => x.id === id)!.disabled;
    for (const id of ['tool.arrow', 'file.copy', 'file.save', 'file.saveAs', 'file.export', 'edit.undo', 'edit.redo', 'edit.clear', 'view.fit', 'view.zoomIn', 'image.crop', 'arrange.duplicate', 'arrange.selectAll']) expect(dis(id), id).toBe(COVERED_REASON);
    for (const id of ['view.grid', 'view.inspector', 'file.open', 'capture.region', 'help.shortcuts']) expect(dis(id), id).toBeFalsy();
  });
});

describe('unsaved work suggestions', () => {
  const item = (fileName: string, annotationCount: number) => ({ key: fileName, sourcePath: `/a/${fileName}`, fileName, annotationCount, edited: false, sourceMissing: false, sourceChanged: false });
  const sessions = [
    { id: 's1', createdMs: 0, updatedMs: 0, items: [item('a.png', 2)] },
    { id: 's2', createdMs: 0, updatedMs: 0, items: [item('b.png', 1), item('c.png', 1)] },
  ];
  it('lists nothing when there is no unsaved work', () => {
    expect(buildCommands(host({ restoreUnsaved: noop })).filter((x) => x.id.startsWith('recover.'))).toHaveLength(0);
  });
  it('offers each session, restore all and discard, disabled while blocked', () => {
    const got: (string | null)[] = [];
    const c = buildCommands(host({ unsaved: sessions, unsavedBlocked: 'busy', restoreUnsaved: (id) => got.push(id), discardUnsaved: noop }));
    const rec = c.filter((x) => x.id.startsWith('recover.'));
    expect(rec.map((x) => x.id)).toEqual(['recover.s1', 'recover.s2', 'recover.all', 'recover.discard']);
    expect(rec[1].title).toContain('b.png + 1 more');
    expect(rec[0].disabled).toBe('busy');
    expect(rec[3].disabled).toBeFalsy();
    rec[0].run(); rec[2].run();
    expect(got).toEqual(['s1', null]);
  });
});

describe('pushRecent', () => {
  it('moves to front, de-duplicates and caps', () => {
    expect(pushRecent(['a', 'b', 'c'], 'c', 3)).toEqual(['c', 'a', 'b']);
    expect(pushRecent(['a', 'b', 'c'], 'd', 3)).toEqual(['d', 'a', 'b']);
  });
});

describe('closing', () => {
  const close = (over: Partial<CommandHost>) => buildCommands(host(over)).find((c) => c.id === 'file.close')!;
  it('Close image (⌘W) closes an image or a media file, and the window when nothing is open', () => {
    expect(close({ hasDoc: true }).disabled).toBeFalsy();
    expect(close({ hasDoc: false, hasMedia: true }).disabled).toBeFalsy();
    expect(close({ hasDoc: false, hasMedia: false }).disabled).toBeFalsy();
    expect(close({}).shortcut).toBe('⌘W');
  });
});

describe('Edit text (PDF)', () => {
  const edit = (over: Partial<CommandHost>) => buildCommands(host(over)).find((c) => c.id === 'edit.pdfText')!;
  it('applies only when PDF text is selected, and runs the host action', () => {
    expect(edit({ pdfTextEditable: false }).disabled).toBeTruthy();
    let ran = 0;
    const c = edit({ pdfTextEditable: true, editPdfText: () => { ran++; } });
    expect(c.disabled).toBeFalsy();
    c.run();
    expect(ran).toBe(1);
  });
});

describe('Find and pages (PDF)', () => {
  const get = (over: Partial<CommandHost>, id: string) => buildCommands(host(over)).find((c) => c.id === id)!;
  it('apply to a PDF page only', () => {
    for (const id of ['edit.find', 'edit.findNext', 'edit.findPrevious', 'view.nextPage', 'view.prevPage', 'view.goToPage']) expect(get({ inPdf: false }, id).disabled, id).toBeTruthy();
    for (const id of ['edit.find', 'view.nextPage', 'view.prevPage', 'view.goToPage']) expect(get({ inPdf: true }, id).disabled, id).toBeFalsy();
  });
  it('step the matches only when there are some, and run the host actions', () => {
    const got: string[] = [];
    const over = { inPdf: true, findCount: 3, findStep: (d: 1 | -1) => got.push(`find${d}`), stepPage: (d: 1 | -1) => got.push(`page${d}`) };
    expect(get({ inPdf: true, findCount: 0 }, 'edit.findNext').disabled).toBeTruthy();
    get(over, 'edit.findNext').run(); get(over, 'edit.findPrevious').run(); get(over, 'view.nextPage').run(); get(over, 'view.prevPage').run();
    expect(got).toEqual(['find1', 'find-1', 'page1', 'page-1']);
  });
  it('use the contract shortcuts', () => {
    expect(get({}, 'edit.find').shortcut).toBe('⌘F');
    expect(get({}, 'edit.findNext').shortcut).toBe('⌘G');
    expect(get({}, 'edit.findPrevious').shortcut).toBe('⇧⌘G');
  });
});

describe('beside (Save As opens in the folder of the open file)', () => {
  it('puts the name in the file folder', async () => {
    const { beside } = await import('./commands');
    expect(beside('/Users/a/Pictures/shot.png', 'shot.jpg')).toBe('/Users/a/Pictures/shot.jpg');
    expect(beside('C:\\Users\\a\\shot.png', 'shot.pdf')).toBe('C:\\Users\\a\\shot.pdf');
  });
  it('keeps just the name without a file', async () => {
    const { beside } = await import('./commands');
    expect(beside(null, 'shot.png')).toBe('shot.png');
    expect(beside('shot.png', 'x.png')).toBe('x.png');
  });
});

describe('parentPath (the folder asked for when a picture is shown alone)', () => {
  it('drops the file name', async () => {
    const { parentPath } = await import('./commands');
    expect(parentPath('/Users/a/Desktop/shot.png')).toBe('/Users/a/Desktop');
    expect(parentPath('C:\\Users\\a\\shot.png')).toBe('C:\\Users\\a');
    expect(parentPath('/shot.png')).toBe('/');
  });
});

describe('Read QR codes and barcodes', () => {
  const read = (over: Partial<CommandHost>) => buildCommands(host(over)).find((c) => c.id === 'edit.readCodes');
  it('reads the picture shown, found by "qr" and "barcode"', () => {
    let ran = 0;
    const c = read({ readCodes: () => { ran++; } })!;
    expect(c.disabled).toBeFalsy();
    c.run();
    expect(ran).toBe(1);
    const cmds = buildCommands(host({ readCodes: noop }));
    expect(rankCommands(cmds, 'qr')[0].id).toBe('edit.readCodes');
    expect(rankCommands(cmds, 'barcode').map((x) => x.id)).toContain('edit.readCodes');
  });
  it('needs a picture, not an animation or a video, and nothing covering it', () => {
    expect(read({ readCodes: noop, hasDoc: false })!.disabled).toBe('Open an image first');
    expect(read({ readCodes: noop, hasMedia: true })!.disabled).toBe('Not available for animations and videos');
    expect(read({ readCodes: noop, covered: COVERED_REASON })!.disabled).toBe(COVERED_REASON);
    expect(read({})).toBeUndefined();
  });
});

describe('Pin to screen', () => {
  it('is listed only where the app can open a window for it (not in the browser or the online demo)', () => {
    expect(buildCommands(host()).some((c) => c.id === 'file.pin')).toBe(false);
    const pin = buildCommands(host({ pinToScreen: () => {} })).find((c) => c.id === 'file.pin');
    expect(pin).toMatchObject({ title: 'Pin to screen', shortcut: '⇧⌘P', group: 'File', disabled: null });
  });
  it('needs a picture: not without one, under the grid or a comparison, or on an animation or a video', () => {
    const pin = (over: Partial<CommandHost>) => buildCommands(host({ pinToScreen: () => {}, ...over })).find((c) => c.id === 'file.pin')?.disabled;
    expect(pin({ hasDoc: false })).toBe('Open an image first');
    expect(pin({ covered: COVERED_REASON })).toBe(COVERED_REASON);
    expect(pin({ hasMedia: true })).toBe('Not available for animations and videos');
  });
  it('is found by what it does', () => {
    const cmds = buildCommands(host({ pinToScreen: () => {} }));
    for (const q of ['pin', 'always on top', 'float', 'stay on top']) expect(rankCommands(cmds, q)[0]?.id, q).toBe('file.pin');
  });
});

describe('SkitchCraft Cloud commands', () => {
  it('are listed only where the app can publish', () => {
    expect(buildCommands(host()).some((c) => c.id === 'file.shareLink')).toBe(false);
    const cmds = buildCommands(host({ shareLink: () => {}, sharedLinks: () => {} }));
    expect(cmds.find((c) => c.id === 'file.shareLink')).toMatchObject({ shortcut: '⇧⌘U', group: 'Share', disabled: null });
    const modes = buildCommands(host({ shareLinkPicture: () => {}, shareLinkFull: () => {} }));
    // one shortcut, for the default mode; the other modes stay in the palette without one
    expect(modes.find((c) => c.id === 'file.shareLinkPicture')).toMatchObject({ title: 'Share link (picture only)' });
    expect(modes.find((c) => c.id === 'file.shareLinkFull')).toMatchObject({ title: 'Share link with an editable copy' });
    expect(modes.filter((c) => c.id.startsWith('file.shareLink')).map((c) => c.shortcut)).toEqual([undefined, undefined]);
    expect(cmds.find((c) => c.id === 'file.sharedLinks')?.title).toBe('Cloud library…');
    expect(cmds.some((c) => c.id === 'file.sharedLinks')).toBe(true);
  });
});

describe('redact sensitive info', () => {
  const cmd = (over: Partial<CommandHost>) => buildCommands(host({ redactSensitive: noop, ...over })).find((c) => c.id === 'edit.redactSensitive')!;
  it('runs, and is found by what it hides', () => {
    expect(cmd({}).disabled).toBeNull();
    for (const q of ['redact sens', 'credit card', 'api key']) expect(rankCommands(buildCommands(host({ redactSensitive: noop })), q)[0].id).toBe('edit.redactSensitive');
  });
  it('says why it cannot run', () => {
    expect(cmd({ redactSensitiveBlocked: 'why' }).disabled).toBe('why');
    expect(cmd({ hasDoc: false }).disabled).toBe('Open an image first');
    expect(cmd({ hasMedia: true, redactSensitiveBlocked: 'why' }).disabled).toBe('Not available for animations and videos');
    expect(cmd({ covered: COVERED_REASON }).disabled).toBe(COVERED_REASON);
  });
});
