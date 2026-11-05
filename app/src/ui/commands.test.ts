import { describe, expect, it } from 'vitest';
import { buildCommands, fuzzyScore, rankCommands, type CommandHost } from './commands';
import { pushRecent } from './storage';

const noop = () => {};
const host = (over: Partial<CommandHost> = {}): CommandHost => ({
  hasDoc: true, hasSelection: false, hasAnnotations: false, hasFolder: false, canUndo: false, canRedo: false, wheelMode: 'auto', recentFiles: [],
  setTool: noop, openImage: noop, openFolder: noop, copy: noop, exportImage: noop, closeImage: noop, openPath: noop,
  undo: noop, redo: noop, clearAnnotations: noop, selectAll: noop, duplicate: noop, deleteSelected: noop, arrange: noop, rotateSelected: noop, resetRotation: noop,
  fit: noop, actual: noop, zoomIn: noop, zoomOut: noop, imageCommands: [{ id: 'crop', label: 'Crop', keywords: ['trim'], reason: null }], runImage: noop,
  toggleStickers: noop, toggleFilmstrip: noop, toggleHud: noop, toggleFullscreen: noop, showShortcuts: noop, setWheelMode: noop,
  captureModes: [], save: noop, saveAs: noop, newWindow: noop, closeWindow: noop, pasteImage: noop, capture: noop, openSettings: noop, clearRecents: noop, ...over,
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
});

describe('buildCommands', () => {
  it('disables document and selection commands with a reason', () => {
    const c = buildCommands(host({ hasDoc: false }));
    expect(c.find((x) => x.id === 'file.export')!.disabled).toBeTruthy();
    expect(c.find((x) => x.id === 'arrange.duplicate')!.disabled).toBe('Nothing selected');
    expect(buildCommands(host({ hasSelection: true })).find((x) => x.id === 'arrange.duplicate')!.disabled).toBeNull();
  });
  it('lists tools, wheel modes and at most 10 recent files', () => {
    const c = buildCommands(host({ recentFiles: Array.from({ length: 14 }, (_, i) => `/a/${i}.png`) }));
    expect(c.filter((x) => x.group === 'Tools').map((x) => x.id)).toContain('tool.marker');
    expect(c.filter((x) => x.id.startsWith('wheel.'))).toHaveLength(3);
    expect(c.filter((x) => x.group === 'Recent')).toHaveLength(10);
  });
});

describe('pushRecent', () => {
  it('moves to front, de-duplicates and caps', () => {
    expect(pushRecent(['a', 'b', 'c'], 'c', 3)).toEqual(['c', 'a', 'b']);
    expect(pushRecent(['a', 'b', 'c'], 'd', 3)).toEqual(['d', 'a', 'b']);
  });
});
