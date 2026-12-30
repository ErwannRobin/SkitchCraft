// Pure command registry and fuzzy matcher behind the command palette (⌘K).
import { TOOL_KEYS, paletteTools, type ArrangeWhere, type ToolId } from '../annotate/toolState';
import type { ImageCommand } from '../edit/useImageEdits';
import type { CaptureMode, CaptureShortcuts, RecoverySession, ShortcutKey } from '../lib/types';

/** The global shortcut that records a mode. */
export const RECORD_KEY: Record<CaptureMode, ShortcutKey> = { region: 'recordRegion', window: 'recordWindow', screen: 'recordScreen' };
import { isMacPlatform } from '../lib/shortcuts';
import { acceleratorToCommandShortcut } from '../platform/accelerator';
import { setThemePref, themePref } from './theme';
import { t as tr } from '../i18n';

export type WheelMode = 'auto' | 'zoom' | 'pan';
export type CommandGroup = 'Tools' | 'File' | 'Edit' | 'View' | 'Image' | 'Arrange' | 'Panels' | 'Window' | 'Share' | 'Help' | 'Recent' | 'Capture';

export interface Command {
  id: string;
  title: string;
  group: CommandGroup;
  keywords: string[];
  /** Written with ⌘ (see displayShortcut). */
  shortcut?: string;
  /** Why the command cannot run right now; null/absent = enabled. */
  disabled?: string | null;
  run(): void;
}

export const TOOL_LABEL: Record<ToolId, string> = {
  select: 'Select', arrow: 'Arrow', text: 'Text', shape: 'Shape', pen: 'Pen', redact: 'Redact', crop: 'Crop', measure: 'Measure', marker: 'Step marker', stamp: 'Stamp',
};

export interface ImageCmdItem { id: ImageCommand; label: string; shortcut?: string; keywords: string[]; reason: string | null }

