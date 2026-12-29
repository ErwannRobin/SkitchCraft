// Save, Save As and Export flows (docs/p0-completion.md "Save semantics").
import { useCallback, useRef } from 'react';
import type { History } from '../annotate/history';
import type { Backend } from '../lib/backend';
import type { ExportSnapshot } from '../lib/shortcuts';
import type { ExportOptions, GifOptions, ImageSummary } from '../lib/types';
import type { NotifyType } from '../ui/notifications';
import { t } from '../i18n';
import { backdropHasAlpha } from '../backdrop/backdrop';
import { beside } from '../ui/commands';
import type { Dialogs } from './Dialogs';
import type { ExportChoice, ExportExtra } from './exportChoice';
import { rememberGifOptions } from './gif';
import { parseSendId, type SendTarget } from './sendTargets';
import { folderSaveTarget, saveDialogFolder, unusableFolderMessage } from './saveFolder';
import { noteShareUse } from './shareUsage';
import {
  buildExportOptions, directSaveFormat, normalizeExportPrefs, outputSize, overwriteDecision, recommendedDestination, reconcilePath, replaceMessage, samePath, suggestName, type SaveTarget,
} from './save';

/** The item being saved, captured before any await so a navigation during a dialog cannot mix two images. */
export interface SaveItem {
  key: string; fileName: string;
  /** The item's own file (never for captures and pastes). Saving over it needs an explicit confirmation. */
  sourcePath: string | null;
  /** Format of the document's file ("ora" = its layers are merged by an export). */
  sourceFormat?: string | null;
  snapshot: ExportSnapshot; displayDoc: ImageSummary; history: History;
}

interface Deps {
  backend: Backend; dialogs: Dialogs;
  notify(type: NotifyType, title: string, detail?: string, action?: { label: string; run(): void }): void;
  /** The button that shows a saved file in its folder, where there is one (not in the browser demo). */
  revealAction?(path: string): { label: string; run(): void } | undefined;
  fail(e: unknown): void;
  mac: boolean;
  current(): SaveItem | null;
  markSaved(key: string, history: History): void;
  /** A picture file was written (Save, Save As, Export). */
  written?(): void;
  setBusy(b: boolean): void;
  isBusy(): boolean;
  /** The item's own source file was overwritten: its annotations are now part of the file. */
  replacedOriginal(key: string): void | Promise<void>;
  /** Saved to another file: the file the item came from stays a recent file too (nothing for a capture or paste). */
  rememberSource?(key: string): void | Promise<void>;
  /** Kind of the item (default: a picture), and the writers of the destinations that are not a picture file. */
  destination?(key: string): SaveDestination;
  saveDocument?(): Promise<boolean>;
  savePdf?(): Promise<boolean>;
  saveAnimated?(): Promise<boolean>;
  /** The video as a GIF. */
  saveGif?(o: GifOptions): Promise<boolean>;
  estimateGif?(o: GifOptions): Promise<number>;
  /** The share tiles of the Export sheet (built by App from the backend's share services and cloud folders). */
  sendTargets?(): Promise<SendTarget[]>;
  /** Performs a send chosen in the export sheet (copy, system service, social site): `choice.send` is the target id. Cloud folders are handled here. */
  send?(choice: ExportChoice): Promise<boolean>;
  /** Advanced mode is on (default: yes, the sheets show every option). Off: they pre-select the recommended format and hide the options. */
  advanced?(): boolean;
}

/** What the item is, for the destinations Save As offers (a picture can go to any picture format). */
export type SaveDestination =
  | { kind: 'picture' }
  /** A page of a PDF (1-based `page` of `count`): the PDF itself, or the page as a picture. */
  | { kind: 'pdf'; page: number; count: number }
  /** An animation: written in its own format (`ext`); a `video` also as a GIF. */
  | { kind: 'animation'; ext: string; video?: boolean };

/** `force`: the save was chosen in a prompt that is itself raised while busy (an open in flight, an editor open). */
export interface SaveOpts { force?: boolean }

/** Whether the exported picture has transparent pixels: on a backdrop, only when the backdrop itself lets them through. */
const snapshotHasAlpha = (item: SaveItem): boolean => {
  const b = item.snapshot.backdrop;
  if (b) return backdropHasAlpha(b);
  return item.displayDoc.hasAlpha || !!item.snapshot.pad;
};

