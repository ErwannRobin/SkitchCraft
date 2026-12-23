// The "Save folder" setting: where Save (⌘S / Ctrl+S) writes a picture that has no file yet, without a dialog, and
// where the Save As dialog opens. Desktop only: a backend without `saveFolderTarget` (the browser) has no such folder.
import type { Backend } from '../lib/backend';
import { errorMessage } from '../lib/backend';
import { t } from '../i18n';

/** Pref: the folder (absolute path); absent, null or empty: none. Written by `Backend.setSaveFolder`. */
export const SAVE_FOLDER_PREF = 'save.folder';

type FolderBackend = Pick<Backend, 'prefGet' | 'fileStat' | 'saveFolderTarget'>;

/** Where a first Save goes. `none`: no folder is set. `unusable`: the folder is set but cannot take the file. */
export type FolderSave =
  | { kind: 'none' }
  | { kind: 'path'; folder: string; path: string }
  | { kind: 'unusable'; folder: string; reason: 'missing' | 'readOnly' };

/** The save folder of the settings, or null (none set, or this backend has none). */
export async function saveFolderPref(backend: FolderBackend): Promise<string | null> {
  if (!backend.saveFolderTarget) return null;
  const v = await backend.prefGet<unknown>(SAVE_FOLDER_PREF).catch(() => null);
  return typeof v === 'string' && v.trim() ? v : null;
}

/**
 * The file a first Save writes `name` to: in the save folder, under a name no file has yet (the backend never returns
 * an existing path). A folder that is gone or refuses the file is reported, never thrown: Save then asks where to save.
 */
export async function folderSaveTarget(backend: FolderBackend, name: string): Promise<FolderSave> {
  const folder = await saveFolderPref(backend);
  if (!folder || !backend.saveFolderTarget) return { kind: 'none' };
  try {
    return { kind: 'path', folder, path: await backend.saveFolderTarget(folder, name) };
  } catch (e) {
    return { kind: 'unusable', folder, reason: errorMessage(e).code === 'not_found' ? 'missing' : 'readOnly' };
  }
}

/** The folder the Save As dialog opens in: the save folder while it exists, else null (beside the picture's file). */
export async function saveDialogFolder(backend: FolderBackend): Promise<string | null> {
  const folder = await saveFolderPref(backend);
  if (!folder) return null;
  const st = await backend.fileStat(folder).catch(() => null);
  return st?.exists && st.isDir ? folder : null;
}

/** What to tell the user when the save folder cannot be used and the dialog opens instead. */
export function unusableFolderMessage(f: { folder: string; reason: 'missing' | 'readOnly' }): { title: string; detail: string } {
  return {
    title: f.reason === 'missing' ? t('The save folder was not found') : t('SkitchCraft cannot write in the save folder'),
    detail: `${f.folder}\n${t('Choose where to save this picture. You can change the save folder in Settings.')}`,
  };
}
