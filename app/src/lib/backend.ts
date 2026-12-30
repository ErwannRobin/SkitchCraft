import type { Backdrop, TextLine, FaceBox, CodeHit, PdfPageSpec, PdfSaveNotes, OpenedDocument, AnimationInfo,
  EngineStats, ExportReport, CopyReport, FolderListing, ImageSummary, Annotation, LevelInfo, Rect, RegionShape,
  DocumentQuad, EditCapabilities, EditOp, EditProgress, EditResult,
  ExportOptions, ExportFormatId, ImageLayerData, LayerEditResult, Padding, CaptureCapabilities, CaptureMode, RecordOptions, RecordState, StudioInfo, AudioInput, PointerAt, PointerMode, CapturePermission, SizableWindow, ScreenCapture, ScrollCapture, ScrollInfo, SizedCapture, PickedRect, PickWindow, RegionOffer, RecordSetup, CaptureShortcuts, ShortcutState, TraySettings,
  RecentFile, RecoveryItem, RecoverySession, RecoveredItem, FileStat, FsChange, FolderSort, FolderEntry, ImageMetadata,
  MediaInfo, MediaProbe, MediaTransform, UpdateInfo, UpdateProgress, Distribution,
} from './types';
import { sharedLinkFromWire, type SharedLink } from '../cloud/sharedChipModel';
import { mockEditDims, type EditFailure } from '../edit/editDims';
import { pendingNativeEmoji, resetNativeEmoji } from './nativeEmoji';
import { insetQuad } from '../edit/geometry';
import { isMacPlatform } from './shortcuts';
import { moveInside } from '../record/region';
import { t } from '../i18n';
import { annotationsOnly, applyEdit, canvas, findContent, flatSize, flatten, encode, pictureIn, regionCanvas, sizeOf, skitchcraftDocument, toBlob, type Picture } from './web/canvas';
import { DOCUMENT_VERSION, NEWER_DOCUMENT, documentBackdrop } from '../backdrop/backdrop';
import { NO_METADATA, parseExif } from './web/exif';
import { SAVED_FOLDER, mimeOf, pickOpenHandles, pickSavePath as pickWebSavePath, rememberHandle, writeFile, writtenFile } from './web/files';
import { readZip } from './web/zip';
import { batchResultsFromWire, folderFromWire, foldersFromWire, listPageFromWire, publicationFromWire, publicationsFromWire, tagFromWire, tagsFromWire, type CloudBackend, type FactsChange, type ListPageQuery, type Published, type UploadProgress, uploadProgressFromWire, type Sidecar, type WireAccount, type WireConfig, type WireSignIn } from './cloud';

/** A system sharing service for a picture: its title (what `shareFile` takes) and its icon as a PNG data URL. */
/** A sized capture or recording: the window `id` of `sizableWindows` (null: the window the user clicks), made `width` x `height` pixels of video (`record_screen`'s `sized`). */
export interface SizedRecord { id: number | null; width: number; height: number; restore: boolean }

export interface ShareService { title: string; icon: string | null }
/** A cloud provider's local folder: saving there uploads the file. */
export interface CloudFolder { id: string; name: string; path: string; icon: string | null }

/** Release notes of the mock's update. */
const MOCK_NOTES = `- ✨ Blur faces in one click
  Select a face and press B: it is hidden before you share the picture.
- ⚡ PDFs open twice as fast
  Large PDFs show their first page at once; the others load while you read.
- 🐛 Fixed: arrows were hard to see on dark pictures`;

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
  captureScreen(mode: CaptureMode, hideWindow: boolean, delay?: number, systemPicker?: boolean): Promise<ScreenCapture | null>;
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
/** Unsaved sessions the mock offers at startup (like the host); older orphans are deleted. */
const RECOVERY_LISTED = 10;
interface MockSession { owner: string; createdMs: number; updatedMs: number; items: RecoveryItem[] }
const mockSessionInfo = (id: string, s: MockSession): RecoverySession => ({
  id, createdMs: s.createdMs, updatedMs: s.updatedMs,
  items: s.items.map((i) => ({ key: i.key, sourcePath: i.sourcePath, fileName: i.fileName, annotationCount: i.annotations.length, edited: i.imageDocId != null, sourceMissing: false, sourceChanged: false })),
});

class TauriBackend implements Backend {
  readonly isMock = false;
  private base = '';
  private inv?: typeof import('@tauri-apps/api/core').invoke;
  private dialog?: typeof import('@tauri-apps/plugin-dialog');

  async init() {
    const core = await import('@tauri-apps/api/core');
    this.inv = core.invoke;
    this.base = core.convertFileSrc('', 'sc').replace(/\/$/, '');
    this.dialog = await import('@tauri-apps/plugin-dialog');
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
  captureScreen(mode: CaptureMode, hideWindow: boolean, delay?: number, systemPicker?: boolean) { return this.inv!<ScreenCapture | null>('capture_screen', { mode, hideWindow, delay, systemPicker }); }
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

// ---------------------------------------------------------------- mock

const MOCK_W = 20000, MOCK_H = 15000, T = 512;
/** The sample video of the browser mock (app/public/mock/sample.mp4). */
const MOCK_VIDEO_W = 640, MOCK_VIDEO_H = 360;
const TINTS = ['#3b82f6', '#22c55e', '#eab308', '#f97316', '#ef4444', '#a855f7', '#14b8a6', '#ec4899'];

function mockLevels(width: number, height: number): LevelInfo[] {
  const out: LevelInfo[] = [];
  let w = width, h = height;
  for (;;) {
    out.push({ width: w, height: h, cols: Math.ceil(w / T), rows: Math.ceil(h / T) });
    if (w <= T && h <= T) break;
    w = Math.ceil(w / 2); h = Math.ceil(h / 2);
  }
  return out;
}

/**
 * `?showcase=<url>`: a JSON manifest of real sample pictures (and editable documents made of them) that the mock shows
 * instead of its synthetic tiles and folder. Used to take the README screenshots (scripts/screenshots).
 */
interface ShowcaseManifest {
  folder?: string;
  /** The folder's files, in order; `url` is a picture (or a PDF, read through `?pdf=`) the page can fetch. */
  files: { name: string; url: string }[];
  /** `.skitchcraft` documents: the picture they hold (a name from `files`) and their objects. */
  documents?: Record<string, { source: string; annotations: Annotation[]; crop?: Rect | null }>;
  /** Paths listed as recent files in a browser that has none yet (the online demo's welcome screen). */
  recent?: string[];
}
interface Showcase { manifest: ShowcaseManifest; folder: string; pictures: Map<string, HTMLImageElement> }
let showcaseLoad: Promise<Showcase | null> | null = null;
/** Whether the page was opened with a showcase (the online demo): known at once, without loading it. */
const showcaseRequested = () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('showcase');
function loadShowcase(): Promise<Showcase | null> {
  showcaseLoad ??= (async () => {
    const url = new URLSearchParams(window.location.search).get('showcase');
    if (!url) return null;
    const manifest = await (await fetch(url)).json() as ShowcaseManifest;
    const pictures = new Map<string, HTMLImageElement>();
    await Promise.all(manifest.files.filter((f) => !/\.pdf$/i.test(f.name)).map(async (f) => {
      const img = new Image(); img.src = new URL(f.url, new URL(url, window.location.href)).href;
      await img.decode(); pictures.set(f.name, img);
    }));
    return { manifest, folder: manifest.folder ?? '/mock/photos', pictures };
  })();
  return showcaseLoad;
}
const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;

/** Files the visitor dropped on the page (browser mock, e.g. the online demo): read in the browser, never uploaded. */
const DROPPED_FOLDER = '/Dropped files';
const DROPPED_LISTING = 3;
const droppedFiles = new Map<string, { file: File; picture?: HTMLImageElement }>();
/** A picture the browser can show: by its type, or by its name when the browser gives no type. */
const PICTURE_NAME = /\.(png|jpe?g|webp|bmp|gif|avif|heic|heif|svg|ico)$/i;
const isPicture = (file: File) => file.type ? file.type.startsWith('image/') && file.type !== 'image/openraster' : PICTURE_NAME.test(file.name);
const VIDEO_NAME = /\.(mp4|m4v|mov|webm|ogv|mkv)$/i;
const isVideo = (file: File) => file.type.startsWith('video/') || VIDEO_NAME.test(file.name);
/** What the file chooser and the open dialog offer. */
const OPEN_ACCEPT: Record<string, string[]> = {
  'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif', '.svg'], 'application/pdf': ['.pdf'],
  'video/*': ['.mp4', '.m4v', '.mov', '.webm'], 'application/octet-stream': ['.skitchcraft', '.ora'],
};
/** The picture's pixels, decoded by the browser; null when it cannot show this format. */
async function decodePicture(file: Blob): Promise<HTMLImageElement | null> {
  const picture = new Image();
  picture.src = URL.createObjectURL(file);
  try { await picture.decode(); return picture; } catch { URL.revokeObjectURL(picture.src); return null; }
}
/** A canvas as a picture element (thumbnails and the file list show pictures by their address). */
async function pictureOf(c: HTMLCanvasElement): Promise<{ file: Blob; picture: HTMLImageElement }> {
  const file = await toBlob(c);
  return { file, picture: (await decodePicture(file))! };
}
function pictureLayer(picture: Picture): ImageLayerData {
  const { width, height } = sizeOf(picture);
  const { c, g } = canvas(width, height);
  g.drawImage(picture, 0, 0);
  return { dataUrl: c.toDataURL('image/png'), width: c.width, height: c.height };
}
/** Browser copy: the annotated picture written to the clipboard as a PNG. The clipboard item is made at once, while
 *  the click or key that asked for it still counts (Safari requires it). */
async function copyInBrowser(picture: Picture, crop: Rect | null, pad: Padding | null, annotations: boolean): Promise<CopyReport> {
  const started = performance.now();
  const warnings: string[] = [];
  const flat = flatten(picture, crop, pad, annotations, warnings);
  const png = flat.then((c) => toBlob(c));
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
  const c = await flat;
  return { width: c.width, height: c.height, renderMs: Math.round(performance.now() - started), redactionsVerified: true, warnings };
}
const canWriteClipboard = () => typeof ClipboardItem !== 'undefined' && 'write' in (navigator.clipboard ?? {});
/** Whether the page runs as the online demo (`?showcase=`): the browser stands in for the computer (files, screen,
 *  sharing) instead of the development mock's stand-ins. Known at once, without loading the showcase. */
const webHost = () => showcaseRequested();
const unavailable = (message: string) => ({ code: 'unavailable', message });
const hasDisplayMedia = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia;
/** One frame of a screen, window or tab the visitor picks in the browser's dialog; null when they dismiss it. */
async function grabScreen(constraints: DisplayMediaStreamOptions): Promise<HTMLCanvasElement | null> {
  if (!hasDisplayMedia()) throw unavailable('This browser cannot capture the screen');
  let stream: MediaStream;
  try { stream = await navigator.mediaDevices.getDisplayMedia(constraints); }
  catch (e) { if ((e as DOMException)?.name === 'NotAllowedError' || (e as DOMException)?.name === 'AbortError') return null; throw unavailable(String((e as Error)?.message ?? e)); }
  try {
    const video = document.createElement('video');
    video.muted = true; video.srcObject = stream;
    await video.play();
    // the first frames can still show the browser's own sharing dialog
    await sleep(350);
    const { c, g } = canvas(video.videoWidth, video.videoHeight);
    g.drawImage(video, 0, 0);
    return c;
  } finally { stream.getTracks().forEach((tr) => tr.stop()); }
}
/** Text lines found by the browser's text detector (Chrome with its experimental web features); none elsewhere. */
async function detectText(p: Picture): Promise<TextLine[]> {
  type Found = { rawValue: string; boundingBox: DOMRectReadOnly };
  const Detector = (window as unknown as { TextDetector?: new () => { detect(s: CanvasImageSource): Promise<Found[]> } }).TextDetector;
  if (!Detector) return [];
  try {
    return (await new Detector().detect(p)).filter((f) => f.rawValue.trim()).map(({ rawValue, boundingBox: b }) => {
      // the detector gives lines: their words share the width by their length
      const text = rawValue.trim().replace(/\s+/g, ' '), per = b.width / text.length;
      let at = b.x;
      const words = text.split(' ').map((w) => { const o = { text: w, x: at, y: b.y, w: w.length * per, h: b.height }; at += (w.length + 1) * per; return o; });
      return { text, x: b.x, y: b.y, w: b.width, h: b.height, words, approx: true };
    });
  } catch { return []; }
}
/** Codes found by the browser's barcode detector (Chrome, Edge, Safari 17+ on some systems); none elsewhere. */
async function detectCodes(p: Picture): Promise<CodeHit[]> {
  type Found = { rawValue: string; format: string; boundingBox: DOMRectReadOnly };
  const Detector = (window as unknown as { BarcodeDetector?: new () => { detect(s: CanvasImageSource): Promise<Found[]> } }).BarcodeDetector;
  if (!Detector) return [];
  const names: Record<string, string> = {
    qr_code: 'QR code', data_matrix: 'Data Matrix', aztec: 'Aztec', pdf417: 'PDF417', ean_13: 'EAN-13', ean_8: 'EAN-8',
    upc_a: 'UPC-A', upc_e: 'UPC-E', code_128: 'Code 128', code_39: 'Code 39', code_93: 'Code 93', codabar: 'Codabar', itf: 'ITF',
  };
  try {
    return (await new Detector().detect(p)).filter((f) => f.rawValue)
      .map(({ rawValue, format, boundingBox: b }) => ({ text: rawValue, format: names[format] ?? format, x: b.x, y: b.y, w: b.width, h: b.height }))
      .sort((a, b) => a.y - b.y || a.x - b.x);
  } catch { return []; }
}
const droppedPdf = (path: string) => droppedFiles.get(path)
  ?? [...droppedFiles].find(([p]) => /\.pdf$/i.test(p) && path.startsWith(`${p.replace(/\.pdf$/i, '')} p`))?.[1];

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((res, rej) => {
    const t = setTimeout(res, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('aborted', 'AbortError')); });
  });

