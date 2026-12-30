export interface LevelInfo { width: number; height: number; cols: number; rows: number }
export interface ImageSummary {
  docId: number; path: string; fileName: string; format: string; fileSize: number;
  width: number; height: number; tileSize: number; levels: LevelInfo[];
  exifOrientation: number; iccProfile: string | null; colorConverted: boolean;
  sourceBitDepth: number; hasAlpha: boolean;
  timings: { decodeMs: number; orientMs: number; colorMs: number; pyramidMs: number; totalMs: number };
  memoryBytes: number; fromCache: boolean;
  /** v3: true for an in-session result of `edit_image` (backed by a temp file; `path` is that file). */
  derived?: boolean;
}
export interface FolderEntry {
  path: string; name: string; size: number; modifiedMs: number;
  /** Pixel size, read from the header only for the `dimensions` sort (null when unknown). */
  width?: number | null; height?: number | null;
}
export type FolderSort = 'name' | 'modified' | 'size' | 'dimensions';
export interface FolderListing { listingId: number; folder: string; entries: FolderEntry[]; selectedIndex: number | null }
export interface ExportReport {
  outPath: string; width: number; height: number; renderMs: number; encodeMs: number;
  bytes: number; redactionsVerified: boolean; warnings: string[];
}
export interface EngineStats {
  openImages: number; residentBytes: number; budgetBytes: number;
  tilesServed: number; avgTileMs: number; thumbsServed: number; avgThumbMs: number;
}
export interface CmdError {
  code: 'not_found' | 'unsupported' | 'too_large' | 'decode_failed' | 'io' | 'invalid' | 'redaction_failed'
    | 'cancelled' | 'busy' | 'unavailable' | 'permission_denied';
  message: string;
}

export type Point = { x: number; y: number };
export type Rect = { x: number; y: number; width: number; height: number };
/** Shape of a pixel selection: its rectangle, or the ellipse inscribed in it. */
export type RegionShape = 'rect' | 'ellipse';
export type Color = { r: number; g: number; b: number; a: number };
export type Stroke = { color: Color; width: number };
export type StampSymbol = 'check' | 'cross' | 'heart' | 'star' | 'question' | 'exclamation' | 'info' | 'flag' | 'lock' | 'pause';

/** A change to the links of a PDF page, carried by an invisible `highlight` annotation (so it is undone, redone and kept like any annotation): a link the user made (`bounds` is its box), or what became of one of the PDF's own links. */
export interface LinkNote {
  /** A web or mail address (http, https, mailto). */
  url?: string;
  /** A page of the same PDF, 0-based. */
  page?: number;
  /** The id of the PDF's own link this stands for: that link is changed to this one, or removed. */
  replaces?: string;
  /** The PDF's own link `replaces` is removed. */
  removed?: boolean;
}

/**
 * Annotation model v3 (contract: docs/phase0/prototype-architecture.md, "sc-annotate").
 * - `rotation`: degrees, clockwise on screen, around the kind's pivot (absent = 0).
 * - `outline`: halo ("border") color; absent = opaque white; alpha 0 = no halo.
 * - arrow `via`: point the centerline passes through at t = 0.5 (absent/null = straight).
 * - arrow `via2`: with `via`, a second bend: the centerline goes smoothly through `via`, then `via2` (absent/null = one bend at most).
 * - arrow `head`: absent/true = a tapered arrow; false = a plain line of constant width (the Line shape), same handles and bend.
 * - arrow, rect, ellipse, triangle, marker, stamp, pen (not the highlighter) `draft`: drawn as if by hand, with the wobble of this seed (a whole number, 0 to 2^32 - 1); absent = clean.
 *   The seed is kept by the copies, so they look the same (annotate/draft.ts).
 * - rect, ellipse, triangle `spotlight`: everything outside the shape is darkened, 0..1 = the opacity of the black layer; absent = no spotlight.
 *   The spotlights of a picture share ONE dim layer with a hole each (annotate/spotlight.ts): it sits just under the first of them.
 * - rect, ellipse `magnify`: the shape shows what is behind it, that many times larger (drawn between 1 and 16); absent = no magnifier.
 *   With it, `glass`: light on it, as on a magnifying glass; `castShadow`: it casts a soft shadow (annotate/glass.ts).
 * - rect, ellipse, triangle `highlight`: only its area is drawn, in its color, translucent (annotate/highlight.ts); absent = no highlight.
 *   The `highlight` kind is the rectangle older versions made; it is still read and drawn.
 * - triangle: its base is the bottom side of `bounds`, its top corner is on the top side, `apex` of the way from left to right
 *   (0..1, absent = 0.5: in the middle). With `rotation`, that is every triangle.
 */
