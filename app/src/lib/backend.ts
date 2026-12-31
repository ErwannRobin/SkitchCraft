import type { Backdrop, TextLine, FaceBox, CodeHit, PdfPageSpec, PdfSaveNotes, OpenedDocument, AnimationInfo,
  EngineStats, ExportReport, CopyReport, FolderListing, ImageSummary, Annotation, Rect, RegionShape,
  DocumentQuad, EditCapabilities, EditOp, EditProgress, EditResult,
  ExportOptions, ExportFormatId, ImageLayerData, LayerEditResult, Padding, CaptureCapabilities, CaptureMode, RecordOptions, RecordState, StudioInfo, AudioInput, PointerAt, PointerMode, CapturePermission, SizableWindow, ScrollCapture, ScrollInfo, SizedCapture, PickedRect, PickWindow, RegionOffer, RecordSetup, CaptureShortcuts, ShortcutState, TraySettings,
  RecentFile, RecoveryItem, RecoverySession, RecoveredItem, FileStat, FsChange, FolderSort, ImageMetadata,
  MediaInfo, MediaProbe, MediaTransform, UpdateInfo, UpdateProgress, Distribution,
} from './types';
import { sharedLinkFromWire, type SharedLink } from '../cloud/sharedChipModel';
import { isMacPlatform } from './shortcuts';
import { batchResultsFromWire, folderFromWire, foldersFromWire, listPageFromWire, publicationFromWire, publicationsFromWire, tagFromWire, tagsFromWire, type CloudBackend, type FactsChange, type ListPageQuery, type Published, type UploadProgress, uploadProgressFromWire, type Sidecar, type WireAccount, type WireConfig, type WireSignIn } from './cloud';

/** A system sharing service for a picture: its title (what `shareFile` takes) and its icon as a PNG data URL. */
/** A sized capture or recording: the window `id` of `sizableWindows` (null: the window the user clicks), made `width` x `height` pixels of video (`record_screen`'s `sized`). */
export interface SizedRecord { id: number | null; width: number; height: number; restore: boolean }

export interface ShareService { title: string; icon: string | null }
/** A cloud provider's local folder: saving there uploads the file. */
export interface CloudFolder { id: string; name: string; path: string; icon: string | null }

/** How the camera bubble shows a picture: how long ago it was taken (ms), over the whole window or not, its border (CSS px). */
export interface CameraLook { age: number; full: boolean; ring: number; color: { r: number; g: number; b: number } }