const fmtBytes = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MiB` : `${Math.max(1, Math.round(n / 1024))} KiB`);
const SELF_WRITE_MS = 3000;
/** `name` inside `dir`, with the separator the folder path already uses. */
const joinPath = (dir: string, name: string): string => (/[\\/]$/.test(dir) ? `${dir}${name}` : `${dir}${dir.includes('\\') && !dir.includes('/') ? '\\' : '/'}${name}`);

/** The stored export options (Settings, "Export defaults"): what the Export sheet starts from. */
async function storedExportPrefs(backend: Backend): Promise<Required<ExportOptions>> {
  const [format, quality, lossless, compress] = await Promise.all([
    backend.prefGet('export.format').catch(() => null), backend.prefGet('export.quality').catch(() => null), backend.prefGet('export.webpLossless').catch(() => null),
    backend.prefGet('export.pngCompress').catch(() => null),
  ]);
  return normalizeExportPrefs(format, quality, lossless, compress);
}

/** Counts a share that really happened (the most used destinations become quick buttons); passes `ok` through. */
const counted = (id: string, ok: boolean): boolean => { if (ok) noteShareUse(id); return ok; };

/** One page of a PDF with several pages is about to be written as a picture: asks first. */
async function confirmOnePage(dialogs: Dialogs, dest: { page: number; count: number }): Promise<boolean> {
  const r = await dialogs.confirm({
    title: t('Export only this page?'),
    message: t('Only page {page} of {count} is exported as a picture. To keep every page, export a PDF.', { page: dest.page, count: dest.count }),
    buttons: [{ id: 'cancel', label: 'Cancel' }, { id: 'export', label: 'Export page', kind: 'primary' }], cancelId: 'cancel',
  });
  return r === 'export';
}

export function useSave(d: Deps) {
  const deps = useRef(d); deps.current = d;
  const targets = useRef(new Map<string, SaveTarget>());
  const wrote = useRef(new Map<string, number>());
  const caseInsensitive = d.mac || (typeof navigator !== 'undefined' && /Win/.test(navigator.platform));

  const write = useCallback(async (item: SaveItem, path: string, options: SaveTarget['options']): Promise<boolean> => {
    const { backend, notify, fail, setBusy, markSaved, mac } = deps.current;
    setBusy(true);
    try {
      wrote.current.set(path, Date.now());
      const r = await backend.exportFlattened(item.snapshot.docId, item.snapshot.annotations, path, item.snapshot.crop, options, item.snapshot.pad ?? null);
      const st = await backend.fileStat(r.outPath).catch(() => null);
      wrote.current.set(path, Date.now());
      targets.current.set(item.key, { path: r.outPath, size: st?.size ?? r.bytes, modifiedMs: st?.modifiedMs ?? null, options });
      markSaved(item.key, item.history);
      const overSource = !!item.sourcePath && samePath(r.outPath, item.sourcePath, caseInsensitive || mac);
      if (overSource) await deps.current.replacedOriginal(item.key);
      // the source first, so the new file is the newest recent file
      const source = overSource ? Promise.resolve() : Promise.resolve().then(() => deps.current.rememberSource?.(item.key)).catch(() => {});
      void source.then(() => backend.recentAdd(r.outPath, { fileType: options.format, width: r.width, height: r.height })).catch(() => {});
      notify('save', `Saved ${r.width}×${r.height} · ${fmtBytes(r.bytes)}`, [r.outPath, ...r.warnings, r.redactionsVerified ? '' : 'Redactions NOT verified'].filter(Boolean).join('\n'), deps.current.revealAction?.(r.outPath));
      deps.current.written?.();
      return true;
    } catch (e) { fail(e); return false; } finally { setBusy(false); }
  }, []);

  /** The native save dialog (in `dir`, else the save folder of the settings, else beside the item's file), then the write; asks before replacing the item's own file. */
  const pickAndWrite = useCallback(async (item: SaveItem, picked: ExportOptions, dir: string | null): Promise<boolean> => {
    const { backend, dialogs, mac } = deps.current;
    const name = suggestName(item.fileName, picked.format);
    const into = dir ?? await saveDialogFolder(backend);
    const out = await backend.pickSavePath(into ? joinPath(into, name) : beside(item.sourcePath, name), picked.format);
    if (!out) return false;
    const { path, options } = reconcilePath(out, picked);
    if (item.sourcePath && samePath(path, item.sourcePath, caseInsensitive || mac)) {
      const r = await dialogs.confirm({
        title: 'Replace the original image?', message: replaceMessage(item.sourceFormat),
        buttons: [{ id: 'cancel', label: 'Cancel', kind: 'primary' }, { id: 'replace', label: 'Replace', kind: 'danger' }], cancelId: 'cancel',
      });
      if (r !== 'replace') return false;
    }
    return await write(item, path, options);
  }, [write, caseInsensitive]);

  /** `save`: the Save As sheet (formats). `export`: the Export sheet (share tiles). */
  const saveAsItem = useCallback(async (item: SaveItem, mode: 'save' | 'export' = 'save'): Promise<boolean> => {
    const { backend, dialogs, fail, mac } = deps.current;
    try {
      const dest = deps.current.destination?.(item.key) ?? { kind: 'picture' as const };
      const extras: ExportExtra[] = [];
      // the source file's size: an animation keeps about its size; a .skitchcraft is an OpenRaster file plus the original
      const sourceBytes = () => (item.sourcePath ? backend.fileStat(item.sourcePath).then((st) => st.size, () => 0) : Promise.resolve(0));
      const pdfBytes = dest.kind === 'pdf' && item.sourcePath ? (await backend.fileStat(item.sourcePath).catch(() => null))?.size : undefined;
      if (dest.kind === 'pdf') extras.push({ id: 'pdf', label: 'PDF', bytes: pdfBytes, note: dest.count > 1 ? t('The whole PDF is written, every page with its annotations.') : undefined });
      if (dest.kind === 'animation') extras.push({ id: 'animation', label: dest.ext.toUpperCase(), note: t('The animation keeps its format; annotations are drawn on every frame.'), estimate: sourceBytes });
      if (dest.kind === 'animation' && dest.video && deps.current.estimateGif) extras.push({ id: 'gif', label: 'GIF', estimateGif: (o) => deps.current.estimateGif!(o) });
      if (deps.current.saveDocument) extras.push({ id: 'skitchcraft', label: t('SkitchCraft document (.skitchcraft)'), note: t('Keeps the picture and every annotation editable.'),
        estimate: async () => (await backend.estimateExport(item.snapshot.docId, item.snapshot.annotations, item.snapshot.crop, { format: 'ora' }, item.snapshot.pad ?? null)) + (await sourceBytes()) });
      const onePage = dest.kind === 'pdf' && dest.count > 1;
      const prefs = await storedExportPrefs(backend);
      // The tiles load while the sheet is already open (it fills them in when ready); a failure means no tiles.
      let send: Promise<SendTarget[]> | undefined;
      try { send = mode === 'export' && deps.current.sendTargets ? deps.current.sendTargets().catch(() => []) : undefined; } catch { send = undefined; }
      const size = item.snapshot.size ?? outputSize(item.displayDoc, item.snapshot.crop);
      const hasAlpha = snapshotHasAlpha(item);
      const simple = deps.current.advanced ? !deps.current.advanced() : false;
      // Simple mode: the one recommended destination is pre-selected (an extra via `initial`, a picture via `defaults.format`)
      const rec = simple ? recommendedDestination({ kind: dest.kind, sourceFormat: item.sourceFormat, hasAlpha }) : null;
      const chosen = await dialogs.exportSheet({
        mode, simple,
        ...size, cropped: !!item.snapshot.crop, annotated: item.snapshot.annotations.length > 0, hasAlpha, sourceOra: item.sourceFormat?.toLowerCase() === 'ora',
        defaults: rec?.kind === 'picture' ? { ...prefs, format: rec.format } : prefs,
        extras, pictures: dest.kind !== 'animation',
        estimate: (o) => backend.estimateExport(item.snapshot.docId, item.snapshot.annotations, item.snapshot.crop, o, item.snapshot.pad ?? null),
        send,
        initial: rec ? (rec.kind === 'extra' ? rec.id : undefined) : dest.kind === 'pdf' ? 'pdf' : dest.kind === 'animation' ? 'animation' : undefined,
        pictureNote: onePage ? t('Only page {page} of {count} is exported.', { page: dest.page, count: dest.count }) : undefined,
      });
      if (!chosen) return false;
      // Sending: cloud folders are a normal Save As whose dialog opens in that folder (picture formats only: the sheet
      // disables cloud tiles while a document destination is selected); everything else is App's `send`.
      const sent = chosen.send ? parseSendId(chosen.send) : null;
      if (chosen.send && sent?.kind === 'social') {
        // A web post cannot take a picture from us: say what happens before copying and opening the site.
        const site = sent.site.label;
        const r = await dialogs.confirm({
          title: t('Share on {site}', { site }),
          message: t('SkitchCraft cannot attach a picture to a web post by itself, so:\n1. The picture is copied to the clipboard.\n2. {site} opens in your browser.\n3. Click in the new post and press {keys} to paste.\n4. Publish your post.', { site, keys: mac ? '⌘V' : 'Ctrl+V' }),
          buttons: [{ id: 'cancel', label: t('Cancel') }, { id: 'go', label: t('Copy and open {site}', { site }), kind: 'primary' }], cancelId: 'cancel',
        });
        if (r !== 'go') return false;
      }
      if (chosen.send && sent?.kind !== 'cloud') return counted(chosen.send, (await deps.current.send?.(chosen)) ?? false);
      const cloudDir = sent?.kind === 'cloud' ? sent.path : null;
      if (cloudDir && chosen.extra) return false;
      if (chosen.extra === 'skitchcraft') return (await deps.current.saveDocument?.()) ?? false;
      if (chosen.extra === 'pdf') return (await deps.current.savePdf?.()) ?? false;
      if (chosen.extra === 'animation') return (await deps.current.saveAnimated?.()) ?? false;
      if (chosen.extra === 'gif' && chosen.gif) {
        rememberGifOptions(chosen.gif);
        return (await deps.current.saveGif?.(chosen.gif)) ?? false;
      }
      if (dest.kind === 'pdf' && onePage && !(await confirmOnePage(dialogs, dest))) return false;
      const { send: _s, extra: _x, gif: _g, ...picked } = chosen;
      const ok = await pickAndWrite(item, picked, cloudDir);
      return cloudDir && chosen.send ? counted(chosen.send, ok) : ok;
    } catch (e) { fail(e); return false; }
  }, [pickAndWrite]);

  /**
   * A quick button of the top bar (issue #327): sends to the destination `id` without the Export sheet, with the
   * options the sheet opens with (the stored ones, the recommended picture format in simple mode). A social site skips
   * its explanation: the button only exists once the destination was used, so it was read at least once.
   */
  const quickSend = useCallback(async (id: string): Promise<boolean> => {
    const sent = parseSendId(id);
    if (!sent || deps.current.isBusy()) return false;
    const { backend, dialogs, fail } = deps.current;
    // no item: a video in the player, which only a system service takes (as the file it is)
    const item = deps.current.current();
    try {
      const dest = item ? deps.current.destination?.(item.key) ?? { kind: 'picture' as const } : null;
      const prefs = await storedExportPrefs(backend);
      const simple = deps.current.advanced ? !deps.current.advanced() : false;
      const rec = simple && item && dest ? recommendedDestination({ kind: dest.kind, sourceFormat: item.sourceFormat, hasAlpha: item.displayDoc.hasAlpha || !!item.snapshot.pad }) : null;
      const picked = buildExportOptions(rec?.kind === 'picture' ? { ...prefs, format: rec.format } : prefs);
      if (sent.kind !== 'cloud') return counted(id, (await deps.current.send?.({ ...picked, send: id })) ?? false);
      // a cloud folder takes a picture file: never an animation, and one page of a PDF only after asking
      if (!item || !dest || dest.kind === 'animation') return false;
      if (dest.kind === 'pdf' && dest.count > 1 && !(await confirmOnePage(dialogs, dest))) return false;
      return counted(id, await pickAndWrite(item, picked, sent.path));
    } catch (e) { fail(e); return false; }
  }, [pickAndWrite]);

  /** Save As…: sheet, then the native dialog. Resolves true once the file is written. */
  const saveAs = useCallback(async (o: SaveOpts = {}): Promise<boolean> => {
    if (!o.force && deps.current.isBusy()) return false;
    const item = deps.current.current(); if (!item) return false;
    return saveAsItem(item);
  }, [saveAsItem]);

  /** Export…: the share tiles, or a file. Resolves true once the picture is sent or the file is written. */
  const exportItem = useCallback(async (): Promise<boolean> => {
    if (deps.current.isBusy()) return false;
    const item = deps.current.current(); if (!item) return false;
    return saveAsItem(item, 'export');
  }, [saveAsItem]);

  /** Save: straight to this item's earlier target (asking when another app changed it), else its own file, else a new file in the save folder of the settings, else the native save dialog. */
  const save = useCallback(async (o: SaveOpts = {}): Promise<boolean> => {
    if (!o.force && deps.current.isBusy()) return false;
    const item = deps.current.current(); if (!item) return false;
    const t = targets.current.get(item.key);
    if (!t) {
      // First Save of a file opened from disk: write under its own name and format, no sheet, no dialog.
      // Any other picture (capture, paste, new picture, HEIC…): a new file in the save folder when the settings have
      // one (no dialog, never over an existing file), else straight to the native save dialog, no sheet.
      const dest = deps.current.destination?.(item.key) ?? { kind: 'picture' as const };
      if (dest.kind !== 'picture') return saveAsItem(item);
      const direct = item.sourcePath ? directSaveFormat(item.sourcePath, dest) : null;
      try {
        const { backend } = deps.current;
        const [format, quality, lossless, compress] = await Promise.all([
          backend.prefGet('export.format').catch(() => null), backend.prefGet('export.quality').catch(() => null), backend.prefGet('export.webpLossless').catch(() => null),
          backend.prefGet('export.pngCompress').catch(() => null),
        ]);
        const prefs = normalizeExportPrefs(direct ?? format, quality, lossless, compress);
        if (direct && item.sourcePath) return await write(item, item.sourcePath, buildExportOptions({ ...prefs, format: direct }));
        // the format the Save As sheet would pre-select
        const simple = deps.current.advanced ? !deps.current.advanced() : false;
        const rec = recommendedDestination({ kind: dest.kind, sourceFormat: item.sourceFormat, hasAlpha: snapshotHasAlpha(item) });
        const pick = simple && rec.kind === 'picture' ? rec.format : prefs.format;
        const options = buildExportOptions({ ...prefs, format: pick });
        const target = await folderSaveTarget(backend, suggestName(item.fileName, pick));
        if (target.kind === 'path') return await write(item, target.path, options);
        if (target.kind === 'unusable') { const m = unusableFolderMessage(target); deps.current.notify('error', m.title, m.detail); }
        return await pickAndWrite(item, options, null);
      } catch (e) { deps.current.fail(e); return false; }
    }
    try {
      const now = await deps.current.backend.fileStat(t.path);
      if (overwriteDecision(t, now) === 'write') return await write(item, t.path, t.options);
      const name = t.path.slice(Math.max(t.path.lastIndexOf('/'), t.path.lastIndexOf('\\')) + 1);
      const r = await deps.current.dialogs.confirm({
        title: `“${name}” was changed by another application. Replace it?`,
        buttons: [{ id: 'cancel', label: 'Cancel' }, { id: 'saveAs', label: 'Save As…' }, { id: 'replace', label: 'Replace', kind: 'danger' }], cancelId: 'cancel',
      });
      if (r === 'replace') return await write(item, t.path, t.options);
      if (r === 'saveAs') return await saveAsItem(item);
      return false;
    } catch (e) { deps.current.fail(e); return false; }
  }, [saveAsItem, pickAndWrite, write]);

  /** True for a path we wrote a moment ago (its own fs-change is not an external change). */
  const recentlyWritten = useCallback((path: string) => {
    for (const [p, t] of wrote.current) if (Date.now() - t < SELF_WRITE_MS && samePath(p, path, true)) return true;
    return false;
  }, []);
  const forget = useCallback((key?: string) => { if (key) targets.current.delete(key); else targets.current.clear(); }, []);
  /** The file this item was last saved to (Save writes there again), or null. */
  const targetPath = useCallback((key: string): string | null => targets.current.get(key)?.path ?? null, []);

  return { save, saveAs, exportItem, quickSend, recentlyWritten, forget, targetPath };
}