export type Annotation =
  | { kind: 'arrow'; id: string; start: Point; end: Point; stroke: Stroke; via?: Point | null; via2?: Point | null; head?: boolean; outline?: Color; draft?: number }
  | { kind: 'rect'; id: string; bounds: Rect; stroke: Stroke | null; fill: Color | null; cornerRadius: number; rotation?: number; outline?: Color; highlight?: boolean; spotlight?: number; magnify?: number; glass?: boolean; castShadow?: boolean; draft?: number }
  | { kind: 'ellipse'; id: string; bounds: Rect; stroke: Stroke | null; fill: Color | null; rotation?: number; outline?: Color; highlight?: boolean; spotlight?: number; magnify?: number; glass?: boolean; castShadow?: boolean; draft?: number }
  | { kind: 'triangle'; id: string; bounds: Rect; stroke: Stroke | null; fill: Color | null; apex?: number; rotation?: number; outline?: Color; highlight?: boolean; spotlight?: number; draft?: number }
  | { kind: 'text'; id: string; position: Point; content: string; color: Color; size: number; background: Color | null; rotation?: number; outline?: Color;
      /** Edits a line of the PDF page's own text in place (see `PdfLine`): `position` is where the new text sits. */
      line?: PdfLine }
  | { kind: 'marker'; id: string; position: Point; number: number; color: Color; radius: number; rotation?: number; outline?: Color; draft?: number }
  | { kind: 'stamp'; id: string; position: Point; symbol: StampSymbol; color: Color; radius: number; label: string | null; rotation?: number; outline?: Color; draft?: number;
      /** Name of a bundled icon (lib/stampIcons.ts) drawn instead of `symbol`; `symbol` is drawn by readers that do not have it. */
      icon?: string }
  | { kind: 'emoji'; id: string; center: Point; size: number; glyph: string; rotation?: number; outline?: Color }
  | { kind: 'highlight'; id: string; bounds: Rect; color: Color; rotation?: number;
      /** Makes it a link note, not something the user sees (see `LinkNote`). */
      link?: LinkNote }
  | { kind: 'redaction'; id: string; bounds: Rect; method: 'solid' | 'pixelate' | 'blur' | 'erase'; /** not for solid; default rect */ shape?: 'rect' | 'ellipse' }
  | { kind: 'pen'; id: string; points: Point[]; stroke: Stroke; highlighter: boolean; outline?: Color; draft?: number }
  /** A pasted or lifted picture drawn over the base image, stretched to `bounds`. `src` is a `data:image/png;base64,` URL.
   * `opacity` 0..1 (absent = 1). Pivot: center of `bounds`. See docs/layers-selection.md. */
  | { kind: 'image'; id: string; bounds: Rect; src: string; rotation?: number; opacity?: number; outline?: Color };
export type AnnotationKind = Annotation['kind'];
export interface CopyReport { width: number; height: number; renderMs: number; redactionsVerified: boolean; warnings: string[] }

// ------------------------------------------------------------ image edits (v3)

/** Quad corners in document px, ordered top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Point, Point, Point, Point];
export interface RedEye { x: number; y: number; radius: number }
export type RemoveBackgroundMethod = 'auto' | 'vision' | 'flat';
/** Where "make a color transparent" applies: every pixel of that color, or only the area it fills around the point. */
export type ColorScope = 'all' | 'connected';
/** One destructive image operation. The result is a new derived document; annotations are mapped by the UI. */
export type EditOp =
  | { op: 'rotate'; quarterTurns: 1 | 2 | 3 }                     // clockwise
  | { op: 'flip'; axis: 'horizontal' | 'vertical' }
  | { op: 'crop'; rect: Rect }
  | { op: 'extend'; left: number; top: number; right: number; bottom: number } // px, content-aware fill
  | { op: 'upscale'; factor: 2 | 4 }
  | { op: 'perspective'; quad: Quad }
  | { op: 'redEye'; eyes: RedEye[] }
  | { op: 'removeBackground'; method: RemoveBackgroundMethod }
  // P0 completion (docs/p0-completion.md)
  | { op: 'rotateAngle'; degrees: number; fill: AngleFill }        // clockwise, -45..45
  | { op: 'resize'; width: number; height: number }                // exact px, Lanczos3
  | ({ op: 'adjust' } & Adjustments)                                // each value -100..100
  // docs/layers-selection.md: makes the pixels transparent (with an edit region: only those pixels)
  | { op: 'clear' }
  // the color under `point` becomes transparent; tolerance 0..100
  | { op: 'makeTransparent'; point: Point; tolerance: number; scope: ColorScope };