export interface Backend {
  readonly isMock: boolean;
  openImage(path: string): Promise<ImageSummary>;
  closeImage(docId: number): Promise<void>;
  /** `dimensions` reads image headers to fill `width`/`height` and sorts by pixel count. */
  listFolder(path: string, sort?: FolderSort): Promise<FolderListing>;
  /** EXIF and other metadata of a file (P1 inspector); all null when the file has none. */
  imageMetadata(path: string): Promise<ImageMetadata>;
  preloadImages(paths: string[]): Promise<void>;
  /** `options` absent = format from the extension, quality 90. The extension must match `options.format`. */
  /** `pad`: transparent margins added to the base image before drawing; `annotations` and `crop` are then in padded px. */
  exportFlattened(docId: number, annotations: Annotation[], outPath: string, crop?: Rect | null, options?: ExportOptions, pad?: Padding | null): Promise<ExportReport>;
  /** Renders the flattened image (optionally cropped) to the system clipboard. */
  copyFlattened(docId: number, annotations: Annotation[], crop?: Rect | null, pad?: Padding | null): Promise<CopyReport>;
  /** Writes the flattened image to a temporary file for dragging out (desktop only). */
  prepareDrag?(docId: number, annotations: Annotation[], fileName: string, crop?: Rect | null, options?: ExportOptions, pad?: Padding | null): Promise<DragFile>;
  /**
   * Pin to screen (desktop only): the flattened picture, as it is now, in a small window without a frame that stays above
   * the other windows. `name`: the picture's file name; `title`: the window's title, in the interface language.
   */
  pinToScreen?(docId: number, annotations: Annotation[], name: string, title: string, crop?: Rect | null, pad?: Padding | null): Promise<void>;
  /** For a pin window (src/pin): its picture; copy it; save it (asks where; false when canceled); keep it on every virtual desktop, or on the current one only. */
  pinInfo?(): Promise<PinInfo>;
  pinCopy?(): Promise<void>;
  pinSave?(defaultName: string): Promise<boolean>;
  pinEveryDesktop?(on: boolean): Promise<void>;
  /** Estimated size in bytes of `exportFlattened` with these arguments (encodes a reduced copy and scales; exact for BMP). */
  estimateExport(docId: number, annotations: Annotation[], crop: Rect | null, options: ExportOptions, pad?: Padding | null): Promise<number>;
  /** The clipboard image as PNG data for an image annotation; null when the clipboard holds no image. */
  clipboardImageLayer(): Promise<ImageLayerData | null>;
  /** The files on the clipboard (copied in the Finder or Explorer); empty when it holds none. */
  clipboardFiles(): Promise<string[]>;
  /** The picture in the file at `path` as PNG data for an image annotation; null when it is not a picture (PDF, video...). */
  imageFileLayer(path: string): Promise<ImageLayerData | null>;
  /** The base-image pixels of `rect` (document px, snapped outward and clipped to the image) as PNG data; no annotations.
   * `shape` 'ellipse': only the inscribed ellipse, the corners are transparent. */
  regionImage(docId: number, rect: Rect, shape?: RegionShape): Promise<ImageLayerData>;
  /** Copies the base-image pixels of `rect` (inside `shape`) to the system clipboard. */
  copyRegion(docId: number, rect: Rect, shape?: RegionShape): Promise<void>;
  /** Puts text on the system clipboard. */
  writeClipboardText(text: string): Promise<void>;
  /** The clipboard's text (null: none). */
  readClipboardText(): Promise<string | null>;
  /** A new blank picture registered as a derived document. */
  newBlankDocument(width: number, height: number, background: 'white' | 'transparent'): Promise<ImageSummary>;
  /** Starts a native drag of that file out of the window (desktop only). */
  startDrag?(file: DragFile): Promise<void>;
  engineStats(): Promise<EngineStats>;
  fetchTile(docId: number, level: number, col: number, row: number, signal?: AbortSignal): Promise<ArrayBuffer>;
  thumbUrl(listingId: number, index: number): string;
  pickFile(): Promise<string | null>;
  pickFolder(): Promise<string | null>;
  /** Native save dialog; `format` puts that format's filter first. */
  pickSavePath(defaultName: string, format?: ExportFormatId): Promise<string | null>;
  /** Save dialog for a copy of a media file, filtered on its own extension. */
  pickMediaSavePath(defaultName: string, ext: string): Promise<string | null>;
  /** Desktop only. Sets (null: clears) the folder Save writes new pictures to, the pref `save.folder`
   * (session/saveFolder.ts). In the Mac App Store sandbox the folder stays writable after a restart. */
  setSaveFolder?(path: string | null): Promise<void>;
  /** Desktop only. A path for `name` in the save folder `folder` that no file has yet (`name`, else `stem (2).ext`…).
   * Rejects with the code `not_found` when the folder is gone, `permission_denied` when it cannot be written to. */
  saveFolderTarget?(folder: string, name: string): Promise<string>;
  /** Animated image / video / AVIF: opens in the media viewer (null: the image engine opens it). */
  probeMedia(path: string): Promise<MediaProbe | null>;
  openMedia(path: string): Promise<MediaInfo>;
  /** Writes a rotated / flipped copy (same format). */
  saveMedia(path: string, outPath: string, transform: MediaTransform): Promise<void>;
  /** Drag out of a media file (the file itself, or a transformed copy). */
  prepareMediaDrag?(path: string, transform: MediaTransform): Promise<DragFile>;
  /** Annotated copy of an animated GIF / APNG / WebP: the annotations on every frame, same format. */
  exportAnimated(sourcePath: string, annotations: Annotation[], crop: Rect | null, outPath: string): Promise<void>;
  prepareAnimatedDrag?(sourcePath: string, annotations: Annotation[], crop: Rect | null, fileName: string): Promise<DragFile>;
  /** A turned / mirrored copy of a whole animation in a temporary file; resolves to its path. */
  transformAnimation(path: string, transform: MediaTransform): Promise<string>;
  /** Decodes an animated GIF / APNG / WebP for playback by the app (its frames come from `fetchFrame`). */
  loadAnimation(path: string): Promise<AnimationInfo>;
  /** Applies an image edit (any-angle rotation, perspective...) to every frame of an animation; returns the new file. */
  editAnimation(path: string, op: EditOp): Promise<string>;
  /** Keeps `start .. end` (seconds) of a video, played `speed` times as fast (1: unchanged), in a temporary file;
   * resolves to its path. */
  trimVideo(path: string, start: number, end: number, speed: number): Promise<string>;
  /** Shows the file selected in Finder / Explorer. */
  revealInFolder(path: string): Promise<void>;
  /** Saves an editable `.skitchcraft` document: the picture (`sourcePath`, or the picture shown when null) and its annotations. */
  saveDocument(docId: number, sourcePath: string | null, annotations: Annotation[], crop: Rect | null, outPath: string, backdrop?: Backdrop | null): Promise<void>;
  openDocument(path: string): Promise<OpenedDocument>;
  /** PDF: the file's bytes (for the page renderer), a rendered page written as a picture (returns its path), and the
   * PDF written back with the pages' annotations. */
  readPdf(path: string): Promise<ArrayBuffer>;
  writePdfPage(pdfPath: string, index: number, png: Uint8Array): Promise<string>;
  exportPdf(sourcePath: string, pages: PdfPageSpec[], outPath: string): Promise<PdfSaveNotes>;
  pickPdfSavePath(defaultName: string): Promise<string | null>;
  /** Drag out of a PDF: the PDF with every page's annotations. */
  preparePdfDrag?(sourcePath: string, pages: PdfPageSpec[], fileName: string): Promise<DragFile>;
  /** The text of a picture, recognized on the device (lines with their words, document px). */
  recognizeText(docId: number): Promise<TextLine[]>;
  /** Whether `recognizeText` can work here (desktop: macOS only). */
  canRecognizeText(docId: number): boolean;
  /** The faces of a picture, found on the device (document px), and whether that can work here (desktop: macOS only). */
  detectFaces(docId: number): Promise<FaceBox[]>;
  canDetectFaces(docId: number): boolean;
  /** The QR codes and barcodes of a picture, read on the device (top to bottom; none found = empty). */
  readCodes(docId: number): Promise<CodeHit[]>;
  /** Window: fill the screen (or back), real full screen (or back), center. */
  toggleFillScreen(): Promise<boolean>;
  centerWindow(): Promise<void>;
  /** Whether this window is see-through where the page is transparent (Linux: only with a compositor). */
  windowTransparent(): Promise<boolean>;
  /** Share menu: a system sharing service (by its title) or the desktop picture, for a picture file. */
  shareFile(title: string, path: string): Promise<void>;
  setDesktopPicture(path: string): Promise<void>;
  /** The system sharing services that take a picture (macOS: AirDrop, Mail, Messages…; [] elsewhere). */
  shareServices?(): Promise<ShareService[]>;
  /** Cloud provider folders found on this computer (iCloud Drive, Dropbox, Google Drive, OneDrive, Box). */
  cloudFolders?(): Promise<CloudFolder[]>;
  /** SkitchCraft Cloud (lib/cloud.ts): publish to skitchcraft.com, list and delete this device's links. Desktop only. */
  cloudPublish?: CloudBackend['cloudPublish'];
  cloudUploadDocument?: CloudBackend['cloudUploadDocument'];
  cloudCancelUpload?: CloudBackend['cloudCancelUpload'];
  onCloudUploadProgress?: CloudBackend['onCloudUploadProgress'];
  cloudList?: CloudBackend['cloudList'];
  cloudListPage?: CloudBackend['cloudListPage'];
  cloudDelete?: CloudBackend['cloudDelete'];
  cloudRename?: CloudBackend['cloudRename'];
  cloudAccount?: CloudBackend['cloudAccount'];
  cloudPreview?: CloudBackend['cloudPreview'];
  cloudConfig?: CloudBackend['cloudConfig'];
  cloudSignIn?: CloudBackend['cloudSignIn'];
  cloudSignInStatus?: CloudBackend['cloudSignInStatus'];
  cloudSignInCancel?: CloudBackend['cloudSignInCancel'];
  cloudSignInCode?: CloudBackend['cloudSignInCode'];
  cloudSignOut?: CloudBackend['cloudSignOut'];
  cloudDevices?: CloudBackend['cloudDevices'];
  cloudDeviceSignOut?: CloudBackend['cloudDeviceSignOut'];
  cloudDeleteAccount?: CloudBackend['cloudDeleteAccount'];
  cloudBillingPage?: CloudBackend['cloudBillingPage'];
  cloudOpenDocument?: CloudBackend['cloudOpenDocument'];
  cloudWebLink?: CloudBackend['cloudWebLink'];
  cloudLibraryFolders?: CloudBackend['cloudLibraryFolders'];
  cloudFolderCreate?: CloudBackend['cloudFolderCreate'];
  cloudFolderRename?: CloudBackend['cloudFolderRename'];
  cloudFolderMove?: CloudBackend['cloudFolderMove'];
  cloudFolderDelete?: CloudBackend['cloudFolderDelete'];
  cloudLibraryTags?: CloudBackend['cloudLibraryTags'];
  cloudTagUpdate?: CloudBackend['cloudTagUpdate'];
  cloudTagDelete?: CloudBackend['cloudTagDelete'];
  cloudUpdatePicture?: CloudBackend['cloudUpdatePicture'];
  cloudBatch?: CloudBackend['cloudBatch'];
  cloudSetLanguage?: CloudBackend['cloudSetLanguage'];
  /** The shared chip (#287 §3.3): the link a document was shared as, kept in the app's database (local only). */
  sharedLinkGet?(docKey: string): Promise<SharedLink | null>;
  sharedLinkSet?(link: SharedLink): Promise<void>;
  sharedLinkViews?(publicationId: string, pageViews: number, rawHits: number): Promise<void>;
  /** Forgets every document paired with this publication (deleted, or gone from the service). */
  sharedLinkForget?(publicationId: string): Promise<void>;
  /** skitchcraft:// links for this window (deep_link.rs), as Rust sends them: read with `cloudLinkFromWire`. */
  onCloudLink?(cb: (link: unknown) => void): Promise<() => void>;
  /** Call once `onCloudLink` listens: the links that came before (the app was started by one). */
  takeCloudLinks?(): Promise<unknown[]>;
  /** Opens a picture's editable copy (a link's `open`) in a new window, so this window's picture stays. */
  cloudOpenInNewWindow?(id: string): Promise<void>;
  openUrl(url: string): Promise<void>;
  /** An editable document of the picture with these annotations, in a temporary folder (to open a fork). */
  forkDocument(docId: number, sourcePath: string | null, annotations: Annotation[], crop: Rect | null, name: string, backdrop?: Backdrop | null): Promise<string>;
  /** Native menu: its English labels, and their translations. */
  menuStrings(): Promise<string[]>;
  setMenuLabels(labels: Record<string, string>): Promise<void>;
  pickDocumentSavePath(defaultName: string): Promise<string | null>;
  fetchFrame(animationId: number, index: number): Promise<ArrayBuffer>;
  /** Native open dialog with multiple selection; [] when canceled. */
  pickFiles(): Promise<string[]>;
  /** Browser mock only: files dropped on the page, kept in memory; resolves to the paths that open them, one per file
   * (pictures, PDFs, videos and documents; an empty string for a file that cannot be opened here). */
  addBrowserFiles?(files: File[]): Promise<string[]>;
  /** Browser mock only: the pictures of a `paste` event, for the paste that follows (its clipboard image). */
  setBrowserClipboard?(files: File[]): void;
  /** One native Open panel for pictures and folders together (macOS only); [] when canceled. */
  pickOpenPaths?(): Promise<string[]>;
  /** Asks the user to allow access to a folder the app may not list (Mac App Store sandbox, macOS only): a folder
   * panel opened on `folder`, `message` above it, `prompt` on its button. Resolves the folder chosen, null when
   * cancelled. */
  pickFolderAccess?(folder: string, message: string, prompt: string): Promise<string | null>;
  /** Existing files/folders passed on the command line at launch. Returned once; later calls get []. */
  takeInitialPaths(): Promise<string[]>;
  /** Self-test mode (env SC_SELFTEST in the app, ?selftest=1 in the mock). */
  selftestEnabled(): Promise<boolean>;
  /** Writes the report and exits the app (0 when report.ok is true, else 1). */
  selftestReport(report: unknown): Promise<void>;

