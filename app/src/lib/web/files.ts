// Files in the browser (the online demo): where a save goes, and writing it there. Where the browser offers it (File
// System Access: Chrome, Edge), the real save dialog is shown and files opened with the open dialog are saved back in
// place; elsewhere the file is downloaded under the chosen name.

/** Paths of files saved by the page (the browser does not tell where a download went). */
export const SAVED_FOLDER = '/Downloads';

interface WritableHandle {
  name: string;
  createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }>;
  queryPermission?(o: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission?(o: { mode: 'readwrite' }): Promise<PermissionState>;
}
interface OpenHandle extends WritableHandle { getFile(): Promise<File> }
type PickerType = { description: string; accept: Record<string, string[]> };
type SaveWindow = Window & {
  showSaveFilePicker?(o: { suggestedName: string; types?: PickerType[] }): Promise<WritableHandle>;
  showOpenFilePicker?(o: { multiple: boolean; types?: PickerType[]; excludeAcceptAllOption?: boolean }): Promise<OpenHandle[]>;
};

/** Where each page path is written: a file chosen in the save dialog, or one opened from disk. */
const handles = new Map<string, WritableHandle>();
/** What the page wrote, for `fileStat`. */
const written = new Map<string, { size: number; modifiedMs: number }>();

export const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;

const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', tif: 'image/tiff', tiff: 'image/tiff', bmp: 'image/bmp',
  ora: 'image/openraster', skitchcraft: 'application/x-skitchcraft', pdf: 'application/pdf', webm: 'video/webm', mp4: 'video/mp4',
  mov: 'video/quicktime', gif: 'image/gif',
};
export const mimeOf = (name: string) => MIME[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';

/** The save dialog (where the browser has one), else the name the download gets; null when cancelled. */
export async function pickSavePath(defaultName: string, description: string, exts: string[]): Promise<string | null> {
  const name = baseName(defaultName);
  const w = window as SaveWindow;
  if (!w.showSaveFilePicker) return `${SAVED_FOLDER}/${name}`;
  try {
    const accept: Record<string, string[]> = {};
    for (const e of exts) (accept[mimeOf(`x.${e}`)] ??= []).push(`.${e}`);
    const h = await w.showSaveFilePicker({ suggestedName: name, types: [{ description, accept }] });
    const path = `${SAVED_FOLDER}/${h.name}`;
    handles.set(path, h);
    return path;
  } catch (e) {
    if ((e as DOMException)?.name === 'AbortError') return null;
    // not allowed here (no click to answer, a sandboxed frame...): download instead
    return `${SAVED_FOLDER}/${name}`;
  }
}

/** Keeps the file a path was opened from, so that saving to that path writes it back. */
export function rememberHandle(path: string, h: WritableHandle) { handles.set(path, h); }

/** The open dialog with handles (Chrome, Edge): files that can be saved back; null where the browser has none. */
export async function pickOpenHandles(multiple: boolean, accept: Record<string, string[]>): Promise<{ file: File; handle: WritableHandle }[] | null> {
  const w = window as SaveWindow;
  if (!w.showOpenFilePicker) return null;
  try {
    const picked = await w.showOpenFilePicker({ multiple, types: [{ description: 'Pictures, PDFs and videos', accept }] });
    return await Promise.all(picked.map(async (handle) => ({ file: await handle.getFile(), handle })));
  } catch (e) {
    if ((e as DOMException)?.name === 'AbortError') return [];
    return null;
  }
}

/** Writes `data` to the file behind `path` (asking the browser for write access), else downloads it under its name. */
export async function writeFile(path: string, data: Blob): Promise<void> {
  const h = handles.get(path);
  let done = false;
  if (h) {
    try {
      const ok = (await h.queryPermission?.({ mode: 'readwrite' })) === 'granted' || (await h.requestPermission?.({ mode: 'readwrite' })) !== 'denied';
      if (ok) { const out = await h.createWritable(); await out.write(data); await out.close(); done = true; }
    } catch { /* not allowed: download it */ }
  }
  if (!done) download(baseName(path), data);
  written.set(path, { size: data.size, modifiedMs: Date.now() });
}

export function download(name: string, data: Blob) {
  const url = URL.createObjectURL(data);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.style.display = 'none';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const writtenFile = (path: string) => written.get(path) ?? null;