export interface EditResult {
  summary: ImageSummary;
  /** Human-readable notes (method used, "no red-eye found", quality caveats). */
  notes: string[];
}
export interface DocumentQuad { quad: Quad | null; confidence: number }
export interface EditCapabilities {
  /** Methods usable on this machine, best first ('vision' = Apple Vision, macOS 14+). */
  removeBackground: Exclude<RemoveBackgroundMethod, 'auto'>[];
  /** Largest output in pixels an edit may produce. */
  maxPixels: number;
}
export interface EditProgress { fraction: number; stage: string }

// ------------------------------------------------------------ P0 completion (docs/p0-completion.md)

/** `rotateAngle`: crop to image pixels (keeps the aspect ratio) or expand with transparent corners. */
export type AngleFill = 'crop' | 'expand';
/** Color adjustments, each -100..100, 0 = unchanged. Formulas: docs/p0-completion.md "Adjustments". */
export interface Adjustments { exposure: number; temperature: number; brightness: number; contrast: number; saturation: number }

/** PNG pixels for an image annotation (docs/layers-selection.md). */
export interface ImageLayerData { dataUrl: string; width: number; height: number }
/** An edit of an image annotation's pixels. */
export interface LayerEditResult { layer: ImageLayerData; notes: string[] }
/** Transparent pixels added around the base image before annotations are drawn (canvas grown by annotations). */
/** What fills a backdrop: one color, or a gradient as CSS `linear-gradient(<angle>deg, from, to)` (0 runs to the top, 90 to the right). */
export type BackdropFill = { kind: 'color'; color: Color } | { kind: 'gradient'; from: Color; to: Color; angle: number };
/**
 * The backdrop of a document: the picture (as it is after the crop and with the canvas grown by annotations) set on a
 * larger background, with rounded corners and a drop shadow. A property of the document, never burned into its picture.
 * `padding` and `radius` are percents of the picture's shorter side (0..50), `shadow` a strength from 0 (none) to 100:
 * see `backdrop/backdrop.ts` and `crates/sc-annotate/src/backdrop.rs` for what they are in pixels.
 */
export interface Backdrop { fill: BackdropFill; padding: number; radius: number; shadow: number }
/**
 * What makes an export larger than the picture: transparent margins around the base image (the canvas grown by
 * annotations), and the document's backdrop, put around the result last.
 */
export interface Padding { left: number; top: number; right: number; bottom: number; backdrop?: Backdrop | null }

export type ExportFormatId = 'png' | 'jpeg' | 'webp' | 'tiff' | 'bmp' | 'ora';
/** `quality` 1..100 applies to jpeg and lossy webp; `lossless` applies to webp only; `compress` (at most 256 colors, like TinyPNG) to png only. */
export interface ExportOptions { format: ExportFormatId; quality?: number; lossless?: boolean; compress?: boolean }

export type CaptureMode = 'screen' | 'window' | 'region';
/** What a screen recording does now. */
export type RecordPhase = 'recording' | 'pausing' | 'paused' | 'resuming' | 'stopping';
/** A screen recording's state (`record-state` event): time recorded so far without the pauses, when it was sent. */
export interface RecordState { phase: RecordPhase; recordedMs: number; canPause: boolean; /** It ends because the recorded window was closed. */ windowClosed?: boolean;
  /** How much of the video has the camera and the drawings on it (percent), while they are drawn at the end. */ drawn?: number | null;
  /** They could not be drawn: the video is without them. */ extrasLost?: boolean }