  // ---- image edits (v3). One edit at a time; a second call while one runs fails with code 'busy'.
  /** Runs `op` on the document's full-resolution pixels and registers the result as a new derived document.
   * `region` (document px): only those pixels change (the op runs on that part and is composited back; the size stays);
   * `shape` 'ellipse': only the pixels of the ellipse inscribed in the region. */
  editImage(docId: number, op: EditOp, region?: Rect | null, shape?: RegionShape): Promise<EditResult>;
  /** Runs `op` on the pixels of an image annotation (`src`, its data URL); returns them as PNG data. Shares the edit gate and progress of `editImage`. */
  editLayer(src: string, op: EditOp): Promise<LayerEditResult>;
  /** Best guess of a document/paper quad for the straighten tool (null when nothing convincing is found). */
  detectDocument(docId: number): Promise<DocumentQuad>;
  /** Crop to content: the box (document px) around what differs from the picture's plain background (transparency,
   * or the color its corners share); null when there is no such background or nothing else. */
  contentBounds(docId: number): Promise<Rect | null>;
  editCapabilities(): Promise<EditCapabilities>;
  /** Cancels the running edit; its promise then rejects with code 'cancelled'. No-op when idle. */
  cancelEdit(): Promise<void>;
  /** Subscribes to progress of the running edit (≤ 20 events/s). Returns the unsubscribe function. */
  onEditProgress(cb: (p: EditProgress) => void): Promise<() => void>;

  // ---- window
  /** Toggles fullscreen; resolves to the new state. */
  toggleFullscreen(): Promise<boolean>;
  /** The window entered (true) or left (false) full screen, whichever way (button, menu, shortcut, palette). */
  onFullscreenChanged(cb: (on: boolean) => void): Promise<() => void>;

  // ---- P0 completion (docs/p0-completion.md) ------------------------------------------------------------
  // files
  /** Virtual listing of explicit files (multi-select open); unsupported or missing paths are dropped. */
  listPaths(paths: string[], sort?: FolderSort): Promise<FolderListing>;
  fileStat(path: string): Promise<FileStat>;
  /** Replaces the files and folders watched for this window; changes arrive through onFsChange. */
  watchPaths(paths: string[]): Promise<void>;
  onFsChange(cb: (c: FsChange) => void): Promise<() => void>;

  // capture and clipboard
  captureCapabilities(): Promise<CaptureCapabilities>;
  capturePermission(): Promise<CapturePermission>;
  /** Shows the OS prompt (once per app on macOS), then resolves to the current state. */
  requestCapturePermission(): Promise<CapturePermission>;
  /** Opens System Settings ▸ Privacy & Security ▸ Screen Recording (macOS). */
  openCaptureSettings(): Promise<void>;
  /** Captures and opens the pixels as a derived document; null when the user dismissed the picker. */
  /** `delay` (seconds): a timed capture, with a countdown before the picture (after the pick on the app's overlays). `systemPicker`: pick with the system's tool, not on the app's overlays. */
  captureScreen(mode: CaptureMode, hideWindow: boolean, delay?: number, systemPicker?: boolean): Promise<ImageSummary | null>;
  /** This window as it is on screen (for a bug report), as a new document. */
  captureAppWindow(): Promise<ImageSummary | null>;
  /** The windows that a sized capture or recording can resize, front to back, those covered by others too. */
  sizableWindows(): Promise<SizableWindow[]>;
  /** "Capture sized window": the window `id`, or without one the window the user clicks on the picker (resolves with null when dismissed). Resizes that window so its capture is `width` x `height` pixels, captures it (as a new document) and, with `restore`, gives it its size back. */
  captureWindowAtSize(id: number | null, width: number, height: number, restore: boolean, hideWindow: boolean): Promise<SizedCapture | null>;
  /** Scrolling capture (macOS): the user drags the area that scrolls, then the app scrolls it to its end (or
   *  the user does by hand, until Done in the panel beside it); the tall picture opens as a new document. null when the picker was dismissed or the capture canceled. */
  captureScrolling(hideWindow: boolean): Promise<ScrollCapture | null>;
  /** In the scrolling capture's panel: the picture so far (null before the first grab). */
  scrollCaptureInfo(): Promise<ScrollInfo | null>;
  /** In the scrolling capture's panel: each new state of the picture. */
  onScrollProgress(cb: (info: ScrollInfo) => void): Promise<() => void>;
  /** The scrolling capture's Done: the capture ends and the picture opens (Cancel is `cancelCapture`). */
  scrollCaptureDone(): Promise<void>;
  /** How many screens (monitors) are connected now. */
  screenCount(): Promise<number>;
  /** macOS: asks for Accessibility access (needed to resize other apps' windows) and opens its settings page. */
  requestResizeAccess(): Promise<void>;
  cancelCapture(): Promise<void>;
  /** Records the screen until `stopRecording` (or a capture shortcut); resolves with the saved video's path, null when the area picker was dismissed or the recording discarded. */
  /** `sized`: "Record sized window": that window, made that size first (and given its size back after when `restore`). */
  recordScreen(mode: CaptureMode, hideWindow: boolean, options: RecordOptions, sized?: SizedRecord): Promise<string | null>;
  /** Recording studio: the running recording's area and options (null when none runs). */
  studioInfo(): Promise<StudioInfo | null>;
  /** Shows or closes the camera bubble. */
  studioCamera(show: boolean): Promise<void>;
  /** Live drawing on or off: the overlay takes the clicks (on) or lets them through (off). */
  studioDraw(on: boolean): Promise<void>;
  /** Blurs what is under the drawing overlay in these boxes (overlay CSS px), replacing the earlier ones; false where the
   *  platform cannot blur (the overlay then draws solid boxes). */
  studioBlur(boxes: { x: number; y: number; w: number; h: number }[]): Promise<boolean>;
  /** The drawings on the overlay now (overlay CSS px), or that begin to fade out (`going`: the ids of those that do so by themselves): for a
   *  video they are drawn on at the end (`StudioInfo.composited`). */
  studioDrawings(annotations: Annotation[], fading: boolean, going: string[]): Promise<void>;
  /** A picture of the camera (JPEG) as the bubble shows it, for such a video too. */
  studioCameraPicture(jpeg: Uint8Array, look: CameraLook): Promise<void>;
  /** The camera bubble filled the recorded area (it goes under the drawings) or came back to a bubble. */
  studioCameraFull(full: boolean): Promise<void>;
  /** Records the microphone or not, from now on (the bar's switch). */
  studioAudio(on: boolean): Promise<void>;
  /** The microphones a recording can take (the bar's menu; the default input is not one of them). */
  studioAudioInputs(): Promise<AudioInput[]>;
  /** Records this microphone (null: the default input), from now on (the bar's menu). */
  studioAudioInput(id: string | null): Promise<void>;
  /** Records the computer's own sound or not, from now on (the bar's switch). */
  studioSystemAudio(on: boolean): Promise<void>;
  /** How the video shows the pointer, from now on (the bar's button). */
  studioPointer(pointer: PointerMode): Promise<void>;
  /** In the drawing overlay with a big pointer: where to draw it (sent while the mouse moves). */
  onStudioPointer(cb: (at: PointerAt) => void): Promise<() => void>;
  /** The recorded window moved: the recorded area is there now (as `StudioInfo.area`). */
  onStudioArea(cb: (area: StudioInfo['area']) => void): Promise<() => void>;
  /** In a region overlay: the windows to pick from, front to back (null: a region is dragged instead). */
  recordWindows(): Promise<PickWindow[] | null>;
  /** In a region overlay: what the area is for, and the last captured one. */
  regionOffer(): Promise<RegionOffer>;
  /** A region overlay's answer: the last captured area, again. */
  captureRegionAgain(): Promise<void>;
  /** In a region overlay: the last captured area was dragged by this much (CSS pixels); resolves with where it is now. */
  regionMoved(dx: number, dy: number): Promise<RegionOffer>;
  /** In a region overlay, Esc: takes the offered area away, or dismisses the picker when there is none. */
  regionEscape(): Promise<void>;
  /** In a region overlay, Space: from a region to a window and back (`onRegionOffer` follows). */
  regionSwitch(): Promise<void>;
  /** In a region overlay: a region is being dragged (macOS: Space then comes through `onRegionSpace`). */
  regionDragging(on: boolean): Promise<void>;
  /** Space pressed or released during a drag, where the overlays are not focused (macOS). */
  onRegionSpace(cb: (down: boolean) => void): Promise<() => void>;
  /** The offered area was taken away, or the overlays now pick something else (all region overlays). */
  onRegionOffer(cb: () => void): Promise<() => void>;
  stopRecording(): Promise<void>;
  /** Pauses (true) or resumes (false) the recording; the state follows through `onRecordState`. */
  pauseRecording(paused: boolean): Promise<void>;
  /** The running recording's state, null when none runs. */
  recordStatus(): Promise<RecordState | null>;
  /** Every change of the running recording's state (all windows). */
  onRecordState(cb: (s: RecordState) => void): Promise<() => void>;
  /** Ends the recording (or its area picker) without saving. */
  cancelRecording(): Promise<void>;
  /** The region picker window's answer (CSS pixels of that window), null when dismissed. `windowId`: the clicked window. */
  recordRegionPicked(rect: PickedRect | null, windowId?: number): Promise<void>;
  /** A screen picker window's answer: true records that window's monitor, false dismisses the picker. */
  recordScreenPicked(chosen: boolean): Promise<void>;
  /** While the screen picker is open: the index of the monitor under the pointer (all windows). */
  onRecordHover(cb: (index: number) => void): Promise<() => void>;
  /** In a region picker that is not focused (macOS): where the pointer is over it, in its CSS pixels (null: elsewhere). */
  onRecordPointer(cb: (at: PointerAt) => void): Promise<() => void>;
  /** What is missing for screen recording here, and how to install it. */
  recordSetup(): Promise<RecordSetup>;
  /** What is missing for screenshots here (Linux: the desktop's screenshot tool), and how to install it. */
  captureSetup(): Promise<RecordSetup>;
  /** The clipboard image as a derived document; null when the clipboard holds no image. */
  pasteImage(): Promise<ImageSummary | null>;
  captureShortcuts(): Promise<ShortcutState>;
  /** Re-registers the global shortcuts and saves them; failures are listed in `errors`. */
  setCaptureShortcuts(s: CaptureShortcuts): Promise<ShortcutState>;
  /** The menu icon, background mode and launch at login; null where there are none (browser). */
  traySettings(): Promise<TraySettings | null>;
  /** Saves and applies them; returns them as they are now. */
  setTraySettings(s: TraySettings): Promise<TraySettings>;
  /** A global capture shortcut was pressed, or a capture chosen from the menu icon (delivered to the focused window
   *  only). `hideWindow`: the window is not on screen; the capture keeps it hidden whatever the setting. */
  onCaptureShortcut(cb: (mode: CaptureMode, hideWindow: boolean) => void): Promise<() => void>;
  /** A global record shortcut was pressed (delivered to the focused window only, which may stay hidden). */
  onRecordShortcut(cb: (mode: CaptureMode) => void): Promise<() => void>;

