import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildCommands } from './commands';
import { captureShortcutRows, shortcutGroups } from './ShortcutsSheet';

const cmds = () => buildCommands({ hasDoc: true, advanced: true, recentFiles: [], imageCommands: [], captureModes: [], inPdf: true, findCount: 1, hasFolder: true } as never);
const onPlatform = (ua: string) => vi.stubGlobal('navigator', { userAgent: ua });
afterEach(() => vi.unstubAllGlobals());

const rows = (mac: boolean) => shortcutGroups(mac, true).flatMap((g) => g.rows);

describe('shortcuts sheet', () => {
  it('shows the bindings the app really has (full screen is ⌃⌘F, Grid moved to ⌘J, ⌘G is Find Next)', () => {
    const r = rows(true);
    expect(r).toContainEqual(['⌃⌘F', 'Enter Full Screen']);
    expect(r).toContainEqual(['⌘J', 'Grid view']);
    expect(r).toContainEqual(['⌘G', 'Find Next']);
    expect(r).toContainEqual(['⇧⌘G', 'Find Previous']);
    expect(r.some(([k]) => k === '⌘↩')).toBe(false);
  });
  it('keeps the ⌘↩ alias for full screen off macOS, where ⌃⌘F does not exist', () => {
    expect(rows(false)).toContainEqual(['⌘↩', 'Enter Full Screen']);
  });
  it('lists no key twice in a group (Esc is the one key that does several things in turn)', () => {
    for (const g of shortcutGroups(true, true)) {
      const keys = g.rows.map(([k]) => k).filter((k) => k !== 'Esc');
      expect(new Set(keys).size, g.title).toBe(keys.length);
    }
  });
  it('agrees with the command palette for every command it names', () => {
    onPlatform('Macintosh');
    const palette = cmds();
    const byTitle = new Map(palette.map((c) => [c.title, c.shortcut]));
    for (const [key, label] of rows(true)) {
      const want = byTitle.get(label);
      if (want && !/ or | \/ /.test(key)) expect(key, label).toBe(want);
    }
  });
  it('shows the platform\'s real full screen binding in the palette', () => {
    onPlatform('Macintosh');
    expect(cmds().find((c) => c.id === 'window.fullscreen')?.shortcut).toBe('⌃⌘F');
    onPlatform('X11; Linux x86_64');
    expect(cmds().find((c) => c.id === 'window.fullscreen')?.shortcut).toBe('⌘↩');
  });
});

describe('capture shortcut rows', () => {
  it('lists the record shortcuts after the capture ones', () => {
    const labels = captureShortcutRows(undefined, true).map(([, l]) => l);
    expect(labels).toEqual(['Capture region', 'Capture screen', 'Record region…', 'Record screen']);
  });
});