export interface CommandHost {
  hasDoc: boolean; /** An animation or a video is open (media viewer). */ hasMedia?: boolean; hasSelection: boolean; hasAnnotations: boolean; hasFolder: boolean; canUndo: boolean; canRedo: boolean;
  wheelMode: WheelMode; recentFiles: string[];
  /** Unsaved work from a previous run; `unsavedBlocked` is the reason restoring is unavailable right now. */
  unsaved?: RecoverySession[]; unsavedBlocked?: string | null; restoreUnsaved?(id: string | null): void; discardUnsaved?(): void;
  /** The image left open when the app last quit, not reopened yet (the app starts blank); `reopenLast` brings it back as it was. */
  lastOpenPath?: string | null; reopenLast?(): void;
  /** The grid or a comparison covers the document: commands that act on it are disabled with this reason. */
  covered?: string | null;
  setTool(t: ToolId): void;
  /** The pen, drawing smart shapes (annotate/recognize.ts). */
  smartDraw?(): void;
  openImage(): void; openFolder(): void; copy(): void; closeImage(): void; openPath(path: string): void;
  undo(): void; redo(): void; clearAnnotations(): void;
  /** Edits the line of PDF text the selection starts in; `pdfTextEditable` is true when a PDF page has such a selection. */
  editPdfText(): void; pdfTextEditable: boolean;
  /** Makes a link of the selected PDF text (asks where it goes); enabled like `editPdfText`. */
  addPdfLink(): void;
  /** Reads the QR codes and barcodes of the picture shown and lists them (Copy, Open link). */
  readCodes?(): void;
  /** Looks for private text (addresses, numbers, keys) and faces to redact, for the user to review; `redactSensitiveBlocked`: why it cannot. */
  redactSensitive?(): void; redactSensitiveBlocked?: string | null;
  /** A page of a PDF is shown (find and page commands work on it). */
  inPdf: boolean;
  /** Opens the find bar (focusing it); `findCount` is how many matches are found now. */
  showFind(): void; findCount: number; findStep(dir: 1 | -1): void;
  /** Shows the next / previous page of the PDF; `goToPage` asks for a page number. */
  stepPage(dir: 1 | -1): void; goToPage(): void;
  selectAll(): void; duplicate(): void; deleteSelected(): void; arrange(w: ArrangeWhere): void; rotateSelected(deg: number): void; resetRotation(): void;
  fit(): void; actual(): void; zoomIn(): void; zoomOut(): void;
  imageCommands: ImageCmdItem[]; runImage(id: ImageCommand): void;
  toggleStickers(): void; toggleFilmstrip(): void;
  /** Grid view of the folder (⌘J), inspector panel (⌘I), compare the current image with a picked file. */
  toggleGrid(): void; toggleInspector(): void; compareWith(): void; toggleFullscreen(): void; showShortcuts(): void;
  setWheelMode(m: WheelMode): void;
  /** Advanced mode is on: its tools have a command too. */
  advanced?: boolean;
  // ---- P0 completion (docs/p0-completion.md "Command ids")
  /** Capture modes available on this machine ([] = capture unavailable). */
  captureModes: CaptureMode[];
  /** Save (⌘S): writes to this document's save target, else opens the native save dialog. */
  save(): void;
  /** Save As… (⇧⌘S): the format, then the native save dialog. */
  saveAs(): void;
  /** Export… (⇧⌘E, the Share button): the share tiles, or a file. */
  exportImage(): void;
  /** Save as an editable `.skitchcraft` document (the picture and every object). */
  saveDocument(): void;
  /** About SkitchCraft. */
  about(): void;
  /** About SkitchCraft Cloud (desktop only). */
  aboutCloud?(): void;
  /** Beta support (src/support): feedback sheet, update check, diagnostics to the clipboard, the log file. */
  sendFeedback?(): void;
  checkUpdates?(): void;
  /** Release notes of every published version; the beta survey that fits this point of use (src/support). */
  releaseNotes?(): void;
  openSurvey?(): void;
  /** Rate the app: the App Store review (`rateInStore`, the Mac App Store build) or the GitHub page to star (src/support). */
  rateApp?(): void;
  rateInStore?: boolean;
  copyDiagnostics?(): void;
  showLog?(): void;
  /** Window: fill the screen or go back; real full screen; center. */
  fillScreen(): void;
  centerWindow(): void;
  showNotifications(): void;
  showHistory(): void;
  /** Share menu: a system service by its title, or "@desktop". */
  share(service: string): void;
  /** SkitchCraft Cloud (desktop only): publish and copy a link; the list of this device's links. */
  shareLink?(): void; sharedLinks?(): void;
  /** Pin to screen (desktop only; absent: no command): the picture, as it is now, in a small window above the other windows. */
  pinToScreen?(): void;
  /** Share link in a given mode, whatever the default of Settings: the picture only, or with its editable copy. */
  shareLinkPicture?(): void; shareLinkFull?(): void;
  newWindow(): void;
  /** Closes this window, asking first when something is unsaved. */
  closeWindow(): void;
  /** Paste: the clipboard image as a layer on the open picture, else a new document. */
  pasteImage(): void;
  /** Paste and replace: the clipboard image becomes the picture (⌘Z undoes). */
  pasteReplace(): void;
  capture(mode: CaptureMode): void;
  /** "Timed capture": a countdown, then the capture (opens the sheet). */
  captureTimed?(): void;
  /** Advanced mode, where windows can be resized: another app's window captured at an exact size (absent: no command). */
  captureSized?(): void;
  /** Advanced mode: an area that scrolls, captured as one tall picture (absent: no command). */
  captureScrolling?(): void;
  /** Modes that can be recorded as a video ([] = unavailable), and the recorder. */
  videoModes?: CaptureMode[];
  record?(mode: CaptureMode): void;
  /** Advanced mode, where windows can be resized: another app's window recorded at an exact size (absent: no command). */
  recordSized?(): void;
  /** Recording the screen first asks which one: "Record screen…". */
  recordScreenAsks?: boolean;
  openSettings(): void;
  clearRecents(): void;
  /** Configured global capture shortcuts (Tauri accelerators), shown as hints on the capture commands. */
  captureShortcuts?: CaptureShortcuts;
}