class MockBackend implements Backend {
  readonly isMock = true;
  /** Each open picture; `picture` holds its real pixels (the online demo, dropped files, edits of them). A picture that
   * is opened gets an id of its own, as from the engine: what is kept by id (tiles, previews) is of that picture only.
   * The entry 1 is the picture shown for an id that is not known. */
  private docs = new Map<number, { width: number; height: number; levels: LevelInfo[]; fileName: string; picture?: Picture }>([[1, { width: MOCK_W, height: MOCK_H, levels: mockLevels(MOCK_W, MOCK_H), fileName: 'mock.jpg' }]]);
  private nextDocId = 2;
  private running: { timer: ReturnType<typeof setInterval>; reject(e: unknown): void } | null = null;
  private progressListeners = new Set<(p: EditProgress) => void>();
  private served = 0;
  private thumbs = new Map<number, string>();
  private canvas = document.createElement('canvas');
  private showcase: Showcase | null = null;

  async openImage(path: string): Promise<ImageSummary> {
    await sleep(30);
    const name = path.split(/[\\/]/).pop() || 'mock.jpg';
    const show = this.showcase = await loadShowcase();
    const own = droppedFiles.get(path);
    const picture = own?.picture ?? show?.pictures.get(name);
    const docId = this.nextDocId++;
    if (picture) {
      const d = { fileName: name, picture, width: picture.naturalWidth, height: picture.naturalHeight, levels: mockLevels(picture.naturalWidth, picture.naturalHeight) };
      this.docs.set(docId, d);
      const format = (own?.file.type.startsWith('image/') ? own.file.type.slice(6).replace('svg+xml', 'svg') : name.split('.').pop()?.toLowerCase()) || 'png';
      return {
        docId, path, fileName: name, format: format === 'jpg' ? 'jpeg' : format, fileSize: own?.file.size ?? await this.showcaseSize(name), width: d.width, height: d.height,
        tileSize: T, levels: d.levels, exifOrientation: 1, iccProfile: 'sRGB IEC61966-2.1', colorConverted: false,
        sourceBitDepth: 8, hasAlpha: /png|webp|gif|svg|avif/.test(format), timings: { decodeMs: 0, orientMs: 0, colorMs: 0, pyramidMs: 0, totalMs: 0 },
        memoryBytes: d.width * d.height * 4, fromCache: false,
      };
    }
    // a page of the mock PDF (see writePdfPage) is the size its pdf.js picture has (612 x 792 points at 2400 px / 792 pt)
    const isVideo = /\.(mp4|m4v|mov)$/i.test(name);
    const [w, h] = isVideo ? [MOCK_VIDEO_W, MOCK_VIDEO_H] : /p\d{4}\.png$/.test(name) ? [1854, 2400] : [MOCK_W, MOCK_H];
    const d = { width: w, height: h, levels: mockLevels(w, h), fileName: name };
    this.docs.set(docId, d);
    return {
      docId, path, fileName: name, format: isVideo ? name.split('.').pop()!.toLowerCase() : 'jpeg', fileSize: isVideo ? 180_000 : 48_000_000, width: w, height: h,
      tileSize: T, levels: d.levels, exifOrientation: 1, iccProfile: 'Display P3', colorConverted: true,
      sourceBitDepth: 8, hasAlpha: false,
      timings: { decodeMs: 412.3, orientMs: 0, colorMs: 88.1, pyramidMs: 231.7, totalMs: 740.2 },
      memoryBytes: 1_600_000_000, fromCache: false,
    };
  }
  async closeImage() {}
  /** Sizes of the showcase's files (asked once from the server). */
  private sizes = new Map<string, Promise<number>>();
  private showcaseSize(name: string): Promise<number> {
    const show = this.showcase, f = show?.manifest.files.find((x) => x.name === name);
    if (!f) return Promise.resolve(0);
    let s = this.sizes.get(name);
    if (!s) {
      s = this.showcaseBytes(name).then((b) => b?.length ?? 0, () => 0);
      this.sizes.set(name, s);
    }
    return s;
  }
  /** The bytes of a showcase file (fetched again: the browser cache answers). */
  private async showcaseBytes(name: string): Promise<Uint8Array | null> {
    const url = new URLSearchParams(window.location.search).get('showcase');
    const f = (await loadShowcase())?.manifest.files.find((x) => x.name === name);
    if (!url || !f) return null;
    return new Uint8Array(await (await fetch(new URL(f.url, new URL(url, window.location.href)))).arrayBuffer());
  }
  /** The bytes of a file the page can read (dropped, opened, or in the showcase); null for the mock's own. */
  private async fileBytes(path: string): Promise<Uint8Array | null> {
    const own = droppedFiles.get(path);
    if (own) return new Uint8Array(await own.file.arrayBuffer());
    const show = await loadShowcase();
    return show && path.startsWith(`${show.folder}/`) ? this.showcaseBytes(baseName(path)) : null;
  }
  async listFolder(path: string, sort: FolderSort = 'name'): Promise<FolderListing> {
    if (path === DROPPED_FOLDER || path.startsWith(`${DROPPED_FOLDER}/`)) {
      const entries: FolderEntry[] = [...droppedFiles].map(([p, { file }]) => ({ path: p, name: file.name, size: file.size, modifiedMs: file.lastModified }));
      const idx = entries.findIndex((e) => e.path === path);
      return { listingId: DROPPED_LISTING, folder: DROPPED_FOLDER, entries, selectedIndex: idx >= 0 ? idx : null };
    }
    const show = this.showcase = await loadShowcase();
    if (show) {
      const entries: FolderEntry[] = show.manifest.files.map((f, i) => ({ path: `${show.folder}/${f.name}`, name: f.name, size: 1_200_000 + i * 310_000, modifiedMs: 1_790_000_000_000 - i * 3_600_000 }));
      const idx = entries.findIndex((e) => e.name === baseName(path));
      return { listingId: 1, folder: show.folder, entries, selectedIndex: idx >= 0 ? idx : null };
    }
    const dimsOf = (i: number) => ({ width: 4000 + ((i * 37) % 9) * 500, height: 3000 + ((i * 53) % 7) * 400 });
    let entries = Array.from({ length: 300 }, (_, i) => ({
      path: `/mock/photos/IMG_${String(i + 1).padStart(4, '0')}.jpg`,
      name: `IMG_${String(i + 1).padStart(4, '0')}.jpg`, size: 3_000_000 + ((i * 7919) % 300) * 10_000, modifiedMs: 1_700_000_000_000 - ((i * 104_729) % 300) * 60_000,
      ...(sort === 'dimensions' ? dimsOf(i) : {}),
    }));
    // two documents among the pictures: a two-page PDF and a one-page PDF (the mock PDF reader serves both)
    entries.splice(1, 0, ...[['Report.pdf', 480_000], ['Single page.pdf', 120_000]].map(([name, size], k) => ({
      path: `/mock/photos/${name}`, name: name as string, size: size as number, modifiedMs: 1_700_000_000_000 - (k + 1) * 3_600_000, ...(sort === 'dimensions' ? { width: 612, height: 792 } : {}),
    })));
    if (sort === 'size') entries = [...entries].sort((a, b) => a.size - b.size || a.name.localeCompare(b.name));
    else if (sort === 'modified') entries = [...entries].sort((a, b) => a.modifiedMs - b.modifiedMs || a.name.localeCompare(b.name));
    else if (sort === 'dimensions') entries = [...entries].sort((a, b) => (a.width! * a.height!) - (b.width! * b.height!) || a.name.localeCompare(b.name));
    const folder = path.endsWith('.jpg') ? path.slice(0, path.lastIndexOf('/')) : path;
    const idx = entries.findIndex((e) => e.path === path);
    return { listingId: 1, folder: folder || '/mock/photos', entries, selectedIndex: idx >= 0 ? idx : path.endsWith('.jpg') ? 0 : null };
  }
  async imageMetadata(path: string): Promise<ImageMetadata> {
    await sleep(40);
    const none: ImageMetadata = { cameraMake: null, cameraModel: null, lens: null, exposureTime: null, fNumber: null, iso: null, focalLengthMm: null, focalLength35mm: null, exposureBiasEv: null, flash: null, whiteBalance: null, dateTaken: null, orientation: null, gps: null, software: null, artist: null, copyright: null, description: null, dpi: null, entries: [] };
    if (!/^\/mock\/photos\/IMG_\d+\.jpg$/.test(path)) {
      const bytes = await this.fileBytes(path).catch(() => null);
      return bytes ? parseExif(bytes) : NO_METADATA;
    }
    return {
      ...none, cameraMake: 'Mockon', cameraModel: 'M-1', lens: 'Mock 24-70mm f/2.8', exposureTime: '1/125 s', fNumber: 2.8, iso: 200,
      focalLengthMm: 50, focalLength35mm: 75, exposureBiasEv: -0.3, flash: 'Did not fire', whiteBalance: 'Auto', dateTaken: '2026-07-14T18:32:05+02:00',
      orientation: 1, gps: { latitude: 48.8584, longitude: 2.2945, altitudeM: 35 }, software: 'Mock 1.0', dpi: [300, 300],
      entries: [{ group: 'Image', tag: 'Make', value: 'Mockon' }, { group: 'Image', tag: 'Model', value: 'M-1' }, { group: 'Photo', tag: 'ExposureTime', value: '1/125' }, { group: 'GPS', tag: 'GPSLatitude', value: '48 deg 51 min 30 sec' }],
    };
  }
  async preloadImages() {}
  copyFlattened(docId: number, a: Annotation[], crop?: Rect | null, pad?: Padding | null): Promise<CopyReport> {
    // a real picture (the online demo): the picture and the annotations as shown, on the browser's clipboard
    const picture = this.docs.get(docId)?.picture;
    if (picture && canWriteClipboard()) return copyInBrowser(picture, crop ?? null, pad ?? null, a.length > 0);
    return this.copyStandIn(crop);
  }
  private async copyStandIn(crop?: Rect | null): Promise<CopyReport> {
    await sleep(80);
    return { width: crop ? Math.round(crop.width) : MOCK_W, height: crop ? Math.round(crop.height) : MOCK_H, renderMs: 40, redactionsVerified: true, warnings: ['mock copy: clipboard untouched'] };
  }
  async estimateExport(docId: number, a: Annotation[], crop: Rect | null, options: ExportOptions, pad?: Padding | null): Promise<number> {
    const picture = this.docs.get(docId)?.picture;
    if (picture) {
      // a reduced copy encoded, its size scaled up (as the desktop app estimates); BMP and TIFF are exact
      const flat = await flatten(picture, crop, pad ?? null, a.length > 0);
      const area = flat.width * flat.height;
      if (options.format === 'bmp') return 54 + Math.ceil(flat.width * 3 / 4) * 4 * flat.height;
      if (options.format === 'tiff') return 154 + area * 4;
      const k = Math.min(1, 1024 / Math.max(flat.width, flat.height));
      const { c, g } = canvas(flat.width * k, flat.height * k);
      g.drawImage(flat, 0, 0, c.width, c.height);
      const { blob } = await encode(c, options.format === 'ora' ? { format: 'png' } : options).catch(() => ({ blob: new Blob() }));
      const bytes = blob.size * area / (c.width * c.height);
      return Math.round(options.format === 'ora' ? bytes * (a.length ? 2.2 : 2.1) : bytes);
    }
    await sleep(60);
    const w = (crop ? crop.width : MOCK_W + (pad ? pad.left + pad.right : 0)), h = (crop ? crop.height : MOCK_H + (pad ? pad.top + pad.bottom : 0));
    const bpp: Record<string, number> = { png: options.compress ? 0.4 : 1.6, jpeg: 0.25 + (options.quality ?? 90) / 100, webp: options.lossless ? 1.2 : 0.4, tiff: 4, bmp: 3, ora: 1.8 };
    return Math.round(w * h * (bpp[options.format] ?? 1.5));
  }
  async clipboardImageLayer(): Promise<ImageLayerData | null> {
    await sleep(40);
    const real = await this.browserClipboardPicture();
    if (real) return pictureLayer(real.picture);
    // the online demo (showcase) pastes only what the visitor copied; the development mock has a stand-in
    return this.store.get('clipboardEmpty', false) || await loadShowcase() ? null : mockLayer(640, 400);
  }
  /** Mock: set `localStorage['sc.mock.clipboardFiles'] = '["/a/b.png"]'` to paste copied files. */
  async clipboardFiles(): Promise<string[]> { return this.store.get<string[]>('clipboardFiles', []); }
  async imageFileLayer(path: string): Promise<ImageLayerData | null> {
    await sleep(40);
    const own = droppedFiles.get(path)?.picture;
    if (own) return pictureLayer(own);
    return /\.(png|jpe?g|webp|gif|bmp|tiff?|svgz?|ora)$/i.test(path) ? mockLayer(480, 320) : null;
  }
  async regionImage(docId: number, rect: Rect, shape?: RegionShape): Promise<ImageLayerData> {
    const picture = this.docs.get(docId)?.picture;
    if (picture) return pictureLayer(regionCanvas(picture, rect, shape));
    await sleep(30); return mockLayer(Math.max(1, Math.round(rect.width)), Math.max(1, Math.round(rect.height)));
  }
  async copyRegion(docId: number, rect: Rect, shape?: RegionShape): Promise<void> {
    const picture = this.docs.get(docId)?.picture;
    if (picture && canWriteClipboard()) {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': toBlob(regionCanvas(picture, rect, shape)) })]);
      return;
    }
    await sleep(30);
  }
  private clipText: string | null = null;
  async writeClipboardText(text: string): Promise<void> {
    this.clipText = text;
    await navigator.clipboard?.writeText(text).catch(() => {});
  }
  async readClipboardText(): Promise<string | null> {
    try { const s = await navigator.clipboard?.readText(); if (s != null) return s || null; } catch { /* not allowed: the page's own */ }
    return this.clipText;
  }
  async newBlankDocument(width: number, height: number, background: 'white' | 'transparent' = 'white'): Promise<ImageSummary> {
    const { c, g } = canvas(width, height);
    if (background === 'white') { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
    return this.newDoc(`SkitchCraft-${this.stamp()}`, width, height, c, background === 'transparent');
  }
  /** The picture with its annotations (or without, when there are none), and its OpenRaster layers. */
  private async rendered(picture: Picture, a: Annotation[], crop: Rect | null, pad: Padding | null) {
    // what the annotation layer could not draw as on a complete page (stamp icons that do not load)
    const warnings: string[] = [];
    const flat = await flatten(picture, crop, pad, a.length > 0, warnings);
    const m = pad ?? { left: 0, top: 0 };
    const ox = crop ? -crop.x : m.left, oy = crop ? -crop.y : m.top;
    // with a backdrop the background layer is the picture on it, and the annotations are moved and cut like the picture
    const background = await flatten(picture, crop, pad, false);
    const inner = flatSize(picture, crop, pad);
    const annotations = a.length ? await annotationsOnly(inner.width, inner.height, ox, oy, pad?.backdrop, pictureIn(picture, crop, pad)) : null;
    return { flat, layers: { background, annotations }, warnings };
  }
  async exportFlattened(docId: number, a: Annotation[], outPath: string, crop?: Rect | null, options?: ExportOptions, pad?: Padding | null): Promise<ExportReport> {
    const picture = this.docs.get(docId)?.picture;
    if (picture) {
      const started = performance.now();
      const ext = outPath.split('.').pop()?.toLowerCase() ?? 'png';
      const opts: ExportOptions = options ?? { format: ext === 'jpg' || ext === 'jpeg' ? 'jpeg' : ext === 'tif' ? 'tiff' : (['png', 'webp', 'tiff', 'bmp', 'ora'].includes(ext) ? ext : 'png') as ExportOptions['format'], quality: 90 };
      const { flat, layers, warnings: drawn } = await this.rendered(picture, a, crop ?? null, pad ?? null);
      const rendered = performance.now();
      const { blob, warnings: written } = await encode(flat, opts, layers);
      const warnings = [...drawn, ...written];
      const encoded = performance.now();
      await writeFile(outPath, blob);
      await this.replaced(outPath, blob);
      return { outPath, width: flat.width, height: flat.height, renderMs: Math.round(rendered - started), encodeMs: Math.round(encoded - rendered), bytes: blob.size,
        redactionsVerified: true, warnings };
    }
    await sleep(120);
    return { outPath, width: crop ? Math.round(crop.width) : MOCK_W, height: crop ? Math.round(crop.height) : MOCK_H, renderMs: 84.2, encodeMs: 910.5, bytes: 31_000_000,
      redactionsVerified: a.every((x) => x.kind !== 'redaction') || true, warnings: ['mock export: nothing written'] };
  }
  async engineStats(): Promise<EngineStats> {
    return { openImages: 1, residentBytes: 1_600_000_000, budgetBytes: 1_610_612_736,
      tilesServed: this.served, avgTileMs: 10, thumbsServed: this.thumbs.size, avgThumbMs: 1 };
  }
  async fetchTile(docId: number, level: number, col: number, row: number, signal?: AbortSignal) {
    await sleep(10, signal);
    const doc = this.docs.get(docId) ?? this.docs.get(1)!;
    const lv = doc.levels[level];
    const w = Math.min(T, lv.width - col * T), h = Math.min(T, lv.height - row * T);
    const c = this.canvas; c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    const s = 2 ** level; // level px -> image px
    if (doc.picture) {
      g.imageSmoothingQuality = 'high';
      g.drawImage(doc.picture, col * T * s, row * T * s, w * s, h * s, 0, 0, w, h);
      this.served++;
      return g.getImageData(0, 0, w, h).data.buffer.slice(0) as ArrayBuffer;
    }
    const grad = g.createLinearGradient(-col * T, -row * T, (doc.width / s) - col * T, (doc.height / s) - row * T);
    grad.addColorStop(0, '#1e293b'); grad.addColorStop(1, '#e2e8f0');
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
    g.globalAlpha = 0.28; g.fillStyle = TINTS[(level + docId - 1) % TINTS.length]; g.fillRect(0, 0, w, h); g.globalAlpha = 1;
    // 1000 image px grid
    const step = 1000 / s;
    g.lineWidth = Math.max(1, 3 / s * 2); g.strokeStyle = 'rgba(255,255,255,0.8)';
    g.beginPath();
    for (let x = Math.ceil((col * T) / step) * step; x < col * T + w; x += step) { g.moveTo(x - col * T, 0); g.lineTo(x - col * T, h); }
    for (let y = Math.ceil((row * T) / step) * step; y < row * T + h; y += step) { g.moveTo(0, y - row * T); g.lineTo(w, y - row * T); }
    g.stroke();
    // tile border + label
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1; g.strokeRect(0.5, 0.5, w - 1, h - 1);
    g.fillStyle = 'rgba(0,0,0,0.7)'; g.font = '12px sans-serif';
    g.fillText(`L${level} ${col},${row}`, 6, 16);
    this.served++;
    return g.getImageData(0, 0, w, h).data.buffer.slice(0) as ArrayBuffer;
  }
  thumbUrl(listingId: number, index: number) {
    if (listingId === DROPPED_LISTING) {
      const own = [...droppedFiles.values()][index];
      if (own?.picture) return own.picture.src;
    }
    if (this.showcase || listingId === DROPPED_LISTING) {
      // the folder's own pictures; any other listing (a PDF's pages) gets a plain page of text lines
      const shown = listingId === 1 && this.showcase ? this.showcase.manifest.files[index] : null;
      if (shown) return this.showcase?.pictures.get(shown.name)?.src ?? '';
      const c = document.createElement('canvas'); c.width = 186; c.height = 240;
      const g = c.getContext('2d')!;
      g.fillStyle = '#fff'; g.fillRect(0, 0, 186, 240); g.fillStyle = '#c9ccd3';
      for (let y = 30, k = 0; y < 210; y += 9, k++) g.fillRect(22, y, k % 6 === 5 ? 80 : 142, 3);
      return c.toDataURL('image/png');
    }
    let u = this.thumbs.get(index);
    if (!u) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 192;
      const g = c.getContext('2d')!;
      const hue = (index * 47) % 360;
      const gr = g.createLinearGradient(0, 0, 256, 192);
      gr.addColorStop(0, `hsl(${hue} 60% 35%)`); gr.addColorStop(1, `hsl(${(hue + 60) % 360} 70% 70%)`);
      g.fillStyle = gr; g.fillRect(0, 0, 256, 192);
      g.fillStyle = 'rgba(255,255,255,.9)'; g.font = 'bold 48px sans-serif'; g.textAlign = 'center';
      g.fillText(String(index + 1), 128, 112);
      u = c.toDataURL('image/jpeg', 0.6);
      this.thumbs.set(index, u);
    }
    return u;
  }
  // the online demo (showcase) asks the browser for the visitor's own files; the development mock answers at once
  async pickFile() { return showcaseRequested() ? (await this.pickBrowserFiles(false))[0] ?? null : '/mock/photos/IMG_0001.jpg'; }
  async pickFiles() { return showcaseRequested() ? this.pickBrowserFiles(true) : ['/mock/photos/IMG_0001.jpg', '/mock/photos/IMG_0002.jpg', '/mock/photos/IMG_0003.jpg']; }
  /** The browser's open dialog (with File System Access, so Save writes the file back), else its file chooser (opened
   *  at once, while the click still counts); the chosen files are then kept as dropped. */
  private async pickBrowserFiles(multiple: boolean): Promise<string[]> {
    const picked = await pickOpenHandles(multiple, OPEN_ACCEPT);
    if (picked) {
      const paths = await this.addBrowserFiles(picked.map((p) => p.file));
      picked.forEach((p, i) => { if (paths[i]) rememberHandle(paths[i], p.handle); });
      return paths.filter(Boolean);
    }
    const input = document.createElement('input');
    input.type = 'file'; input.multiple = multiple;
    input.accept = [...Object.keys(OPEN_ACCEPT).filter((k) => k !== 'application/octet-stream'), ...Object.values(OPEN_ACCEPT).flat()].join(',');
    const chosen = new Promise<File[]>((res) => {
      input.addEventListener('change', () => res([...(input.files ?? [])]), { once: true });
      input.addEventListener('cancel', () => res([]), { once: true });
    });
    input.click();
    return chosen.then((files) => this.addBrowserFiles(files)).then((paths) => paths.filter(Boolean));
  }
  /** Keeps the files (pictures, PDFs, videos, `.skitchcraft` and OpenRaster files) in the page; resolves to the path
   *  of each (an empty string for one that cannot be opened here, so the paths line up with the files). */
  async addBrowserFiles(files: File[]): Promise<string[]> {
    const paths: string[] = [];
    for (const file of files) {
      const path = `${DROPPED_FOLDER}/${file.name}`;
      if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
        const pdf = path.replace(/(\.pdf)?$/i, '.pdf');
        droppedFiles.set(pdf, { file });
        paths.push(pdf);
      } else if (/\.skitchcraft$/i.test(file.name) || isVideo(file)) {
        droppedFiles.set(path, { file });
        paths.push(path);
      } else if (/\.ora$/i.test(file.name)) {
        // an OpenRaster file shows its merged picture
        const merged = await readZip(new Uint8Array(await file.arrayBuffer())).read('mergedimage.png').catch(() => null);
        const picture = merged && await decodePicture(new Blob([merged as BlobPart], { type: 'image/png' }));
        if (!picture) { paths.push(''); continue; }
        droppedFiles.set(path, { file, picture });
        paths.push(path);
      } else if (isPicture(file)) {
        const picture = await decodePicture(file);
        if (!picture) { paths.push(''); continue; }
        const old = droppedFiles.get(path)?.picture;
        if (old) URL.revokeObjectURL(old.src);
        droppedFiles.set(path, { file, picture });
        paths.push(path);
      } else paths.push('');
    }
    return paths;
  }
  /** The pictures of the last `paste` event; read once by the paste that follows it. */
  private pasted: File | null = null;
  setBrowserClipboard(files: File[]) { this.pasted = files.find(isPicture) ?? null; }
  /** The clipboard's picture: the one of the paste event, else the one the browser lets the page read (it may ask). */
  private async browserClipboardPicture(): Promise<{ file: File; picture: HTMLImageElement } | null> {
    let file = this.pasted;
    this.pasted = null;
    if (!file) {
      try {
        for (const item of await navigator.clipboard.read()) {
          const type = item.types.find((t) => t.startsWith('image/'));
          if (type) { file = new File([await item.getType(type)], `Pasted image.${type.slice(6).replace('jpeg', 'jpg')}`, { type }); break; }
        }
      } catch { /* not allowed, or nothing to read */ }
    }
    const picture = file && await decodePicture(file);
    return file && picture ? { file, picture } : null;
  }
  async pickFolder() { return '/mock/photos'; }
  async pickOpenPaths() { return showcaseRequested() ? this.pickBrowserFiles(true) : ['/mock/photos/IMG_0001.jpg']; }
  async pickSavePath(n: string, format: ExportFormatId = 'png') {
    if (!webHost()) return `/mock/${n}`;
    const f = saveFilters(format)[0];
    return pickWebSavePath(n, f.name, f.extensions);
  }
  async pickMediaSavePath(n: string, ext: string) { return webHost() ? pickWebSavePath(n, ext.toUpperCase(), [ext]) : `/mock/${n}`; }
  async probeMedia(path: string): Promise<MediaProbe | null> {
    const own = droppedFiles.get(path);
    if (own?.picture) return null; // a dropped picture shows its first frame, as a still
    // a video the visitor opened: the browser plays it (saved as it is; turned or trimmed copies need the desktop app)
    if (own && isVideo(own.file)) return { kind: 'video', format: path.split('.').pop()?.toLowerCase() ?? 'webm', save: null };
    const ext = path.split('.').pop()?.toLowerCase() ?? '';
    if (['mp4', 'm4v', 'mov', 'webm'].includes(ext)) return { kind: 'video', format: ext, save: ext === 'webm' ? null : 'matrix' };
    if (['gif', 'apng', 'avif'].includes(ext)) return { kind: 'animated', format: ext, save: ext === 'avif' ? null : 'frames' };
    return null;
  }
  /** Addresses of the visitors' videos the page plays. */
  private mediaUrls = new Map<string, string>();
  async openMedia(path: string): Promise<MediaInfo> {
    const p = await this.probeMedia(path);
    if (!p) throw { code: 'unsupported', message: 'not an animation or a video' };
    const own = droppedFiles.get(path);
    if (own) {
      let url = this.mediaUrls.get(path);
      if (!url) { url = URL.createObjectURL(own.file); this.mediaUrls.set(path, url); }
      return { ...p, path, fileName: baseName(path), fileSize: own.file.size, url };
    }
    // the browser mock plays the sample video for any .mp4 / .m4v / .mov
    if (p.kind === 'video' && p.format !== 'webm') return { ...p, path, fileName: path.split('/').pop() ?? 'media', fileSize: 180_000, url: `${import.meta.env.BASE_URL}mock/sample.mp4` };
    // a small animated picture stands in for the file (the browser mock cannot read local files)
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270" viewBox="0 0 480 270"><rect width="480" height="270" fill="#1e293b"/>`
      + `<rect x="20" y="20" width="120" height="80" rx="10" fill="#f0326e"><animate attributeName="x" values="20;340;20" dur="3s" repeatCount="indefinite"/></rect>`
      + `<circle cx="240" cy="180" r="40" fill="#34c759"><animate attributeName="r" values="20;60;20" dur="2s" repeatCount="indefinite"/></circle>`
      + `<text x="20" y="250" fill="#fff" font-family="sans-serif" font-size="22">${p.kind} · ${p.format}</text></svg>`;
    return { ...p, path, fileName: path.split('/').pop() ?? 'media', fileSize: 1_234_567, url: `data:image/svg+xml,${encodeURIComponent(svg)}` };
  }
  async saveMedia(path: string, outPath: string, transform: MediaTransform) {
    const own = droppedFiles.get(path);
    if (own) {
      if (transform.rotate % 360 !== 0 || transform.flip) throw unavailable('A turned or mirrored video can be saved in the desktop app only');
      await writeFile(outPath, own.file);
      return;
    }
    await sleep(50);
  }
  async exportAnimated(sourcePath: string) {
    if (droppedFiles.has(sourcePath)) throw unavailable('Annotated animations and videos can be saved in the desktop app only');
    await sleep(50);
  }
  async revealInFolder() {
    if (webHost()) throw unavailable('The browser cannot show where its files are');
    await sleep(10);
  }
  /** Documents "saved" in this mock session. */
  private documents = new Map<string, OpenedDocument>();
  async saveDocument(docId: number, sourcePath: string | null, annotations: Annotation[], crop: Rect | null, outPath: string, backdrop: Backdrop | null = null) {
    const picture = this.docs.get(docId)?.picture;
    if (picture) {
      // the picture's own file when the page has it, else the picture shown, as PNG
      const own = sourcePath ? await this.fileBytes(sourcePath).catch(() => null) : null;
      const doc = this.docs.get(docId)!;
      const source = own && sourcePath
        ? { name: baseName(sourcePath), bytes: own }
        : { name: `${doc.fileName.replace(/\.[^.]+$/, '') || 'image'}.png`, bytes: new Uint8Array(await (await toBlob(await flatten(picture, null, null, false))).arrayBuffer()) };
      const { flat, layers } = await this.rendered(picture, annotations, crop, backdrop ? { left: 0, top: 0, right: 0, bottom: 0, backdrop } : null);
      await writeFile(outPath, await skitchcraftDocument(flat, layers, source, annotations, crop, 'web', backdrop));
      const kept = own && sourcePath ? sourcePath : await this.keepPicture(`${DROPPED_FOLDER}/${source.name}`, picture);
      this.documents.set(outPath, { sourcePath: kept, annotations: structuredClone(annotations), crop, backdrop });
      return;
    }
    await sleep(30);
    this.documents.set(outPath, { sourcePath: sourcePath ?? '/mock/photos/IMG_0001.png', annotations: structuredClone(annotations), crop, backdrop });
  }
  /** A file of the page written over (Save on the picture's own file): opening it again shows what was saved. */
  private async replaced(path: string, blob: Blob) {
    const show = this.showcase;
    if (!droppedFiles.has(path) && !(show && path.startsWith(`${show.folder}/`))) return;
    const picture = await decodePicture(blob);
    if (picture) droppedFiles.set(path, { file: new File([blob], baseName(path), { type: blob.type }), picture });
  }
  /** Keeps a picture as a file of the page (to open it again); resolves to its path. */
  private async keepPicture(path: string, picture: Picture): Promise<string> {
    const { file, picture: shown } = picture instanceof HTMLImageElement
      ? { file: await toBlob(await flatten(picture, null, null, false)), picture }
      : await pictureOf(picture);
    droppedFiles.set(path, { file: new File([file], baseName(path), { type: 'image/png' }), picture: shown });
    return path;
  }
  async openDocument(path: string): Promise<OpenedDocument> {
    await sleep(20);
    const d = this.documents.get(path);
    if (d) return d;
    const own = droppedFiles.get(path);
    if (own) return this.readDocument(path, own.file);
    const shown = (await loadShowcase())?.manifest.documents?.[baseName(path)];
    if (shown) return { sourcePath: `${(await loadShowcase())!.folder}/${shown.source}`, annotations: structuredClone(shown.annotations), crop: shown.crop ?? null };
    // a demo document: the mock picture with a few objects
    const { demoAnnotations } = await import('../annotate/geometry');
    return { sourcePath: path.replace(/\.skitchcraft$/i, '.png'), annotations: demoAnnotations(MOCK_W, MOCK_H), crop: null };
  }
  /** A `.skitchcraft` file the visitor opened: its picture is kept as a file of the page, its annotations handed back. */
  private async readDocument(path: string, file: File): Promise<OpenedDocument> {
    const notOurs = { code: 'invalid', message: 'this file was not saved by SkitchCraft (no editable objects in it)' };
    let zip;
    try { zip = readZip(new Uint8Array(await file.arrayBuffer())); } catch { throw notOurs; }
    const json = await zip.read('skitchcraft/document.json');
    if (!json) throw notOurs;
    const v = JSON.parse(new TextDecoder().decode(json)) as { format?: string; version?: number; source?: { entry?: string; name?: string }; annotations?: Annotation[]; crop?: Rect | null; backdrop?: unknown };
    if (v.format !== 'skitchcraft') throw notOurs;
    if ((v.version ?? 1) > DOCUMENT_VERSION) throw { code: 'invalid', message: NEWER_DOCUMENT };
    const backdrop = documentBackdrop(v.backdrop); // one this app cannot read: refused too, never opened without it
    const entry = v.source?.entry ?? '';
    const ext = /^skitchcraft\/source\.([a-z0-9]{1,8})$/i.exec(entry)?.[1];
    const bytes = ext ? await zip.read(entry) : null;
    if (!ext || !bytes) throw notOurs;
    const name = `${baseName(path).replace(/\.skitchcraft$/i, '')}.${ext.toLowerCase()}`;
    const kept = new File([bytes as BlobPart], name, { type: mimeOf(name) });
    const [source] = await this.addBrowserFiles([kept]);
    if (!source) throw { code: 'unsupported', message: 'This browser cannot show the picture of this document' };
    return { sourcePath: source, annotations: Array.isArray(v.annotations) ? v.annotations : [], crop: v.crop ?? null, backdrop };
  }
  async pickDocumentSavePath(name: string) { return webHost() ? pickWebSavePath(name, 'SkitchCraft', ['skitchcraft']) : `/mock/${name}`; }
  /** A small two-page PDF written by hand (the browser mock cannot read files); a name with "scan" has no text of its own. */
  async readPdf(path = ''): Promise<ArrayBuffer> {
    await sleep(10);
    const own = droppedPdf(path);
    if (own) return own.file.arrayBuffer();
    // `?pdf=<url>`: a real PDF, fetched (to try real documents and fonts in a browser)
    const real = new URLSearchParams(window.location.search).get('pdf');
    if (real) return (await fetch(real)).arrayBuffer();
    const shown = (await loadShowcase())?.manifest.files.find((f) => f.name === baseName(path) || path.startsWith(`${this.showcase?.folder}/${f.name.replace(/\.pdf$/i, '')} p`));
    if (shown && /\.pdf$/i.test(shown.name)) return (await fetch(new URL(shown.url, new URL(new URLSearchParams(window.location.search).get('showcase')!, window.location.href)))).arrayBuffer();
    // a few lines in two sizes and three families, so selecting and editing text can be tried
    const page = (n: number) => /scan/i.test(path) ? '0.95 0.2 0.43 rg 72 360 300 200 re f' : `BT /F1 36 Tf 72 700 Td (Mock PDF page ${n}) Tj ET\n`
      + `BT /F2 14 Tf 72 650 Td (This line is set in Times at fourteen points.) Tj ET\n`
      + `BT /F2 14 Tf 72 630 Td (Click it with the Text tool to change a word.) Tj ET\n`
      + `BT /F1 11 Tf 72 600 Td (Small print in Helvetica: select it, copy it, edit it.) Tj ET\n`
      + `BT /F3 11 Tf 72 582 Td (Monospaced line, eleven points.) Tj ET\n`
      + `0.95 0.2 0.43 rg 72 360 300 200 re f`;
    const res = '/Resources << /Font << /F1 7 0 R /F2 8 0 R /F3 9 0 R >> >>';
    const objs = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${/single/i.test(path) ? '3 0 R' : '3 0 R 5 0 R'}] /Count ${/single/i.test(path) ? 1 : 2} /MediaBox [0 0 612 792] >>`,
      `<< /Type /Page /Parent 2 0 R /Contents 4 0 R ${res}${/scan/i.test(path) ? '' : ' /Annots [10 0 R 11 0 R]'} >>`, `<< /Length ${page(1).length} >>\nstream\n${page(1)}\nendstream`,
      `<< /Type /Page /Parent 2 0 R /Contents 6 0 R ${res} >>`, `<< /Length ${page(2).length} >>\nstream\n${page(2)}\nendstream`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>',
      // two links on page 1 (objects 10 and 11): a web address and the second page
      '<< /Type /Annot /Subtype /Link /Rect [72 596 340 612] /Border [0 0 0] /A << /S /URI /URI (https://example.com/terms) >> >>',
      '<< /Type /Annot /Subtype /Link /Rect [184 578 224 592] /Border [0 0 0] /Dest [5 0 R /Fit] >>'];
    let out = '%PDF-1.4\n'; const offs: number[] = [];
    objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
    out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    return new TextEncoder().encode(out).buffer as ArrayBuffer;
  }
  async writePdfPage(pdfPath: string, index: number, png?: Uint8Array) {
    await sleep(5);
    const path = pdfPath.replace(/\.pdf$/i, ` p${String(index + 1).padStart(4, '0')}.png`);
    // the page as pdf.js drew it: opened (and copied) as the page's picture
    const picture = png && await decodePicture(new Blob([png as BlobPart], { type: 'image/png' }));
    if (picture) droppedFiles.set(path, { file: new File([png as BlobPart], baseName(path), { type: 'image/png' }), picture });
    return path;
  }
  async exportPdf(sourcePath: string, pages: PdfPageSpec[], outPath: string): Promise<PdfSaveNotes> {
    const own = droppedPdf(sourcePath);
    if (own) {
      // the page writes a PDF only as it is; annotated pages are saved by the desktop app (or exported as pictures here)
      const changed = pages.some((p) => p.annotations.length || p.crop || p.docId != null || p.edits?.length || p.links);
      if (changed) throw unavailable('An annotated PDF can be saved in the desktop app only. Export the page as a picture instead.');
      await writeFile(outPath, own.file);
    } else await sleep(50);
    return { standardFont: 0, covered: 0, flattenedPages: 0, lostChars: 0 };
  }
  async toggleFillScreen() { return false; }
  async centerWindow() {}
  async windowTransparent() { return true; }
  /** Pictures made for sharing (`prepareDrag`), by path. */
  private shared = new Map<string, File>();
  /** The annotated picture as a file, for the browser's share sheet (the page cannot drag files out). */
  async prepareDrag(docId: number, a: Annotation[], fileName: string, crop?: Rect | null, options?: ExportOptions, pad?: Padding | null): Promise<DragFile> {
    const picture = this.docs.get(docId)?.picture;
    if (!picture) throw unavailable('Only a real picture can be shared');
    const { flat, layers } = await this.rendered(picture, a, crop ?? null, pad ?? null);
    const { blob } = await encode(flat, options ?? { format: 'png' }, layers);
    const path = `/Shared/${fileName}`;
    this.shared.set(path, new File([blob], fileName, { type: blob.type || mimeOf(fileName) }));
    return { path, icon: '' };
  }
  async shareFile(_title: string, path: string) {
    const file = this.shared.get(path);
    if (!file) { await sleep(20); return; }
    try { await navigator.share({ files: [file], title: file.name }); }
    catch (e) { if ((e as DOMException)?.name !== 'AbortError') throw unavailable(`The picture could not be shared: ${(e as Error)?.message ?? e}`); }
  }
  async shareServices(): Promise<ShareService[]> {
    // the online demo: the browser's own share sheet, where it takes pictures (phones, Safari, Edge…)
    if (webHost()) {
      const probe = new File([new Uint8Array(1)], 'picture.png', { type: 'image/png' });
      return typeof navigator.canShare === 'function' && navigator.canShare({ files: [probe] }) ? [{ title: t('Share'), icon: null }] : [];
    }
    return ['AirDrop', 'Mail', 'Messages', 'Notes', 'Photos'].map((title) => ({ title, icon: null }));
  }
  async cloudFolders(): Promise<CloudFolder[]> {
    if (webHost()) return [];
    return [
      { id: 'icloud', name: 'iCloud Drive', path: '/mock/iCloud Drive', icon: null },
      { id: 'dropbox', name: 'Dropbox', path: '/mock/Dropbox', icon: null },
    ];
  }
  async setDesktopPicture() {
    if (webHost()) throw unavailable('A web page cannot change the desktop picture');
    await sleep(20);
  }
  async openUrl(url: string) { window.open(url, '_blank', 'noopener'); }
  async forkDocument(docId: number, sourcePath: string | null, annotations: Annotation[], crop: Rect | null, name: string, backdrop: Backdrop | null = null) {
    const out = `/mock/forks/${name.replace(/\.[^.]+$/, '')}.skitchcraft`;
    // the picture of that step: its file, else the edited picture kept as a file (a new window opens it by path)
    const picture = this.docs.get(docId)?.picture;
    const source = sourcePath ?? (picture ? await this.keepPicture(`${DROPPED_FOLDER}/${name.replace(/\.[^.]+$/, '')}.png`, picture) : '/mock/photos/IMG_0001.png');
    this.documents.set(out, { sourcePath: source, annotations: structuredClone(annotations), crop, backdrop });
    return out;
  }
  async menuStrings() { return []; }
  async setMenuLabels() {}
  canRecognizeText(docId: number) { return !this.docs.get(docId)?.picture || 'TextDetector' in window; }
  /** A real picture: the browser's text detector where it has one (else no text); the mock's: lines of "recognized" text, one with an address, two with private values. */
  async recognizeText(docId: number): Promise<TextLine[]> {
    const picture = this.docs.get(docId)?.picture;
    if (picture) return detectText(picture);
    await sleep(40);
    const line = (text: string, x: number, y: number, h: number): TextLine => {
      let at = x;
      const words = text.split(' ').map((w) => { const o = { text: w, x: at, y, w: w.length * h * 0.55, h }; at += o.w + h * 0.3; return o; });
      return { text, x, y, w: at - x, h, words };
    };
    return [line('Recognized text on the mock picture', 1500, 1200, 700), line('Select words and copy them', 1500, 2200, 700), line('Links work too: example.com', 1500, 3200, 700),
      line('Private: ana@example.com +33 6 12 34 56 78', 1500, 4400, 500), line('Card 4111 1111 1111 1111', 1500, 5400, 500)];
  }
  /** Two faces on the mock's picture; a real picture is not searched in the browser. */
  canDetectFaces(docId: number) { return !this.docs.get(docId)?.picture; }
  async detectFaces(docId: number): Promise<FaceBox[]> {
    await sleep(40);
    return this.canDetectFaces(docId) ? [{ x: 3000, y: 8000, w: 1600, h: 1600 }, { x: 6500, y: 8200, w: 1400, h: 1400 }] : [];
  }
  /** A real picture: the browser's barcode detector where it has one (else none); the mock's: a QR code with a link. */
  async readCodes(docId: number): Promise<CodeHit[]> {
    const picture = this.docs.get(docId)?.picture;
    if (picture) return detectCodes(picture);
    await sleep(40);
    return [{ text: 'https://github.com/ErwannRobin/SkitchCraft', format: 'QR code', x: 13000, y: 8000, w: 4000, h: 4000 }];
  }
  async pickPdfSavePath(name: string) { return webHost() ? pickWebSavePath(name, 'PDF', ['pdf']) : `/mock/${name}`; }
  async editAnimation(path: string, op: EditOp) {
    if (droppedFiles.has(path)) throw unavailable('Animations and videos can be edited in the desktop app only');
    await sleep(20); return path.replace(/(\.[^.]+)$/, `-${op.op}${this.nextDocId++}$1`);
  }
  async trimVideo(path: string) {
    if (droppedFiles.has(path)) throw unavailable('Videos can be trimmed in the desktop app only');
    await sleep(20); return path.replace(/(\.[^.]+)$/, `-trim${this.nextDocId++}$1`);
  }
  async loadAnimation(): Promise<AnimationInfo> {
    await sleep(20);
    return { id: 1, width: MOCK_W, height: MOCK_H, frameWidth: 400, frameHeight: 300, delays: Array.from({ length: 12 }, () => 120) };
  }
  /** A square crossing the picture and a growing dot, so previews visibly follow the frames. */
  async fetchFrame(_id: number, i: number) {
    const w = 400, h = 300, px = new Uint8ClampedArray(w * h * 4);
    const sx = 20 + i * 28, r = 20 + (i % 6) * 8;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const sq = x >= sx && x < sx + 90 && y >= 30 && y < 110, dot = (x - 200) ** 2 + (y - 245) ** 2 < r * r;
      const c = sq ? [240, 50, 110] : dot ? [52, 199, 89] : [30 + ((x >> 4) % 2) * 8, 41, 59];
      px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; px[o + 3] = 255;
    }
    return px.buffer;
  }
  async transformAnimation(path: string, t: MediaTransform) {
    if (droppedFiles.has(path)) throw unavailable('A turned or mirrored video can be saved in the desktop app only');
    await sleep(20); return path.replace(/(\.[^.]+)$/, `-${t.rotate}${t.flip ? 'f' : ''}$1`); }
  private selftest = new URLSearchParams(window.location.search).get('selftest') === '1';
  /** The `?open=<path>` params of a window opened by `newWindow(paths)`, else the selftest file. Idempotent here (React StrictMode runs effects twice); the app returns them once. */
  async takeInitialPaths(): Promise<string[]> {
    const open = new URLSearchParams(window.location.search).getAll('open').filter(Boolean);
    return open.length ? open : this.selftest ? ['/mock/photos/IMG_0001.jpg'] : [];
  }
  // ---- image edits: simulated with timers so the browser demo exercises the whole flow
  // Above the synthetic 20000×15000 (300 MP) mock image, so size-preserving edits work in the demo; 2× upscale still exceeds it.
  private static readonly MAX_PIXELS = 400_000_000;
  private vision = new URLSearchParams(window.location.search).get('vision') === '1';
  async editImage(docId: number, op: EditOp, region?: Rect | null, shape?: RegionShape): Promise<EditResult> {
    if (this.running) throw { code: 'busy', message: 'Another edit is running' };
    const src = this.docs.get(docId);
    if (!src) throw { code: 'not_found', message: `No open image ${docId}` };
    if (op.op === 'removeBackground' && op.method === 'vision' && !this.vision) throw { code: 'unavailable', message: 'Apple Vision is not available' };
    if (src.picture) return this.editPicture(src.picture, src.fileName, op, region ?? null, shape);
    const dims = this.editDims(op, src);
    const stages = ['Preparing', 'Processing', 'Finishing'];
    const total = 1000, step = 50;
    return new Promise<EditResult>((resolve, reject) => {
      let elapsed = 0;
      const timer = setInterval(() => {
        elapsed += step;
        const fraction = Math.min(1, elapsed / total);
        const stage = stages[Math.min(stages.length - 1, Math.floor(fraction * stages.length))];
        this.progressListeners.forEach((cb) => cb({ fraction, stage }));
        if (fraction < 1) return;
        clearInterval(timer); this.running = null;
        resolve(this.registerDerived(src.fileName, op, dims));
      }, step);
      this.running = { timer, reject };
    });
  }
  /** A real picture's edit, done in the page; progress is reported at the start and the end (it cannot be canceled). */
  private async editPicture(picture: Picture, fileName: string, op: EditOp, region: Rect | null, shape?: RegionShape): Promise<EditResult> {
    let cancelled = false;
    this.running = { timer: setTimeout(() => {}, 0), reject: () => { cancelled = true; } };
    try {
      this.progressListeners.forEach((cb) => cb({ fraction: 0.1, stage: 'Processing' }));
      await sleep(30); // the progress shows before the page is busy
      const { picture: out, notes } = applyEdit(picture, op, MockBackend.MAX_PIXELS, region, shape);
      if (cancelled) throw { code: 'cancelled', message: 'Edit canceled' };
      this.progressListeners.forEach((cb) => cb({ fraction: 1, stage: 'Finishing' }));
      const hasAlpha = ['removeBackground', 'clear', 'makeTransparent', 'rotateAngle', 'extend'].includes(op.op);
      const summary = this.newDoc(fileName, out.width, out.height, out, hasAlpha);
      return { summary, notes };
    } finally { this.running = null; }
  }
  /** A real layer: the edit done in the page. */
  async editLayer(src: string, op: EditOp): Promise<LayerEditResult> {
    if (this.running) throw { code: 'busy', message: 'Another edit is running' };
    const img = new Image(); img.src = src;
    await img.decode();
    const { picture, notes } = applyEdit(img, op, MockBackend.MAX_PIXELS);
    return { layer: { dataUrl: picture.toDataURL('image/png'), width: picture.width, height: picture.height }, notes };
  }
  private editDims(op: EditOp, src: { width: number; height: number }) {
    try { return mockEditDims(op, src.width, src.height, MockBackend.MAX_PIXELS); }
    catch (e) { const f = e as EditFailure; throw { code: f.code, message: f.message }; }
  }
  private registerDerived(fileName: string, op: EditOp, dims: { width: number; height: number }): EditResult {
    const levels = mockLevels(dims.width, dims.height);
    const id = this.nextDocId++;
    this.docs.set(id, { ...dims, levels, fileName });
    const base = this.mockSummary(id, fileName, dims, levels);
    if (op.op === 'removeBackground') {
      const method = op.method === 'auto' ? (this.vision ? 'vision' : 'flat') : op.method;
      return { summary: { ...base, hasAlpha: true, format: 'png' }, notes: [method === 'vision' ? 'Background removed with Apple Vision' : 'Background removed (flat background fill)'] };
    }
    const notes = op.op === 'redEye' ? [`Corrected ${op.eyes.length} eye${op.eyes.length === 1 ? '' : 's'} (mock)`] : [];
    return { summary: base, notes };
  }
  private mockSummary(docId: number, fileName: string, d: { width: number; height: number }, levels: LevelInfo[]): ImageSummary {
    return {
      docId, path: `/mock/tmp/derived-${docId}.png`, fileName, format: 'png', fileSize: d.width * d.height,
      width: d.width, height: d.height, tileSize: T, levels, exifOrientation: 1, iccProfile: 'Display P3', colorConverted: false,
      sourceBitDepth: 8, hasAlpha: false, timings: { decodeMs: 0, orientMs: 0, colorMs: 0, pyramidMs: 120, totalMs: 120 },
      memoryBytes: Math.round(d.width * d.height * 4 * 1.33), fromCache: false, derived: true,
    };
  }
  async detectDocument(docId: number): Promise<DocumentQuad> {
    const d = this.docs.get(docId) ?? this.docs.get(1)!;
    return { quad: insetQuad(d, 0.1), confidence: 0.8 };
  }
  async contentBounds(docId: number): Promise<Rect | null> {
    const d = this.docs.get(docId) ?? this.docs.get(1)!;
    if (d.picture) return findContent(d.picture);
    return { x: Math.round(d.width * 0.08), y: Math.round(d.height * 0.08), width: Math.round(d.width * 0.84), height: Math.round(d.height * 0.84) };
  }
  async editCapabilities(): Promise<EditCapabilities> {
    // a browser canvas holds at most about 268 MP (Chrome, Firefox) and less on Safari
    if (webHost()) return { removeBackground: ['flat'], maxPixels: 100_000_000 };
    return { removeBackground: this.vision ? ['vision', 'flat'] : ['flat'], maxPixels: MockBackend.MAX_PIXELS };
  }
  async cancelEdit() {
    const r = this.running;
    if (!r) return;
    clearInterval(r.timer); clearTimeout(r.timer); this.running = null;
    r.reject({ code: 'cancelled', message: 'Edit canceled' });
  }
  async onEditProgress(cb: (p: EditProgress) => void) {
    this.progressListeners.add(cb);
    return () => { this.progressListeners.delete(cb); };
  }
  async toggleFullscreen() {
    if (document.fullscreenElement) { await document.exitFullscreen(); return false; }
    await document.documentElement.requestFullscreen();
    // in full screen the page may take ⌘W / Ctrl+W from the browser (Chrome, Edge): it then closes the picture, not the tab
    await (navigator as Navigator & { keyboard?: { lock?(keys: string[]): Promise<void> } }).keyboard?.lock?.(['KeyW']).catch(() => {});
    return true;
  }
  async onFullscreenChanged(cb: (on: boolean) => void) {
    const h = () => cb(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', h);
    return () => document.removeEventListener('fullscreenchange', h);
  }
  async selftestEnabled() { return this.selftest; }
  async selftestReport(report: unknown) {
    let pre = document.getElementById('selftest');
    if (!pre) { pre = document.createElement('pre'); pre.id = 'selftest'; document.body.appendChild(pre); }
    pre.textContent = JSON.stringify(report, null, 2);
  }

  // ---- P0 completion (browser mock). Tests and the demo drive host events through `window.__scMock`.
  private listeners = new Map<string, Set<(p: unknown) => void>>();
  private on<T>(event: string, cb: (p: T) => void) {
    let set = this.listeners.get(event);
    if (!set) { set = new Set(); this.listeners.set(event, set); }
    const f = cb as (p: unknown) => void;
    set.add(f);
    return Promise.resolve(() => { set!.delete(f); });
  }
  emit(event: string, payload: unknown) { this.listeners.get(event)?.forEach((cb) => cb(payload)); }
  private store = {
    get<T>(k: string, d: T): T { try { const v = localStorage.getItem(`sc.mock.${k}`); return v == null ? d : JSON.parse(v) as T; } catch { return d; } },
    set(k: string, v: unknown) { try { localStorage.setItem(`sc.mock.${k}`, JSON.stringify(v)); } catch { /* storage unavailable */ } },
  };
  /** Identifies this tab's recovery sessions (they are "owned by a running process" for recoveryList). */
  private tab = Math.random().toString(36).slice(2);
  /** Sessions released on the site: a page keeps its pictures in memory only, so they are not offered after a reload. */
  private released = new Map<string, MockSession>();
  private stamp() { return new Date().toISOString().slice(0, 19).replace('T', ' at ').replace(/:/g, '.'); }
  private newDoc(fileName: string, width: number, height: number, picture?: Picture, hasAlpha = false): ImageSummary {
    const levels = mockLevels(width, height);
    const id = this.nextDocId++;
    this.docs.set(id, { width, height, levels, fileName, picture });
    const s = this.mockSummary(id, fileName, { width, height }, levels);
    return picture ? { ...s, iccProfile: 'sRGB IEC61966-2.1', hasAlpha, fileSize: 0, memoryBytes: width * height * 4 } : s;
  }
  async listPaths(paths: string[], sort?: FolderSort): Promise<FolderListing> {
    let entries: FolderEntry[] = paths.map((p, i) => {
      const own = droppedFiles.get(p);
      if (own) return { path: p, name: own.file.name, size: own.file.size, modifiedMs: own.file.lastModified, ...(sort === 'dimensions' ? { width: own.picture?.naturalWidth ?? 0, height: own.picture?.naturalHeight ?? 0 } : {}) };
      return {
        path: p, name: p.split(/[\\/]/).pop() || p, size: 3_000_000 + ((i * 7919) % 50) * 10_000, modifiedMs: 1_700_000_000_000 - ((i * 104_729) % 50) * 60_000,
        ...(sort === 'dimensions' ? { width: 4000 + ((i * 37) % 9) * 500, height: 3000 + ((i * 53) % 7) * 400 } : {}),
      };
    });
    if (!entries.length) throw { code: 'invalid', message: 'No supported images' };
    const byName = (a: FolderEntry, b: FolderEntry) => a.name.localeCompare(b.name);
    if (sort === 'name') entries = [...entries].sort(byName);
    else if (sort === 'size') entries = [...entries].sort((a, b) => a.size - b.size || byName(a, b));
    else if (sort === 'modified') entries = [...entries].sort((a, b) => a.modifiedMs - b.modifiedMs || byName(a, b));
    else if (sort === 'dimensions') entries = [...entries].sort((a, b) => a.width! * a.height! - b.width! * b.height! || byName(a, b));
    return { listingId: 2, folder: '', entries, selectedIndex: 0 };
  }
  async fileStat(path: string): Promise<FileStat> {
    const own = droppedFiles.get(path), saved = writtenFile(path);
    if (saved) return { exists: true, isDir: false, size: saved.size, modifiedMs: saved.modifiedMs };
    if (own) return { exists: true, isDir: false, size: own.file.size, modifiedMs: own.file.lastModified };
    if (path === DROPPED_FOLDER) return { exists: true, isDir: true, size: 0, modifiedMs: null };
    const m = this.store.get<Record<string, number>>('mtimes', {});
    return { exists: !path.includes('missing'), isDir: !/\.[a-z0-9]+$/i.test(path), size: 3_000_000, modifiedMs: m[path] ?? 1_700_000_000_000 };
  }
  async watchPaths() {}
  onFsChange(cb: (c: FsChange) => void) { return this.on<FsChange>('fs-change', cb); }
  async captureCapabilities(): Promise<CaptureCapabilities> {
    if (webHost()) {
      // the browser's own dialog picks a screen, a window or a tab
      const screen = hasDisplayMedia(), video = screen && typeof MediaRecorder !== 'undefined';
      return { platform: 'other', modes: screen ? ['screen', 'window'] : [], systemPicker: true, notes: [], videoModes: video ? ['screen', 'window'] : [],
        videoSystemPicker: true, videoAudio: video && !!navigator.mediaDevices?.getUserMedia, videoSystemAudio: video, videoHidePointer: false, sizedWindow: false, scrollCapture: false };
    }
    const none = this.store.get('noCapturer', false);
    return { platform: none ? 'linux' : 'other', modes: none ? [] : ['region', 'window', 'screen'], systemPicker: false, appPicker: !none, notes: ['Browser mock: captures are synthetic'], videoModes: this.store.get('noRecorder', false) ? [] : ['region', 'screen'], videoSystemPicker: false, videoAudio: true, videoSystemAudio: true, videoHidePointer: true, sizedWindow: true, scrollCapture: true };
  }
  async capturePermission(): Promise<CapturePermission> { return this.store.get<CapturePermission>('permission', 'granted'); }
  async screenCount() { return this.store.get('screens', 1); }
  async requestCapturePermission() { return this.capturePermission(); }
  async openCaptureSettings() {}
  private capturing: { reject(e: unknown): void; timer: ReturnType<typeof setTimeout> } | null = null;
  async captureScreen(mode: CaptureMode, _hideWindow?: boolean, delay = 0): Promise<ScreenCapture | null> {
    if (this.capturing) throw { code: 'busy', message: 'A capture is already running' };
    if (webHost()) {
      const c = await grabScreen({ video: { displaySurface: mode === 'window' ? 'window' : 'monitor' } as MediaTrackConstraints, audio: false });
      return c && { summary: this.newDoc(`Screenshot ${this.stamp()}`, c.width, c.height, c) };
    }
    if ((await this.capturePermission()) === 'denied') throw { code: 'permission_denied', message: 'screen recording permission is not granted' };
    // macOS gives no picture of a window that blocks screenshots
    if (mode === 'window' && this.store.get('windowBlocked', false)) throw { code: 'blocked', message: 'this window blocks screenshots' };
    const dims = mode === 'screen' ? { width: 2880, height: 1800 } : mode === 'window' ? { width: 1600, height: 1000 } : { width: 1200, height: 800 };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.capturing = null; resolve({ summary: this.newDoc(`Screenshot ${this.stamp()}`, dims.width, dims.height), blocked: this.store.get<ScreenCapture['blocked']>('captureBlocked', null) }); }, 600 + delay * 1000);
      this.capturing = { reject, timer };
    });
  }
  async captureAppWindow(): Promise<ImageSummary | null> {
    if (webHost()) {
      // this tab, offered first where the browser can (Chrome)
      const c = await grabScreen({ video: { displaySurface: 'browser' } as MediaTrackConstraints, audio: false, preferCurrentTab: true } as DisplayMediaStreamOptions);
      return c && this.newDoc(`Bug report ${this.stamp()}`, c.width, c.height, c);
    }
    if ((await this.capturePermission()) === 'denied') throw { code: 'permission_denied', message: 'screen recording permission is not granted' };
    return this.newDoc(`Bug report ${this.stamp()}`, window.innerWidth, window.innerHeight);
  }
  async sizableWindows(): Promise<SizableWindow[]> {
    return [{ id: 101, title: 'Browser — Start page' }, { id: 102, title: 'Notes' }, { id: 103, title: 'Terminal — bash' }];
  }
  /** Mock: no picker; the terminal keeps its own size (whole characters), like a real one. */
  async captureWindowAtSize(id: number | null, width: number, height: number): Promise<SizedCapture | null> {
    if ((await this.capturePermission()) === 'denied') throw { code: 'permission_denied', message: 'screen recording permission is not granted' };
    if (this.store.get('resizeDenied', false)) throw { code: 'resize_denied', message: "this app may not resize other apps' windows" };
    const exact = id !== 103;
    const [w, h] = exact ? [width, height] : [width - (width % 9), height - (height % 18)];
    return { summary: this.newDoc(`Screenshot ${this.stamp()}`, w, h), exact };
  }
  /** Mock: a page three screens tall. */
  async captureScrolling(): Promise<ScrollCapture | null> {
    if ((await this.capturePermission()) === 'denied') throw { code: 'permission_denied', message: 'screen recording permission is not granted' };
    return { summary: this.newDoc(`Scrolling capture ${this.stamp()}`, 1200, 2400), complete: true };
  }
  /** Mock: `?window=rec-scroll` previews the panel with a striped picture (`&lost=1`: lost track; `&mode=manual|denied`). */
  async scrollCaptureInfo(): Promise<ScrollInfo | null> {
    const q = new URLSearchParams(location.search);
    if (q.get('window') !== 'rec-scroll') return null;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="360"><rect width="120" height="360" fill="#fff"/>${
      Array.from({ length: 22 }, (_, i) => `<rect x="10" y="${12 + i * 16}" width="${50 + ((i * 37) % 55)}" height="6" fill="#bbb"/>`).join('')}</svg>`;
    return { width: 1200, height: 3600, preview: `data:image/svg+xml,${encodeURIComponent(svg)}`, mode: (q.get('mode') as ScrollInfo['mode'] | null) ?? 'auto', lost: q.get('lost') === '1' };
  }
  onScrollProgress(cb: (info: ScrollInfo) => void) { return this.on<ScrollInfo>('scroll-progress', cb); }
  async scrollCaptureDone() {}
  async requestResizeAccess() { this.store.set('resizeDenied', false); }
  async cancelCapture() {
    const c = this.capturing; if (!c) return;
    clearTimeout(c.timer); this.capturing = null; c.reject({ code: 'cancelled', message: 'Capture canceled' });
  }
  /** The running recording; `media`: a real one (the online demo), recorded by the browser. */
  private recording: { resolve(p: string | null): void; mode: CaptureMode; media?: { recorder: MediaRecorder; tracks: MediaStreamTrack[]; chunks: Blob[]; audio?: AudioContext } } | null = null;
  /** Mock recording: resolves with a fake video path when stopped. */
  async recordScreen(mode: CaptureMode, _hideWindow?: boolean, options?: RecordOptions): Promise<string | null> {
    if (this.recording || this.capturing) throw { code: 'busy', message: 'A recording is already running' };
    if (webHost()) return this.recordInBrowser(mode, options);
    if ((await this.capturePermission()) === 'denied') throw { code: 'permission_denied', message: 'screen recording permission is not granted' };
    // a recording starts paused
    this.recClock = { ms: 0, since: null };
    this.studio = { ...this.studio, audio: !!options?.audio, micDevice: options?.micDevice ?? null, systemAudio: !!options?.systemAudio, camera: !!options?.camera, pointer: options?.pointer ?? 'normal' };
    return new Promise((resolve) => { this.recording = { resolve, mode }; });
  }
  /** Mock studio: a fixed 1440 x 900 desktop; without a running recording it still answers, so `?window=rec-camera` previews in a browser. */
  private studio: StudioInfo = { area: { x: 0, y: 0, w: 1440, h: 900 }, scale: 2, audio: false, canAudio: true, systemAudio: false, canSystemAudio: true, camera: false, pointer: 'normal', canHidePointer: true };
  async studioInfo() { return this.studio; }
  async studioCamera(show: boolean) { this.studio = { ...this.studio, camera: show }; }
  async studioDraw() {}
  async studioBlur() { return false; }
  async studioDrawings() {}
  async studioCameraPicture() {}
  async studioCameraFull() {}
  async studioAudio(on: boolean) { this.studio = { ...this.studio, audio: on }; }
  async studioAudioInputs(): Promise<AudioInput[]> {
    if (webHost()) {
      // names show only once the page may use a microphone
      const all = await navigator.mediaDevices?.enumerateDevices().catch(() => []) ?? [];
      return all.filter((d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default' && d.label).map((d) => ({ id: d.deviceId, name: d.label }));
    }
    return [{ id: 'built-in', name: 'Built-in Microphone' }, { id: 'usb', name: 'USB Microphone' }];
  }
  async studioAudioInput(id: string | null) { this.studio = { ...this.studio, micDevice: id }; }
  async studioSystemAudio(on: boolean) { this.studio = { ...this.studio, systemAudio: on }; }
  async studioPointer(pointer: PointerMode) { this.studio = { ...this.studio, pointer }; }
  onStudioArea() { return Promise.resolve(() => {}); }
  /** Mock: `?window=rec-draw&bigPointer=1` previews the big pointer, following the mouse over the page. */
  onStudioPointer(cb: (at: PointerAt) => void) {
    if (new URLSearchParams(location.search).get('bigPointer') !== '1') return Promise.resolve(() => {});
    const move = (e: MouseEvent) => cb({ x: e.clientX, y: e.clientY });
    const out = () => cb(null);
    window.addEventListener('mousemove', move);
    document.addEventListener('mouseleave', out);
    return Promise.resolve(() => { window.removeEventListener('mousemove', move); document.removeEventListener('mouseleave', out); });
  }
  /** Mock: `?window=rec-region-0&pickWindow=1` previews the window picker with two fake windows, `&size=1280,800` for a window made that size. */
  async recordWindows(): Promise<PickWindow[] | null> {
    if (!this.mockPicksWindow()) return null;
    return [{ id: 1, rect: { x: 120, y: 80, w: 640, h: 420 }, title: 'Safari — Start' }, { id: 2, rect: { x: 520, y: 300, w: 700, h: 380 }, title: 'Terminal' }];
  }
  /** Mock: `?window=rec-region-0&capture=1` previews the area of a screenshot, `&last=x,y,w,h` with the last one offered. */
  private mockRegion: PickedRect | null | undefined;
  private mockWindow: boolean | undefined;
  private mockPicksWindow() { return (this.mockWindow ??= new URLSearchParams(location.search).get('pickWindow') === '1'); }
  async regionOffer(): Promise<RegionOffer> {
    const q = new URLSearchParams(location.search);
    if (this.mockRegion === undefined) {
      const [x, y, w, h] = (q.get('last') ?? '').split(',').map(Number);
      this.mockRegion = h > 0 ? { x, y, w, h } : null;
    }
    const capture = q.get('capture') === '1', window = this.mockPicksWindow(), last = window ? null : this.mockRegion;
    const scroll = q.get('pickScroll') === '1';
    const [sw, sh] = (q.get('size') ?? '').split(',').map(Number);
    const sized: [number, number] | null = sh > 0 ? [sw, sh] : null;
    return { capture, scroll, window, switch: capture && !scroll && !sized, sized, again: !!last, last };
  }
  async regionMoved(dx: number, dy: number) {
    const r = this.mockRegion;
    if (r) this.mockRegion = moveInside(r, dx, dy, window.innerWidth, window.innerHeight);
    return this.regionOffer();
  }
  async regionEscape() { this.mockRegion = null; this.emit('region-offer', null); }
  onRegionOffer(cb: () => void) { return this.on<null>('region-offer', () => cb()); }
  async regionSwitch() { this.mockWindow = !this.mockPicksWindow(); this.emit('region-offer', null); }
  async regionDragging() {}
  onRegionSpace() { return Promise.resolve(() => {}); }
  async captureRegionAgain() {}
  /** A real recording: the screen, window or tab picked in the browser's dialog, with the sounds asked for. */
  private async recordInBrowser(mode: CaptureMode, options?: RecordOptions): Promise<string | null> {
    if (!hasDisplayMedia() || typeof MediaRecorder === 'undefined') throw unavailable('This browser cannot record the screen');
    let display: MediaStream;
    try {
      display = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: mode === 'window' ? 'window' : 'monitor' } as MediaTrackConstraints, audio: !!options?.systemAudio });
    } catch (e) {
      if ((e as DOMException)?.name === 'NotAllowedError' || (e as DOMException)?.name === 'AbortError') return null;
      throw unavailable(String((e as Error)?.message ?? e));
    }
    const tracks = [...display.getTracks()];
    const sounds = display.getAudioTracks();
    if (options?.audio) {
      try {
        const mic = await navigator.mediaDevices.getUserMedia({ audio: options.micDevice ? { deviceId: { exact: options.micDevice } } : true });
        tracks.push(...mic.getTracks()); sounds.push(...mic.getAudioTracks());
      } catch { /* no microphone, or not allowed: the video goes without it */ }
    }
    // a recording takes one sound track: the computer's sound and the microphone are mixed
    let audio: AudioContext | undefined, sound: MediaStreamTrack[] = sounds;
    if (sounds.length > 1) {
      audio = new AudioContext();
      const out = audio.createMediaStreamDestination();
      for (const tr of sounds) audio.createMediaStreamSource(new MediaStream([tr])).connect(out);
      sound = out.stream.getAudioTracks();
    }
    const type = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'].find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
    const recorder = new MediaRecorder(new MediaStream([...display.getVideoTracks(), ...sound]), type ? { mimeType: type } : undefined);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    recorder.start(1000);
    this.recClock = { ms: 0, since: Date.now() };
    this.studio = { ...this.studio, audio: !!options?.audio, systemAudio: !!options?.systemAudio, camera: false };
    // "Stop sharing" in the browser ends the recording like Stop
    display.getVideoTracks()[0]?.addEventListener('ended', () => { void this.stopRecording(); });
    return new Promise((resolve) => {
      this.recording = { resolve, mode, media: { recorder, tracks, chunks, audio } };
      this.emit('record-state', this.mockClock());
    });
  }
  /** Ends a real recording; resolves to the video kept as a file of the page (null: discarded). */
  private finishInBrowser(r: NonNullable<MockBackend['recording']>, keep: boolean) {
    const m = r.media!;
    const done = () => {
      m.tracks.forEach((tr) => tr.stop());
      void m.audio?.close();
      if (!keep) { r.resolve(null); return; }
      const type = m.recorder.mimeType || 'video/webm';
      const path = `${DROPPED_FOLDER}/Screen Recording ${this.stamp()}.${type.includes('mp4') ? 'mp4' : 'webm'}`;
      droppedFiles.set(path, { file: new File(m.chunks, baseName(path), { type: type.split(';')[0] }) });
      r.resolve(path);
    };
    if (m.recorder.state === 'inactive') done();
    else { m.recorder.addEventListener('stop', done, { once: true }); m.recorder.stop(); }
  }
  async stopRecording() {
    const r = this.recording; this.recording = null;
    if (r?.media) { this.emit('record-state', { ...this.mockClock(), phase: 'stopping' }); this.finishInBrowser(r, true); return; }
    if (r) this.emit('record-state', { ...this.mockClock(), phase: 'stopping' });
    r?.resolve(`/mock/Videos/SkitchCraft/Screen Recording ${this.stamp()}.mp4`);
  }
  /** Mock recording clock: time recorded before the running segment, and when that segment started (null: paused). */
  private recClock = { ms: 0, since: null as number | null };
  private mockClock(): RecordState {
    const c = this.recClock;
    return { phase: c.since == null ? 'paused' : 'recording', recordedMs: c.ms + (c.since == null ? 0 : Date.now() - c.since), canPause: true };
  }
  async pauseRecording(paused: boolean) {
    if (!this.recording) return;
    const rec = this.recording.media?.recorder;
    if (rec) { if (paused && rec.state === 'recording') rec.pause(); else if (!paused && rec.state === 'paused') rec.resume(); }
    const c = this.recClock;
    if (paused && c.since != null) { c.ms += Date.now() - c.since; c.since = null; }
    if (!paused && c.since == null) c.since = Date.now();
    this.emit('record-state', this.mockClock());
  }
  /** (A studio window previewed alone, `?window=rec-bar`, sees a paused recording.) */
  async recordStatus() { return this.recording || new URLSearchParams(location.search).get('window')?.startsWith('rec-') ? this.mockClock() : null; }
  onRecordState(cb: (s: RecordState) => void) { return this.on<RecordState>('record-state', cb); }
  async cancelRecording() {
    const r = this.recording; this.recording = null;
    if (r?.media) this.finishInBrowser(r, false); else r?.resolve(null);
  }
  async recordRegionPicked() {}
  async recordScreenPicked() {}
  onRecordHover(cb: (index: number) => void) { return this.on<number>('record-hover', cb); }
  onRecordPointer(cb: (at: PointerAt) => void) { return this.on<PointerAt>('record-pointer', cb); }
  /** Mock: set `localStorage['sc.mock.noRecorder'] = 'true'` to see the setup sheet. */
  async recordSetup(): Promise<RecordSetup> {
    if (webHost()) return { missing: [], command: null, downloadUrl: null, blocked: false };
    return this.store.get('noRecorder', false)
      ? { missing: ['ffmpeg'], command: 'winget install --id Gyan.FFmpeg -e', downloadUrl: 'https://ffmpeg.org/download.html', blocked: false }
      : { missing: [], command: null, downloadUrl: null, blocked: false };
  }
  /** Mock: set `localStorage['sc.mock.noCapturer'] = 'true'` to see Linux without a screenshot tool. */
  async captureSetup(): Promise<RecordSetup> {
    return this.store.get('noCapturer', false)
      ? { missing: ['grim', 'slurp'], command: 'sudo apt install grim slurp', downloadUrl: null, blocked: false }
      : { missing: [], command: null, downloadUrl: null, blocked: false };
  }
  async pasteImage(): Promise<ImageSummary | null> {
    await sleep(80);
    const real = await this.browserClipboardPicture();
    if (real) {
      const ext = real.file.name.match(/\.[a-z0-9]+$/i)?.[0] ?? '.png';
      const path = `${DROPPED_FOLDER}/Pasted image ${this.stamp()}${ext}`;
      droppedFiles.set(path, real);
      return this.openImage(path);
    }
    return this.store.get('clipboardEmpty', false) || await loadShowcase() ? null : this.newDoc(`Pasted image ${this.stamp()}`, 1280, 800);
  }
  async captureShortcuts(): Promise<ShortcutState> {
    const defaults: CaptureShortcuts = {
      region: 'CommandOrControl+Shift+2', window: null, screen: 'CommandOrControl+Shift+1',
      recordRegion: 'CommandOrControl+Alt+Shift+2', recordWindow: null, recordScreen: 'CommandOrControl+Alt+Shift+1',
    };
    return { shortcuts: { ...defaults, ...this.store.get<CaptureShortcuts>('shortcuts', defaults) }, errors: [] };
  }
  async setCaptureShortcuts(shortcuts: CaptureShortcuts): Promise<ShortcutState> { this.store.set('shortcuts', shortcuts); return { shortcuts, errors: [] }; }
  async traySettings(): Promise<TraySettings | null> { return null; }
  async setTraySettings(s: TraySettings): Promise<TraySettings> { return s; }
  onCaptureShortcut(cb: (mode: CaptureMode, hideWindow: boolean) => void) { return this.on<CaptureMode>('capture-shortcut', (m) => cb(m, false)); }
  onRecordShortcut(cb: (mode: CaptureMode) => void) { return this.on<CaptureMode>('record-shortcut', cb); }
  /** The recent files kept in this browser; before any, the showcase's (`recent` in its manifest). */
  private async recents(): Promise<RecentFile[]> {
    const kept = this.store.get<RecentFile[] | null>('recents', null);
    if (kept) return kept;
    const show = await loadShowcase();
    return (show?.manifest.recent ?? []).map((path, i) => ({
      path, fileName: baseName(path), lastOpenedMs: Date.now() - (i + 1) * 3_600_000, fileType: path.split('.').pop() ?? null, width: null, height: null, exists: true,
    }));
  }
  async recentList(limit = 20): Promise<RecentFile[]> { return (await this.recents()).slice(0, limit); }
  async recentAdd(path: string, info: { fileType?: string; width?: number; height?: number } = {}) {
    // a dropped, pasted or saved file lives in this page only: after a reload it could not be opened again
    if (path.startsWith(`${DROPPED_FOLDER}/`) || path.startsWith(`${SAVED_FOLDER}/`) || path.startsWith('/mock/forks/')) return;
    const rest = (await this.recents()).filter((r) => r.path !== path);
    const entry: RecentFile = { path, fileName: path.split(/[\\/]/).pop() || path, lastOpenedMs: Date.now(), fileType: info.fileType ?? null, width: info.width ?? null, height: info.height ?? null, exists: true };
    this.store.set('recents', [entry, ...rest].slice(0, 50));
    this.emit('recents-changed', null);
  }
  async recentClear() { this.store.set('recents', []); this.emit('recents-changed', null); }
  onRecentsChanged(cb: () => void) { return this.on<unknown>('recents-changed', () => cb()); }
  async prefGet<T>(key: string) { return this.store.get<T | null>(`pref.${key}`, null); }
  async prefSet(key: string, value: unknown) { this.store.set(`pref.${key}`, value); }
  async recoveryBegin() { return `${this.tab}-${Date.now()}`; }
  async recoverySave(sessionId: string, items: RecoveryItem[]) {
    const all = this.store.get<Record<string, MockSession>>('recovery', {});
    this.released.delete(sessionId);
    if (!items.length) delete all[sessionId];
    else all[sessionId] = { owner: this.tab, createdMs: all[sessionId]?.createdMs ?? Date.now(), updatedMs: Date.now(), items };
    this.store.set('recovery', all);
  }
  async recoveryList(): Promise<RecoverySession[]> {
    const all = this.store.get<Record<string, MockSession>>('recovery', {});
    // like the host: the newest RECOVERY_LISTED orphans; the older ones are deleted
    const orphans = Object.entries(all).filter(([, s]) => s.owner !== this.tab).sort(([, a], [, b]) => b.updatedMs - a.updatedMs);
    if (orphans.length > RECOVERY_LISTED) {
      for (const [id] of orphans.slice(RECOVERY_LISTED)) delete all[id];
      this.store.set('recovery', all);
    }
    return orphans.slice(0, RECOVERY_LISTED).map(([id, s]) => mockSessionInfo(id, s));
  }
  async recoveryRestore(sessionId: string): Promise<RecoveredItem[]> {
    const s = this.released.get(sessionId) ?? this.store.get<Record<string, MockSession>>('recovery', {})[sessionId];
    if (!s) throw { code: 'not_found', message: 'No such recovery session' };
    // a session of this page still has its pictures; those of another page are gone (a stand-in is shown)
    const own = sessionId.startsWith(`${this.tab}-`);
    return s.items.map((i) => {
      const d = own && i.imageDocId != null ? this.docs.get(i.imageDocId) : undefined;
      return {
        key: i.key, sourcePath: i.sourcePath, fileName: i.fileName, annotations: i.annotations, crop: i.crop, backdrop: i.backdrop ?? null, sourceChanged: false,
        image: i.imageDocId != null ? this.newDoc(i.fileName, d?.width ?? 4000, d?.height ?? 3000, d?.picture) : null,
      };
    });
  }
  async recoveryDiscard(sessionId: string) { await this.recoverySave(sessionId, []); }
  async recoveryRelease(sessionId: string): Promise<RecoverySession | null> {
    const all = this.store.get<Record<string, MockSession>>('recovery', {});
    const s = all[sessionId];
    if (!s) return null;
    if (webHost()) { this.released.set(sessionId, s); delete all[sessionId]; } else s.owner = '';
    this.store.set('recovery', all);
    return mockSessionInfo(sessionId, s);
  }
  async newWindow(paths: string[] = []) {
    const u = new URL(window.location.href); u.searchParams.delete('demo');
    u.searchParams.delete('open');
    for (const p of paths) u.searchParams.append('open', p);
    window.open(u.toString(), '_blank');
  }
  async setWindowDirty(count: number) { this.dirty = count; }
  private dirty = 0;
  async confirmQuit() { this.emit('mock-quit', null); }
  onOpenPaths(cb: (paths: string[]) => void) { return this.on<string[]>('open-paths', cb); }
  async uiReady(): Promise<string[]> { return []; }
  onMenuCommand(cb: (id: string) => void) { return this.on<string>('menu-command', cb); }
  async diagnostics() { return `SkitchCraft (${webHost() ? 'browser demo' : 'browser mock'})\nSystem: ${navigator.userAgent}\nUpdates: off\n`; }
  /** `?crash=1` in the mock: pretend the last run crashed. */
  async takeCrashReport() { return new URLSearchParams(location.search).has('crash') ? 'thread \'main\' panicked at src/mock.rs:1:1:\nmock crash' : null; }
  async logPath() { return '/mock/logs/skitchcraft.log'; }
  async logUiError(message: string) { console.warn('[ui error]', message); }
  async siteCheck() { return 'not available in the browser'; }
  /** The annotated picture (at most 2000 px) for a real picture; a small stand-in for the mock's. */
  async feedbackImage(docId: number, a: Annotation[], crop: Rect | null, pad: Padding | null): Promise<string> {
    const picture = this.docs.get(docId)?.picture;
    if (picture) {
      const flat = await flatten(picture, crop, pad, a.length > 0);
      const k = Math.min(1, 2000 / Math.max(flat.width, flat.height));
      const { c, g } = canvas(flat.width * k, flat.height * k);
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      g.imageSmoothingQuality = 'high'; g.drawImage(flat, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.85).split(',')[1];
    }
    const c = document.createElement('canvas'); c.width = 320; c.height = 200;
    const g = c.getContext('2d')!;
    g.fillStyle = '#dfe6ee'; g.fillRect(0, 0, 320, 200);
    g.strokeStyle = '#e3306c'; g.lineWidth = 6; g.strokeRect(60, 50, 200, 100);
    return c.toDataURL('image/jpeg', 0.85).split(',')[1];
  }
  /** `?update=1` in the mock: an update is available, with notes in the format of scripts/release/notes.sh. */
  async updateSupported() { return new URLSearchParams(location.search).has('update'); }
  /** The browser: no rating is asked for by itself; Help ▸ Star on GitHub… opens the page.
   * Mock: set `localStorage['sc.mock.distribution'] = '"direct"'` to see the request to rate the app. */
  async distribution(): Promise<Distribution> { return webHost() ? 'web' : this.store.get<Distribution>('distribution', 'web'); }
  async requestStoreReview(): Promise<'page' | 'prompt'> { throw unavailable('App Store reviews need the Mac App Store build'); }
  async updateCheck(): Promise<UpdateInfo | null> {
    await sleep(300);
    return new URLSearchParams(location.search).has('update') ? { version: '9.9.9', currentVersion: '0.1.0', notes: MOCK_NOTES } : null;
  }
  async updateInstall() {
    const total = 10_000_000;
    for (let d = 0; d <= total; d += 1_000_000) { this.emit('update-progress', { downloaded: d, total }); await sleep(120); }
    location.reload();
  }
  onUpdateProgress(cb: (p: UpdateProgress) => void) { return this.on<UpdateProgress>('update-progress', cb); }
  onQuitRequested(cb: (unsaved: number) => void) { return this.on<number>('quit-requested', cb); }
  async onCloseRequested(cb: () => Promise<boolean>) {
    const off = await this.on<null>('close-requested', () => { void cb().then((ok) => { if (ok) this.emit('mock-closed', null); }); });
    const warn = (e: BeforeUnloadEvent) => { if (this.dirty > 0) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => { off(); window.removeEventListener('beforeunload', warn); };
  }
  async closeWindow() { this.emit('mock-closed', null); }
  async setWindowTitle(title: string) { document.title = title; }
}