export type CapturePermission = 'granted' | 'denied' | 'notNeeded';
export interface CaptureCapabilities {
  platform: 'macos' | 'windows' | 'linux' | 'other';
  /** Empty = capture unavailable on this machine. */
  modes: CaptureMode[];
  /** True when captures can use the operating system's own picker (macOS screencapture, Windows Snipping, the Linux desktop's screenshot tool). */
  systemPicker: boolean;
  /** True when the app picks what to capture on its own overlays, unless the `capture.systemPicker` pref asks for the system's tool. */
  appPicker?: boolean;
  notes: string[];
  /** Modes that can be recorded as a video ([] = screen recording unavailable). */
  videoModes: CaptureMode[];
  /** True when a recording's area is picked with the system's tool (Wayland), false when the app shows its own region picker. */
  videoSystemPicker: boolean;
  /** True when a recording can take the microphone. */
  videoAudio: boolean;
  /** True when a recording can take the computer's own sound (what it plays). */
  videoSystemAudio?: boolean;
  /** True when a recording can leave the mouse pointer out (hidden, or drawn big). */
  videoHidePointer?: boolean;
  /** True when the recording of a window follows it and leaves out the windows over it (false: its rectangle is recorded). */
  videoWindowFollow?: boolean;
  /** True when another app's window can be resized and captured at an exact size (advanced mode). */
  sizedWindow?: boolean;
  /** True when an area can be captured as one tall picture while it scrolls (macOS, advanced mode). */
  scrollCapture?: boolean;
}
/** A window that "Capture sized window" lists: the system's id for it and its name ("App — Title"). */
export interface SizableWindow { id: number; title: string }
/** A screenshot. `blocked`: its picture lacks a window whose app blocks screenshots (macOS, Windows), the one captured or one in the area. */
export interface ScreenCapture { summary: ImageSummary; blocked?: 'window' | 'area' | null }
/** A capture at an asked size. `exact` is false when the app kept its window at another size; `blocked`: the app blocks screenshots of it (Windows). */
export interface SizedCapture { summary: ImageSummary; exact: boolean; blocked?: boolean }
/** A scrolling capture. `complete` is false when the picture reached its tallest size before the end. */
export interface ScrollCapture { summary: ImageSummary; complete: boolean }
/** The picture so far of a running scrolling capture, as its panel shows it. `preview` is a small PNG data URL; `mode`:
 *  who scrolls, the app, the user, or the user because Accessibility access is missing (macOS); `lost`:
 *  the last grabs did not line up (scroll back to where the picture ends, more slowly). */
export interface ScrollInfo { width: number; height: number; preview: string; mode: 'auto' | 'manual' | 'denied'; lost: boolean }
/** What a screen recording adds (recording studio): the microphone, and the camera in a bubble on screen. */
/** How a screen recording shows the mouse pointer: left out, as the system draws it, or big (drawn by the app). */
export type PointerMode = 'hidden' | 'normal' | 'big';
export interface RecordOptions { audio: boolean; /** Which microphone (an `AudioInput` id), null: the default input. */ micDevice?: string | null;
  /** The computer's own sound. */ systemAudio: boolean; camera: boolean; pointer: PointerMode }
/** A microphone a recording can take (`studioAudioInputs`). */
export interface AudioInput { id: string; name: string }
/** The running recording as the studio windows (camera bubble, live drawing, bar) see it: area in logical points, global desktop space. */
export interface StudioInfo { area: { x: number; y: number; w: number; h: number }; scale: number; audio: boolean; /** The microphone can be recorded here (the bar offers its switch). */ canAudio?: boolean;
  /** Which microphone is recorded (an `AudioInput` id), null: the default input. */ micDevice?: string | null;
  /** The computer's own sound is recorded, and can be here. */ systemAudio?: boolean; canSystemAudio?: boolean; camera: boolean;
  /** How the video shows the pointer (`big`: drawn by the drawing overlay), and whether it can be left out here. */ pointer?: PointerMode; canHidePointer?: boolean;
  /** The recorder follows a window and sees it alone: the camera and the drawings are drawn on the video at the end. */ composited?: boolean }
/** Where the drawing overlay draws the big pointer, in its CSS pixels (null: outside the recorded area). */
export type PointerAt = { x: number; y: number } | null;
/** A window a region overlay offers when a window is recorded: its rectangle in that overlay's CSS pixels. */
export interface PickWindow { id: number; rect: { x: number; y: number; w: number; h: number }; title: string }
/** What an overlay picks for: a screenshot (`capture`; `scroll`: a scrolling one) or a recording. `window`: a window is clicked, not a region dragged;
 *  `switch`: Space goes from one to the other. `sized`: the clicked window is made this
 *  size first (width and height in pixels). `again`: the last captured area can be
 *  captured again; `last`: where it is on this overlay, in its CSS pixels (null: on another screen). */