/** Why document commands are off while the grid or a comparison covers the canvas. */
export const COVERED_REASON = 'Close the grid or comparison first';

export const baseName = (p: string): string => p.slice(Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')) + 1);
/** The folder of a file path ("/" for a file at the root). */
export const parentPath = (p: string): string => p.slice(0, Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'))) || '/';
/** `name` in the folder of `near` (a file path), so a save dialog opens where that file lives; just `name` when there is no such file. */
export const beside = (near: string | null | undefined, name: string): string => {
  const cut = near ? Math.max(near.lastIndexOf('/'), near.lastIndexOf('\\')) : -1;
  return cut >= 0 ? `${near!.slice(0, cut + 1)}${name}` : name;
};

export function buildCommands(h: CommandHost): Command[] {
  const lock = h.covered ?? null;
  const needDoc = h.hasDoc ? null : 'Open an image first';
  /** Commands that act on the document under the grid or comparison. */
  const onDoc = lock ?? needDoc;
  const needPdf = lock ?? (h.inPdf ? null : 'Open a PDF first');
  const needSel = lock ?? (h.hasSelection ? null : 'Nothing selected');
  const c = (id: string, title: string, group: CommandGroup, run: () => void, extra: Partial<Command> = {}): Command =>
    ({ id, title, group, keywords: [], run, ...extra });

  const tools = [...paletteTools(!!h.advanced), 'marker' as const].map((t) =>
    c(`tool.${t}`, `${tr('Tool')}: ${tr(TOOL_LABEL[t])}`, 'Tools', () => h.setTool(t), { shortcut: TOOL_KEYS[t].toUpperCase(), keywords: ['annotate', 'draw'], disabled: onDoc }));
  const smartDraw = h.smartDraw;
  if (smartDraw) {
    tools.push(c('tool.smartDraw', `${tr('Tool')}: ${tr('Smart draw')}`, 'Tools', smartDraw, {
      keywords: ['annotate', 'draw', 'pen', 'shape', 'recognize', 'arrow', 'rectangle', 'square', 'oval', 'ellipse', 'circle', 'triangle'], disabled: onDoc,
    }));
  }

  const wheel = (['auto', 'zoom', 'pan'] as const).map((m) =>
    c(`wheel.${m}`, `${tr('Wheel')}: ${tr(m)}${h.wheelMode === m ? ` (${tr('current')})` : ''}`, 'View', () => h.setWheelMode(m), { keywords: ['mouse', 'scroll', 'trackpad'] }));

  const image = h.imageCommands.map((i) =>
    c(`image.${i.id}`, i.label, 'Image', () => h.runImage(i.id), { shortcut: i.shortcut, keywords: i.keywords, disabled: lock ?? i.reason }));

  const NO_CAPTURE = 'Screen capture is not available here';
  const noCapture = (m: CaptureMode) => (h.captureModes.includes(m) ? null : NO_CAPTURE);
  const capture = ([['region', 'Capture region…'], ['window', 'Capture window…'], ['screen', 'Capture screen']] as const).map(([m, title]) =>
    c(`capture.${m}`, title, 'Capture', () => h.capture(m), {
      shortcut: acceleratorToCommandShortcut(h.captureShortcuts?.[m]), keywords: ['screenshot', 'screen', 'grab', 'snip', m], disabled: noCapture(m),
    }));

  const timed = h.captureTimed;
  if (timed) {
    capture.push(c('capture.timed', 'Timed capture…', 'Capture', timed, {
      keywords: ['screenshot', 'timer', 'delay', 'countdown', 'menu', 'tooltip', 'hover'], disabled: h.captureModes.length ? null : NO_CAPTURE,
    }));
  }
  const scrolling = h.captureScrolling;
  if (scrolling) {
    capture.push(c('capture.scrolling', 'Capture scrolling area…', 'Capture', scrolling, {
      keywords: ['screenshot', 'scroll', 'scrolling', 'long', 'full page', 'whole page', 'tall', 'stitch'],
    }));
  }

  const sized = h.captureSized;
  if (sized) {
    capture.push(c('capture.windowSized', 'Capture sized window…', 'Capture', sized, {
      keywords: ['screenshot', 'window', 'size', 'resize', 'exact', 'pixels', 'dimensions'],
    }));
  }

  // no recorder found (videoModes empty): the commands open the setup help
  const noVideo = (m: CaptureMode) => (h.record && (h.videoModes?.length ? h.videoModes.includes(m) : m !== 'window') ? null : 'Screen recording is not available here');
  const record = ([['region', 'Record region…'], ['window', 'Record a window…'], ['screen', h.recordScreenAsks ? 'Record screen…' : 'Record screen']] as const).map(([m, title]) =>
    c(`record.${m}`, title, 'Capture', () => h.record?.(m), {
      shortcut: acceleratorToCommandShortcut(h.captureShortcuts?.[RECORD_KEY[m]]), keywords: ['video', 'record', 'recording', 'screencast', 'movie', m], disabled: noVideo(m),
    }));
  const recordSized = h.recordSized;
  if (recordSized) {
    record.push(c('record.windowSized', 'Record sized window…', 'Capture', recordSized, {
      keywords: ['video', 'record', 'recording', 'screencast', 'window', 'size', 'resize', 'exact', 'pixels', 'dimensions'], disabled: noVideo('window'),
    }));
  }

  const recent = h.recentFiles.slice(0, 10).map((p) =>
    c(`recent.${p}`, baseName(p), 'Recent', () => h.openPath(p), { keywords: [p, 'recent', 'open'] }));

  const unsaved = h.unsaved ?? [];
  const restore = h.restoreUnsaved;
  const recover = !restore || !unsaved.length ? [] : [
    ...unsaved.map((s) => c(`recover.${s.id}`, `${tr('Restore unsaved')}: ${unsavedLabel(s)}`, 'Recent', () => restore(s.id),
      { keywords: ['recover', 'unsaved', 'crash', 'restore', ...s.items.map((i) => i.sourcePath ?? i.fileName)], disabled: h.unsavedBlocked ?? null })),
    ...(unsaved.length > 1 ? [c('recover.all', 'Restore all unsaved work', 'Recent', () => restore(null), { keywords: ['recover', 'crash'], disabled: h.unsavedBlocked ?? null })] : []),
    ...(h.discardUnsaved ? [c('recover.discard', 'Discard unsaved work from last session', 'Recent', () => h.discardUnsaved!(), { keywords: ['recover', 'crash', 'delete', 'forget'] })] : []),
  ];
  const reopen = h.lastOpenPath && h.reopenLast
    ? [c('file.reopenLast', `${tr('Reopen last image')}: ${baseName(h.lastOpenPath)}`, 'Recent', h.reopenLast, { keywords: ['last', 'previous', 'session', 'restore', 'continue', h.lastOpenPath] })]
    : [];

  return [
    ...tools,
    c('file.open', 'Open image…', 'File', h.openImage, { shortcut: '⌘O', keywords: ['file', 'load'] }),
    c('file.openFolder', 'Open folder…', 'File', h.openFolder, { shortcut: '⇧⌘O', keywords: ['directory', 'browse'] }),
    c('file.copy', 'Copy flattened image', 'File', h.copy, { shortcut: '⌘C', keywords: ['clipboard'], disabled: onDoc }),
    c('file.save', 'Save', 'File', h.save, { shortcut: '⌘S', keywords: ['write', 'store'], disabled: onDoc }),
    c('file.saveAs', 'Save As…', 'File', h.saveAs, { shortcut: '⇧⌘S', keywords: ['format', 'png', 'jpg', 'jpeg', 'webp', 'tiff', 'bmp'], disabled: onDoc }),
    c('file.export', 'Export…', 'File', h.exportImage, { shortcut: '⇧⌘E', keywords: ['share', 'send', 'airdrop', 'mail', 'photos', 'social', 'png', 'jpg'], disabled: onDoc }),
    c('file.saveDocument', 'Save editable document…', 'File', h.saveDocument, { shortcut: '⌥⌘S', keywords: ['skitchcraft', 'project', 'layers', 'editable', 'keep objects', 'document'], disabled: onDoc }),
    ...(h.pinToScreen ? [c('file.pin', 'Pin to screen', 'File', h.pinToScreen, { shortcut: '⇧⌘P', keywords: ['pin', 'float', 'always on top', 'stay on top', 'keep visible', 'reference', 'overlay', 'sticky'], disabled: onDoc ?? (h.hasMedia ? 'Not available for animations and videos' : null) })] : []),
    c('app.about', 'About SkitchCraft', 'Help', h.about, { keywords: ['version', 'credits', 'repository', 'source', 'github'] }),
    ...(h.aboutCloud ? [c('app.aboutCloud', 'About SkitchCraft Cloud', 'Help', h.aboutCloud, { keywords: ['share link', 'public', 'upload', 'limits', 'privacy', 'skitchcraft.com'] })] : []),
    c('window.fill', 'Zoom', 'Window', h.fillScreen, { keywords: ['fill screen', 'maximize', 'expand', 'whole screen'] }),
    c('window.center', 'Center', 'Window', h.centerWindow, { keywords: ['middle', 'window'] }),
    c('window.notifications', 'Notifications', 'Window', h.showNotifications, { shortcut: '⌥⌘N', keywords: ['messages', 'alerts', 'history', 'mute'] }),
    c('window.history', 'Action History', 'Edit', h.showHistory, { shortcut: '⌘Y', keywords: ['undo', 'steps', 'versions', 'fork', 'timeline'] }),
    ...(h.shareLink ? [c('file.shareLink', 'Share link', 'Share', h.shareLink, { shortcut: '⇧⌘U', keywords: ['publish', 'upload', 'url', 'cloud', 'skitchcraft.com', 'public'], disabled: onDoc })] : []),
    // One shortcut (⇧⌘U) shares in the default mode; the other modes are here only (issue #287 §3.3): the mode is chosen
    // in the first-share sheet and in Settings.
    ...(h.shareLinkPicture ? [c('file.shareLinkPicture', 'Share link (picture only)', 'Share', h.shareLinkPicture, { keywords: ['publish', 'upload', 'url', 'cloud', 'flat'], disabled: onDoc })] : []),
    ...(h.shareLinkFull ? [c('file.shareLinkFull', 'Share link with an editable copy', 'Share', h.shareLinkFull, { keywords: ['publish', 'upload', 'cloud', 'editable copy', 'editable', 'skitchcraft'], disabled: onDoc })] : []),
    ...(h.sharedLinks ? [c('file.sharedLinks', 'Cloud library…', 'Share', h.sharedLinks, { keywords: ['shared links', 'library', 'published', 'cloud', 'delete link', 'uploads'] })] : []),
    c('share.@desktop', 'Set Desktop Picture', 'Share', () => h.share('@desktop'), { keywords: ['wallpaper', 'background'], disabled: onDoc }),
    c('file.newWindow', 'New window', 'File', h.newWindow, { shortcut: '⌘N', keywords: ['another', 'workspace'] }),
    c('edit.paste', 'Paste', 'Edit', h.pasteImage, { shortcut: '⌘V', keywords: ['clipboard', 'image', 'layer'] }),
    c('edit.pasteReplace', 'Paste and Replace Image', 'Edit', h.pasteReplace, { shortcut: '⇧⌘V', keywords: ['paste', 'clipboard', 'image', 'new'] }),
    c('file.newFromClipboard', 'New from clipboard', 'File', h.pasteReplace, { keywords: ['paste', 'image'] }),
    c('file.close', 'Close image', 'File', h.closeImage, { shortcut: '⌘W', keywords: ['close', 'empty'] }),
    c('file.closeWindow', 'Close window', 'File', h.closeWindow, { shortcut: '⇧⌘W', keywords: ['quit'] }),
    c('file.clearRecents', 'Clear recent files', 'File', h.clearRecents, { keywords: ['history', 'recent', 'forget'] }),
    ...capture,
    ...record,
    c('app.settings', 'Settings…', 'Window', h.openSettings, { shortcut: '⌘,', keywords: ['preferences', 'options', 'shortcuts', 'export defaults'] }),
    c('edit.undo', 'Undo', 'Edit', h.undo, { shortcut: '⌘Z', disabled: lock ?? (h.canUndo ? null : 'Nothing to undo') }),
    c('edit.redo', 'Redo', 'Edit', h.redo, { shortcut: '⇧⌘Z', disabled: lock ?? (h.canRedo ? null : 'Nothing to redo') }),
    c('edit.pdfLink', 'Add link…', 'Edit', h.addPdfLink, { keywords: ['pdf', 'hyperlink', 'url', 'address', 'page'], disabled: lock ?? (h.pdfTextEditable ? null : 'Select some text of a PDF page first') }),
    c('edit.pdfText', 'Edit text', 'Edit', h.editPdfText, { keywords: ['pdf', 'line', 'change text', 'modify'], disabled: lock ?? (h.pdfTextEditable ? null : 'Select some text of a PDF page first') }),
    ...(h.readCodes ? [c('edit.readCodes', 'Read QR codes and barcodes', 'Edit', h.readCodes, { keywords: ['qr', 'qr code', 'barcode', 'scan', 'link', 'url', 'decode'], disabled: onDoc ?? (h.hasMedia ? 'Not available for animations and videos' : null) })] : []),
    ...(h.redactSensitive ? [c('edit.redactSensitive', 'Redact sensitive info…', 'Edit', h.redactSensitive, { keywords: ['redact', 'privacy', 'private', 'hide', 'blur', 'censor', 'mask', 'email', 'phone', 'credit card', 'iban', 'password', 'api key', 'token', 'secret', 'face', 'people'], disabled: onDoc ?? (h.hasMedia ? 'Not available for animations and videos' : h.redactSensitiveBlocked ?? null) })] : []),
    c('edit.find', 'Find…', 'Edit', h.showFind, { shortcut: '⌘F', keywords: ['search', 'pdf', 'text', 'look for'], disabled: needPdf }),
    c('edit.findNext', 'Find Next', 'Edit', () => h.findStep(1), { shortcut: '⌘G', keywords: ['search', 'pdf', 'next match'], disabled: needPdf ?? (h.findCount ? null : 'Find some text first') }),
    c('edit.findPrevious', 'Find Previous', 'Edit', () => h.findStep(-1), { shortcut: '⇧⌘G', keywords: ['search', 'pdf', 'previous match'], disabled: needPdf ?? (h.findCount ? null : 'Find some text first') }),
    c('edit.clear', 'Clear annotations', 'Edit', h.clearAnnotations, { keywords: ['remove all'], disabled: lock ?? (h.hasAnnotations ? null : 'No annotations') }),
    c('view.fit', 'Zoom to fit', 'View', h.fit, { shortcut: '⌘0', disabled: onDoc }),
    c('view.actual', 'Actual size (100%)', 'View', h.actual, { shortcut: '⌘1', keywords: ['zoom'], disabled: onDoc }),
    c('view.zoomIn', 'Zoom in', 'View', h.zoomIn, { shortcut: '⌘=', disabled: onDoc }),
    c('view.zoomOut', 'Zoom out', 'View', h.zoomOut, { shortcut: '⌘−', disabled: onDoc }),
    c('view.nextPage', 'Next Page', 'View', () => h.stepPage(1), { shortcut: '⌥↓', keywords: ['pdf', 'page down', 'forward'], disabled: needPdf }),
    c('view.prevPage', 'Previous Page', 'View', () => h.stepPage(-1), { shortcut: '⌥↑', keywords: ['pdf', 'page up', 'back'], disabled: needPdf }),
    c('view.goToPage', 'Go to Page…', 'View', h.goToPage, { keywords: ['pdf', 'page number', 'jump'], disabled: needPdf }),
    c('view.grid', 'Grid view', 'View', h.toggleGrid, { shortcut: '⌘J', keywords: ['thumbnails', 'folder', 'contact sheet', 'browse'], disabled: h.hasFolder ? null : 'No folder open' }),
    c('view.inspector', 'Inspector (file info and metadata)', 'View', h.toggleInspector, { shortcut: '⌘I', keywords: ['info', 'exif', 'metadata', 'gps', 'camera', 'properties'] }),
    c('view.compare', 'Compare with…', 'View', h.compareWith, { keywords: ['side by side', 'diff', 'before after', 'two images'], disabled: needDoc }),
    ...wheel,
    ...(['system', 'light', 'dark'] as const).map((m) =>
      c(`theme.${m}`, `${tr('Appearance')}: ${tr(m === 'system' ? 'Match system' : m === 'light' ? 'Light' : 'Dark')}${themePref() === m ? ` (${tr('current')})` : ''}`, 'View', () => setThemePref(m), { keywords: ['theme', 'dark', 'light', 'mode', 'appearance'] })),
    ...image,
    c('arrange.selectAll', 'Select all', 'Arrange', h.selectAll, { shortcut: '⌘A', disabled: lock ?? (h.hasAnnotations ? null : 'No annotations') }),
    c('arrange.duplicate', 'Duplicate selection', 'Arrange', h.duplicate, { shortcut: '⌘D', disabled: needSel }),
    c('arrange.delete', 'Delete selection', 'Arrange', h.deleteSelected, { shortcut: '⌫', keywords: ['remove'], disabled: needSel }),
    c('arrange.front', 'Bring to front', 'Arrange', () => h.arrange('front'), { shortcut: '⇧⌘]', disabled: needSel }),
    c('arrange.forward', 'Bring forward', 'Arrange', () => h.arrange('forward'), { shortcut: '⌘]', disabled: needSel }),
    c('arrange.backward', 'Send backward', 'Arrange', () => h.arrange('backward'), { shortcut: '⌘[', disabled: needSel }),
    c('arrange.back', 'Send to back', 'Arrange', () => h.arrange('back'), { shortcut: '⇧⌘[', disabled: needSel }),
    c('arrange.rotateLeft', 'Rotate selection 90° left', 'Arrange', () => h.rotateSelected(-90), { keywords: ['turn'], disabled: needSel }),
    c('arrange.rotateRight', 'Rotate selection 90° right', 'Arrange', () => h.rotateSelected(90), { keywords: ['turn'], disabled: needSel }),
    c('arrange.resetRotation', 'Reset rotation', 'Arrange', h.resetRotation, { disabled: needSel }),
    c('panel.stickers', 'Toggle stickers panel', 'Panels', h.toggleStickers, { shortcut: 'E', keywords: ['emoji'] }),
    c('panel.filmstrip', 'Toggle filmstrip', 'Panels', h.toggleFilmstrip, { keywords: ['folder', 'thumbnails'], disabled: h.hasFolder ? null : 'No folder open' }),
    c('window.fullscreen', 'Enter Full Screen', 'Window', h.toggleFullscreen, { shortcut: isMacPlatform() ? '⌃⌘F' : '⌘↩', keywords: ['full screen', 'fullscreen', 'presentation'] }),
    c('help.shortcuts', 'Keyboard shortcuts', 'Help', h.showShortcuts, { shortcut: '⌘/', keywords: ['keys', 'help'] }),
    ...(h.sendFeedback ? [c('help.feedback', 'Send feedback…', 'Help', h.sendFeedback, { keywords: ['bug', 'report', 'idea', 'suggestion', 'problem', 'contact', 'beta'] })] : []),
    ...(h.releaseNotes ? [c('help.releaseNotes', 'Release notes', 'Help', h.releaseNotes, { keywords: ['changelog', 'what’s new', 'whats new', 'changes', 'version', 'history'] })] : []),
    ...(h.openSurvey ? [c('help.survey', 'Take the beta survey…', 'Help', h.openSurvey, { keywords: ['survey', 'feedback', 'questionnaire', 'opinion', 'beta', 'tally'] })] : []),
    ...(h.rateApp ? [c('help.rate', h.rateInStore ? 'Rate SkitchCraft…' : 'Star on GitHub…', 'Help', h.rateApp, { keywords: ['rate', 'rating', 'review', 'star', 'github', 'app store', 'like', 'support'] })] : []),
    ...(h.checkUpdates ? [c('app.checkUpdates', 'Check for updates…', 'Help', h.checkUpdates, { keywords: ['update', 'upgrade', 'new version', 'download'] })] : []),
    ...(h.copyDiagnostics ? [c('help.copyDiagnostics', 'Copy diagnostics', 'Help', h.copyDiagnostics, { keywords: ['bug', 'report', 'log', 'version', 'system', 'debug'] })] : []),
    ...(h.showLog ? [c('help.showLog', 'Show log file', 'Help', h.showLog, { keywords: ['log', 'debug', 'bug', 'report'] })] : []),
    ...reopen,
    ...recover,
    ...recent,
  ];
}

/** "a.png", "a.png + 2 more" */
export function unsavedLabel(s: RecoverySession): string {
  const [first, ...rest] = s.items;
  if (!first) return tr('Untitled');
  return rest.length ? tr('{name} + {n} more', { name: first.fileName, n: rest.length }) : first.fileName;
}

/** "3 annotations · edited · file missing" */
export function unsavedDetail(s: RecoverySession): string {
  const n = s.items.reduce((a, i) => a + i.annotationCount, 0);
  const parts = [tr(n === 1 ? '{n} annotation' : '{n} annotations', { n })];
  if (s.items.some((i) => i.edited)) parts.push(tr('edited'));
  if (s.items.some((i) => i.sourceMissing)) parts.push(tr('file missing'));
  else if (s.items.some((i) => i.sourceChanged)) parts.push(tr('file changed'));
  return parts.join(' · ');
}

/**
 * Subsequence match of `query` in `text` (both case-insensitive). Higher is better; null = no match.
 * Rewards a prefix, word starts and consecutive characters; penalizes gaps.
 */
export function fuzzyScore(query: string, text: string): number | null {
  const q = query.trim().toLowerCase();
  const t = text.toLowerCase();
  if (!q) return 0;
  let score = 0, ti = 0, prev = -2;
  for (const ch of q) {
    if (ch === ' ') continue;
    const at = t.indexOf(ch, ti);
    if (at < 0) return null;
    const wordStart = at === 0 || /[\s\-_/.:]/.test(t[at - 1]);
    score += 1 + (at === prev + 1 ? 4 : 0) + (wordStart ? 3 : 0) - Math.min(at - ti, 6) * 0.25;
    prev = at; ti = at + 1;
  }
  if (t.startsWith(q)) score += 10;
  else if (t.includes(q)) score += 5;
  return score;
}

/** Commands matching `query`, best first (title matches beat keyword matches); empty query keeps registry order. */
export function rankCommands(cmds: Command[], query: string): Command[] {
  if (!query.trim()) return cmds;
  const scored: { c: Command; s: number; i: number }[] = [];
  cmds.forEach((c, i) => {
    // the palette shows t(title): a query in the interface's language finds it too, the English title still works
    const shown = tr(c.title), title = Math.max(fuzzyScore(query, c.title) ?? -Infinity, shown === c.title ? -Infinity : fuzzyScore(query, shown) ?? -Infinity);
    const kw = c.keywords.map((k) => fuzzyScore(query, k)).filter((s): s is number => s != null);
    const best = Math.max(title, kw.length ? Math.max(...kw) - 3 : -Infinity);
    if (best > -Infinity) scored.push({ c, s: best + (c.disabled ? -0.5 : 0), i });
  });
  return scored.sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.c);
}