/** Test hook: drive host events of the browser mock (`window.__scMock.emit('menu-command', 'file.save')`). */
declare global { interface Window { __scMock?: { emit(event: string, payload: unknown): void } } }

export async function createBackend(): Promise<Backend> {
  if (isTauri()) { const b = new TauriBackend(); await b.init(); return b; }
  const mock = new MockBackend();
  window.__scMock = { emit: (event, payload) => mock.emit(event, payload) };
  return mock;
}

/** Mock PNG for image annotations: a gradient card of that size (canvas; a 1×1 PNG outside a browser). */
function mockLayer(width: number, height: number): ImageLayerData {
  const blank = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  if (typeof document === 'undefined') return { dataUrl: blank, width, height };
  const c = document.createElement('canvas'); c.width = width; c.height = height;
  const g = c.getContext('2d'); if (!g) return { dataUrl: blank, width, height };
  const grad = g.createLinearGradient(0, 0, width, height); grad.addColorStop(0, '#4f8cff'); grad.addColorStop(1, '#ff5fa2');
  g.fillStyle = grad; g.fillRect(0, 0, width, height);
  g.fillStyle = 'rgba(255,255,255,0.9)'; g.font = `${Math.max(12, Math.round(height / 6))}px sans-serif`; g.fillText('Pasted', width * 0.1, height * 0.55);
  return { dataUrl: c.toDataURL('image/png'), width, height };
}