export interface RegionOffer { capture: boolean; scroll: boolean; window: boolean; switch: boolean; sized: [number, number] | null; again: boolean; last: PickedRect | null }
/** What is missing for screen recording, and how to install it (`missing` empty: nothing to install). */
export interface RecordSetup {
  missing: string[]; command: string | null; downloadUrl: string | null;
  /** The desktop does not let apps capture the screen (a Wayland compositor without a screen capture protocol). */
  blocked: boolean;
}
/** A rectangle in CSS pixels of the region picker window. */
export interface PickedRect { x: number; y: number; w: number; h: number }
/** Tauri accelerator strings ("CommandOrControl+Shift+2"); null = no shortcut. */
/** Global shortcuts: a capture (picture) per mode, and `record*` to start a screen recording from any app. */
export interface CaptureShortcuts {
  region: string | null; window: string | null; screen: string | null;
  recordRegion?: string | null; recordWindow?: string | null; recordScreen?: string | null;
}
export type ShortcutKey = keyof CaptureShortcuts;
/** The menu icon (menu bar / notification area / tray), background mode and launch at login. */
export interface TraySettings {
  tray: boolean;
  /** macOS: show the Dock icon (with `tray`: both, menu bar only, Dock only or none). Ignored elsewhere. */
  dock: boolean;
  /** Keep running when the last window closes (macOS: in the menu bar alone, out of the Dock). */
  background: boolean;
  launchAtLogin: boolean;
  /** This build can launch at login (not the Mac App Store build). */
  loginSupported: boolean;
}

export interface ShortcutState { shortcuts: CaptureShortcuts; errors: { key: ShortcutKey; accelerator: string; message: string }[] }

export interface RecentFile {
  path: string; fileName: string; lastOpenedMs: number;
  fileType: string | null; width: number | null; height: number | null;
  /** False when the file no longer exists. */
  exists: boolean;
}

/** One unsaved item of a window, written to the recovery snapshot. */
export interface RecoveryItem {
  /** Navigation key: the source path, or `capture:<n>` / `clipboard:<n>` for documents without a file. */
  key: string;
  sourcePath: string | null;
  fileName: string;
  annotations: Annotation[];
  crop: Rect | null;
  backdrop?: Backdrop | null;
  /** Document whose pixels must be preserved (an edited, captured or pasted image); null = the source file as is. */
  imageDocId: number | null;
  sourceModifiedMs: number | null;
  sourceSize: number | null;
}
export interface RecoverySession {
  id: string; createdMs: number; updatedMs: number;
  items: { key: string; sourcePath: string | null; fileName: string; annotationCount: number; edited: boolean; sourceMissing: boolean; sourceChanged: boolean }[];
}
export interface RecoveredItem {
  key: string; sourcePath: string | null; fileName: string;
  annotations: Annotation[]; crop: Rect | null; backdrop?: Backdrop | null;
  /** The preserved pixels, re-opened as a derived document; null when the item used the source file as is. */
  image: ImageSummary | null;
  /** The source file changed on disk since the snapshot. */
  sourceChanged: boolean;
}

export interface FileStat { exists: boolean; isDir: boolean; size: number; modifiedMs: number | null }
export interface FsChange { path: string; kind: 'modified' | 'removed' | 'created' }

// ------------------------------------------------------------ P1 wave 2b (docs/p1-foundations.md)

/** `image_metadata(path)`: curated EXIF fields plus every readable tag (sc-meta). All null when the file has none. */
export interface ImageMetadata {
  cameraMake: string | null; cameraModel: string | null; lens: string | null;
  /** "1/125 s" */
  exposureTime: string | null;
  fNumber: number | null; iso: number | null;
  focalLengthMm: number | null; focalLength35mm: number | null;
  exposureBiasEv: number | null; flash: string | null; whiteBalance: string | null;
  /** ISO 8601 local time, with the offset when known. */
  dateTaken: string | null;
  orientation: number | null;
  gps: { latitude: number; longitude: number; altitudeM: number | null } | null;
  software: string | null; artist: string | null; copyright: string | null; description: string | null;
  /** [x, y] dots per inch. */
  dpi: [number, number] | null;
  entries: { group: string; tag: string; value: string }[];
}