  // recents, preferences, recovery
  recentList(limit?: number): Promise<RecentFile[]>;
  recentAdd(path: string, info?: { fileType?: string; width?: number; height?: number }): Promise<void>;
  recentClear(): Promise<void>;
  /** Recents changed (any window). */
  onRecentsChanged(cb: () => void): Promise<() => void>;
  prefGet<T>(key: string): Promise<T | null>;
  prefSet(key: string, value: unknown): Promise<void>;
  /** A new recovery session id for this window. */
  recoveryBegin(): Promise<string>;
  /** Replaces the session's snapshot; an empty list deletes the session. */
  recoverySave(sessionId: string, items: RecoveryItem[]): Promise<void>;
  /** Sessions left by processes that are no longer running. */
  recoveryList(): Promise<RecoverySession[]>;
  recoveryRestore(sessionId: string): Promise<RecoveredItem[]>;
  recoveryDiscard(sessionId: string): Promise<void>;
  /** Lets go of this window's session without deleting it (an image closed without saving): it can be restored like an orphaned one. null = nothing on disk. */
  recoveryRelease(sessionId: string): Promise<RecoverySession | null>;

  // windows and app
  newWindow(paths?: string[]): Promise<void>;
  /** This window's number of items with unsaved changes (the app asks before quitting when any window has some). */
  setWindowDirty(count: number): Promise<void>;
  /** Quits after the user agreed to discard unsaved changes. */
  confirmQuit(): Promise<void>;
  /** Files to open in this window (file association, second launch, dock drop). */
  onOpenPaths(cb: (paths: string[]) => void): Promise<() => void>;
  /** Call once the onOpenPaths listener is registered: marks this window ready and returns paths queued before that. */
  uiReady(): Promise<string[]>;
  /** Native menu item chosen (macOS); `id` is a command registry id (docs/p0-completion.md "Native menu"). */
  onMenuCommand(cb: (id: string) => void): Promise<() => void>;

  // ---- beta support (app/src-tauri/src/support.rs)
  /** Version, system and the end of the log, for bug reports (the home folder is shortened to ~). */
  diagnostics(): Promise<string>;
  /** The report of a crash in an earlier run, once; null when there was none. */
  takeCrashReport(): Promise<string | null>;
  /** Path of the log file (or of its folder before anything was written). */
  logPath(): Promise<string>;
  /** The flattened picture (annotations included) as a base64 JPEG of at most 2000 px, to attach to feedback. */
  feedbackImage(docId: number, annotations: Annotation[], crop: Rect | null, pad: Padding | null): Promise<string>;
  /** Keeps an interface error in the log. */
  logUiError(message: string): Promise<void>;
  /** Asks the site from the app itself, not the webview: "HTTP 200", or the network error with its causes. */
  siteCheck(): Promise<string>;
  /** Whether this build can update itself (release build with the updater key). */
  updateSupported(): Promise<boolean>;
  /** How this build is distributed (app/src-tauri/src/store_review.rs): it decides between an App Store rating and a
   * star on GitHub (support/rating.ts). */
  distribution(): Promise<Distribution>;
  /** Mac App Store build only: asks for a review. `fromMenu` (the person asked): the review page of the App Store
   * when the app's id is known, else StoreKit's prompt, which Apple shows or not. Resolves to what was done. */
  requestStoreReview(fromMenu: boolean): Promise<'page' | 'prompt'>;
  /** Asks the update server for a newer version; null when this is the latest one. */
  updateCheck(): Promise<UpdateInfo | null>;
  /** Downloads and installs the version found by updateCheck, then restarts the app. */
  updateInstall(): Promise<void>;
  onUpdateProgress(cb: (p: UpdateProgress) => void): Promise<() => void>;
  /** Quit was requested while some window has unsaved changes; `unsaved` = total items. */
  onQuitRequested(cb: (unsaved: number) => void): Promise<() => void>;
  /** Intercepts closing this window; `cb` resolves true to let it close. */
  onCloseRequested(cb: () => Promise<boolean>): Promise<() => void>;
  /** Closes this window without asking. */
  closeWindow(): Promise<void>;
  setWindowTitle(title: string): Promise<void>;
}

/** Camera RAW files: developed by the system (macOS, Windows with the Raw Image Extension), else their embedded preview. */
const RAW_EXTENSIONS = ['dng', 'cr2', 'cr3', 'crw', 'nef', 'nrw', 'arw', 'srf', 'sr2', 'raf', 'orf', 'rw2', 'rwl', 'pef', 'srw', 'x3f', 'erf', '3fr', 'fff', 'iiq', 'mos', 'mef', 'mrw', 'kdc', 'dcr'];
const IMAGE_EXTENSIONS = [
  'skitchcraft', 'pdf', 'jpg', 'jpeg', 'png', 'apng', 'webp', 'gif', 'avif', 'heic', 'heif', 'hif', 'jxl', 'bmp', 'tif', 'tiff', 'ico', 'tga',
  'exr', 'hdr', 'qoi', 'psd', 'xcf', 'svg', 'svgz', 'ora', ...RAW_EXTENSIONS, 'mp4', 'm4v', 'mov', 'webm', 'mkv',
];
/** Extensions the media viewer may open (animated images, videos, AVIF): checked with probeMedia before the engine. */
export const MEDIA_EXTENSIONS = new Set(['gif', 'png', 'apng', 'webp', 'avif', 'avifs', 'mp4', 'm4v', 'mov', 'webm', 'mkv', 'ogv', 'avi', '3gp']);
const SAVE_FILTERS: Record<ExportFormatId, { name: string; extensions: string[] }> = {
  png: { name: 'PNG', extensions: ['png'] },
  jpeg: { name: 'JPEG', extensions: ['jpg', 'jpeg'] },
  webp: { name: 'WebP', extensions: ['webp'] },
  tiff: { name: 'TIFF', extensions: ['tif', 'tiff'] },
  bmp: { name: 'BMP', extensions: ['bmp'] },
  ora: { name: 'OpenRaster', extensions: ['ora'] },
};
/** Save dialog filters with `first` on top. */
export function saveFilters(first: ExportFormatId = 'png') {
  const order = [first, ...(Object.keys(SAVE_FILTERS) as ExportFormatId[]).filter((f) => f !== first)];
  return order.map((f) => SAVE_FILTERS[f]);
}

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function errorMessage(e: unknown): { code: string; message: string } {
  if (e && typeof e === 'object' && 'message' in e) {
    const o = e as { code?: string; message: unknown };
    return { code: o.code ?? 'error', message: String(o.message) };
  }
  return { code: 'error', message: String(e) };
}

