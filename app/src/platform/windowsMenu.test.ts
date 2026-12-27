import { describe, expect, it } from 'vitest';
import type { Command } from '../ui/commands';
import { menuLines, windowsMenus, type MenuLine } from './windowsMenu';

const cmd = (id: string, extra: Partial<Command> = {}): Command => ({ id, title: id, group: 'File', keywords: [], run: () => {}, ...extra });
const labels = (lines: MenuLine[]) => lines.map((l) => ('separator' in l ? '-' : l.label));
const menu = (title: string) => windowsMenus(false).find((m) => m.title === title)!;

describe('Windows menu bar', () => {
  it('has the menus of the macOS menu bar, without the app and Share menus', () => {
    expect(windowsMenus(false).map((m) => m.title)).toEqual(['File', 'Edit', 'View', 'Image', 'Capture', 'Window', 'Help']);
  });

  it('leaves out commands this build does not have, and the separators they would leave', () => {
    const lines = menuLines(menu('Help'), [cmd('help.shortcuts'), cmd('app.about')], []);
    expect(labels(lines)).toEqual(['Keyboard Shortcuts', '-', 'About SkitchCraft']);
    expect(labels(menuLines(menu('Help'), [cmd('help.shortcuts')], []))).toEqual(['Keyboard Shortcuts']);
  });

  it('shows Ctrl shortcuts and keeps why a command is disabled', () => {
    const [save] = menuLines({ title: 'File', items: [{ id: 'file.save', label: 'Save', shortcut: '⌘S' }] }, [cmd('file.save', { disabled: 'Open an image first' })], []);
    expect(save).toMatchObject({ shortcut: 'Ctrl+S', disabled: 'Open an image first', act: { kind: 'command', id: 'file.save' } });
  });

  it('lists recent files in Open Recent, then Clear Menu', () => {
    const lines = menuLines(menu('File'), [cmd('file.open'), cmd('file.clearRecents')], ['C:\\Pictures\\a.png', '/tmp/b.jpg']);
    const recent = lines.find((l) => !('separator' in l) && l.key === 'file.openRecent');
    expect(recent && !('separator' in recent) && labels(recent.submenu!)).toEqual(['a.png', 'b.jpg', '-', 'Clear Menu']);
    const empty = menuLines(menu('File'), [cmd('file.clearRecents')], []).find((l) => !('separator' in l) && l.key === 'file.openRecent');
    expect(empty && !('separator' in empty) && empty.submenu).toEqual([expect.objectContaining({ label: 'Clear Menu', disabled: 'No recent files' })]);
  });

  it('offers every SkitchCraft Cloud share link in File, with one shortcut for the default mode', () => {
    const ids = ['file.shareLink', 'file.shareLinkPicture', 'file.shareLinkFull', 'file.sharedLinks'];
    const lines = menuLines(menu('File'), ids.map((id) => cmd(id)), []).filter((l) => !('separator' in l) && ids.includes(l.key));
    expect(lines.map((l) => !('separator' in l) && [l.label, l.shortcut])).toEqual([
      ['Share Link', 'Ctrl+Shift+U'], ['Share Link (Picture Only)', undefined], ['Share Link with Editable Copy', undefined], ['Cloud Library…', undefined],
    ]);
  });

  it('offers Pin to Screen in File, after the save and export items, where the command exists', () => {
    const ids = ['file.export', 'file.saveDocument', 'file.pin'];
    const lines = menuLines(menu('File'), ids.map((id) => cmd(id)), []).filter((l) => !('separator' in l) && ids.includes(l.key));
    expect(lines.map((l) => !('separator' in l) && [l.label, l.shortcut])).toEqual([
      ['Export…', 'Ctrl+Shift+E'], ['Save Editable Document…', 'Alt+Ctrl+S'], ['Pin to Screen', 'Ctrl+Shift+P'],
    ]);
    // a build without the command (the browser) has no such line
    expect(menuLines(menu('File'), [cmd('file.export')], []).some((l) => !('separator' in l) && l.key === 'file.pin')).toBe(false);
  });

  it('asks which screen to record when there are several', () => {
    expect(labels(menuLines(windowsMenus(true)[4], [cmd('record.screen')], []))).toEqual(['Record screen…']);
  });
});