/** Animated images (GIF, APNG, animated WebP / AVIF), videos and AVIF stills: shown by the media viewer. */
export type MediaKind = 'animated' | 'video' | 'still';
export interface MediaProbe {
  kind: MediaKind;
  /** "gif", "png", "webp", "avif", "mp4", "mov", "webm"... */
  format: string;
  /** How a rotated / flipped copy is saved, or null when this format cannot be saved here. */
  save: 'frames' | 'matrix' | 'ffmpeg' | null;
}
/** A word of text found in a picture (document px, top-left origin). */
export interface TextWord { text: string; x: number; y: number; w: number; h: number }
/** A line of text recognized on a picture. */
export interface TextLine {
  text: string; x: number; y: number; w: number; h: number; words: TextWord[];
  /** The boxes of the words are a guess: only the box of the line was read. */
  approx?: boolean;
}
/** A face found in a picture (document px). */
export interface FaceBox { x: number; y: number; w: number; h: number }
/** A QR code or barcode read in a picture: what it says, its kind ("QR code", "EAN-13"…) and where it is (document px). */
export interface CodeHit { text: string; format: string; x: number; y: number; w: number; h: number }
/**
 * A line of a PDF page's own text that an annotation edits in place (picture pixels of the page). The original line
 * stays where it was: on screen `box` is covered with `paper`, in the saved file the original text is removed and the
 * annotation's text is written as real PDF text with the original's look (`family`, `bold`, `italic`).
 */
export interface PdfLine {
  /** Where the original line sat (its text box). */
  box: Rect;
  /** The original baseline (y) and the text it held, runs joined as read. */
  baseline: number; text: string;
  /** The page's font for the line as a CSS family list, and its weight and slant. */
  family: string; bold: boolean; italic: boolean;
  /** The CSS weight (100 to 900) when the font says more than bold or not; `bold` is this at 600 and above. */
  weight?: number;
  /** Letter spacing of the original, in font sizes (what the page adds after each letter; negative: tighter). */
  tracking?: number;
  /** The paper under the line. */
  paper: Color;
}
/** One page of a PDF being saved: its rendered picture, the edited picture's doc when the page was edited, and its
 * annotations and crop. */
export interface PdfPageSpec { index: number; path: string; docId: number | null; annotations: Annotation[]; crop: Rect | null;
  /** Lines of the page's own text that were edited (not part of `annotations`): the file's text is changed in place. */
  edits?: PdfLineEdit[];
  /** The links of the page as they must be in the saved file; absent: the page's links are left alone. */
  links?: { box: Rect; url?: string; page?: number }[] }
/** What a PDF save could not do exactly for edited text (it went through; each is a count, 0 = nothing to say). */
export interface PdfSaveNotes { standardFont: number; covered: number; flattenedPages: number; lostChars: number }
/** One edited line of a PDF page, as the writer needs it (picture pixels of the page, `text` is what the line says now). */
export interface PdfLineEdit {
  text: string; original: string; box: Rect; baseline: number; x: number; size: number; color: Color; paper: Color;
  bold: boolean; italic: boolean;
  /** Letter spacing in font sizes (see `PdfLine.tracking`). */
  tracking?: number;
}
/** An editable `.skitchcraft` document opened: its picture (a temporary file) and the annotations and crop saved with it. */
export interface OpenedDocument { sourcePath: string; annotations: Annotation[]; crop: Rect | null; backdrop?: Backdrop | null }
/** An animation decoded for playback; frame `i` is raw RGBA at frameWidth x frameHeight. */
export interface AnimationInfo { id: number; width: number; height: number; frameWidth: number; frameHeight: number; delays: number[] }
export interface MediaInfo extends MediaProbe { path: string; fileName: string; fileSize: number; /** URL the web view plays. */ url: string }
/** Clockwise rotation (0, 90, 180, 270) applied after an optional horizontal mirror. */
export interface MediaTransform { rotate: number; flip: boolean }

/** A newer version found by the update check. */
export interface UpdateInfo { version: string; currentVersion: string; notes: string | null }
/** How this copy of the app is distributed: the Mac App Store build, a direct download, a Flatpak, an AppImage, or
 * the page in a browser (the online demo and the development mock). */
export type Distribution = 'appstore' | 'direct' | 'flatpak' | 'appimage' | 'web';
/** Download progress of an update, in bytes (`total` is null when the server does not say). */
export interface UpdateProgress { downloaded: number; total: number | null }
