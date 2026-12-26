import { describe, expect, it, vi } from 'vitest';
import { SAVE_FOLDER_PREF, folderSaveTarget, saveDialogFolder, saveFolderPref, unusableFolderMessage } from './saveFolder';

type Fake = Parameters<typeof folderSaveTarget>[0];
const stat = (exists: boolean, isDir: boolean) => ({ exists, isDir, size: 0, modifiedMs: null });

/** A desktop backend whose settings hold `folder`. */
function desktop(folder: unknown, o: { target?: Fake['saveFolderTarget']; stat?: Fake['fileStat'] } = {}) {
  const prefGet = vi.fn(async (key: string) => (key === SAVE_FOLDER_PREF ? folder : null));
  const saveFolderTarget = vi.fn(o.target ?? (async (dir: string, name: string) => `${dir}/${name}`));
  const fileStat = vi.fn(o.stat ?? (async () => stat(true, true)));
  return { prefGet: prefGet as unknown as Fake['prefGet'], saveFolderTarget, fileStat };
}

describe('the save folder setting', () => {
  it('is none when unset, empty, not a string or unreadable', async () => {
    for (const v of [null, undefined, '', '   ', 42, { path: '/a' }]) expect(await saveFolderPref(desktop(v)), String(v)).toBeNull();
    const broken = { ...desktop('/shots'), prefGet: (async () => { throw new Error('no database'); }) as Fake['prefGet'] };
    expect(await saveFolderPref(broken)).toBeNull();
    expect(await saveFolderPref(desktop('/Users/me/Shots'))).toBe('/Users/me/Shots');
  });

  it('is none on a backend without a save folder (the browser), whatever the pref says', async () => {
    const { prefGet, fileStat } = desktop('/shots');
    const web = { prefGet, fileStat };
    expect(await saveFolderPref(web)).toBeNull();
    expect(await folderSaveTarget(web, 'a.png')).toEqual({ kind: 'none' });
    expect(await saveDialogFolder(web)).toBeNull();
    expect(prefGet).not.toHaveBeenCalled();
  });
});

describe('the first Save with a save folder', () => {
  it('asks where to save when no folder is set (as before the setting)', async () => {
    const b = desktop(null);
    expect(await folderSaveTarget(b, 'Screenshot.png')).toEqual({ kind: 'none' });
    expect(b.saveFolderTarget).not.toHaveBeenCalled();
  });

  it('writes in the folder, under the name the dialog would have proposed', async () => {
    const b = desktop('/Users/me/Shots');
    expect(await folderSaveTarget(b, 'Screenshot.png')).toEqual({ kind: 'path', folder: '/Users/me/Shots', path: '/Users/me/Shots/Screenshot.png' });
    expect(b.saveFolderTarget).toHaveBeenCalledWith('/Users/me/Shots', 'Screenshot.png');
  });

  it('uses the free name the backend found: an existing file is never replaced', async () => {
    const b = desktop('/Users/me/Shots', { target: async (dir) => `${dir}/Screenshot (2).png` });
    expect(await folderSaveTarget(b, 'Screenshot.png')).toMatchObject({ kind: 'path', path: '/Users/me/Shots/Screenshot (2).png' });
  });

  it('reports a folder that is gone or refuses the file, without throwing', async () => {
    const gone = desktop('/Volumes/USB/Shots', { target: async () => { throw { code: 'not_found', message: 'not a folder' }; } });
    expect(await folderSaveTarget(gone, 'a.png')).toEqual({ kind: 'unusable', folder: '/Volumes/USB/Shots', reason: 'missing' });
    const locked = desktop('/System', { target: async () => { throw { code: 'permission_denied', message: 'cannot write' }; } });
    expect(await folderSaveTarget(locked, 'a.png')).toEqual({ kind: 'unusable', folder: '/System', reason: 'readOnly' });
    const other = desktop('/shots', { target: async () => { throw new Error('boom'); } });
    expect(await folderSaveTarget(other, 'a.png')).toMatchObject({ kind: 'unusable', reason: 'readOnly' });
  });

  it('says which folder failed and why', () => {
    const missing = unusableFolderMessage({ folder: '/Volumes/USB/Shots', reason: 'missing' });
    const locked = unusableFolderMessage({ folder: '/System', reason: 'readOnly' });
    expect(missing.title).toBe('The save folder was not found');
    expect(locked.title).toBe('SkitchCraft cannot write in the save folder');
    expect(missing.detail.split('\n')[0]).toBe('/Volumes/USB/Shots');
    expect(locked.detail).toContain('/System');
  });
});

describe('the folder the Save As dialog opens in', () => {
  it('is the save folder while it exists', async () => {
    expect(await saveDialogFolder(desktop('/Users/me/Shots'))).toBe('/Users/me/Shots');
  });

  it('is none (beside the file, as before) when unset, gone, not a folder or unreadable', async () => {
    const unset = desktop(null);
    expect(await saveDialogFolder(unset)).toBeNull();
    expect(unset.fileStat).not.toHaveBeenCalled();
    expect(await saveDialogFolder(desktop('/gone', { stat: async () => stat(false, false) }))).toBeNull();
    expect(await saveDialogFolder(desktop('/a/file.png', { stat: async () => stat(true, false) }))).toBeNull();
    expect(await saveDialogFolder(desktop('/x', { stat: async () => { throw new Error('io'); } }))).toBeNull();
  });
});