export interface DragFile { path: string; icon: string }
/** A pinned picture, for its window: where its PNG is (`url`), its size in pixels, the name Save offers, the window's title; `seeThrough`: its opacity can change. */
export interface PinInfo { id: number; url: string; name: string; title: string; width: number; height: number; seeThrough: boolean }

/** After this long, a window faded for a drag out comes back even if the end of the drag was never reported. */
/** A service answer the Rust layer could not give in full: an error, as for any unreadable answer. */
function mustRead<T>(value: T | null): T {
  if (value === null) throw new Error('bad_answer');
  return value;
}

const DRAG_FADE_LIMIT_MS = 60_000;

class TauriBackend implements Backend {
  readonly isMock = false;
  private base = '';
  private inv?: typeof import('@tauri-apps/api/core').invoke;
  private dialog?: typeof import('@tauri-apps/plugin-dialog');

  async init() {
    const [core, dialog] = await Promise.all([import('@tauri-apps/api/core'), import('@tauri-apps/plugin-dialog')]);
    this.inv = core.invoke;
    this.base = core.convertFileSrc('', 'sc').replace(/\/$/, '');
    this.dialog = dialog;
  }
  openImage(path: string) { return this.inv!<ImageSummary>('open_image', { path }); }
  async closeImage(docId: number) { await this.inv!('close_image', { docId }); }
  listFolder(path: string, sort: FolderSort = 'name') {
    return this.inv!<FolderListing>('list_folder', { path, sort });
  }
  imageMetadata(path: string) { return this.inv!<ImageMetadata>('image_metadata', { path }); }
  async preloadImages(paths: string[]) { await this.inv!('preload_images', { paths }); }
  /** Sends the platform's emoji renderings the exporter has not seen yet (so exports match the screen). */
  private async syncEmoji(annotations: Annotation[]) {
    if (!annotations.some((a) => a.kind === 'emoji')) return;
    // loaded here: the pickers' windows need neither the emoji list nor its artwork
    const { pendingNativeEmoji, resetNativeEmoji } = await import('./nativeEmoji');
    const items = pendingNativeEmoji(annotations);
    if (!items.length) return;
    try { await this.inv!('register_native_emoji', { items }); } catch { resetNativeEmoji(items.map((i) => i.glyph)); }
  }
  async exportFlattened(docId: number, annotations: Annotation[], outPath: string, crop?: Rect | null, options?: ExportOptions, pad?: Padding | null) {
    await this.syncEmoji(annotations);
    return this.inv!<ExportReport>('export_flattened', { docId, annotations, outPath, crop: crop ?? null, options: options ?? null, pad: pad ?? null });
  }
  async copyFlattened(docId: number, annotations: Annotation[], crop?: Rect | null, pad?: Padding | null) {
    await this.syncEmoji(annotations);
    return this.inv!<CopyReport>('copy_flattened', { docId, annotations, crop: crop ?? null, pad: pad ?? null });
  }
  async prepareDrag(docId: number, annotations: Annotation[], fileName: string, crop?: Rect | null, options?: ExportOptions, pad?: Padding | null) {
    await this.syncEmoji(annotations);
    return this.inv!<DragFile>('prepare_drag', { docId, annotations, crop: crop ?? null, fileName, options: options ?? null, pad: pad ?? null });
  }
  async pinToScreen(docId: number, annotations: Annotation[], name: string, title: string, crop?: Rect | null, pad?: Padding | null) {
    await this.syncEmoji(annotations);
    await this.inv!('pin_to_screen', { docId, annotations, crop: crop ?? null, pad: pad ?? null, name, title });
  }
  async pinInfo(): Promise<PinInfo> {
    const info = await this.inv!<Omit<PinInfo, 'url'>>('pin_info', {});
    return { ...info, url: `${this.base}/pin/${info.id}` };
  }
  async pinCopy() { await this.inv!('pin_copy', {}); }
  async pinEveryDesktop(on: boolean) { await this.inv!('pin_every_desktop', { on }); }
  async pinSave(defaultName: string) {
    const path = await this.dialog!.save({ defaultPath: defaultName, filters: [{ name: 'PNG', extensions: ['png'] }] });
    if (!path) return false;
    await this.inv!('pin_save', { path });
    return true;
  }
  async estimateExport(docId: number, annotations: Annotation[], crop: Rect | null, options: ExportOptions, pad?: Padding | null) {
    await this.syncEmoji(annotations);
    return this.inv!<number>('estimate_export', { docId, annotations, crop, options, pad: pad ?? null });
  }
  clipboardImageLayer() { return this.inv!<ImageLayerData | null>('clipboard_image_layer', {}); }
  clipboardFiles() { return this.inv!<string[]>('clipboard_files', {}); }
  imageFileLayer(path: string) { return this.inv!<ImageLayerData | null>('image_file_layer', { path }); }
  regionImage(docId: number, rect: Rect, shape: RegionShape = 'rect') { return this.inv!<ImageLayerData>('region_image', { docId, rect, shape }); }
  async copyRegion(docId: number, rect: Rect, shape: RegionShape = 'rect') { await this.inv!('copy_region', { docId, rect, shape }); }
  async writeClipboardText(text: string) { await this.inv!('write_clipboard_text', { text }); }
  readClipboardText() { return this.inv!<string | null>('read_clipboard_text', {}); }
  newBlankDocument(width: number, height: number, background: 'white' | 'transparent') { return this.inv!<ImageSummary>('new_blank_document', { width, height, background }); }
  /** The window steps aside (fades, or hides on Windows) while the file is dragged, so it can be dropped anywhere on the
   * screen, also where the window was; it comes back when the drag ends. */
  async startDrag(file: DragFile) {
    const { startDrag } = await import('@crabnebula/tauri-plugin-drag');
    const fade = (faded: boolean) => this.inv!<void>('set_drag_faded', { faded }).catch(() => {});
    let back: ReturnType<typeof setTimeout> | undefined;
    const end = () => { if (back === undefined) return; clearTimeout(back); back = undefined; void fade(false); };
    await fade(true);
    // in case the end of the drag is never reported: the window must not stay out of sight
    back = setTimeout(end, DRAG_FADE_LIMIT_MS);
    try {
      await startDrag({ item: [file.path], icon: file.icon }, end);
    } catch (e) {
      end();
      throw e;
    }
  }
  engineStats() { return this.inv!<EngineStats>('engine_stats', {}); }
  async fetchTile(docId: number, level: number, col: number, row: number, signal?: AbortSignal) {
    const r = await fetch(`${this.base}/tile/${docId}/${level}/${col}/${row}`, { signal });
    if (!r.ok) throw { code: 'io', message: `tile ${level}/${col}/${row}: HTTP ${r.status}` };
    return r.arrayBuffer();
  }
  thumbUrl(listingId: number, index: number) { return `${this.base}/thumb/${listingId}/${index}`; }
  loadAnimation(path: string) { return this.inv!<AnimationInfo>('load_animation', { path }); }
  editAnimation(path: string, op: EditOp) { return this.inv!<string>('edit_animation', { path, op }); }
  trimVideo(path: string, start: number, end: number, speed: number) { return this.inv!<string>('trim_video', { path, start, end, speed }); }
  revealInFolder(path: string) { return this.inv!<void>('reveal_in_folder', { path }); }
  saveDocument(docId: number, sourcePath: string | null, annotations: Annotation[], crop: Rect | null, outPath: string, backdrop?: Backdrop | null) {
    return this.inv!<void>('save_document', { docId, sourcePath, annotations, crop, outPath, backdrop: backdrop ?? null });
  }
  openDocument(path: string) { return this.inv!<OpenedDocument>('open_document', { path }); }
  readPdf(path: string) { return this.inv!<ArrayBuffer>('read_pdf', { path }); }
  writePdfPage(pdfPath: string, index: number, png: Uint8Array) {
    return this.inv!<string>('write_pdf_page', png, { headers: { 'x-pdf': encodeURIComponent(pdfPath), 'x-index': String(index) } });
  }
  exportPdf(sourcePath: string, pages: PdfPageSpec[], outPath: string) { return this.inv!<PdfSaveNotes>('export_pdf', { sourcePath, pages, outPath }); }
  preparePdfDrag(sourcePath: string, pages: PdfPageSpec[], fileName: string) { return this.inv!<DragFile>('prepare_pdf_drag', { sourcePath, pages, fileName }); }
  canRecognizeText() { return isMacPlatform(); }
  canDetectFaces() { return isMacPlatform(); }
  detectFaces(docId: number) { return this.inv!<FaceBox[]>('detect_faces', { docId }); }
  recognizeText(docId: number) { return this.inv!<TextLine[]>('recognize_text', { docId }); }
  readCodes(docId: number) { return this.inv!<CodeHit[]>('read_codes', { docId }); }
  toggleFillScreen() { return this.inv!<boolean>('toggle_fill_screen', {}); }
  centerWindow() { return this.inv!<void>('center_window', {}); }
  windowTransparent() { return this.inv!<boolean>('window_transparent', {}); }
  shareFile(title: string, path: string) { return this.inv!<void>('share_file', { title, path }); }
  shareServices() { return this.inv!<ShareService[]>('share_services', {}); }
  cloudFolders() { return this.inv!<CloudFolder[]>('cloud_folders', {}); }
  async cloudPublish(docId: number, annotations: Annotation[], crop: Rect | null, pad: Padding | null, title: string, sidecar: Sidecar | null, document: Annotation[] | null, upload: string) {
    await this.syncEmoji(annotations);
    if (document) await this.syncEmoji(document);
    return this.inv!<Published>('cloud_publish', { docId, annotations, crop, pad, title, sidecar, document, upload });
  }
  async cloudUploadDocument(upload: string, id: string) { return mustRead(publicationFromWire(await this.inv!<unknown>('cloud_upload_document', { upload, id }))); }
  async cloudCancelUpload(upload: string) { await this.inv!('cloud_cancel_upload', { upload }); }
  onCloudUploadProgress(cb: (p: UploadProgress) => void) {
    return this.listenAll<unknown>('cloud-upload-progress', (v) => { const p = uploadProgressFromWire(v); if (p) cb(p); });
  }
  async cloudList() { return publicationsFromWire(await this.inv!<unknown>('cloud_list', {})); }
  async cloudListPage(x: ListPageQuery) {
    return listPageFromWire(await this.inv!<unknown>('cloud_list_page', { limit: x.limit, cursor: x.cursor, q: x.q || null, sort: x.sort, folder: x.folder, tags: x.tags }));
  }
  async cloudRename(id: string, title: string) {
    const p = publicationFromWire(await this.inv!<unknown>('cloud_rename', { id, title }));
    if (!p) throw new Error('bad_answer');
    return p;
  }
  cloudDelete(id: string) { return this.inv!<void>('cloud_delete', { id }); }
  cloudAccount() { return this.inv!<WireAccount | null>('cloud_account', {}); }
  async cloudPreview(docId: number, annotations: Annotation[], crop: Rect | null, pad: Padding | null) {
    await this.syncEmoji(annotations);
    return this.inv!<{ url: string; width: number; height: number }>('cloud_preview', { docId, annotations, crop, pad });
  }
  cloudSignIn(email: string, locale: string) { return this.inv!<WireSignIn>('cloud_sign_in', { email, locale }); }
  cloudSignInStatus(request: string) { return this.inv!<WireSignIn>('cloud_sign_in_status', { request }); }
  cloudSignInCode(request: string, code: string) { return this.inv!<WireSignIn>('cloud_sign_in_code', { request, code }); }
  cloudSignInCancel(request: string) { return this.inv!<void>('cloud_sign_in_cancel', { request }); }
  cloudSignOut(forget = false) { return this.inv!<void>('cloud_sign_out', { forget }); }
  cloudDevices() { return this.inv!<unknown>('cloud_devices', {}); }
  cloudDeviceSignOut(id: string) { return this.inv!<void>('cloud_device_sign_out', { id }); }
  cloudDeleteAccount() { return this.inv!<void>('cloud_delete_account', {}); }
  cloudBillingPage(interval: 'month' | 'year' | null, plan?: string | null) { return this.inv!<string>('cloud_billing_page', { interval, plan: plan ?? null }); }
  cloudConfig() { return this.inv!<WireConfig | null>('cloud_config', {}); }
  cloudOpenDocument(id: string, title: string) { return this.inv!<OpenedDocument>('cloud_open_document', { id, title }); }
  cloudWebLink() { return this.inv!<string>('cloud_web_link', {}); }
  onCloudLink(cb: (link: unknown) => void) { return this.listenHere<unknown>('cloud-link', cb); }
  takeCloudLinks() { return this.inv!<unknown[]>('take_cloud_links', {}); }
  async cloudOpenInNewWindow(id: string) { await this.inv!('cloud_open_in_new_window', { id }); }
  async cloudLibraryFolders() { return foldersFromWire(await this.inv!<unknown>('cloud_library_folders', {})); }
  async cloudFolderCreate(name: string, parentId: string | null) { return mustRead(folderFromWire(await this.inv!<unknown>('cloud_folder_create', { name, parentId }))); }
  async cloudFolderRename(id: string, name: string) { return mustRead(folderFromWire(await this.inv!<unknown>('cloud_folder_rename', { id, name }))); }
  async cloudFolderMove(id: string, parentId: string | null) { return mustRead(folderFromWire(await this.inv!<unknown>('cloud_folder_move', { id, parentId }))); }
  cloudFolderDelete(id: string, withPictures: boolean) { return this.inv!<void>('cloud_folder_delete', { id, withPictures }); }
  async cloudLibraryTags() { return tagsFromWire(await this.inv!<unknown>('cloud_library_tags', {})); }
  async cloudTagUpdate(name: string, change: { name?: string; color?: string }) {
    return mustRead(tagFromWire(await this.inv!<unknown>('cloud_tag_update', { name, newName: change.name ?? null, color: change.color ?? null })));
  }
  cloudTagDelete(name: string) { return this.inv!<void>('cloud_tag_delete', { name }); }
  async cloudUpdatePicture(id: string, change: FactsChange) { return mustRead(publicationFromWire(await this.inv!<unknown>('cloud_update_picture', { id, change }))); }
  async cloudBatch(ids: string[], change: FactsChange | { delete: true }) { return batchResultsFromWire(await this.inv!<unknown>('cloud_batch', { ids, change })); }
  cloudSetLanguage(language: string) { return this.inv!<void>('cloud_set_language', { language }); }
  async sharedLinkGet(docKey: string) { return sharedLinkFromWire(await this.inv!<unknown>('shared_link_get', { docKey })); }
  sharedLinkSet(link: SharedLink) { return this.inv!<void>('shared_link_set', { link }); }
  sharedLinkViews(publicationId: string, pageViews: number, rawHits: number) {
    return this.inv!<void>('shared_link_views', { publicationId, pageViews: Math.max(0, Math.floor(pageViews)), rawHits: Math.max(0, Math.floor(rawHits)) });
  }
  sharedLinkForget(publicationId: string) { return this.inv!<void>('shared_link_forget', { publicationId }); }
  setDesktopPicture(path: string) { return this.inv!<void>('set_desktop_picture', { path }); }
  openUrl(url: string) { return this.inv!<void>('open_url', { url }); }
  forkDocument(docId: number, sourcePath: string | null, annotations: Annotation[], crop: Rect | null, name: string, backdrop?: Backdrop | null) {
    return this.inv!<string>('fork_document', { docId, sourcePath, annotations, crop, name, backdrop: backdrop ?? null });
  }
  menuStrings() { return this.inv!<string[]>('menu_strings', {}); }
  setMenuLabels(labels: Record<string, string>) { return this.inv!<void>('set_menu_labels', { labels }); }
  async pickPdfSavePath(defaultName: string) {
    return this.dialog!.save({ defaultPath: defaultName, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  }
  async pickDocumentSavePath(defaultName: string) {
    return this.dialog!.save({ defaultPath: defaultName, filters: [{ name: 'SkitchCraft document', extensions: ['skitchcraft'] }] });
  }
  async fetchFrame(animationId: number, index: number) {
    const r = await fetch(`${this.base}/frame/${animationId}/${index}`);
    if (!r.ok) throw { code: 'io', message: `frame ${index}: HTTP ${r.status}` };
    return r.arrayBuffer();
  }
  async pickFile() {
    const r = await this.dialog!.open({
      multiple: false, directory: false,
      filters: [{ name: 'Images', extensions: IMAGE_EXTENSIONS }],
    });
    return typeof r === 'string' ? r : null;
  }
  async pickFiles() {
    const r = await this.dialog!.open({ multiple: true, directory: false, filters: [{ name: 'Images', extensions: IMAGE_EXTENSIONS }] });
    return Array.isArray(r) ? r : typeof r === 'string' ? [r] : [];
  }
  /** Defined on macOS only (the plugin's panels cannot take files and folders together). */
  pickOpenPaths = isMacPlatform() ? () => this.inv!<string[]>('pick_open_paths', { extensions: IMAGE_EXTENSIONS }) : undefined;
  pickFolderAccess = isMacPlatform()
    ? (folder: string, message: string, prompt: string) => this.inv!<string | null>('pick_folder_access', { folder, message, prompt })
    : undefined;
  async pickFolder() {
    const r = await this.dialog!.open({ multiple: false, directory: true });
    return typeof r === 'string' ? r : null;
  }
  takeInitialPaths() { return this.inv!<string[]>('take_initial_paths', {}); }
  editImage(docId: number, op: EditOp, region?: Rect | null, shape: RegionShape = 'rect') { return this.inv!<EditResult>('edit_image', { docId, op, region: region ?? null, regionShape: region ? shape : null }); }
  editLayer(src: string, op: EditOp) { return this.inv!<LayerEditResult>('edit_layer', { src, op }); }
  detectDocument(docId: number) { return this.inv!<DocumentQuad>('detect_document', { docId }); }
  contentBounds(docId: number) { return this.inv!<Rect | null>('content_bounds', { docId }); }
  editCapabilities() { return this.inv!<EditCapabilities>('edit_capabilities', {}); }
  async cancelEdit() { await this.inv!('cancel_edit', {}); }
  onEditProgress(cb: (p: EditProgress) => void) { return this.listenHere<EditProgress>('edit-progress', cb); }
  // the window is resized by the UI (not natively): the backend makes it resizable while it is in full screen
  toggleFullscreen() { return this.inv!<boolean>('toggle_full_screen', {}); }
  onFullscreenChanged(cb: (on: boolean) => void) { return this.listenHere<boolean>('fullscreen-changed', cb); }

  selftestEnabled() { return this.inv!<boolean>('selftest_enabled', {}); }
  async selftestReport(report: unknown) { await this.inv!('selftest_report', { report }); }
  async pickSavePath(defaultName: string, format?: ExportFormatId) {
    return this.dialog!.save({ defaultPath: defaultName, filters: saveFilters(format) });
  }
  async pickMediaSavePath(defaultName: string, ext: string) {
    return this.dialog!.save({ defaultPath: defaultName, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
  }
  async setSaveFolder(path: string | null) { await this.inv!('set_save_folder', { path }); }
  saveFolderTarget(folder: string, name: string) { return this.inv!<string>('save_folder_target', { folder, name }); }
  async probeMedia(path: string) {
    const ext = path.split('.').pop()?.toLowerCase() ?? '';
    if (!MEDIA_EXTENSIONS.has(ext)) return null;
    return this.inv!<MediaProbe | null>('probe_media', { path });
  }
  async openMedia(path: string): Promise<MediaInfo> {
    const info = await this.inv!<Omit<MediaInfo, 'url'>>('open_media', { path });
    const { convertFileSrc } = await import('@tauri-apps/api/core');
    return { ...info, url: convertFileSrc(path) };
  }
  async saveMedia(path: string, outPath: string, transform: MediaTransform) { await this.inv!('save_media', { path, outPath, transform }); }
  prepareMediaDrag(path: string, transform: MediaTransform) { return this.inv!<DragFile>('prepare_media_drag', { path, transform }); }
  async exportAnimated(sourcePath: string, annotations: Annotation[], crop: Rect | null, outPath: string) {
    await this.syncEmoji(annotations);
    await this.inv!('export_animated', { sourcePath, annotations, crop, outPath });
  }
  async prepareAnimatedDrag(sourcePath: string, annotations: Annotation[], crop: Rect | null, fileName: string) {
    await this.syncEmoji(annotations);
    return this.inv!<DragFile>('prepare_animated_drag', { sourcePath, annotations, crop, fileName });
  }
  transformAnimation(path: string, transform: MediaTransform) { return this.inv!<string>('transform_animation', { path, transform }); }

  // ---- P0 completion
  /** Events emitted to this window only (`emit_to(label)` in Rust). */
  private async listenHere<T>(event: string, cb: (payload: T) => void) {
    const { getCurrentWebviewWindow } = await import('@tauri-apps/api/webviewWindow');
    return getCurrentWebviewWindow().listen<T>(event, (e) => cb(e.payload));
  }
  /** Events emitted to every window (`emit` in Rust). */
  private async listenAll<T>(event: string, cb: (payload: T) => void) {
    const { listen } = await import('@tauri-apps/api/event');
    return listen<T>(event, (e) => cb(e.payload));
  }
  listPaths(paths: string[], sort?: FolderSort) { return this.inv!<FolderListing>('list_paths', { paths, sort }); }
  fileStat(path: string) { return this.inv!<FileStat>('file_stat', { path }); }
  async watchPaths(paths: string[]) { await this.inv!('watch_paths', { paths }); }
  onFsChange(cb: (c: FsChange) => void) { return this.listenHere<FsChange>('fs-change', cb); }
  captureCapabilities() { return this.inv!<CaptureCapabilities>('capture_capabilities', {}); }
  capturePermission() { return this.inv!<CapturePermission>('capture_permission', {}); }
  requestCapturePermission() { return this.inv!<CapturePermission>('request_capture_permission', {}); }
  async openCaptureSettings() { await this.inv!('open_capture_settings', {}); }
  captureScreen(mode: CaptureMode, hideWindow: boolean, delay?: number, systemPicker?: boolean) { return this.inv!<ImageSummary | null>('capture_screen', { mode, hideWindow, delay, systemPicker }); }
  captureAppWindow() { return this.inv!<ImageSummary | null>('capture_app_window', {}); }
  sizableWindows() { return this.inv!<SizableWindow[]>('sizable_windows', {}); }
  captureWindowAtSize(id: number | null, width: number, height: number, restore: boolean, hideWindow: boolean) { return this.inv!<SizedCapture | null>('capture_window_at_size', { id, width, height, restore, hideWindow }); }
  captureScrolling(hideWindow: boolean) { return this.inv!<ScrollCapture | null>('capture_scrolling', { hideWindow }); }
  scrollCaptureInfo() { return this.inv!<ScrollInfo | null>('scroll_capture_info', {}); }
  onScrollProgress(cb: (info: ScrollInfo) => void) { return this.listenHere<ScrollInfo>('scroll-progress', cb); }
  async scrollCaptureDone() { await this.inv!('scroll_capture_done', {}); }
  async screenCount() { const { availableMonitors } = await import('@tauri-apps/api/window'); return (await availableMonitors()).length; }
  async requestResizeAccess() { await this.inv!('request_resize_access', {}); }
  async cancelCapture() { await this.inv!('cancel_capture', {}); }
  recordScreen(mode: CaptureMode, hideWindow: boolean, options: RecordOptions, sized?: SizedRecord) { return this.inv!<string | null>('record_screen', { mode, hideWindow, options, sized: sized ?? null }); }
  studioInfo() { return this.inv!<StudioInfo | null>('studio_info', {}); }
  async studioCamera(show: boolean) { await this.inv!('studio_camera', { show }); }
  async studioDraw(on: boolean) { await this.inv!('studio_draw', { on }); }
  studioBlur(boxes: { x: number; y: number; w: number; h: number }[]) { return this.inv!<boolean>('studio_blur', { boxes }); }
  async studioDrawings(annotations: Annotation[], fading: boolean, going: string[]) { await this.inv!('studio_drawings', { annotations, fading, going }); }
  async studioCameraPicture(jpeg: Uint8Array, l: CameraLook) {
    await this.inv!('studio_camera_picture', jpeg, { headers: {
      'x-age': String(Math.round(l.age)), 'x-full': l.full ? '1' : '0', 'x-ring': String(l.ring), 'x-color': `${l.color.r},${l.color.g},${l.color.b}`,
    } });
  }
  async studioCameraFull(full: boolean) { await this.inv!('studio_camera_full', { full }); }
  async studioAudio(on: boolean) { await this.inv!('studio_audio', { on }); }
  studioAudioInputs() { return this.inv!<AudioInput[]>('studio_audio_inputs', {}); }
  async studioAudioInput(id: string | null) { await this.inv!('studio_audio_input', { id }); }
  async studioSystemAudio(on: boolean) { await this.inv!('studio_system_audio', { on }); }
  async studioPointer(pointer: PointerMode) { await this.inv!('studio_pointer', { pointer }); }
  onStudioPointer(cb: (at: PointerAt) => void) { return this.listenHere<PointerAt>('studio-pointer', cb); }
  onStudioArea(cb: (area: StudioInfo['area']) => void) { return this.listenAll<StudioInfo['area']>('studio-area', cb); }
  recordWindows() { return this.inv!<PickWindow[] | null>('record_windows', {}); }
  regionOffer() { return this.inv!<RegionOffer>('region_offer', {}); }
  async captureRegionAgain() { await this.inv!('capture_region_again', {}); }
  regionMoved(dx: number, dy: number) { return this.inv!<RegionOffer>('region_moved', { dx, dy }); }
  async regionEscape() { await this.inv!('region_escape', {}); }
  onRegionOffer(cb: () => void) { return this.listenAll<null>('region-offer', () => cb()); }
  async regionSwitch() { await this.inv!('region_switch', {}); }
  async regionDragging(on: boolean) { await this.inv!('region_dragging', { on }); }
  onRegionSpace(cb: (down: boolean) => void) { return this.listenAll<boolean>('region-space', cb); }
  async stopRecording() { await this.inv!('stop_recording', {}); }
  async pauseRecording(paused: boolean) { await this.inv!('pause_recording', { paused }); }
  recordStatus() { return this.inv!<RecordState | null>('record_status', {}); }
  onRecordState(cb: (s: RecordState) => void) { return this.listenAll<RecordState>('record-state', cb); }
  async cancelRecording() { await this.inv!('cancel_recording', {}); }
  async recordRegionPicked(rect: PickedRect | null, windowId?: number) { await this.inv!('record_region_picked', { rect, windowId: windowId ?? null }); }
  async recordScreenPicked(chosen: boolean) { await this.inv!('record_screen_picked', { chosen }); }
  onRecordHover(cb: (index: number) => void) { return this.listenAll<number>('record-hover', cb); }
  onRecordPointer(cb: (at: PointerAt) => void) { return this.listenHere<PointerAt>('record-pointer', cb); }
  recordSetup() { return this.inv!<RecordSetup>('record_setup', {}); }
  captureSetup() { return this.inv!<RecordSetup>('capture_setup', {}); }
  pasteImage() { return this.inv!<ImageSummary | null>('paste_image', {}); }
  captureShortcuts() { return this.inv!<ShortcutState>('capture_shortcuts', {}); }
  setCaptureShortcuts(shortcuts: CaptureShortcuts) { return this.inv!<ShortcutState>('set_capture_shortcuts', { shortcuts }); }
  traySettings() { return this.inv!<TraySettings>('tray_settings', {}); }
  setTraySettings(settings: TraySettings) { return this.inv!<TraySettings>('set_tray_settings', { settings }); }
  onCaptureShortcut(cb: (mode: CaptureMode, hideWindow: boolean) => void) { return this.listenHere<{ mode: CaptureMode; hideWindow?: boolean }>('capture-shortcut', (p) => cb(p.mode, !!p.hideWindow)); }
  onRecordShortcut(cb: (mode: CaptureMode) => void) { return this.listenHere<{ mode: CaptureMode }>('record-shortcut', (p) => cb(p.mode)); }
  recentList(limit = 20) { return this.inv!<RecentFile[]>('recent_list', { limit }); }
  async recentAdd(path: string, info: { fileType?: string; width?: number; height?: number } = {}) {
    await this.inv!('recent_add', { path, fileType: info.fileType ?? null, width: info.width ?? null, height: info.height ?? null });
  }
  async recentClear() { await this.inv!('recent_clear', {}); }
  onRecentsChanged(cb: () => void) { return this.listenAll<unknown>('recents-changed', () => cb()); }
  prefGet<T>(key: string) { return this.inv!<T | null>('pref_get', { key }); }
  async prefSet(key: string, value: unknown) { await this.inv!('pref_set', { key, value }); }
  recoveryBegin() { return this.inv!<string>('recovery_begin', {}); }
  async recoverySave(sessionId: string, items: RecoveryItem[]) { await this.inv!('recovery_save', { sessionId, items }); }
  recoveryList() { return this.inv!<RecoverySession[]>('recovery_list', {}); }
  recoveryRestore(sessionId: string) { return this.inv!<RecoveredItem[]>('recovery_restore', { sessionId }); }
  async recoveryDiscard(sessionId: string) { await this.inv!('recovery_discard', { sessionId }); }
  recoveryRelease(sessionId: string) { return this.inv!<RecoverySession | null>('recovery_release', { sessionId }); }
  async newWindow(paths: string[] = []) { await this.inv!('new_window', { paths }); }
  async setWindowDirty(count: number) { await this.inv!('set_window_dirty', { count }); }
  async confirmQuit() { await this.inv!('confirm_quit', {}); }
  onOpenPaths(cb: (paths: string[]) => void) { return this.listenHere<{ paths: string[] }>('open-paths', (p) => cb(p.paths)); }
  uiReady() { return this.inv!<string[]>('ui_ready', {}); }
  onMenuCommand(cb: (id: string) => void) { return this.listenHere<{ id: string }>('menu-command', (p) => cb(p.id)); }
  diagnostics() { return this.inv!<string>('diagnostics', {}); }
  takeCrashReport() { return this.inv!<string | null>('take_crash_report', {}); }
  logPath() { return this.inv!<string>('log_path', {}); }
  async logUiError(message: string) { await this.inv!('log_ui_error', { message }); }
  siteCheck() { return this.inv!<string>('site_check', {}); }
  async feedbackImage(docId: number, annotations: Annotation[], crop: Rect | null, pad: Padding | null) {
    await this.syncEmoji(annotations);
    return this.inv!<string>('feedback_image', { docId, annotations, crop, pad });
  }
  updateSupported() { return this.inv!<boolean>('update_supported', {}); }
  distribution() { return this.inv!<Distribution>('distribution_channel', {}); }
  requestStoreReview(fromMenu: boolean) { return this.inv!<'page' | 'prompt'>('request_store_review', { fromMenu }); }
  updateCheck() { return this.inv!<UpdateInfo | null>('update_check', {}); }
  async updateInstall() { await this.inv!('update_install', {}); }
  onUpdateProgress(cb: (p: UpdateProgress) => void) { return this.listenAll<UpdateProgress>('update-progress', cb); }
  onQuitRequested(cb: (unsaved: number) => void) { return this.listenHere<{ unsaved: number }>('quit-requested', (p) => cb(p.unsaved)); }
  async onCloseRequested(cb: () => Promise<boolean>) {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    return getCurrentWindow().onCloseRequested(async (e) => { if (!(await cb())) e.preventDefault(); });
  }
  async closeWindow() {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().destroy();
  }
  async setWindowTitle(title: string) {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().setTitle(title);
  }
}

/** Test hook: drive host events of the browser mock (`window.__scMock.emit('menu-command', 'file.save')`). */
declare global { interface Window { __scMock?: { emit(event: string, payload: unknown): void } } }

export async function createBackend(): Promise<Backend> {
  if (isTauri()) { const b = new TauriBackend(); await b.init(); return b; }
  const { MockBackend } = await import('./backendMock');
  const mock = new MockBackend();
  window.__scMock = { emit: (event, payload) => mock.emit(event, payload) };
  return mock;
}
