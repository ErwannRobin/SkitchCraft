import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { AnnotationLayer } from './annotate/AnnotationLayer';
import { RulerReadout } from './annotate/RulerOverlay';
import { ShapeSuggestions } from './annotate/ShapeSuggestions';
import { pictureScale } from './annotate/ruler';
import { usePixelOps } from './annotate/usePixelOps';
import { PixelSelectionBar } from './ui/PixelSelectionBar';
import { PdfLinkLayer, pdfLinkAtPoint } from './viewer/PdfLinkLayer';
import { addLinks, changeLink, isLinkNote, linksToSave, linkTargetText, removeLink, safeLinkUrl, type LinkTarget, type PdfLink } from './viewer/pdfLinks';
import { LinkEditor } from './viewer/LinkEditor';
import { PdfTextLayer, copyPdfText, selectAllPdfText, selectedPdfBoxes, selectedPdfText, type PageFind } from './viewer/PdfTextLayer';
import { PdfFindBar } from './viewer/PdfFindBar';
import { usePdfFind } from './viewer/usePdfFind';
import { findEdits, type FindEdit } from './viewer/pdfFind';
import { pdfLineEdits, pdfSaveLimits } from './annotate/pdfLineEdits';
import { pdfLineAt, pdfLineAtPoint, pdfSelectionStart, pdfSpanAtPoint, pdfSpanOf, selectionStart, type LineRefusal, type PdfLineHit } from './viewer/pdfLine';
import { TOOL_KEYS, type ToolId } from './annotate/toolState';
import { EMPTY_HISTORY, historyDocIds, useAnnotator, type History, type HistoryState } from './annotate/useAnnotator';
import { IMAGE_COMMANDS, useImageEdits, type ImageCommand, type Notify } from './edit/useImageEdits';
import { CompareView } from './compare/CompareView';
import { Filmstrip } from './folder/Filmstrip';
import { GridView } from './folder/GridView';
import { PdfStrips } from './folder/PdfStrips';
import { arrowTarget, isPdfPath, liveParent, pagesKeyTarget, parentMode, type PdfParent } from './folder/stripState';
import type { SortChoice } from './folder/gridMeta';
import { reverseListing, sortAction, type OrderedListing } from './folder/listingSort';
import { InspectorPanel } from './inspector/InspectorPanel';
import { PanelTabs, isPanelTab, type PanelTab } from './inspector/PanelTabs';
import { SESSION_KEY_CATEGORY, displayShortcut, isLinuxPlatform, isMacPlatform, isWindowsPlatform, isNativeMenuChord, keyAllowed, ownsArrowKeys, sessionKeyAction, snapshotForExport, type SessionKeyAction } from './lib/shortcuts';
import { errorMessage, isTauri, type Backend } from './lib/backend';
import { isPdfPagePicture, isPlainPicture } from './lib/pdfPagePath';
import { holdEscape } from './lib/holdEscape';
import type { AngleFill, Annotation, Backdrop, EditOp, PdfPageSpec, TextLine, CodeHit, MediaInfo, MediaProbe, MediaTransform, ExportFormatId, ExportOptions, FolderListing, ImageLayerData, ImageSummary, Point, Rect, RecoverySession } from './lib/types';
import { usePlatform, type PlatformHost } from './platform/usePlatform';
import { useDialogs } from './session/Dialogs';
import { baselineFrom, dirtyKeys, shouldKeepHistory, type Baseline } from './session/dirty';
import { indexByPath } from './session/fsChange';
import { PDF_LOSS_TEXT, pagesLabel, pdfExportLosses } from './session/pdfExport';
import { buildRecoveryItems, planRestore, type OriginInfo, type RecoveryEntry } from './session/recoveryItems';
import { buildExportOptions, extFor, normalizeExportPrefs, stemOf } from './session/save';
import type { CloudFolder as SyncedFolder, DragFile, ShareService } from './lib/backend';
import { useFileWatch } from './session/useFileWatch';
import { useRecoveryAutosave, useRecoveryList } from './session/useRecovery';
import { storedExportPrefs, useSave } from './session/useSave';
import { buildSendTargets, parseSendId } from './session/sendTargets';
import { quickShareTargets, useShareUsage } from './session/shareUsage';
import { AccountSheet } from './cloud/account/AccountSheet';
import { clearAccountCopy, readAccountCopy } from './cloud/account/accountModel';
import { CloudLibrary } from './cloud/library/CloudLibrary';
import { clearCopy } from './cloud/library/paging';
import type { Scope as LibraryScope, Sort as LibrarySort } from './cloud/library/model';
import { PlanSheet } from './cloud/plans/PlanSheet';
import { FirstShareSheet, needsFirstShare } from './cloud/FirstShareSheet';
import { ResultAnnouncer, ResultPopover } from './cloud/ResultPopover';
import { useSharedChip } from './cloud/useSharedChip';
import { fingerprintOf } from './cloud/sharedChipModel';
import { copyRetryable, copyText as resultCopyText, errorViewOf, newSession, rememberStripMoment, showStripMoment, UNDO_MS, withCopy, withDone, withError, withProgress, type CopyKind, type ResultSession } from './cloud/resultPopoverModel';
import { accountFromWire, buildSidecar, cloudLinkFromWire, linkOpening, type CloudLink, codeResultFromWire, devicesFromWire, signInStartFromWire, signInStatusFromWire, cloudErrorFix, cloudErrorMessage, cloudFixLabel, currentConfig, isCancelled, isQuotaError, loadCloudConfig, newUploadId, planOffers, shareModePref, sizeText, titleFromName, type CloudFix, type CloudFolder, type CloudTag, type Publication, type ShareMode } from './lib/cloud';
import { CLOUD_ENABLED } from './lib/cloudSwitch';
import type { ExportChoice } from './session/exportChoice';
import { runSelftest } from './selftest';
import { ImageCanvas, type CanvasHandle } from './viewer/ImageCanvas';
import { clipInset } from './viewer/viewport';
import { COVERED_REASON, baseName, beside, parentPath, buildCommands, type CommandHost, type ImageCmdItem, type WheelMode } from './ui/commands';
import { CommandPalette } from './ui/CommandPalette';
import { ContextMenu, type MenuEntry } from './ui/ContextMenu';
import { EmptyState } from './ui/EmptyState';
import { saveToolStyle } from './record/studio';
import { ShortcutsSheet } from './ui/ShortcutsSheet';
import { StatusBar, type ZoomChoice } from './ui/StatusBar';
import { StickerPanel } from './ui/StickerPanel';
import { loadJson, saveJson } from './ui/storage';
import { Toasts, useToasts, type ToastAction } from './ui/Toasts';
import { resizeFrame, type Edge, type Frame } from './platform/windowFrame';
import { TitleBar, useWindowState } from './platform/TitleBar';
import { MediaView } from './media/MediaView';
import { editPointMap } from './annotate/transform';
import type { PdfDoc } from './lib/pdf';
import { flatWords, readingOrder, selectedText, wordAt, type FlatWord } from './annotate/textSelection';
import { defaultStrokeWidth, hitTest, newId } from './annotate/geometry';
import { drawnBounds } from './annotate/draft';
import { decodeAnnotations, encodeAnnotations, pasteCopies } from './annotate/annotationClipboard';
import { keepRedactionsInside } from './annotate/keepInside';
import { placeImageBounds } from './annotate/placeImage';
import { measureText } from './annotate/measure';
import { contentCrop } from './annotate/contentCrop';
import { canvasExtent, isGrown } from './annotate/extent';
import { BackdropBar } from './backdrop/BackdropBar';
import { LanguagesBar, languageName } from './languages/LanguagesBar';
import { exportLanguages, languageFiles, languageSnapshot, type LanguagesSource } from './languages/exportLanguages';
import { addLanguage, fitsPicture, inShownLanguage, languagesOf, mainForm, ownLanguages, removeLanguage, renameMain, setLanguagePicture, unfitPictures, withoutPictures } from './languages/languages';
import { annotationClipPath, backdropLayout, documentBackdrop, lastBackdrop, normalizeBackdrop, rememberBackdrop } from './backdrop/backdrop';
import { rotateAngleDims } from './edit/editDims';
import { NO_CORRECTIONS, correctionMatrix, cssMatrix, isIdentity, keystoneQuad, shareOf, throughView, type CorrectionKind, type Corrections } from './edit/corrections';
import { createPlayer, type AnimationPlayer } from './annotate/animationPlayer';
import { cutsVideo, VideoTransport, VideoUnderlay, useVideoJob, type VideoCut } from './annotate/VideoUnderlay';
import type { Size, View } from './viewer/viewport';
import { applyMediaOp, IDENTITY, turnDelta, turnedSize, type MediaOp } from './media/transform';
import { currentLang, t, useLang } from './i18n';
import { ContextBar, type CropRotation } from './ui/ContextBar';
import { ToolKeys } from './ui/ToolKeys';
import { StageCorners, useBackgroundControls, type LocalRect } from './ui/StageCorners';
import { NotificationCenter } from './ui/NotificationCenter';
import { HistoryPanel } from './ui/HistoryPanel';
import { AboutSheet } from './ui/AboutSheet';
import { CodesSheet } from './ui/CodesSheet';
import { linkAt, pictureLinks, shortLink, type PictureLink } from './viewer/pictureLinks';
import { useSupport } from './support/useSupport';
import { record, useNotifications } from './ui/notifications';
import tauriConf from '../src-tauri/tauri.conf.json';
import { StageBand, TopBar } from './ui/TopBar';
import { StampPreview } from './ui/StampPreview';
import { ToolPalette } from './ui/ToolPalette';
import { isAdvanced, useAdvanced } from './ui/advancedMode';

const params = new URLSearchParams(window.location.search);
const mac = isMacPlatform();
/** The online demo (the browser mock fed with the showcase): the browser stands in for the computer. */
const webDemo = !isTauri() && params.has('showcase');
/** ⌘W and ⇧⌘W belong to the native menu in the macOS app; in a browser the page takes them (where the browser lets it). */
const nativeMenu = mac && isTauri();
/** Pin to screen needs a window of its own: the desktop app only (the browser and the online demo have none). */
const canPin = isTauri();
/** Windows and Linux: the window has no system frame; the app draws its title bar with the menus (TitleBar). */
const windows = isWindowsPlatform();
const linux = isLinuxPlatform();
/** Measure tool: what an arrow key moves a measured point by (document px). */
const RULER_ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const WHEEL_KEY = 'skitch.wheelMode';
const PANEL_KEY = 'skitch.stickersOpen';
const TAB_KEY = 'skitch.panelTab';
const SORT_KEY = 'skitch.grid.sort';
const THUMB_KEY = 'skitch.grid.thumb';
const DEFAULT_SORT: SortChoice = { key: 'name', descending: false };
const DEFAULT_THUMB = 160;
/** A derived document nobody has referenced yet (an edit still being applied) is spared for this long. */
const DERIVED_GRACE_MS = 30_000;

const isWheelMode = (v: unknown): v is WheelMode => v === 'auto' || v === 'zoom' || v === 'pan';
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const isSort = (v: unknown): v is SortChoice => {
  const o = v as SortChoice | null;
  return !!o && typeof o === 'object' && ['name', 'modified', 'size', 'dimensions'].includes(o.key) && typeof o.descending === 'boolean';
};
const isThumb = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 96 && v <= 256;
/** Two documents shown side by side (CompareView replaces the stage). */
interface CompareState { left: ImageSummary; right: ImageSummary }
type Overlay = { kind: 'palette' } | { kind: 'shortcuts' } | { kind: 'menu'; x: number; y: number; entries: MenuEntry[] } | null;

const EDGES: Edge[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
const MIN_W = 800, MIN_H = 600;
const RESIZE_DIRECTION: Record<Edge, string> = { n: 'North', s: 'South', e: 'East', w: 'West', ne: 'NorthEast', nw: 'NorthWest', se: 'SouthEast', sw: 'SouthWest' };
/**
 * macOS and Windows: the window is transparent below the status bar (the drag tab hangs there) and has no native resizing, whose
 * edge would sit in that invisible area. These zones along the VISIBLE border and corners resize the window instead
 * (tao cannot start a native resize on macOS). While shrinking, the page is laid out at the new size first and the
 * window follows, so the tab at the bottom is never cut, not even for a frame. `native` (Windows): the system resizes
 * the window from these zones.
 */
function WindowEdges({ native = false }: { native?: boolean }) {
  // pointer positions are window-relative plus the window origin we set ourselves: the page's screenX / screenY use
  // other (sometimes flipped) coordinates on macOS and made the window run away
  const drag = useRef<{ edge: Edge; sx: number; sy: number; cx: number; cy: number; ox: number; oy: number; start: Frame | null; busy: boolean; next: Frame | null; last: Frame | null } | null>(null);
  const root = document.documentElement;
  const invoke = async <T,>(cmd: string, args?: Record<string, unknown>) => (await import('@tauri-apps/api/core')).invoke<T>(cmd, args);
  const apply = (f: Frame) => {
    const d = drag.current; if (!d || !d.start) return;
    if (d.busy) { d.next = f; return; }
    d.busy = true; d.last = f;
    // shrinking: lay the page out at the new size before the window gets smaller, so the tab is never cut
    if (f.width < window.innerWidth) root.style.width = `${f.width}px`;
    if (f.height < window.innerHeight) root.style.height = `${f.height}px`;
    // the window moves only when its top or left edge is dragged
    const moves = d.edge.includes('n') || d.edge.includes('w');
    void invoke('set_window_frame', { x: moves && d.edge.includes('w') ? f.x : null, y: moves && d.edge.includes('n') ? f.y : null, width: f.width, height: f.height })
      .catch(() => {}).finally(() => {
        const cur = drag.current;
        if (!cur) { root.style.width = ''; root.style.height = ''; return; }
        root.style.width = `${f.width}px`; root.style.height = `${f.height}px`; // growing: follow the bigger window
        if (cur.edge.includes('w')) cur.ox = f.x;
        if (cur.edge.includes('n')) cur.oy = f.y;
        cur.busy = false;
        if (cur.next) { const n = cur.next; cur.next = null; apply(n); }
      });
  };
  const down = (edge: Edge) => (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    if (native) {
      void import('@tauri-apps/api/window').then(({ getCurrentWindow }) =>
        getCurrentWindow().startResizeDragging(RESIZE_DIRECTION[edge] as Parameters<ReturnType<typeof getCurrentWindow>['startResizeDragging']>[0])).catch(() => {});
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const d = { edge, sx: 0, sy: 0, cx: e.clientX, cy: e.clientY, ox: 0, oy: 0, start: null as Frame | null, busy: false, next: null as Frame | null, last: null as Frame | null };
    drag.current = d;
    // the window's frame as Tauri sees it
    void invoke<Frame>('window_frame').then((f) => {
      if (drag.current !== d) return;
      d.start = f; d.ox = f.x; d.oy = f.y; d.sx = f.x + d.cx; d.sy = f.y + d.cy;
    }).catch(() => { drag.current = null; });
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current; if (!d || !d.start) return;
    const s = d.start, dx = d.ox + e.clientX - d.sx, dy = d.oy + e.clientY - d.sy;
    const f = resizeFrame(s, d.edge, dx, dy, MIN_W, MIN_H);
    if (d.last && f.x === d.last.x && f.y === d.last.y && f.width === d.last.width && f.height === d.last.height) return;
    apply(f);
  };
  const up = () => {
    const d = drag.current; drag.current = null;
    if (d && !d.busy) { root.style.width = ''; root.style.height = ''; }
  };
  return (
    <>
      {EDGES.map((edge) => (
        <div key={edge} className={`win-edge ${edge}`} aria-hidden="true" onPointerDown={down(edge)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} />
      ))}
    </>
  );
}

/** The image open when the app quits, offered at the next start among the recent files (localStorage: available before the first paint). */
interface LastImage { path: string; annotations: Annotation[]; crop: Rect | null; backdrop?: Backdrop | null; /** `path` is a PDF: the page shown (0-based); the annotations and crop are that page's. */ page?: number }
/** Where a PDF opens: a page, with the annotations it had (a restart). */
interface PdfStart { page: number; annotations: Annotation[]; crop: Rect | null }
const LAST_IMAGE_KEY = 'sc.lastImage';
function loadLastImage(): LastImage | null {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_IMAGE_KEY) ?? 'null') as LastImage | null;
    return v && typeof v.path === 'string' && Array.isArray(v.annotations) ? v : null;
  } catch { return null; }
}
function rememberLastImage(v: LastImage) {
  try { localStorage.setItem(LAST_IMAGE_KEY, JSON.stringify(v)); return; } catch { /* storage full (pasted pictures are big data URLs) or off */ }
  // never leave a stale entry: retry without the pasted pictures and those of the languages
  try { localStorage.setItem(LAST_IMAGE_KEY, JSON.stringify({ ...v, annotations: withoutPictures(v.annotations.filter((a) => a.kind !== 'image')) })); } catch { /* storage off */ }
}
function forgetLastImage() { try { localStorage.removeItem(LAST_IMAGE_KEY); } catch { /* storage off */ } }

/** An image taken off screen that ⌘Z can bring back (see `parked`). */
interface Parked {
  doc: ImageSummary; history: History; store: Map<string, History>; baselines: Map<string, Baseline>; origins: Map<string, OriginInfo>;
  statCache: Map<string, { modifiedMs: number | null; size: number | null }>; derived: Map<number, { born: number }>;
  listing: FolderListing | null; index: number | null; strip: boolean; virtual: number | null; virtualBase: { id: number; paths: string[] } | null;
  replacedBy: number | null;
}
/** Animated GIF / APNG / WebP and MP4 / M4V / MOV videos open in the annotation workspace; other videos and AVIF stay in the media viewer. */
const annotatable = (p: MediaProbe) => (p.kind === 'animated' && ['gif', 'png', 'apng', 'webp'].includes(p.format))
  || (p.kind === 'video' && ['mp4', 'm4v', 'mov'].includes(p.format));

/** A cancelled video job is not a failure. */
const wasCancelled = (e: unknown) => { const m = errorMessage(e); return m.code === 'cancelled' || /cancel/i.test(m.message); };

const APP_VERSION: string = (tauriConf as { version?: string }).version ?? '';

/** The selected text of the picture: highlighted words and a Copy button by the end of the selection. */
function TextSelectionView({ words, sel, view, vp, onCopy }: { words: FlatWord[]; sel: { a: number; b: number }; view: View; vp: Size; onCopy(): boolean }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => { setCopied(false); }, [sel.a, sel.b]);
  const s = view.scale, tx = vp.width / 2 - view.cx * s, ty = vp.height / 2 - view.cy * s;
  const [a, b] = sel.a <= sel.b ? [sel.a, sel.b] : [sel.b, sel.a];
  // one band per line, from its first to its last selected word
  const bands: { x: number; y: number; w: number; h: number }[] = [];
  for (let i = a; i <= b && i < words.length; i++) {
    const w = words[i], last = bands[bands.length - 1];
    if (last && i > a && words[i - 1].line === w.line) {
      const x1 = Math.max(last.x + last.w, w.x + w.w), y0 = Math.min(last.y, w.y), y1 = Math.max(last.y + last.h, w.y + w.h);
      last.w = x1 - last.x; last.y = y0; last.h = y1 - y0;
    } else bands.push({ x: w.x, y: w.y, w: w.w, h: w.h });
  }
  const end = bands[bands.length - 1];
  if (!end) return null;
  return (
    <>
      <svg className="text-sel" width={vp.width} height={vp.height} aria-hidden="true">
        <g transform={`matrix(${s} 0 0 ${s} ${tx} ${ty})`}>{bands.map((r, i) => <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} rx={Math.min(4 / s, r.h / 4)} />)}</g>
      </svg>
      <button type="button" className="text-copy" style={{ left: tx + (end.x + end.w) * s + 6, top: ty + (end.y + end.h) * s + 6 }}
        onPointerDown={(e) => e.stopPropagation()} onClick={() => setCopied(onCopy())}>{copied ? t('Copied') : t('Copy text')}{!copied && <kbd>⌘C</kbd>}</button>
    </>
  );
}

/**
 * A PDF page drawn as vectors for the part on screen, at the current zoom (sharp text at any size): redrawn shortly
 * after the view settles; the picture of the page shows under it meanwhile.
 */
function PdfPageUnderlay({ doc, index, pageScale, size, view, vp }: { doc: PdfDoc; index: number; pageScale: number; size: { width: number; height: number }; view: View; vp: Size }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [placed, setPlaced] = useState<{ x: number; y: number; w: number; h: number; key: string } | null>(null);
  const s = view.scale, tx = vp.width / 2 - view.cx * s, ty = vp.height / 2 - view.cy * s;
  // the visible part of the page, in CSS px of the stage
  const x0 = Math.max(0, tx), y0 = Math.max(0, ty), x1 = Math.min(vp.width, tx + size.width * s), y1 = Math.min(vp.height, ty + size.height * s);
  const key = `${index}:${s.toFixed(5)}:${Math.round(x0 - tx)}:${Math.round(y0 - ty)}:${Math.round(x1 - x0)}:${Math.round(y1 - y0)}`;
  useEffect(() => {
    if (x1 <= x0 || y1 <= y0) return;
    const dpr = window.devicePixelRatio || 1;
    let job: { cancel(): void } | null = null, live = true;
    const t = window.setTimeout(() => {
      const c = document.createElement('canvas');
      c.width = Math.ceil((x1 - x0) * dpr); c.height = Math.ceil((y1 - y0) * dpr);
      void import('./lib/pdf').then(({ drawPdfRegion }) => {
        if (!live) return;
        const d = drawPdfRegion(doc, index, pageScale * s * dpr, (x0 - tx) * dpr, (y0 - ty) * dpr, c);
        job = d;
        d.done.then(() => {
          if (!live || !canvas.current) return;
          const out = canvas.current;
          out.width = c.width; out.height = c.height;
          out.getContext('2d')?.drawImage(c, 0, 0);
          setPlaced({ x: x0 - tx, y: y0 - ty, w: x1 - x0, h: y1 - y0, key });
        }).catch(() => {});
      });
    }, 120);
    return () => { live = false; window.clearTimeout(t); job?.cancel(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, index, key]);
  // placed relative to the page, so it follows panning at once (and is redrawn sharp after zooming)
  // shown only at the zoom it was drawn for (meanwhile, the page's picture shows through)
  const fresh = placed && placed.key.split(':')[1] === s.toFixed(5);
  return <canvas ref={canvas} className="pdf-underlay" aria-hidden="true"
    style={fresh ? { left: tx + placed.x, top: ty + placed.y, width: placed.w, height: placed.h } : { display: 'none' }} />;
}

/** Reports (from inside the canvas) the screen rectangle the options bar should leave visible. */
/** Keeps where the canvas draws the picture (or the grown canvas), for the background switches behind it. */
function PictureProbe({ into, rect }: { into: { current: LocalRect }; rect: LocalRect }) {
  useLayoutEffect(() => { into.current = rect; });
  return null;
}
const pictureOnScreen = (view: View, vp: Size, doc: Size, grown: { x?: number; y?: number; width: number; height: number } | null): LocalRect => {
  const s = view.scale, tx = vp.width / 2 - view.cx * s, ty = vp.height / 2 - view.cy * s;
  const b = grown ?? { x: 0, y: 0, width: doc.width, height: doc.height };
  return { x: tx + (b.x ?? 0) * s, y: ty + (b.y ?? 0) * s, width: b.width * s, height: b.height * s };
};
const sameRect = (a: Rect | null, b: Rect | null) => (!a || !b ? a === b : Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1 && Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1);
const intersect = (a: Rect, b: Rect): Rect => {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  return { x, y, width: Math.max(1, Math.min(a.x + a.width, b.x + b.width) - x), height: Math.max(1, Math.min(a.y + a.height, b.y + b.height) - y) };
};
/** The part of a `w` x `h` picture still full of picture once straightened by `deg` (centered). */
const inscribed = (w: number, h: number, deg: number): Rect => {
  const d = rotateAngleDims(w, h, deg, 'crop');
  return { x: (w - d.width) / 2, y: (h - d.height) / 2, width: d.width, height: d.height };
};

/** The animation itself, played by the page exactly where the canvas would draw the image (annotations go above). */
function AnimatedUnderlay({ url, player, doc, view, vp, warp = null }: { url: string; player: AnimationPlayer | null; doc: ImageSummary; view: View; vp: Size; warp?: number[] | null }) {
  const s = view.scale;
  const style = {
    left: vp.width / 2 - view.cx * s, top: vp.height / 2 - view.cy * s, width: doc.width * s, height: doc.height * s,
    transformOrigin: '0 0', transform: warp ? cssMatrix(throughView(warp, s, 0, 0)) : undefined,
  };
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [ready, setReady] = useState(() => !!player?.info());
  useEffect(() => {
    if (!player) { setReady(false); return; }
    const draw = () => {
      const info = player.info(), c = canvas.current;
      setReady(!!info);
      if (!info || !c) return;
      if (c.width !== info.frameWidth || c.height !== info.frameHeight) { c.width = info.frameWidth; c.height = info.frameHeight; }
      const b = player.bitmap(player.index());
      const g = c.getContext('2d');
      if (b && g) { g.clearRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0); }
    };
    draw();
    return player.subscribe(draw);
  }, [player, ready]);
  // the app's own playback once the frames are decoded (the obscure previews follow it); the file itself until then
  return ready
    ? <canvas ref={canvas} className="anim-underlay" aria-hidden="true" style={style} />
    : <img className="anim-underlay" src={url} alt="" draggable={false} aria-hidden="true" style={style} />;
}

const MEDIA_OPS = new Set<ImageCommand>(['rotateLeft', 'rotateRight', 'flipHorizontal', 'flipVertical']);
/** Image commands that also work on an animation or a video open for annotation (re-encoded frame by frame). */
const ANIM_EDITS = new Set<ImageCommand>(['resize']);
const PARKED_MAX = 6;

export default function App({ backend }: { backend: Backend }) {
  const uiLang = useLang(); // re-render everything in the new language
  // SkitchCraft Cloud writes its messages in the interface language (Accept-Language, publish.rs)
  useEffect(() => { void backend.cloudSetLanguage?.(uiLang).catch(() => {}); }, [backend, uiLang]);
  const [doc, setDoc] = useState<ImageSummary | null>(null);
  // the media viewer: an animated image or a video, with its rotate / flip and their undo history
  const [media, setMedia] = useState<MediaInfo | null>(null);
  /** The image left open at the last quit, offered on the start screen (never reopened on its own). */
  const [lastOpen, setLastOpen] = useState<LastImage | null>(null);
  const mediaRef = useRef(media); mediaRef.current = media;
  const [mediaTx, setMediaTx] = useState<MediaTransform>(IDENTITY);
  const mediaTxRef = useRef(mediaTx); mediaTxRef.current = mediaTx;
  const [mediaAngle, setMediaAngle] = useState(0);
  const [mediaSize, setMediaSize] = useState<{ w: number; h: number } | null>(null);
  const mediaHist = useRef<MediaTransform[]>([]);
  const resetMedia = useCallback(() => { setMedia(null); mediaRef.current = null; setMediaTx(IDENTITY); setMediaAngle(0); setMediaSize(null); mediaHist.current = []; }, []);
  const setTx = useCallback((next: MediaTransform) => {
    const cur = mediaTxRef.current;
    mediaTxRef.current = next; setMediaTx(next); setMediaAngle((a) => a + turnDelta(cur.rotate, next.rotate));
  }, []);
  const runMediaOp = useCallback((op: MediaOp) => { mediaHist.current.push(mediaTxRef.current); setTx(applyMediaOp(mediaTxRef.current, op)); }, [setTx]);
  const onMediaSize = useCallback((w: number, h: number) => setMediaSize({ w, h }), []);
  /** The media closed last (⌘Z reopens it). */
  const closedMedia = useRef<string | null>(null);
  const [listing, setListing] = useState<FolderListing | null>(null);
  const [index, setIndex] = useState<number | null>(null);
  const [exportFormat, setExportFormat] = useState<ExportFormatId>('png');
  const [strip, setStrip] = useState(false);
  const { toasts, push, dismiss, clear: clearToasts } = useToasts();
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  /** A picture shown alone because the app may not list its folder (Mac App Store sandbox): the folder to ask access
   * to, offered while that lone listing is shown. */
  const [lockedFolder, setLockedFolder] = useState<{ folder: string; listing: FolderListing } | null>(null);
  const [openMs, setOpenMs] = useState<number | null>(null);
  const [zoom, setZoom] = useState({ scale: 1, dpr: 1, fit: true });
  const zoomRef = useRef(zoom); zoomRef.current = zoom;
  const [busy, setBusy] = useState(false);
  /** The video being annotated (the transport bar drives it) and the progress of its long jobs (save, drag-out, re-encode). */
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);
  /** Per video file: the marks and speed of the transport bar, applied only when the video is saved (or dragged out). */
  const [videoCuts, setVideoCuts] = useState<Record<string, VideoCut>>({});
  const videoCutsRef = useRef(videoCuts); videoCutsRef.current = videoCuts;
  const videoJob = useVideoJob(backend);
  /** Straighten and perspective corrections previewed in the crop tool, and the one the ruler moves. */
  const [corr, setCorr] = useState<Corrections>(NO_CORRECTIONS);
  const [corrKind, setCorrKind] = useState<CorrectionKind>('tilt');
  /** The crop box before straightening shrank it, and the one it last set. */
  const tiltBase = useRef<Rect | null>(null), tiltSet = useRef<Rect | null>(null);
  // advanced mode: the tool options sit on their own line in the band above the image. Simple mode: they sit on the line
  // of the Advanced switch (`StageBand`), as part of the background; options never float over the picture.
  const [advancedUi] = useAdvanced();
  // switches drawn behind the picture: presses on the bare background reach them (ui/StageCorners.tsx)
  const pictureRef = useRef<LocalRect>(null);
  const bgControls = useBackgroundControls(pictureRef);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [wheelMode, setWheelModeState] = useState<WheelMode>(() => loadJson(WHEEL_KEY, 'auto', isWheelMode));
  const [stickers, setStickers] = useState<boolean>(() => loadJson(PANEL_KEY, window.innerWidth >= 1000, isBool));
  const [panelTab, setPanelTab] = useState<PanelTab>(() => loadJson(TAB_KEY, 'stickers', isPanelTab));
  const [fullscreen, setFullscreen] = useState(false);
  const [gridMode, setGridMode] = useState(false);
  const [sort, setSort] = useState<SortChoice>(() => loadJson(SORT_KEY, DEFAULT_SORT, isSort));
  const [thumbSize, setThumbSizeState] = useState<number>(() => loadJson(THUMB_KEY, DEFAULT_THUMB, isThumb));
  const [compareState, setCompareState] = useState<CompareState | null>(null);
  const [restoring, setRestoring] = useState(false);
  /** Recovered documents without a file that no listing can reach: shown one by one ("Show next"). */
  const [queued, setQueued] = useState<ImageSummary[]>([]);
  const queuedRef = useRef(queued); queuedRef.current = queued;
  /** Old recovery sessions kept on disk until every restored item has been shown. */
  const pendingSessions = useRef<string[]>([]);
  /** Captures and pastes that arrived while an image edit was running. */
  const deferredDocs = useRef<{ summary: ImageSummary; origin: 'capture' | 'clipboard' }[]>([]);
  /** Listing built from explicit files (multi-select, open-with, restore): its folder is not the listing and is not watched. */
  const virtualListing = useRef<number | null>(null);
  const indexRef = useRef(index); indexRef.current = index;
  const stripRef = useRef(strip); stripRef.current = strip;
  const gridRef = useRef(gridMode); gridRef.current = gridMode;
  const compareRef = useRef(compareState); compareRef.current = compareState;
  /** The grid or a comparison covers the canvas: nothing may act on the document underneath. */
  const covered = gridMode || compareState != null;
  const coveredRef = useRef(covered); coveredRef.current = covered;
  const panelRef = useRef({ open: stickers, tab: panelTab }); panelRef.current = { open: stickers, tab: panelTab };
  const sortRef = useRef(sort); sortRef.current = sort;
  /** Documents opened only for the comparison on screen (closed with it unless they became the current document). */
  const compareExtras = useRef<number[]>([]);
  /** Backend position of each entry of a re-ordered listing (the backend serves thumbnails by its own index). */
  const thumbOrders = useRef(new WeakMap<FolderListing, number[]>());
  /** The files of the current virtual listing (re-fetched with a sort key), by listing id. */
  const virtualBase = useRef<{ id: number; paths: string[] } | null>(null);
  /** The sort each listing was built with: decides whether a new choice needs a refetch or only a reversal. */
  const builtWith = useRef(new WeakMap<FolderListing, SortChoice>());
  const sortSeq = useRef(0);
  /** Bumped when baselines change (a save), so the dirty state is recomputed. */
  const [rev, setRev] = useState(0);
  const canvas = useRef<CanvasHandle>(null);
  const token = useRef(0);
  const docRef = useRef(doc); docRef.current = doc;
  const listingRef = useRef(listing); listingRef.current = listing;
  const ann = useAnnotator(doc);
  const annot = useRef(ann); annot.current = ann;
  // the tool style is shared with the recording bar (it starts from it): written when it changes, not for the initial value
  const initialStyle = useRef(ann.style);
  useEffect(() => { if (ann.style !== initialStyle.current) saveToolStyle(ann.style); }, [ann.style]);
  /** Undo histories per NAVIGATION path (the summary path changes after image edits). */
  const store = useRef(new Map<string, History>());
  /** Derived documents reported by the edit flows, closed once nothing references them. */
  const derived = useRef(new Map<number, { born: number }>());
  /** Saved / restored state per navigation path; missing = a freshly opened file. `'unsaved'` = no file yet (capture, paste). */
  const baselines = useRef(new Map<string, Baseline>());
  /** Documents without a file, by navigation path (docs/p0-completion.md: keys `capture:<n>` / `clipboard:<n>`). */
  const origins = useRef(new Map<string, OriginInfo>());
  /** The document's own file on disk (never a capture's or paste's temporary file): Save As dialogs open in its folder. */
  const ownFile = (n: { path: string; derived?: boolean }) => (origins.current.has(n.path) || n.derived ? null : n.path);
  const originSeq = useRef(0);
  /** Source file stat taken when an item was opened (recovery snapshots record it). */
  const statCache = useRef(new Map<string, { modifiedMs: number | null; size: number | null }>());
  const [annotated, setAnnotated] = useState<ReadonlySet<string>>(new Set());
  const fail = useCallback((e: unknown) => { const m = errorMessage(e); setError(m); push('error', m.code, m.message); }, [push]);
  const displayDoc = ann.displayDoc;
  const dialogs = useDialogs();
  const dialogsRef = useRef(dialogs); dialogsRef.current = dialogs;
  /** Late-bound members (defined below): lets the callbacks above them stay stable. */
  const later = useRef({} as { save(): Promise<boolean>; addRecent(s: ImageSummary): void; rememberSource(key: string): Promise<void>; replacedOriginal(key: string): Promise<void> });

  /** The pictures of the document's languages open in the engine, by their data URL; closed with the document. */
  const languageDocs = useRef(new Map<string, ImageSummary>());
  /** The pictures whose other languages are being uploaded: closed only once they are sent. */
  const sharingDocs = useRef<number[]>([]);
  const liveDocIds = useCallback(() => {
    const live = new Set<number>(annot.current.referencedDocIds());
    for (const h of store.current.values()) for (const id of historyDocIds(h)) live.add(id);
    for (const c of parked.current) for (const id of parkIds(c)) live.add(id);
    for (const s of languageDocs.current.values()) live.add(s.docId);
    for (const id of sharingDocs.current) live.add(id);
    return live;
  }, []);
  const isReferenced = useCallback((id: number) => liveDocIds().has(id), [liveDocIds]);

  /**
   * Images taken off screen that ⌘Z can bring back, newest last: a closed image (`replacedBy` null) or the image a
   * screenshot / pasted image replaced (`replacedBy` = the new image's docId). Each keeps its annotations and history.
   */
  const parked = useRef<Parked[]>([]);
  const parkIds = (c: Parked): Set<number> => {
    const ids = new Set<number>([c.doc.docId, ...c.derived.keys(), ...historyDocIds(c.history)]);
    for (const h of c.store.values()) for (const id of historyDocIds(h)) ids.add(id);
    return ids;
  };
  /** Frees the engine documents of `c` that nothing else uses (it can no longer be brought back). */
  const releaseParked = useCallback((c: Parked) => {
    const live = liveDocIds();
    for (const id of parkIds(c)) if (id !== docRef.current?.docId && !live.has(id)) backend.closeImage(id).catch(() => {});
  }, [backend, liveDocIds]);
  /** Remembers the current image (and its folder, annotations and undo history) for ⌘Z. */
  const parkCurrent = useCallback((replacedBy: number | null) => {
    const d = docRef.current; if (!d) return;
    parked.current.push({
      doc: d, history: annot.current.snapshot(), store: new Map(store.current), baselines: new Map(baselines.current), origins: new Map(origins.current),
      statCache: new Map(statCache.current), derived: new Map(derived.current), listing: listingRef.current, index: indexRef.current, strip: stripRef.current,
      virtual: virtualListing.current, virtualBase: virtualBase.current, replacedBy,
    });
    while (parked.current.length > PARKED_MAX) { const old = parked.current.shift()!; releaseParked(old); }
  }, [releaseParked]);
  /** Shows `path` in the media viewer; an open image is parked (⌘Z brings it back). The folder listing stays. */
  const openMediaDoc = useCallback(async (path: string) => {
    const info = await backend.openMedia(path);
    if (docRef.current) {
      parkCurrent(null);
      annot.current.restore(null); docRef.current = null; setDoc(null);
    }
    resetMedia(); closedMedia.current = null;
    mediaRef.current = info; setMedia(info);
  }, [backend, parkCurrent, resetMedia]);
  /** Animated GIF / APNG / WebP files open for annotation: path -> the file the page plays above the canvas. */
  const animated = useRef(new Map<string, MediaInfo>());
  /** Lets the page play `path` (allowed per file) and remembers it as an animation being annotated. */
  /** path -> the app's own player of that animation (knows the frame on screen; the last few are kept). */
  const players = useRef(new Map<string, AnimationPlayer>());
  const registerAnimated = useCallback(async (path: string) => {
    const info = await backend.openMedia(path);
    animated.current.set(path, info);
    // a video plays in a <video> (no frame player: the obscure previews use the poster frame)
    if (info.kind !== 'video' && !players.current.has(path)) {
      players.current.set(path, createPlayer(path, (p) => backend.loadAnimation(p), (id, i) => backend.fetchFrame(id, i)));
      while (players.current.size > 3) players.current.delete(players.current.keys().next().value as string);
    }
  }, [backend]);
  const sweepDerived = useCallback(() => {
    const live = liveDocIds();
    const now = Date.now();
    for (const [id, info] of derived.current) {
      if (live.has(id)) info.born = now; // referenced: from now on it is closed as soon as it is not
      else if (now - info.born > DERIVED_GRACE_MS || info.born === 0) { derived.current.delete(id); backend.closeImage(id).catch(() => {}); }
    }
  }, [backend, liveDocIds]);
  const onDocCreated = useCallback((s: ImageSummary) => { if (s.docId !== docRef.current?.docId) derived.current.set(s.docId, { born: Date.now() }); }, []);
  const notify = useCallback<Notify>((type, title, detail, action) => { push(type, title, detail, action); }, [push]);
  /** The button of a "Saved" notification: shows the file in its folder (the browser demo has no folders). */
  const revealAction = useCallback((path: string): ToastAction | undefined => (webDemo ? undefined
    : { label: mac ? 'Show in Finder' : 'Show in folder', run: () => { backend.revealInFolder(path).catch(fail); } }), [backend, fail]);
  const support = useSupport({ backend, version: APP_VERSION, notify });
  /** Called after a successful export, copy or share: a moment to ask for a rating, once in a while (support/rating.ts). */
  const exported = useRef(support.succeeded); exported.current = support.succeeded;
  const animatedEditRef = useRef<(op: EditOp) => boolean>(() => false);
  const edits = useImageEdits({ backend, annotator: ann, displayDoc, fileDocId: doc?.docId ?? null, onDocCreated, notify, animatedEdit: (op) => animatedEditRef.current(op) });
  /** The backdrop being set in the Backdrop panel (null: the panel is closed). */
  const [backdropDraft, setBackdropDraft] = useState<Backdrop | null>(null);
  const openBackdropRef = useRef<() => void>(() => {});
  /** The Languages panel is open. */
  const [languagesOpen, setLanguagesOpen] = useState(false);
  const openLanguagesRef = useRef<() => void>(() => {});
  const editsRef = useRef(edits); editsRef.current = edits;
  /** Copy, cut, delete, lift and filters of the pixel selection (pointer tool). */
  const pixel = usePixelOps({ backend, annot, edits: editsRef, notify, fail });
  useEffect(() => { annot.current.setPixelLift((r, shape) => pixel.lift(r, shape)); return () => annot.current.setPixelLift(null); }, [pixel]);
  // Measure tool: it searches edges in the picture's own tiles
  useEffect(() => { annot.current.setTileFetch((d, l, c, r, sg) => backend.fetchTile(d, l, c, r, sg)); return () => annot.current.setTileFetch(null); }, [backend]);
  // Measure tool: the picture's scale (physical px per logical px), from the file's name, else from its resolution, which
  // is read when the tool is picked (a picture made in this session has no file of its own to read)
  const measuring = ann.tool === 'measure', scalePath = doc?.path ?? null, scaleName = doc?.fileName ?? null;
  useEffect(() => {
    const a = annot.current, named = pictureScale(scaleName, null);
    a.setPictureScale(named);
    if (!measuring || !scalePath || named !== 1 || origins.current.has(scalePath)) return;
    let stale = false;
    backend.imageMetadata(scalePath).then((m) => { if (!stale) a.setPictureScale(pictureScale(scaleName, m.dpi)); }, () => {});
    return () => { stale = true; };
  }, [backend, measuring, scalePath, scaleName]);
  /** True (with a toast) while an image edit runs: the document under it must not change. */
  const editBusy = useCallback(() => {
    if (!editsRef.current.busy) return false;
    push('edit', 'Finish or cancel the current edit first');
    return true;
  }, [push]);
  const reopenRef = useRef<() => boolean>(() => false);
  const undo = useCallback(() => {
    if (mediaRef.current) {
      // rotate / flip first, then back to the image the media replaced
      const prev = mediaHist.current.pop();
      if (prev) setTx(prev); else reopenRef.current();
      return;
    }
    if (!docRef.current && closedMedia.current) { const p = closedMedia.current; closedMedia.current = null; void openMediaRef.current(p); return; }
    if (coveredRef.current || editBusy()) return;
    // once the image's own history is used up, ⌘Z goes back to the image closed or replaced before it
    if (!annot.current.canUndo && reopenRef.current()) return;
    annot.current.undo();
  }, [editBusy, setTx]);
  const openMediaRef = useRef<(p: string) => Promise<void>>(async () => {});
  const redo = useCallback(() => { if (!coveredRef.current && !editBusy()) annot.current.redo(); }, [editBusy]);
  /** Clear annotations (context bar, menu, palette): says that ⌘Z brings them back. */
  const clearAnnotations = useCallback(() => {
    const a = annot.current;
    if (!a.annotations.some((x) => !isLinkNote(x))) return;
    a.clear();
    push('edit', t('Annotations cleared'), t('Press {keys} to bring them back.', { keys: mac ? '⌘Z' : 'Ctrl+Z' }), { label: 'Undo', run: undo });
  }, [push, undo]);

  const preloadAround = useCallback((l: FolderListing, i: number) => {
    const paths = [l.entries[i + 1]?.path, l.entries[i - 1]?.path].filter((p): p is string => !!p && !isPdfPath(p));
    if (paths.length) backend.preloadImages(paths).catch(() => {});
  }, [backend]);

  /** The folder's listing in the viewer's sort (descending = reversed in place, with the thumbnail mapping). */
  /** `l` was fetched with `s.key` ascending: apply the direction and remember how the result was built. */
  const finishSort = useCallback((l: FolderListing, s: SortChoice): FolderListing => {
    const r: OrderedListing = s.descending ? reverseListing(l, null) : { listing: l, order: null };
    if (r.order) thumbOrders.current.set(r.listing, r.order);
    builtWith.current.set(r.listing, s);
    return r.listing;
  }, []);
  const fetchListing = useCallback(async (path: string): Promise<FolderListing> => {
    const s = sortRef.current;
    return finishSort(await backend.listFolder(path, s.key), s);
  }, [backend, finishSort]);
  /** Explicit files in the viewer's sort (the backend sorts; dimensions are read from the headers). */
  const fetchVirtual = useCallback(async (paths: string[]): Promise<FolderListing> => {
    const s = sortRef.current;
    return finishSort(await backend.listPaths(paths, s.key), s);
  }, [backend, finishSort]);
  const setVirtual = useCallback((l: FolderListing | null) => {
    virtualListing.current = l ? l.listingId : null;
    virtualBase.current = l ? { id: l.listingId, paths: l.entries.map((e) => e.path) } : null;
  }, []);

  /** Supersedes every open in flight and clears the busy state they would have cleared. */
  const abortOpens = useCallback(() => { token.current++; setBusy(false); busyRef.current = editsRef.current.busy; }, []);
  /** A document that arrived after its open was superseded: close it unless something uses it. */
  const discardStale = useCallback((s: ImageSummary) => {
    if (s.docId !== docRef.current?.docId && !isReferenced(s.docId)) backend.closeImage(s.docId).catch(() => {});
  }, [backend, isReferenced]);

  // ---- dirty state
  const dirtyNow = useCallback((): string[] => {
    const d = docRef.current;
    return dirtyKeys(d ? { key: d.path, history: annot.current.snapshot() } : null, store.current, baselines.current);
  }, []);
  const hist = ann.snapshot();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const dirtyList = useMemo(() => dirtyNow(), [dirtyNow, doc, hist, rev]);
  const currentDirty = !!doc && dirtyList.includes(doc.path);
  const markSaved = useCallback((key: string, h: History) => { baselines.current.set(key, baselineFrom(h)); setRev((r) => r + 1); }, []);
  const dropItem = useCallback((path: string) => { store.current.delete(path); baselines.current.delete(path); origins.current.delete(path); statCache.current.delete(path); }, []);

  const nameOf = useCallback((key: string) => origins.current.get(key)?.fileName ?? baseName(key), []);
  /** May the item(s) go? Asks when something is unsaved. true = continue (saved or discarded). */
  const resolveUnsaved = useCallback(async (): Promise<boolean> => {
    const keys = dirtyNow(); if (!keys.length) return true;
    const cur = docRef.current;
    if (keys.length === 1 && cur && keys[0] === cur.path) {
      const r = await dialogsRef.current.confirm({
        title: `Save changes to “${cur.fileName}”?`, message: 'Your changes will be lost if you don’t save them.',
        buttons: [{ id: 'cancel', label: 'Cancel' }, { id: 'discard', label: 'Don’t Save', kind: 'danger' }, { id: 'save', label: 'Save…', kind: 'primary' }], cancelId: 'cancel',
      });
      if (r === 'save') return later.current.save();
      return r === 'discard';
    }
    const r = await dialogsRef.current.confirm({
      title: keys.length === 1 ? `Discard unsaved changes to “${nameOf(keys[0])}”?` : `${keys.length} images have unsaved changes`,
      message: 'Your changes will be lost.',
      buttons: [{ id: 'cancel', label: 'Cancel', kind: 'primary' }, { id: 'discard', label: 'Discard Changes', kind: 'danger' }], cancelId: 'cancel',
    });
    return r === 'discard';
  }, [dirtyNow, nameOf]);

  /** Show `summary` as the current document. A dirty document without a file cannot be come back to, so leaving it asks first. */
  const show = useCallback(async (summary: ImageSummary, t0: number, origin?: OriginInfo, park = false): Promise<boolean> => {
    const p0 = docRef.current;
    // `park`: the previous image stays reachable with ⌘Z, so nothing is lost and nothing needs asking
    if (park && p0 && p0.docId !== summary.docId) parkCurrent(summary.docId);
    else if (p0 && p0.path !== summary.path && origins.current.has(p0.path) && dirtyNow().includes(p0.path)) {
      const r = await dialogsRef.current.confirm({
        title: `Save changes to “${p0.fileName}”?`, message: 'This image has no file yet. It is lost if you don’t save it.',
        buttons: [{ id: 'cancel', label: 'Cancel' }, { id: 'discard', label: 'Don’t Save', kind: 'danger' }, { id: 'save', label: 'Save…', kind: 'primary' }], cancelId: 'cancel',
      });
      const ok = r === 'discard' || (r === 'save' && await later.current.save());
      if (!ok) {
        if (summary.docId !== p0.docId && !isReferenced(summary.docId)) backend.closeImage(summary.docId).catch(() => {});
        return false;
      }
    }
    const prev = docRef.current;
    if (prev) {
      if (origins.current.has(prev.path) && prev.path !== summary.path) dropItem(prev.path);
      else {
        const snap = annot.current.snapshot();
        if (shouldKeepHistory(snap, baselines.current.get(prev.path))) store.current.set(prev.path, snap); else store.current.delete(prev.path);
      }
    }
    if (origin) { origins.current.set(summary.path, origin); baselines.current.set(summary.path, 'unsaved'); }
    if (mediaRef.current) resetMedia();
    setDoc(summary); setOpenMs(performance.now() - t0);
    annot.current.restore(store.current.get(summary.path) ?? null);
    store.current.delete(summary.path); // the annotator owns it now; a stale copy would keep derived docs alive
    if (prev && prev.docId !== summary.docId && !isReferenced(prev.docId)) backend.closeImage(prev.docId).catch(() => {});
    if (!origins.current.has(summary.path) && !summary.derived) {
      backend.fileStat(summary.path).then((st) => { if (st.exists) statCache.current.set(summary.path, { modifiedMs: st.modifiedMs, size: st.size }); }).catch(() => {});
    }
    setRev((r) => r + 1);
    return true;
  }, [backend, isReferenced, dirtyNow, dropItem, parkCurrent, resetMedia]);

  /** Open a file (and list its folder in parallel). */
  /** PDFs: each page is a picture in the filmstrip. Page picture -> its PDF and page index; PDF -> its pages and where
   * it was last saved. */
  const pdfPages = useRef(new Map<string, { pdf: string; index: number; scale: number }>());
  const pdfDocs = useRef(new Map<string, { pages: string[]; out: string | null; proxy: PdfDoc | null }>());
  /** Page pictures whose PDF page has text of its own (its text layer; others get recognized text). */
  const pdfText = useRef(new Set<string>());
  /** `from`: the folder listing (and the PDF's position in it) the PDF was picked from, kept beside its pages. */
  type PdfFrom = { listing: FolderListing; index: number; virtual: number | null; virtualBase: { id: number; paths: string[] } | null };
  const openPdfRef = useRef<(path: string, start?: PdfStart, from?: PdfFrom) => Promise<void>>(async () => {});
  /** The folder a PDF was opened from (see folder/stripState.ts); only live while a page of that PDF is open. */
  const [pdfParent, setPdfParent] = useState<PdfParent | null>(null);
  /** A several-page PDF from a folder: its pages are open as a sub-menu above the folder strip (↑ opens, ↓ closes). */
  const [pagesOpen, setPagesOpen] = useState(false);
  const pagesOpenRef = useRef(false); pagesOpenRef.current = pagesOpen;
  const savePdfRef = useRef<(ask: boolean) => Promise<boolean>>(async () => false);
  /** Set once the document opener exists (it needs openFile, defined below). */
  const openDocRef = useRef<(path: string) => Promise<void>>(async () => {});
  const openFile = useCallback(async (path: string) => {
    if (editBusy()) return;
    const my = ++token.current; const t0 = performance.now(); setBusy(true); setError(null);
    try {
      const lstP = fetchListing(path).then((l) => ({ l }), (e: unknown) => ({ e }));
      let shown = path;
      // animated images and videos open in the media viewer
      const probe = await backend.probeMedia(path).catch(() => null);
      // animated GIF / APNG / WebP: annotated like any image, the animation playing under the annotations
      if (probe && annotatable(probe)) await registerAnimated(path);
      if (probe && !annotatable(probe)) {
        if (my !== token.current) return;
        await openMediaDoc(path);
      } else {
        const summary = await backend.openImage(path);
        if (my !== token.current) { discardStale(summary); return; }
        // the engine may spell the path differently (symlinked folders): what was kept for `path` belongs to it
        if (summary.path !== path) {
          const kept = store.current.get(path);
          if (kept && !store.current.has(summary.path)) { store.current.set(summary.path, kept); store.current.delete(path); }
          const base = baselines.current.get(path);
          if (base && !baselines.current.has(summary.path)) baselines.current.set(summary.path, base);
          const docFile = docFiles.current.get(path);
          if (docFile) docFiles.current.set(summary.path, docFile);
          const m = animated.current.get(path), pl = players.current.get(path);
          if (m) animated.current.set(summary.path, m);
          if (pl) players.current.set(summary.path, pl);
        }
        if (!(await show(summary, t0))) { setBusy(false); return; }
        later.current.addRecent(summary);
        shown = summary.path;
      }
      const r = await lstP;
      if (my !== token.current) return;
      if ('l' in r) {
        virtualListing.current = null;
        setListing(r.l); setIndex(r.l.selectedIndex);
        if (r.l.selectedIndex != null) preloadAround(r.l, r.l.selectedIndex);
      } else {
        // the folder cannot be listed (the Mac App Store sandbox only opens the file picked): the strip shows the file
        // alone, as when several files are picked
        const alone = await fetchVirtual([shown]).catch(() => null);
        if (my !== token.current) return;
        if (alone) {
          setVirtual(alone); setListing(alone); setIndex(0);
          // the user can let the app read the folder: the strip then offers it
          if (errorMessage(r.e).code === 'permission_denied' && backend.pickFolderAccess) setLockedFolder({ folder: parentPath(shown), listing: alone });
        } else fail(r.e);
      }
    } catch (e) { if (my === token.current) fail(e); } finally { if (my === token.current) setBusy(false); }
  }, [backend, show, preloadAround, fail, editBusy, discardStale, fetchListing, fetchVirtual, setVirtual, openMediaDoc, registerAnimated]);

  /** The folder access panel for the picture shown alone; once allowed, the strip lists its whole folder. */
  const allowFolder = useCallback(async () => {
    const locked = lockedFolder, file = locked?.listing.entries[0]?.path;
    if (!locked || !file || !backend.pickFolderAccess) return;
    try {
      const chosen = await backend.pickFolderAccess(locked.folder, t('Click Allow to let SkitchCraft show the pictures of this folder.'), t('Allow'));
      if (!chosen) return;
      let l: FolderListing;
      try { l = await fetchListing(file); } catch (e) {
        if (errorMessage(e).code === 'permission_denied') setError({ code: 'permission_denied', message: 'Choose the folder that holds the picture.' }); else fail(e);
        return;
      }
      // the folder becomes a recent item: its bookmark keeps the access after a restart
      void backend.recentAdd(chosen, { fileType: 'folder' }).catch(() => {});
      if (listingRef.current !== locked.listing) return; // another picture or folder was opened meanwhile
      setVirtual(null); setLockedFolder(null);
      setListing(l); setIndex(l.selectedIndex);
      if (l.selectedIndex != null) preloadAround(l, l.selectedIndex);
    } catch (e) { fail(e); }
  }, [lockedFolder, backend, fetchListing, setVirtual, preloadAround, fail]);

  /** Resolves false when the image did not open (declined prompt or error); a superseded open counts as fine. */
  const openIndex = useCallback(async (i: number, remember = false): Promise<boolean> => {
    const l = listingRef.current; if (!l || i < 0 || i >= l.entries.length || editBusy()) return false;
    // a PDF of the folder opens as a document (its pages), the folder listing kept beside them
    if (isPdfPath(l.entries[i].path)) {
      void openPdfRef.current(l.entries[i].path, undefined, { listing: l, index: i, virtual: virtualListing.current, virtualBase: virtualBase.current });
      return true;
    }
    const my = ++token.current; const t0 = performance.now(); setBusy(true); setError(null); setIndex(i);
    try {
      const probe = await backend.probeMedia(l.entries[i].path).catch(() => null);
      if (probe && annotatable(probe)) await registerAnimated(l.entries[i].path);
      if (probe && !annotatable(probe)) {
        if (my !== token.current) return true;
        await openMediaDoc(l.entries[i].path); preloadAround(l, i);
        return true;
      }
      const summary = await backend.openImage(l.entries[i].path);
      if (my !== token.current) { discardStale(summary); return true; }
      if (!(await show(summary, t0))) { setIndex(indexByPath(l.entries, docRef.current?.path ?? null)); return false; }
      if (remember) later.current.addRecent(summary);
      preloadAround(l, i);
      return true;
    } catch (e) { if (my === token.current) { fail(e); return false; } return true; } finally { if (my === token.current) setBusy(false); }
  }, [backend, show, preloadAround, fail, editBusy, discardStale, openMediaDoc, registerAnimated]);

  /** Show `l` as the listing and open its first image; a declined or failed open puts the previous listing back. */
  const openListing = useCallback(async (l: FolderListing, virtual: boolean, remember: boolean) => {
    const prev = { l: listingRef.current, i: indexRef.current, v: virtualListing.current, b: virtualBase.current, strip: stripRef.current };
    setVirtual(virtual ? l : null);
    setListing(l); setIndex(null); listingRef.current = l; setStrip(true);
    if (!(await openIndex(0, remember))) {
      virtualListing.current = prev.v; virtualBase.current = prev.b; setListing(prev.l); listingRef.current = prev.l; setIndex(prev.i);
      setStrip(prev.strip);
    }
  }, [openIndex, setVirtual]);

  /** Opens a PDF: its pages are rendered in order, the first one opens at once and the filmstrip grows as the others
   * arrive. */
  const openPdf = useCallback(async (path: string, start?: PdfStart, from?: PdfFrom) => {
    if (editBusy()) return;
    /** Keeps the folder the PDF was picked from beside its pages (once its pages are the listing shown). */
    const adopt = (count: number) => {
      if (!from || pdfPages.current.get(listingRef.current?.entries[0]?.path ?? '')?.pdf !== path) return; // not when the open was declined (the old listing came back)
      setPdfParent({ ...from, pdf: path, pages: count }); setPagesOpen(false);
    };
    const known = pdfDocs.current.get(path);
    if (known?.pages.length) {
      const l = await backend.listPaths(known.pages, 'name');
      await openListing(l, true, false);
      adopt(known.proxy?.numPages ?? known.pages.length);
      if (!from) void backend.recentAdd(path, { fileType: 'pdf' }).catch(() => {}); // a PDF reached by browsing a folder is not a recent file
      const at = start && start.page > 0 ? l.entries.findIndex((e) => e.path === known.pages[start.page]) : -1;
      if (at > 0) await openIndex(at);
      return;
    }
    const pages: string[] = [];
    let listingId: number | null = null;
    let jumped = false;
    /** Shows the page the PDF was left on (`start`), once it is drawn, unless the user went elsewhere meanwhile. */
    const jump = async () => {
      if (!start || jumped || start.page <= 0 || pages.length <= start.page) return;
      jumped = true;
      if (docRef.current?.path !== pages[0]) return;
      await grow();
      const at = listingRef.current?.listingId === listingId ? listingRef.current.entries.findIndex((e) => e.path === pages[start.page]) : -1;
      if (at >= 0) await openIndex(at);
    };
    /** Puts the pages rendered so far in the filmstrip, keeping the page shown. */
    const grow = async () => {
      const l = await backend.listPaths(pages, 'name');
      if (listingId !== null && listingRef.current?.listingId !== listingId) return; // the user moved on
      listingId = l.listingId;
      setVirtual(l); setListing(l); listingRef.current = l;
      const at = l.entries.findIndex((e) => e.path === docRef.current?.path);
      setIndex(at >= 0 ? at : null);
    };
    setBusy(true); busyRef.current = true;
    try {
      const bytes = await backend.readPdf(path);
      const { loadPdf, renderPdfPages, PdfPasswordCancelled, pdfOpenProblem } = await import('./lib/pdf');
      let proxy: PdfDoc;
      try { proxy = await loadPdf(bytes, (wrong) => dialogsRef.current.askPassword(baseName(path), wrong)); }
      catch (e) {
        if (e instanceof PdfPasswordCancelled) return; // the user closed the password prompt: nothing to report
        const why = pdfOpenProblem(e);
        push('pdf', t('This PDF could not be opened'), why ? t(why) : String((e as Error)?.message ?? e));
        return;
      }
      pdfDocs.current.set(path, { pages, out: null, proxy });
      await renderPdfPages(proxy, async (pg) => {
        const out = await backend.writePdfPage(path, pg.index, pg.png);
        pages.push(out);
        pdfPages.current.set(out, { pdf: path, index: pg.index, scale: pg.scale });
        if (pg.hasText) pdfText.current.add(out);
        if (start && pg.index === start.page && (start.annotations.length || start.crop) && !store.current.has(out)) store.current.set(out, { ...EMPTY_HISTORY, list: start.annotations, crop: start.crop });
        if (pg.index === 0) {
          setBusy(false); busyRef.current = false;
          const l = await backend.listPaths([out], 'name');
          listingId = l.listingId;
          // the recent file is the PDF, not the picture of its page
          await openListing(l, true, false);
          adopt(pg.count);
          if (!from) void backend.recentAdd(path, { fileType: 'pdf', width: Math.round(pg.width), height: Math.round(pg.height) }).catch(() => {});
        } else if (pg.index === 3 || pg.index === 15 || (pg.index > 15 && (pg.index - 15) % 32 === 0) || pg.index === pg.count - 1) await grow();
        await jump();
        return listingId === null || listingRef.current?.listingId === listingId;
      });
      if (pages.length > 1) await grow();
    } catch (e) { fail(e); pdfDocs.current.delete(path); } finally { setBusy(false); busyRef.current = editsRef.current.busy; }
  }, [backend, openListing, openIndex, setVirtual, fail, push, editBusy]);
  openPdfRef.current = openPdf;
  /** Drops the folder parent as soon as the picture shown is no longer a page of its PDF. */
  useEffect(() => { if (pdfParent && !liveParent(pdfParent, doc ? pdfPages.current.get(doc.path)?.pdf ?? null : null)) setPdfParent(null); }, [pdfParent, doc]);

  /** Path may be a folder or a file (drag and drop). */
  const openPath = useCallback(async (path: string) => {
    if (editBusy()) return;
    if (/\.skitchcraft$/i.test(path)) { void openDocRef.current(path); return; }
    if (/\.pdf$/i.test(path)) { void openPdfRef.current(path); return; }
    try {
      // a video (or another file the folder listing does not show) is still a file, not its folder
      if (await backend.probeMedia(path).catch(() => null)) return openFile(path);
      const l = await fetchListing(path);
      if (l.selectedIndex != null) return openFile(path);
      if (l.entries.length) {
        await openListing(l, false, false);
        // the folder is the recent item, not the files browsed in it
        if (listingRef.current === l) void backend.recentAdd(path, { fileType: 'folder' }).catch(() => {});
      } else setError({ code: 'invalid', message: 'No supported images in that folder.' });
    } catch (e) { fail(e); }
  }, [backend, fetchListing, openFile, openListing, fail, editBusy]);

  /** Several files: the filmstrip shows exactly those files, the first one opens. */
  const openMany = useCallback(async (paths: string[]) => {
    if (editBusy()) return;
    try {
      const l = await fetchVirtual(paths);
      if (l.entries.length) await openListing(l, true, true);
    } catch (e) { fail(e); }
  }, [fetchVirtual, openListing, fail, editBusy]);
  const openPaths = useCallback((paths: string[]) => {
    if (paths.length === 1) void openPath(paths[0]); else if (paths.length > 1) void openMany(paths);
  }, [openPath, openMany]);

  /** ⌘O / Open: on macOS one panel picks pictures or a folder; elsewhere pictures only (folders: ⇧⌘O). */
  const pickFile = useCallback(async () => {
    try { const ps = await (backend.pickOpenPaths ?? backend.pickFiles).call(backend); if (ps.length) openPaths(ps); } catch (e) { fail(e); }
  }, [backend, openPaths, fail]);
  const pickFolder = useCallback(async () => { try { const p = await backend.pickFolder(); if (p) await openPath(p); } catch (e) { fail(e); } }, [backend, openPath, fail]);

  /** A capture or pasted image becomes the current document: no file, no folder listing. Resolves false when it was not shown. */
  const showDocument = useCallback(async (summary: ImageSummary, origin: 'capture' | 'clipboard'): Promise<boolean> => {
    // an image edit is running: show it as soon as the edit is done
    if (editsRef.current.busy) { deferredDocs.current.push({ summary, origin }); return true; }
    editsRef.current.cancel(); // an open edit mode would sit on the wrong image
    abortOpens();
    const info: OriginInfo = { key: `${origin}:${++originSeq.current}`, docId: summary.docId, fileName: summary.fileName };
    const t0 = performance.now();
    if (!(await show(summary, t0, info, true))) { push('capture', 'Image discarded', 'The current image was kept.'); return false; }
    virtualListing.current = null;
    setListing(null); listingRef.current = null; setIndex(null); setStrip(false); setError(null);
    return true;
  }, [show, push, abortOpens]);
  /** Welcome screen "New": a blank white page, shown like a pasted picture. */
  const newBlank = useCallback(async () => {
    try { await showDocument(await backend.newBlankDocument(1600, 1000, 'white'), 'clipboard'); } catch (e) { fail(e); }
  }, [backend, showDocument, fail]);
  useEffect(() => {
    if (edits.busy || !deferredDocs.current.length) return;
    const q = deferredDocs.current.splice(0);
    void (async () => { for (const d of q) await showDocument(d.summary, d.origin); })();
  }, [edits.busy, showDocument]);

  const busyRef = useRef(busy); busyRef.current = busy || edits.busy;
  /** Export snapshot of the displayed picture; PDF pages and animations keep their page / frame size (no growing canvas). */
  /** A plain picture (lib/pdfPagePath.ts): what grows its canvas, takes image layers and has a backdrop, on screen and in every export. */
  const plainPicture = (path: string) => isPlainPicture(path, pdfPages.current, animated.current);
  const exportSnap = useCallback((d: { path: string; docId: number; width?: number; height?: number } | null) =>
    snapshotForExport(d, annot.current, undefined, { grow: !d || isPlainPicture(d.path, pdfPages.current, animated.current) }), []);
  const saveFlow = useSave({
    backend, dialogs, notify, fail, mac, revealAction,
    current: () => {
      const d = docRef.current; const dd = annot.current.displayDoc;
      const snapshot = exportSnap(dd);
      if (!d || !dd || !snapshot) return null;
      return { key: d.path, fileName: d.fileName, sourcePath: origins.current.has(d.path) || d.derived ? null : d.path, sourceFormat: origins.current.has(d.path) ? null : d.format, snapshot, displayDoc: dd, history: annot.current.snapshot() };
    },
    markSaved, written: () => exported.current(), setBusy: (b) => { setBusy(b); busyRef.current = b; }, isBusy: () => busyRef.current || annot.current.isEditing,
    replacedOriginal: (k) => later.current.replacedOriginal(k),
    rememberSource: (k) => later.current.rememberSource(k),
    // Save As offers what the document can become: a PDF page its PDF, an animation its own format, any picture an editable document
    destination: (k) => {
      const info = pdfPages.current.get(k);
      if (info) return { kind: 'pdf', page: info.index + 1, count: pdfDocs.current.get(info.pdf)?.pages.length ?? info.index + 1 };
      const d = annot.current.displayDoc;
      if (d && animated.current.has(d.path)) return { kind: 'animation', ext: d.path.split('.').pop()?.toLowerCase() || 'gif' };
      return { kind: 'picture' };
    },
    saveDocument: async () => { await saveDocument(true); return true; },
    savePdf: () => savePdf(true),
    saveAnimated: async () => { await saveAnimated(); return true; },
    advanced: isAdvanced,
    sendTargets: () => sendTargetsRef.current(),
    send: (c) => sendRef.current(c),
  });
  /** Save chosen in an unsaved prompt: finish an open crop draft or text editor first, and ignore the busy state of the open that raised the prompt. */
  later.current.save = async () => {
    const a = annot.current; let touched = false;
    if (a.editor) { a.cancelText(); touched = true; }
    if (a.cropDraft) { a.applyCrop(); touched = true; }
    if (touched) await new Promise((r) => setTimeout(r, 40)); // let the history update render
    // a PDF page saves the whole PDF
    const nav = docRef.current;
    if (nav && pdfPages.current.has(nav.path)) return savePdfRef.current(false);
    return saveFlow.save({ force: true });
  };
  later.current.replacedOriginal = async (key: string) => {
    // the file now holds the annotations: drop the item's history and show the file again
    baselines.current.delete(key); store.current.delete(key); statCache.current.delete(key);
    if (docRef.current?.path === key) {
      annot.current.restore(null);
      await new Promise((r) => setTimeout(r, 40));
      await reloadCurrent(key);
    }
    setRev((r) => r + 1);
  };

  /** Copies the selected text of the picture; false when no text is selected. */
  const copyTextRef = useRef<() => boolean>(() => false);
  /** A PDF page's text layer is on screen and takes the pointer (the pointer tool, no edited picture). */
  const pdfTextRef = useRef(false);
  /** A PDF page's text layer is on screen (whatever the tool). */
  const pdfLayerRef = useRef(false);
  /** What the keyboard does on a PDF page (set every render, see the find block): find, step the matches, change page. */
  const pdfKeysRef = useRef({ shown: false, findOpen: false, closeFind: () => {}, find: () => {}, step: (_dir: 1 | -1) => {}, page: (_dir: 1 | -1) => {} });
  const editPdfSelectionRef = useRef<(remembered: boolean) => boolean>(() => false);
  /** Copies the whole annotated picture; true once it is on the clipboard. */
  const copyPicture = useCallback(async (quiet = false): Promise<boolean> => {
    if (mediaRef.current) { push('clipboard', t('Copy is not available for animations and videos')); return false; }
    if (coveredRef.current || busyRef.current || annot.current.isEditing) return false;
    const snap = exportSnap(annot.current.displayDoc);
    if (!snap) return false;
    try {
      setBusy(true); busyRef.current = true;
      const r = await backend.copyFlattened(snap.docId, snap.annotations, snap.crop, snap.pad ?? null);
      exported.current();
      if (!quiet) push('clipboard', `Copied ${r.width}×${r.height} to the clipboard`, [...r.warnings, r.redactionsVerified ? '' : 'Redactions NOT verified'].filter(Boolean).join('\n'));
      return true;
    } catch (e) { fail(e); return false; } finally { setBusy(false); busyRef.current = false; }
  }, [backend, fail, push]);
  /** Text last put on the clipboard for annotations, and how many times it was pasted (each paste steps a little further). */
  const annotClip = useRef<{ text: string; pastes: number } | null>(null);
  /** Copies the selected annotations as objects (never the picture under them); true when there were some to copy. */
  const copyAnnotations = useCallback((): boolean => {
    const a = annot.current;
    if (!a.selectedIds.length || a.isEditing) return false;
    const ids = new Set(a.selectedIds), list = mainForm(a.annotations).filter((x) => ids.has(x.id));
    if (!list.length) return false;
    const text = encodeAnnotations(list);
    annotClip.current = { text, pastes: 0 };
    void backend.writeClipboardText(text)
      .then(() => push('clipboard', list.length === 1 ? t('Annotation copied') : t('{n} annotations copied', { n: list.length })))
      .catch((e) => fail(e));
    return true;
  }, [backend, fail, push]);
  const copyNow = useCallback(async () => {
    // selected text (of a PDF page, or recognized in a picture) wins over copying the picture
    if (copyPdfText() || copyTextRef.current()) return;
    // selected annotations are copied as objects, without the picture
    if (copyAnnotations()) return;
    // selected pixels (pointer tool, no annotation selected) are copied instead of the whole picture
    if (annot.current.pixelSelection && !annot.current.selectedIds.length && !annot.current.isEditing) { void pixel.copy(); return; }
    await copyPicture();
  }, [pixel, copyAnnotations]);

  // ---- drag out (the status-bar tab): the flattened image as a file other apps accept
  const canDragOut = !!backend.prepareDrag && !!backend.startDrag;
  const canDragMedia = !!backend.prepareMediaDrag && !!backend.startDrag;
  /** Runs `work` on the file at `path`; a video (slow: it is re-encoded) shows the progress view with Cancel meanwhile. */
  const withVideoProgress = useCallback(<T,>(path: string, label: string, work: () => Promise<T>): Promise<T> =>
    animated.current.get(path)?.kind === 'video' ? videoJob.run(t(label), work) : work(), [videoJob.run]);
  /** The file to save for the animation or video at `path`: a video with marks or another speed is cut (in a
   * temporary file) first; otherwise the file itself. */
  const savedSource = useCallback(async (path: string): Promise<string> => {
    const cut = videoCutsRef.current[path];
    if (animated.current.get(path)?.kind !== 'video' || !cutsVideo(cut)) return path;
    // no end mark: the end of the video (the engine stops there)
    const { start, end } = cut.range ?? { start: 0, end: 1e6 };
    return backend.trimVideo(path, start, end, cut.speed);
  }, [backend]);
  const prepareDragOut = useCallback((options?: ExportOptions): Promise<DragFile | null> | null => {
    const m = mediaRef.current;
    if (m) return backend.prepareMediaDrag ? backend.prepareMediaDrag(m.path, mediaTxRef.current).catch((e) => { fail(e); return null; }) : null;
    const ad = annot.current.displayDoc;
    if (ad && animated.current.has(ad.path)) {
      const snap = exportSnap(ad);
      if (!snap || !backend.prepareAnimatedDrag) return null;
      return withVideoProgress(ad.path, 'Saving video…', async () => backend.prepareAnimatedDrag!(await savedSource(ad.path), snap.pictureAnnotations, snap.crop ?? null, ad.fileName))
        .catch((e) => { if (wasCancelled(e)) push('edit', 'Edit canceled'); else fail(e); return null; });
    }
    if (!backend.prepareDrag || coveredRef.current || busyRef.current || annot.current.isEditing) return null;
    // a PDF stays a PDF: the drag (and Share) carry the PDF with its annotations
    const nav = docRef.current, pinfo = nav ? pdfPages.current.get(nav.path) : undefined, pdoc = pinfo && pdfDocs.current.get(pinfo.pdf);
    if (nav && pinfo && pdoc && backend.preparePdfDrag) {
      return pdfSpecs(nav.path, pdoc.pages).then(({ specs }) => backend.preparePdfDrag!(pinfo.pdf, specs, baseName(pinfo.pdf))).catch((e) => { fail(e); return null; });
    }
    const snap = exportSnap(annot.current.displayDoc), d = docRef.current;
    if (!snap || !d) return null;
    const opts = options ?? { format: exportFormat };
    const name = `${stemOf(d.fileName)}.${extFor(opts.format)}`;
    return backend.prepareDrag(snap.docId, snap.annotations, name, snap.crop, opts, snap.pad ?? null).catch((e) => { fail(e); return null; });
  }, [backend, exportFormat, fail, push, withVideoProgress, savedSource]);
  const startDragOut = useCallback(async (pending: Promise<DragFile | null>) => {
    const f = await pending;
    if (f && backend.startDrag) await backend.startDrag(f).catch(fail);
  }, [backend, fail]);

  // ---- annotating animations: turn / mirror the whole animation, save with the annotations on every frame
  const isAnimatedDoc = () => { const d = annot.current.displayDoc; return !!d && animated.current.has(d.path); };
  /** Rewrites the animation being annotated (`produce` returns the new file), reopens it and moves the annotations
   * with the picture: one undo step. `after` runs once the new picture shows. */
  const reworkAnimation = useCallback(async (produce: (path: string) => Promise<string>, op: EditOp | null, after?: (s: ImageSummary) => void, slow = false, label = 'Editing video…') => {
    const d = annot.current.displayDoc; if (!d || busyRef.current) return;
    setBusy(true); busyRef.current = true;
    try {
      // a video re-encoded by an edit (not the lossless turn / mirror) takes a while: progress and Cancel
      const next = await (slow ? withVideoProgress(d.path, label, () => produce(d.path)) : produce(d.path));
      await registerAnimated(next);
      const summary = await backend.openImage(next);
      // the engine may report the file under another spelling of its path: it is still this animation
      if (summary.path !== next) {
        const m = animated.current.get(next), pl = players.current.get(next);
        if (m) animated.current.set(summary.path, m);
        if (pl) players.current.set(summary.path, pl);
      }
      onDocCreated(summary);
      // where each point of the old picture lands, so the annotations follow the animation
      annot.current.applyImageEdit(summary, op ? editPointMap(op, d, summary) : null);
      // the turned / straightened animation shows at once: no message (undo stays on ⌘Z)
      // once this edit has let go of the busy flag (a follow-up may be another edit)
      if (after) window.setTimeout(() => after(summary), 0);
    } catch (e) { if (wasCancelled(e)) push('edit', 'Edit canceled'); else fail(e); } finally { setBusy(false); busyRef.current = false; }
  }, [backend, registerAnimated, onDocCreated, push, fail, withVideoProgress]);
  const turnAnimation = useCallback((op: MediaOp) => reworkAnimation(
    (p) => backend.transformAnimation(p, applyMediaOp(IDENTITY, op)),
    op === 'rotateRight' ? { op: 'rotate', quarterTurns: 1 } : op === 'rotateLeft' ? { op: 'rotate', quarterTurns: 3 }
      : { op: 'flip', axis: op === 'flipHorizontal' ? 'horizontal' : 'vertical' },
  ), [backend, reworkAnimation]);
  /** Rotates the picture by any angle (clockwise degrees): animations stay animated, quarter turns stay lossless. */
  const rotateBy = useCallback((degrees: number, fill: AngleFill, after?: (s: ImageSummary) => void) => {
    const d = annot.current.displayDoc; if (!d || coveredRef.current) return;
    if (!animated.current.has(d.path)) { editsRef.current.rotateBy(degrees, fill, after && ((s) => window.setTimeout(() => after(s), 0))); return; }
    const n = ((Math.round(degrees * 10) / 10) % 360 + 360) % 360;
    if (n === 0) return;
    if (n % 90 === 0) {
      void reworkAnimation((p) => backend.transformAnimation(p, { rotate: n, flip: false }), { op: 'rotate', quarterTurns: (n / 90) as 1 | 2 | 3 }, after);
      return;
    }
    const deg = n > 180 ? n - 360 : n;
    const op: EditOp = { op: 'rotateAngle', degrees: deg, fill };
    void reworkAnimation((p) => backend.editAnimation(p, op), op, after, true);
  }, [backend, reworkAnimation]);
  /** One image edit on the picture shown, frame by frame when it is an animation; `after` runs once it shows. */
  const applyEdit = useCallback((op: EditOp, after?: (s: ImageSummary) => void) => {
    const d = annot.current.displayDoc; if (!d || coveredRef.current) return;
    if (animated.current.has(d.path)) void reworkAnimation((p) => backend.editAnimation(p, op), op, after, true);
    else editsRef.current.runOp(op, after && ((s) => window.setTimeout(() => after(s), 0)));
  }, [backend, reworkAnimation]);
  animatedEditRef.current = (op) => {
    const d = annot.current.displayDoc;
    if (!d || !animated.current.has(d.path)) return false;
    applyEdit(op);
    return true;
  };
  // ---- editable documents (.skitchcraft): the picture and every object, reopened ready to edit
  /** Picture file -> the `.skitchcraft` document it came from (or was last saved to): ⌘S saves back there. */
  const docFiles = useRef(new Map<string, string>());
  const saveDocument = useCallback(async (ask: boolean) => {
    // the document is written in its main language, whatever is on screen
    const d = annot.current.mainDoc, nav = docRef.current; if (!d || !nav || busyRef.current) return;
    const snap = exportSnap(d); if (!snap) return;
    const known = docFiles.current.get(nav.path);
    const out = !ask && known ? known : await backend.pickDocumentSavePath(known ?? beside(ownFile(nav), `${stemOf(nav.fileName)}.skitchcraft`)).catch(() => null);
    if (!out) return;
    const target = /\.skitchcraft$/i.test(out) ? out : `${out}.skitchcraft`;
    // the picture's own file when it is unchanged (or an animation); otherwise the picture shown is stored
    const source = animated.current.has(d.path) || !annot.current.image ? d.path : null;
    setBusy(true); busyRef.current = true;
    try {
      // a video keeps only the part between the marks, at the speed picked
      const stored = source && cutsVideo(videoCutsRef.current[source]) ? await withVideoProgress(source, 'Saving video…', () => savedSource(source)) : source;
      await backend.saveDocument(d.docId, stored, mainForm(snap.pictureAnnotations), snap.crop ?? null, target, snap.backdrop ?? null);
      docFiles.current.set(nav.path, target);
      markSaved(nav.path, annot.current.snapshot());
      // the document is now the saved file: title and path (re-render), recent files, and the image restored at launch
      if (!pdfPages.current.has(nav.path)) {
        // saved under a new name: the file it came from stays a recent file too (docFiles already names `target`)
        if (known && known !== target) await backend.recentAdd(known, { fileType: 'skitchcraft', width: d.width, height: d.height }).catch(() => {});
        else if (!known) await later.current.rememberSource(nav.path);
        void backend.recentAdd(target, { fileType: 'skitchcraft', width: d.width, height: d.height }).catch(() => {});
        rememberLastImage({ path: target, annotations: [], crop: null });
      }
      setRev((r) => r + 1);
      // only the first save says where it went (and warns when something is obscured: the file keeps what is under it)
      if (!known || ask) {
        const hidden = snap.pictureAnnotations.some((a) => a.kind === 'redaction');
        push('save', t('Saved as an editable document'), hidden ? t('Obscured areas stay editable, so anyone with this file can uncover them. To share, export an image instead.') : target, revealAction(target));
      }
    } catch (e) { if (wasCancelled(e)) push('edit', 'Edit canceled'); else fail(e); } finally { setBusy(false); busyRef.current = false; }
  }, [backend, markSaved, push, fail, withVideoProgress, savedSource, revealAction]);
  /** What each page of a PDF holds now (the page shown from the annotator, the others from their kept history). */
  const pdfSpecs = async (current: string, pages: string[]): Promise<{ histories: Map<string, History>; specs: PdfPageSpec[] }> => {
    const histories = new Map<string, History>();
    for (const p of pages) {
      const h = p === current ? annot.current.snapshot() : store.current.get(p);
      if (h) histories.set(p, h);
    }
    const specs: PdfPageSpec[] = [];
    for (const [p, h] of histories) {
      const info = pdfPages.current.get(p)!, proxy = pdfDocs.current.get(info.pdf)?.proxy;
      const spec: PdfPageSpec = {
        index: info.index, path: p, docId: h.image?.docId ?? null, crop: h.crop,
        annotations: h.list.filter((a) => !(a.kind === 'text' && a.line) && !isLinkNote(a)), edits: pdfLineEdits(h.list),
      };
      // the links of the page are written out when the user changed them, and when the page is saved as a picture (its own
      // links are lost with the old page then, and an obscured one must not stay); otherwise the page keeps its own
      const noted = h.list.some(isLinkNote);
      if (noted || h.image || h.list.some((a) => a.kind === 'redaction')) {
        const own = proxy ? await import('./lib/pdf').then(({ loadPdfLinks }) => loadPdfLinks(proxy, info.index, info.scale)).catch(() => null) : null;
        if (own || noted) spec.links = linksToSave(own ?? [], h.list);
      }
      specs.push(spec);
    }
    return { histories, specs };
  };
  /** Saves the PDF the current page belongs to, with every page's annotations (untouched pages stay as they were). */
  const savePdf = useCallback(async (ask: boolean): Promise<boolean> => {
    const nav = docRef.current; if (!nav || busyRef.current) return false;
    const info = pdfPages.current.get(nav.path), pdf = info && pdfDocs.current.get(info.pdf);
    if (!info || !pdf) return false;
    const { histories, specs } = await pdfSpecs(nav.path, pdf.pages);
    // a first write (or Save As) says what the file will not keep as it is on screen
    const losses = ask || !pdf.out ? pdfExportLosses(specs) : [];
    if (losses.length) {
      const r = await dialogsRef.current.confirm({
        title: t('Some changes will not be kept exactly'),
        message: losses.map((l) => `${t(PDF_LOSS_TEXT[l.kind])} — ${pagesLabel(l.pages, t)}`).join('\n'),
        buttons: [{ id: 'cancel', label: 'Cancel' }, { id: 'export', label: 'Export anyway', kind: 'primary' }], cancelId: 'cancel',
      });
      if (r !== 'export') return false;
    }
    const stem = baseName(info.pdf).replace(/\.pdf$/i, '');
    const out = !ask && pdf.out ? pdf.out : await backend.pickPdfSavePath(pdf.out ?? beside(info.pdf, `${stem}-annotated.pdf`)).catch(() => null);
    if (!out) return false;
    const target = /\.pdf$/i.test(out) ? out : `${out}.pdf`;
    setBusy(true); busyRef.current = true;
    try {
      const notes = await backend.exportPdf(info.pdf, specs, target);
      exported.current();
      const first = !pdf.out || ask;
      pdf.out = target;
      for (const [p, h] of histories) markSaved(p, h);
      if (first) push('save', t('Saved'), target, revealAction(target));
      const limits = pdfSaveLimits(notes);
      if (limits.length) push('pdf', t('Some edited text could not be saved exactly'), limits.map((l) => t(l.text, { n: l.n })).join('\n'));
      return true;
    } catch (e) { fail(e); return false; } finally { setBusy(false); busyRef.current = false; }
  }, [backend, markSaved, push, fail, revealAction]);
  savePdfRef.current = savePdf;
  /** Opens a `.skitchcraft` document: its picture with every object back, ready to edit. */
  const openDocumentFile = useCallback(async (path: string) => {
    if (editBusy()) return;
    try {
      const d = await backend.openDocument(path);
      const h: History = { ...EMPTY_HISTORY, list: d.annotations, crop: d.crop ?? null, backdrop: documentBackdrop(d.backdrop) };
      store.current.set(d.sourcePath, h);
      // as saved: nothing to save yet
      markSaved(d.sourcePath, h);
      docFiles.current.set(d.sourcePath, path);
      await openFile(d.sourcePath);
    } catch (e) { fail(e); }
  }, [backend, openFile, markSaved, fail, editBusy]);
  openDocRef.current = openDocumentFile;
  /**
   * Opens the editable document of a full-sync share (SkitchCraft Cloud): downloaded, then open as a `.skitchcraft`
   * file would be, but tied to no file: Save asks where to keep it.
   */
  const openCloudDocument = useCallback(async (p: Pick<Publication, 'id' | 'title'>) => {
    if (editBusy() || !backend.cloudOpenDocument) return;
    setBusy(true); busyRef.current = true;
    try {
      push('share', t('Downloading the editable copy…'));
      const d = await backend.cloudOpenDocument(p.id, p.title || t('Untitled'));
      const h: History = { ...EMPTY_HISTORY, list: d.annotations, crop: d.crop ?? null, backdrop: documentBackdrop(d.backdrop) };
      store.current.set(d.sourcePath, h);
      markSaved(d.sourcePath, h);
      await openFile(d.sourcePath);
    } finally { setBusy(false); busyRef.current = false; }
  }, [backend, openFile, markSaved, push, editBusy]);
  const saveAnimated = useCallback(async () => {
    const d = annot.current.displayDoc, nav = docRef.current; if (!d || !nav) return;
    const snap = exportSnap(d); if (!snap) return;
    const ext = d.path.split('.').pop()?.toLowerCase() || 'gif';
    const stem = nav.fileName.replace(/\.[^.]+$/, '');
    const out = await backend.pickMediaSavePath(beside(ownFile(nav), `${stem}-annotated.${ext}`), ext).catch(() => null);
    if (!out) return;
    setBusy(true); busyRef.current = true;
    try {
      await withVideoProgress(d.path, 'Saving video…', async () => backend.exportAnimated(await savedSource(d.path), snap.pictureAnnotations, snap.crop ?? null, out));
      markSaved(nav.path, annot.current.snapshot());
      push('save', t('Saved'), out, revealAction(out));
      exported.current();
    } catch (e) { if (wasCancelled(e)) push('edit', 'Edit canceled'); else fail(e); } finally { setBusy(false); busyRef.current = false; }
  }, [backend, markSaved, push, fail, withVideoProgress, savedSource, revealAction]);

  // ---- media: save a rotated / flipped copy (same format)
  const saveMediaCopy = useCallback(async () => {
    const m = mediaRef.current; if (!m) return;
    const tx = mediaTxRef.current;
    if (!m.save && (tx.rotate || tx.flip)) { push('error', t('Saving a rotated copy of this format needs ffmpeg')); return; }
    const ext = m.path.split('.').pop()?.toLowerCase() || m.format;
    const stem = m.fileName.replace(/\.[^.]+$/, '');
    const out = await backend.pickMediaSavePath(beside(m.path, `${stem}${tx.rotate || tx.flip ? '-rotated' : ''}.${ext}`), ext).catch(() => null);
    if (!out) return;
    setBusy(true); busyRef.current = true;
    try { await backend.saveMedia(m.path, out, tx); push('save', t('Saved'), out, revealAction(out)); } catch (e) { fail(e); } finally { setBusy(false); busyRef.current = false; }
  }, [backend, push, fail, revealAction]);

  // ---- recovery: autosave and restore
  const buildItems = useCallback(() => {
    const entries: RecoveryEntry[] = [];
    const mk = (navKey: string, history: History): RecoveryEntry => ({ navKey, history, origin: origins.current.get(navKey) ?? null, stat: statCache.current.get(navKey) ?? null });
    const d = docRef.current;
    if (d) entries.push(mk(d.path, annot.current.snapshot()));
    for (const [k, h] of store.current) if (k !== d?.path) entries.push(mk(k, h));
    return buildRecoveryItems(entries, baselines.current);
  }, []);
  const recoveryKey = useMemo(() => ({}), [hist, rev, doc]); // eslint-disable-line react-hooks/exhaustive-deps
  const recovery = useRecoveryAutosave({ backend, dirtyCount: dirtyList.length, changeKey: recoveryKey, build: buildItems });
  const recoveryList = useRecoveryList(backend);

  const restoreSessions = useCallback(async (sessions: RecoverySession[]) => {
    setRestoring(true);
    try {
      const got: { sid: string; items: Awaited<ReturnType<Backend['recoveryRestore']>> }[] = [];
      for (const s of sessions) got.push({ sid: s.id, items: await backend.recoveryRestore(s.id) });
      const items = got.flatMap((g) => g.items);
      const exists = new Map<string, boolean>();
      await Promise.all(items.filter((i) => i.sourcePath).map(async (i) => {
        const st = await backend.fileStat(i.sourcePath!).catch(() => null);
        exists.set(i.sourcePath!, !!st && st.exists && !st.isDir);
      }));
      const steps = planRestore(items, (p) => exists.get(p) === true);
      const usable = steps.filter((s) => s.kind !== 'skip');
      const skipped = steps.filter((s) => s.kind === 'skip');
      if (!usable.length) { push('error', 'Nothing could be restored', skipped.map((s) => s.fileName).join(', ')); recoveryList.remove(sessions.map((s) => s.id)); return; }
      const infos = new Map<typeof usable[number], OriginInfo>();
      for (const s of usable) {
        if (s.kind === 'file') store.current.set(s.sourcePath, s.history);
        else if (s.kind === 'origin') {
          const info: OriginInfo = { key: `${s.prefix}:${++originSeq.current}`, docId: s.image.docId, fileName: s.fileName };
          infos.set(s, info);
          store.current.set(s.image.path, s.history); origins.current.set(s.image.path, info); baselines.current.set(s.image.path, 'unsaved');
        }
      }
      const files = usable.filter((s): s is Extract<typeof s, { kind: 'file' }> => s.kind === 'file');
      const first = usable[0]; const t0 = performance.now();
      abortOpens();
      if (files.length > 1 || (files.length === 1 && first.kind === 'origin')) {
        const l = await fetchVirtual(files.map((f) => f.sourcePath));
        setVirtual(l);
        setListing(l); listingRef.current = l; setStrip(true); setIndex(null);
        if (first.kind === 'file') await openIndex(Math.max(0, l.entries.findIndex((e) => e.path === first.sourcePath)));
      } else if (first.kind === 'file') await openFile(first.sourcePath);
      if (first.kind === 'origin') {
        if (files.length === 0) { setListing(null); listingRef.current = null; setStrip(false); setIndex(null); }
        await show(first.image, t0);
      }
      for (const f of files) if (f.sourceChanged) push('file-change', `“${f.fileName}” changed on disk since the snapshot`, 'Your annotations were restored on top of the current file.');
      // documents without a file beyond the first cannot be reached through a listing: queue them
      const rest = usable.filter((s2) => s2 !== first && s2.kind === 'origin').map((s2) => (s2 as Extract<typeof s2, { kind: 'origin' }>).image);
      setQueued(rest);
      // the old sessions stay on disk until every restored item has been shown
      if (rest.length) pendingSessions.current.push(...got.map((g) => g.sid));
      else for (const g of got) await backend.recoveryDiscard(g.sid).catch(() => {});
      push('file-change', `Restored ${usable.length} image${usable.length === 1 ? '' : 's'}`, skipped.length ? `Skipped: ${skipped.map((s) => s.fileName).join(', ')}` : undefined);
      recoveryList.remove(sessions.map((s) => s.id));
    } catch (e) { fail(e); } finally { setRestoring(false); }
  }, [backend, openFile, openIndex, show, push, fail, recoveryList, abortOpens, fetchVirtual, setVirtual]);
  const finishRestore = useCallback(async () => {
    const ids = pendingSessions.current.splice(0);
    for (const id of ids) await backend.recoveryDiscard(id).catch(() => {});
  }, [backend]);
  const showNextRestored = useCallback(async () => {
    const [next, ...rest] = queuedRef.current; if (!next) return;
    if (!(await show(next, performance.now()))) return;
    setQueued(rest);
    if (!rest.length) void finishRestore();
  }, [show, finishRestore]);
  const discardSessions = useCallback(async (sessions: RecoverySession[]) => {
    setRestoring(true);
    try { for (const s of sessions) await backend.recoveryDiscard(s.id).catch(() => {}); } finally { setRestoring(false); recoveryList.remove(sessions.map((s) => s.id)); }
  }, [backend, recoveryList]);
  /** Unsaved work from a previous run, suggested next to the recent files (no startup prompt). `null` restores every session. */
  const restoreUnsaved = useCallback((id: string | null) => {
    const all = recoveryList.sessions ?? [];
    const pick = id == null ? all : all.filter((s) => s.id === id);
    if (pick.length && !restoring) void restoreSessions(pick);
  }, [recoveryList.sessions, restoring, restoreSessions]);
  /** Forgets one session's unsaved work (`id`), or all of it. */
  const discardUnsaved = useCallback((id?: string) => {
    const pick = (recoveryList.sessions ?? []).filter((s) => id == null || s.id === id);
    if (pick.length && !restoring) void discardSessions(pick);
  }, [recoveryList.sessions, restoring, discardSessions]);
  // restoring replaces the listing: keep the current unsaved changes reachable by asking to save or close them first
  const unsavedBlocked = restoring ? 'Restoring…' : dirtyList.length ? 'Save or close the current changes first' : null;

  // ---- closing
  /** `keep`: remember the image (and its annotations, folder and undo history) so ⌘Z can reopen it. */
  const doCloseDoc = useCallback((keep = false) => {
    const d = docRef.current; abortOpens();
    editsRef.current.cancel();
    for (const q of deferredDocs.current.splice(0)) backend.closeImage(q.summary.docId).catch(() => {});
    setQueued([]);
    if (keep && d) parkCurrent(null);
    else {
      if (d) backend.closeImage(d.docId).catch(() => {});
      for (const id of derived.current.keys()) backend.closeImage(id).catch(() => {});
    }
    virtualListing.current = null; void finishRestore();
    derived.current.clear();
    annot.current.restore(null); store.current.clear();
    baselines.current.clear(); origins.current.clear(); statCache.current.clear(); saveFlow.forget();
    setDoc(null); setListing(null); setIndex(null); setStrip(false); setRev((r) => r + 1);
  }, [backend, saveFlow, abortOpens, finishRestore, parkCurrent]);
  /**
   * Brings back the last parked image, as it was: after closing (no image open), or when the current image is the
   * screenshot / pasted image that replaced it. false when there is nothing to bring back.
   */
  reopenRef.current = () => {
    const c = parked.current[parked.current.length - 1], cur = docRef.current;
    if (!c || (cur ? c.replacedBy !== cur.docId : c.replacedBy !== null)) return false;
    parked.current.pop();
    if (mediaRef.current) resetMedia();
    if (cur) {
      // the screenshot / pasted image goes away (it had nothing left to undo)
      if (origins.current.has(cur.path)) dropItem(cur.path);
      annot.current.restore(null);
      if (!isReferenced(cur.docId)) backend.closeImage(cur.docId).catch(() => {});
    }
    for (const [k, v] of c.store) store.current.set(k, v);
    for (const [k, v] of c.baselines) baselines.current.set(k, v);
    for (const [k, v] of c.origins) origins.current.set(k, v);
    for (const [k, v] of c.statCache) statCache.current.set(k, v);
    for (const [k, v] of c.derived) derived.current.set(k, v);
    virtualListing.current = c.virtual; virtualBase.current = c.virtualBase;
    docRef.current = c.doc; listingRef.current = c.listing; indexRef.current = c.index;
    setDoc(c.doc); setListing(c.listing); setIndex(c.index); setStrip(c.strip);
    annot.current.restore(c.history);
    setRev((r) => r + 1);
    return true;
  };
  /** Close image (✕, file.close): no question; ⌘Z (or the toast's Undo) reopens it. */
  const closeDoc = useCallback(async () => {
    const m = mediaRef.current;
    if (m && !docRef.current) {
      closedMedia.current = m.path; resetMedia(); forgetLastImage();
      push('edit', t('Closed “{name}”', { name: m.fileName }), t('Press {keys} to bring it back.', { keys: mac ? '⌘Z' : 'Ctrl+Z' }), { label: 'Undo', run: () => { closedMedia.current = null; void openMediaDoc(m.path); } });
      return;
    }
    const d = docRef.current;
    if (!d) return;
    await recovery.discardOwn();
    forgetLastImage();
    doCloseDoc(true);
    push('edit', t('Closed “{name}”', { name: d.fileName }), t('Press {keys} to bring it back.', { keys: mac ? '⌘Z' : 'Ctrl+Z' }), { label: 'Undo', run: () => { reopenRef.current(); } });
    // back to the start screen: no tool armed, nothing selected
    annot.current.setTool('arrow');
  }, [recovery, doCloseDoc, push, mac, resetMedia, openMediaDoc]);
  openMediaRef.current = openMediaDoc;
  /** true = the window may close. */
  const requestCloseWindow = useCallback(async (): Promise<boolean> => {
    if (!(await resolveUnsaved())) return false;
    await recovery.discardOwn();
    await finishRestore();
    return true;
  }, [resolveUnsaved, recovery, finishRestore]);
  const closeWindow = useCallback(async () => { if (await requestCloseWindow()) backend.closeWindow().catch(() => {}); }, [requestCloseWindow, backend]);
  // the window's close button closes the window (the app); ⌘W / File › Close Image closes only the image
  const closeRef = useRef(requestCloseWindow); closeRef.current = requestCloseWindow;
  const quitRef = useRef<(n: number) => void>(() => {});
  quitRef.current = async (n: number) => {
    const r = await dialogs.confirm({
      title: `Quit and discard unsaved changes in ${n} image${n === 1 ? '' : 's'}?`, message: 'Your changes will be lost.',
      buttons: [{ id: 'cancel', label: 'Cancel', kind: 'primary' }, { id: 'quit', label: 'Quit', kind: 'danger' }], cancelId: 'cancel',
    });
    if (r === 'quit') backend.confirmQuit().catch(fail);
  };
  useEffect(() => {
    let off: (() => void) | undefined; let dead = false;
    backend.onCloseRequested(() => closeRef.current()).then((u) => { if (dead) u(); else off = u; }).catch(() => {});
    return () => { dead = true; off?.(); };
  }, [backend]);
  useEffect(() => {
    let off: (() => void) | undefined; let dead = false;
    backend.onQuitRequested((n) => quitRef.current(n)).then((u) => { if (dead) u(); else off = u; }).catch(() => {});
    return () => { dead = true; off?.(); };
  }, [backend]);

  // window dirty count and title
  const lastDirty = useRef(-1);
  useEffect(() => {
    if (lastDirty.current === dirtyList.length) return;
    lastDirty.current = dirtyList.length; backend.setWindowDirty(dirtyList.length).catch(() => {});
  }, [backend, dirtyList.length]);
  const title = doc?.fileName ?? 'SkitchCraft';
  useEffect(() => { backend.setWindowTitle(title).catch(() => {}); }, [backend, title]);

  // ---- external changes
  const toastedAt = useRef(new Map<string, number>());
  const reloadCurrent = useCallback(async (path: string) => {
    const d = docRef.current; if (!d || d.path !== path || editBusy()) return;
    const my = ++token.current; const t0 = performance.now(); setBusy(true);
    try {
      const summary = await backend.openImage(path);
      if (my === token.current) await show(summary, t0); else discardStale(summary); // same path: the annotations come back from the store
    } catch (e) { if (my === token.current) fail(e); } finally { if (my === token.current) setBusy(false); }
  }, [backend, show, fail, editBusy, discardStale]);
  const relist = useCallback(() => {
    const l = listingRef.current; if (!l?.folder || l.listingId === virtualListing.current) return;
    fetchListing(l.folder).then((nl) => {
      if (listingRef.current !== l) return;
      listingRef.current = nl; setListing(nl); setIndex(indexByPath(nl.entries, docRef.current?.path ?? null));
    }).catch(() => {});
  }, [fetchListing]);
  const watchSource = doc && !doc.derived && !origins.current.has(doc.path) ? doc.path : null;
  useFileWatch({
    backend, sourcePath: watchSource, folder: listing && listing.listingId !== virtualListing.current ? listing.folder || null : null,
    ignore: saveFlow.recentlyWritten,
    onSourceModified: (path) => {
      const now = Date.now(); if (now - (toastedAt.current.get(path) ?? 0) < 2000) return; toastedAt.current.set(path, now);
      notify('file-change', `“${baseName(path)}” changed on disk`, 'Reload to see the new version. Your annotations are kept.', { label: 'Reload', run: () => { void reloadCurrent(path); } });
    },
    onSourceRemoved: (path) => notify('file-change', `“${baseName(path)}” was moved or deleted`, 'Your changes are kept until you close it.'),
    onFolderChanged: relist,
  });

  const setZoomChoice = useCallback((z: ZoomChoice) => {
    const c = canvas.current; if (!c) return;
    if (z === 'fit') c.fit(); else if (z === 100) c.actual(); else c.zoomToPercent(z);
  }, []);
  const setWheelMode = useCallback((m: WheelMode) => { setWheelModeState(m); saveJson(WHEEL_KEY, m); }, []);
  /** Right panel: a tab, or null to close it. */
  const showPanel = useCallback((tab: PanelTab | null) => {
    const open = tab != null;
    setStickers(open); saveJson(PANEL_KEY, open);
    if (tab) { setPanelTab(tab); saveJson(TAB_KEY, tab); }
  }, []);
  const toggleStickers = useCallback(() => { const p = panelRef.current; showPanel(p.open && p.tab === 'stickers' ? null : 'stickers'); }, [showPanel]);
  const toggleInspector = useCallback(() => { const p = panelRef.current; showPanel(p.open && p.tab === 'info' ? null : 'info'); }, [showPanel]);

  // ---- compare
  /** Back to the previous document: the stage shows it again, unchanged. Documents opened only for the comparison are closed. */
  const closeCompare = useCallback(() => {
    compareRef.current = null; setCompareState(null);
    const keep = new Set<number>([docRef.current?.docId ?? -1, annot.current.displayDoc?.docId ?? -1]);
    for (const id of compareExtras.current.splice(0)) if (!keep.has(id) && !isReferenced(id)) backend.closeImage(id).catch(() => {});
  }, [backend, isReferenced]);
  const swapCompare = useCallback(() => setCompareState((c) => (c ? { left: c.right, right: c.left } : c)), []);
  /** ⌘W / File › Close Image: ends a comparison first; with no picture open (the welcome screen) closes the window, like the red close button. */
  const closeImage = useCallback(() => {
    if (compareRef.current) closeCompare();
    else if (docRef.current || mediaRef.current) void closeDoc();
    else void closeWindow();
  }, [closeCompare, closeDoc, closeWindow]);
  /** Close documents opened for a comparison, except `keep`, the current and displayed documents and anything an edit history references. */
  const closeExtras = useCallback((ids: readonly number[], keep: ReadonlySet<number>) => {
    const protect = new Set<number>([docRef.current?.docId ?? -1, annot.current.displayDoc?.docId ?? -1, ...keep]);
    for (const id of ids) if (!protect.has(id) && !isReferenced(id)) backend.closeImage(id).catch(() => {});
  }, [backend, isReferenced]);
  /** Open `rightPath` (and `leftPath`; null = the current document) side by side. The current document is reused, never reopened. */
  const beginCompare = useCallback(async (leftPath: string | null, rightPath: string) => {
    if (editBusy()) return;
    const my = token.current; const startPath = docRef.current?.path ?? null; setBusy(true);
    const extras: number[] = [];
    const get = async (p: string): Promise<ImageSummary> => {
      const cur = docRef.current;
      if (cur && cur.path === p) return annot.current.displayDoc ?? cur;
      const sm = await backend.openImage(p); extras.push(sm.docId); return sm;
    };
    /** Documents the comparison on screen (if any) still shows. */
    const shown = () => new Set<number>([compareRef.current?.left.docId ?? -1, compareRef.current?.right.docId ?? -1]);
    try {
      const left = leftPath == null ? (annot.current.displayDoc ?? docRef.current) : await get(leftPath);
      if (!left) return;
      const right = await get(rightPath);
      if (my !== token.current || (docRef.current?.path ?? null) !== startPath) { closeExtras(extras, shown()); return; } // superseded while opening
      // the engine hands out the same document for an already open file: what the new comparison shows is never closed
      const previous = compareExtras.current;
      compareExtras.current = extras;
      compareRef.current = { left, right }; setCompareState({ left, right }); setGridMode(false);
      closeExtras(previous, new Set<number>([...extras, left.docId, right.docId]));
    } catch (e) {
      closeExtras(extras, shown());
      fail(e);
    } finally { if (my === token.current) setBusy(false); }
  }, [backend, editBusy, fail, closeExtras]);
  /** Compare the current document with a picked file. */
  const compareWith = useCallback(async () => {
    if (!docRef.current) { push('app', 'Open an image first'); return; }
    try { const p = await backend.pickFile(); if (p) await beginCompare(null, p); } catch (e) { fail(e); }
  }, [backend, beginCompare, push, fail]);
  const compareIndices = useCallback((a: number, b: number) => {
    const es = listingRef.current?.entries; if (!es?.[a] || !es[b] || isPdfPath(es[a].path) || isPdfPath(es[b].path)) return; // PDFs are not compared
    void beginCompare(es[a].path, es[b].path);
  }, [beginCompare]);
  /** The two pictures the app was started with: shown side by side, in the order given, once the first one is shown. */
  const launchPair = useRef<string[] | null>(null);
  useEffect(() => {
    const pair = launchPair.current; if (!pair || !doc) return;
    launchPair.current = null;
    const es = listingRef.current?.entries; if (!es || es.length !== 2) return;
    const [a, b] = pair.map((p) => indexByPath(es, p));
    if (a != null && b != null && a !== b) compareIndices(a, b);
  }, [doc, compareIndices]);
  // any change of the current document ends the grid and the comparison
  useEffect(() => { setGridMode(false); if (compareRef.current) closeCompare(); }, [doc?.path, closeCompare]);
  useEffect(() => { if (!listing) setGridMode(false); }, [listing]);

  // ---- grid view
  const toggleGrid = useCallback(() => {
    if (gridRef.current) { setGridMode(false); return; }
    if (!listingRef.current) { push('app', 'Open a folder or several images first'); return; }
    if (compareRef.current) closeCompare();
    setGridMode(true);
  }, [push, closeCompare]);
  const setThumbSize = useCallback((px: number) => { setThumbSizeState(px); saveJson(THUMB_KEY, px); }, []);
  /** Re-orders the shared listing. Same key: reverse in place. New key: re-fetch (folders with listFolder, explicit files with listPaths); the backend sorts. */
  const sortListing = useCallback(async (next: SortChoice) => {
    const l = listingRef.current;
    const built = l ? builtWith.current.get(l) : undefined;
    const revert = built ?? sortRef.current;
    const my = ++sortSeq.current; // supersedes a refetch still in flight
    sortRef.current = next; setSort(next); saveJson(SORT_KEY, next);
    if (!l) return;
    const action = sortAction(built, next);
    if (action === 'none') return;
    const virt = l.listingId === virtualListing.current && virtualBase.current?.id === l.listingId ? virtualBase.current : null;
    try {
      let out: FolderListing;
      if (action === 'reverse') {
        const r = reverseListing(l, thumbOrders.current.get(l) ?? null);
        if (r.order) thumbOrders.current.set(r.listing, r.order);
        builtWith.current.set(r.listing, next);
        out = r.listing;
      } else out = finishSort(virt ? await backend.listPaths(virt.paths, next.key) : await backend.listFolder(l.folder, next.key), next);
      if (my !== sortSeq.current || listingRef.current !== l) return;
      if (virt) setVirtual(out);
      listingRef.current = out; setListing(out);
      setIndex(indexByPath(out.entries, docRef.current?.path ?? null));
    } catch (e) {
      if (my !== sortSeq.current) return;
      fail(e);
      if (listingRef.current === l) { sortRef.current = revert; setSort(revert); saveJson(SORT_KEY, revert); } // the label follows the listing on screen
    }
  }, [backend, fail, finishSort, setVirtual]);
  /** The folder a PDF was opened from, while a page of that PDF is shown (see folder/stripState.ts). */
  const parent = liveParent(pdfParent, doc ? pdfPages.current.get(doc.path)?.pdf ?? null : null);
  const parentRef = useRef(parent); parentRef.current = parent;
  /** Picks an entry of that folder: another PDF replaces this one, anything else brings the folder back as the listing. */
  const openFolderEntry = useCallback(async (i: number): Promise<boolean> => {
    const p = parentRef.current; if (!p) return openIndex(i);
    const e = p.listing.entries[i]; if (!e) return false;
    if (i === p.index) return true;
    if (isPdfPath(e.path)) {
      void openPdfRef.current(e.path, undefined, { listing: p.listing, index: i, virtual: p.virtual, virtualBase: p.virtualBase });
      return true;
    }
    const prev = { l: listingRef.current, i: indexRef.current, v: virtualListing.current, b: virtualBase.current };
    virtualListing.current = p.virtual; virtualBase.current = p.virtualBase;
    setPdfParent(null); setListing(p.listing); listingRef.current = p.listing; setIndex(i);
    if (await openIndex(i)) return true;
    // declined (unsaved changes) or failed: the PDF stays open with its pages
    virtualListing.current = prev.v; virtualBase.current = prev.b; setPdfParent(p); setListing(prev.l); listingRef.current = prev.l; setIndex(prev.i);
    return false;
  }, [openIndex]);
  const folderThumbBackend = useMemo<Backend>(() => {
    const order = parent ? thumbOrders.current.get(parent.listing) : undefined;
    if (!order) return backend;
    const b = Object.create(backend) as Backend;
    b.thumbUrl = (id: number, i: number) => backend.thumbUrl(id, order[i] ?? i);
    return b;
  }, [backend, parent?.listing]);
  const openFromGrid = useCallback(async (i: number) => {
    const p = parentRef.current;
    if (p && (parentMode(p) === 'single' || !pagesOpenRef.current)) { if (await openFolderEntry(i)) setGridMode(false); return; } // the grid shows the folder, unless the pages of a longer PDF are open
    if (i === indexRef.current) { setGridMode(false); return; }
    if (await openIndex(i)) setGridMode(false);
  }, [openIndex, openFolderEntry]);
  /** Filmstrip and grid ask for thumbnails by position in the shared (possibly re-ordered) listing. */
  const thumbBackend = useMemo<Backend>(() => {
    const order = listing ? thumbOrders.current.get(listing) : undefined;
    if (!order) return backend;
    const b = Object.create(backend) as Backend;
    b.thumbUrl = (id: number, i: number) => backend.thumbUrl(id, order[i] ?? i);
    return b;
  }, [backend, listing]);
  const toggleFullscreen = useCallback(() => { backend.toggleFullscreen().catch(fail); }, [backend, fail]);
  const showPalette = useCallback(() => setOverlay((o) => (o?.kind === 'palette' ? null : { kind: 'palette' })), []);
  const showShortcuts = useCallback(() => setOverlay((o) => (o?.kind === 'shortcuts' ? null : { kind: 'shortcuts' })), []);
  const closeOverlay = useCallback(() => setOverlay(null), []);

  // ---- image layers from the clipboard or from files (docs/layers-selection.md §3)
  /** Whether the open picture can take image annotations now: true, 'blocked' (an edit runs: only a notice) or false. */
  const layerGate = (): boolean | 'blocked' => {
    if (!annot.current.displayDoc || !docRef.current || mediaRef.current) return false;
    if (editsRef.current.mode != null || editsRef.current.busy || busyRef.current) { notify('app', 'Another edit is running'); return 'blocked'; }
    // a crop draft, text editor or transform drag is open: finish it first
    if (annot.current.isEditing) return 'blocked';
    return !coveredRef.current;
  };
  /** False on a PDF page or an animation: a picture pasted there replaces it instead. */
  const takesImageLayers = () => {
    const open = annot.current.displayDoc;
    return !!open && plainPicture(open.path);
  };
  /** Adds `layers` as image annotations around `at` (document px; null: the center of the view), each one a step lower. */
  const insertImageLayers = (layers: ImageLayerData[], at: Point | null): boolean => {
    const cur = annot.current.displayDoc;
    if (!cur || !layers.length || annot.current.isEditing || busyRef.current) return false;
    const step = 2 * defaultStrokeWidth(cur.width, cur.height);
    const c = at ?? canvas.current?.viewCenter() ?? { x: cur.width / 2, y: cur.height / 2 };
    annot.current.insertAnnotations(layers.map((l, i) => (
      { kind: 'image', id: newId(), bounds: placeImageBounds(l, cur, { x: c.x + step * i, y: c.y + step * i }), src: l.dataUrl }
    )));
    return true;
  };
  /** The pictures in `paths` as image annotations at `at`. False when any file is not a picture or the open document
   * cannot take them (the caller opens the files); 'blocked': an edit runs. */
  const addFileLayers = async (paths: string[], at: Point | null): Promise<boolean | 'blocked'> => {
    const gate = layerGate();
    if (gate !== true || !takesImageLayers()) return gate === 'blocked' ? 'blocked' : false;
    const layers = await Promise.all(paths.map((p) => backend.imageFileLayer(p)));
    if (layers.some((l) => !l)) return false;
    return insertImageLayers(layers as ImageLayerData[], at) || 'blocked';
  };
  const addFileLayersRef = useRef(addFileLayers); addFileLayersRef.current = addFileLayers;

  // ---- platform (capture, paste, settings, menus, recents)
  const hostRef = useRef<CommandHost | null>(null);
  const platformHost: PlatformHost = {
    share: (service) => { hostRef.current?.share(service); },
    showDocument: (s, o) => showDocument(s, o),
    openPaths,
    notify,
    commands: () => buildCommands(hostRef.current!),
    undo, redo, copyImage: () => { void copyNow(); },
    isBusy: () => busyRef.current || annot.current.isEditing,
    isModalOpen: () => dialogsRef.current.open || overlayRef.current != null || editsRef.current.mode != null || editsRef.current.busy,
    onWheelMode: (m) => setWheelModeState(m),
    // ⌘V on an open picture: the clipboard image becomes an image annotation (docs/layers-selection.md §3)
    // Resolves true (done), 'blocked' (an edit is running or open: only a notice) or false (cannot be a layer: the picture is replaced).
    pasteLayer: async () => {
      const gate = layerGate();
      if (gate !== true) return gate;
      // annotations copied as objects paste as objects (on any picture, PDF pages included)
      const clipText = await backend.readClipboardText().catch(() => null);
      const copied = decodeAnnotations(clipText);
      if (copied) {
        const cur = annot.current.displayDoc;
        if (annot.current.isEditing || busyRef.current || !cur) return 'blocked';
        const clip = annotClip.current?.text === clipText ? annotClip.current! : (annotClip.current = { text: clipText!, pastes: 0 });
        clip.pastes += 1;
        const step = 2 * defaultStrokeWidth(cur.width, cur.height);
        annot.current.insertAnnotations(keepRedactionsInside(pasteCopies(inShownLanguage(copied, annot.current.annotations), step * clip.pastes, cur, canvas.current?.viewCenter() ?? null), cur, 'move'));
        return true;
      }
      if (!takesImageLayers()) return false;
      const layer = await backend.clipboardImageLayer();
      if (annot.current.isEditing || busyRef.current) return 'blocked';
      if (!layer) return false;
      return insertImageLayers([layer], null) || 'blocked';
    },
    // ⌘V with files copied in the Finder: pictures become image annotations; false (no picture open, a PDF page, a file
    // that is not a picture...) opens the files instead
    pasteFileLayers: (paths) => addFileLayers(paths, null),
    // Edit ▸ Cut with pixels selected (no annotation selected): copy them and clear them; false lets the native cut happen
    cutSelection: () => {
      const a = annot.current;
      // selected annotations: copied as objects, then removed
      if (a.selectedIds.length && !a.isEditing && !busyRef.current && !coveredRef.current) {
        if (copyAnnotations()) { a.deleteSelected(); return true; }
      }
      if (!a.pixelSelection || a.selectedIds.length || a.isEditing || busyRef.current || coveredRef.current) return false;
      void pixel.cut();
      return true;
    },
    hasPicture: () => !!docRef.current,
    undoReplace: () => { reopenRef.current(); },
    revealAction,
  };
  const platform = usePlatform(backend, platformHost);
  // a PDF page's picture is never a recent file (its PDF is, see openPdf)
  later.current.addRecent = (s) => {
    if (pdfPages.current.has(s.path) || isPdfPagePicture(s.path)) return;
    // an opened `.skitchcraft` shows a temporary picture: the document is the recent file
    const docFile = docFiles.current.get(s.path);
    if (docFile) void backend.recentAdd(docFile, { fileType: 'skitchcraft', width: s.width, height: s.height }).catch(() => {});
    else platform.addRecent(s);
  };
  /** Saved to another file: the file the item came from stays a recent file too (a capture or paste has none). */
  later.current.rememberSource = async (key) => {
    const pg = pdfPages.current.get(key);
    if (pg) { await backend.recentAdd(pg.pdf, { fileType: 'pdf' }).catch(() => {}); return; }
    const d = docRef.current;
    if (!d || d.path !== key || d.derived || origins.current.has(key)) return;
    const docFile = docFiles.current.get(key);
    if (docFile) await backend.recentAdd(docFile, { fileType: 'skitchcraft', width: d.width, height: d.height }).catch(() => {});
    else await backend.recentAdd(d.path, { fileType: d.format, width: d.width, height: d.height }).catch(() => {});
  };
  // Browsing never makes recent files: a file becomes one once it is edited (once per file and session).
  const recentOnEdit = useRef(new Set<string>());
  useEffect(() => {
    if (!currentDirty || !doc) return;
    const pg = pdfPages.current.get(doc.path);
    const key = pg ? pg.pdf : doc.path;
    if (recentOnEdit.current.has(key)) return;
    recentOnEdit.current.add(key);
    if (pg) void backend.recentAdd(pg.pdf, { fileType: 'pdf' }).catch(() => {});
    else later.current.addRecent(doc);
  }, [currentDirty, doc, backend]);
  // default export format (Settings changes it while its sheet is open)
  useEffect(() => {
    if (platform.modalOpen || dialogs.open) return;
    backend.prefGet('export.format').then((v) => setExportFormat(normalizeExportPrefs(v, null, null).format)).catch(() => {});
  }, [backend, dialogs.open, platform.modalOpen]);
  const recentPaths = useMemo(() => platform.recents.filter((r) => r.exists && !isPdfPagePicture(r.path)).map((r) => r.path), [platform.recents]);

  // the native side tells us when the window enters / leaves full screen, whichever way it got there (green button,
  // menu, shortcut, palette); the initial state is asked once
  useEffect(() => {
    let live = true;
    let off: (() => void) | null = null;
    void backend.onFullscreenChanged((on) => { if (live) setFullscreen(on); }).then((u) => { if (live) off = u; else u(); }).catch(() => {});
    if (isTauri()) {
      void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => getCurrentWindow().isFullscreen())
        .then((fs) => { if (live) setFullscreen(fs); }).catch(() => {});
    }
    return () => { live = false; off?.(); };
  }, [backend]);
  // in full screen Escape stays with the tools (the window would otherwise leave full screen on it)
  useEffect(() => (fullscreen ? holdEscape(window) : undefined), [fullscreen]);

  /** The document point under a drop at client (`x`, `y`) when it lands on the picture itself, else null. */
  const dropPoint = useCallback((x: number, y: number): Point | null => {
    const doc = annot.current.displayDoc;
    if (!doc || !document.elementFromPoint(x, y)?.closest('.canvas-wrap')) return null;
    const p = canvas.current?.clientToDoc(x, y);
    return p && p.x >= 0 && p.y >= 0 && p.x <= doc.width && p.y <= doc.height ? p : null;
  }, []);
  // drag and drop
  useEffect(() => {
    if (!isTauri()) return;
    let un: (() => void) | undefined; let dead = false;
    import('@tauri-apps/api/webview').then(({ getCurrentWebview }) =>
      getCurrentWebview().onDragDropEvent((e) => {
        if (e.payload.type !== 'drop' || !e.payload.paths.length) return;
        const paths = e.payload.paths;
        // pictures dropped on the open picture become image annotations there; anything else (or elsewhere) is opened
        const at = dropPoint(e.payload.position.x / window.devicePixelRatio, e.payload.position.y / window.devicePixelRatio);
        if (!at) { openPaths(paths); return; }
        void addFileLayersRef.current(paths, at).then((r) => { if (!r) openPaths(paths); }).catch(fail);
      }),
    ).then((u) => { if (dead) u(); else un = u; }).catch(fail);
    return () => { dead = true; un?.(); };
  }, [openPaths, fail, dropPoint]);

  // drag and drop in a browser (the online demo): the mock reads the files in the page, nothing is uploaded
  useEffect(() => {
    const add = backend.addBrowserFiles?.bind(backend);
    if (isTauri() || !add) return;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    const over = (e: DragEvent) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer!.dropEffect = 'copy'; } };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      void add([...e.dataTransfer!.files]).then((all) => {
        const paths = all.filter(Boolean);
        if (paths.length) openPaths(paths);
        else notify('app', 'This file cannot be opened here', 'The browser demo opens the pictures your browser can show, PDFs, videos and SkitchCraft documents.');
      }).catch(fail);
    };
    // dragenter too: Safari and Firefox take the drop only when both are canceled
    window.addEventListener('dragenter', over);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => { window.removeEventListener('dragenter', over); window.removeEventListener('dragover', over); window.removeEventListener('drop', drop); };
  }, [backend, openPaths, notify, fail]);

  // paths passed on the command line (e.g. file associations); taken once, StrictMode-safe
  const launched = useRef(false);
  const selftestArmed = useRef(false);
  const selftestStarted = useRef(false);
  const reportOpenFailure = useCallback((message: string) => {
    selftestStarted.current = true;
    backend.selftestReport({ ok: false, error: message, errors: [message] }).catch(() => {});
  }, [backend]);
  useEffect(() => {
    if (launched.current) return;
    launched.current = true;
    const mockOpen = backend.isMock ? params.get('open') : null;
    backend.selftestEnabled().catch(() => false)
      .then((en) => { selftestArmed.current = en; return backend.takeInitialPaths(); })
      .then((paths) => {
        // started with exactly two pictures: they open side by side
        if (paths.length === 2 && !selftestArmed.current) launchPair.current = paths;
        if (paths.length) openPaths(paths);
        else if (selftestArmed.current) reportOpenFailure('no initial path');
        else if (mockOpen) openPaths([mockOpen]);
        else if (!params.get('demo')) {
          // the app starts blank: the image left open when it quit is offered first among the recent files (see `reopenLast`)
          const last = loadLastImage();
          // (a remembered picture of a PDF page, from an older version, is dropped: alone it would open as a plain picture)
          if (last && isPdfPagePicture(last.path)) forgetLastImage();
          else if (last && (!backend.isMock || params.get('restore') === '1')) { // (`?restore=1`: the mock offers it too, for tests)
            backend.fileStat(last.path).then((st) => { if (st.exists) setLastOpen(last); else forgetLastImage(); }).catch(() => {});
          }
          recoveryList.check(); // only a window that received no paths offers to recover
        }
      })
      .catch(fail);
  }, [backend, openPaths, fail, reportOpenFailure, recoveryList]);

  /** Reopens the image left open at the last quit, as it was: a PDF on its page, with the annotations (not their undo history). */
  const reopenLast = useCallback(() => {
    const last = lastOpen;
    if (!last) return;
    setLastOpen(null);
    if (/\.skitchcraft$/i.test(last.path)) { void openDocRef.current(last.path); return; }
    if (last.page != null && /\.pdf$/i.test(last.path)) { void openPdfRef.current(last.path, { page: last.page, annotations: last.annotations, crop: last.crop }); return; }
    const backdrop = normalizeBackdrop(last.backdrop);
    if (last.annotations.length || last.crop || backdrop) store.current.set(last.path, { ...EMPTY_HISTORY, list: last.annotations, crop: last.crop, backdrop });
    openPaths([last.path]);
  }, [lastOpen, openPaths]);
  /** Clear recent files (start screen, palette, menu): the list, the image left open at the last quit and, once confirmed, the unsaved work of earlier runs. */
  const clearRecentHistory = useCallback(async () => {
    if (recoveryList.sessions?.length) {
      const r = await dialogsRef.current.confirm({
        title: t('Clear recent files?'),
        message: t('This also discards the unsaved changes listed on the start screen. They cannot be recovered.'),
        buttons: [{ id: 'cancel', label: t('Cancel') }, { id: 'clear', label: t('Clear'), kind: 'danger' }], cancelId: 'cancel',
      });
      if (r !== 'clear') return;
      discardUnsaved();
    }
    platform.clearRecents(); forgetLastImage(); setLastOpen(null);
  }, [platform, recoveryList.sessions, discardUnsaved]);
  // the offer is about the previous run: it goes once anything is opened
  useEffect(() => { if (doc || media) setLastOpen(null); }, [doc, media]);

  // remember the open image (a file, not edited) so it can be reopened after a restart
  useEffect(() => { if (media) rememberLastImage({ path: media.path, annotations: [], crop: null }); }, [media]);
  useEffect(() => {
    if (!doc || origins.current.has(doc.path) || doc.derived) return;
    const page = pdfPages.current.get(doc.path);
    const docFile = page ? undefined : docFiles.current.get(doc.path); // an editable document comes back as that file
    if (docFile) { rememberLastImage({ path: docFile, annotations: [], crop: null }); return; }
    rememberLastImage({ path: page ? page.pdf : doc.path, ...(page ? { page: page.index } : {}), annotations: ann.image ? [] : mainForm(ann.annotations), crop: ann.image ? null : ann.crop, ...(ann.backdrop && !ann.image && !page ? { backdrop: ann.backdrop } : {}) });
  }, [doc, ann.annotations, ann.crop, ann.image, ann.backdrop]);

  // self-test: once the initial open has produced an ImageSummary, run the probes once
  useEffect(() => {
    if (!doc || !selftestArmed.current || selftestStarted.current) return;
    selftestStarted.current = true;
    runSelftest(backend, annot.current.displayDoc ?? doc, openMs, canvas.current).catch((e) => reportOpenFailure(errorMessage(e).message));
  }, [doc, openMs, backend, reportOpenFailure]);
  useEffect(() => {
    if (error && selftestArmed.current && !selftestStarted.current) reportOpenFailure(`${error.code}: ${error.message}`);
  }, [error, reportOpenFailure]);

  // demo mode
  useEffect(() => {
    if (backend.isMock && params.get('demo') && !params.get('open')) { openFile('/mock/photos/IMG_0001.jpg'); }
  }, [backend, openFile]);
  useEffect(() => { if (params.get('demo') && doc && ann.annotations.length === 0) ann.addDemo(); }, [doc]);

  // close derived documents nothing references any more (after every history change, and periodically for the grace period)
  useEffect(() => { sweepDerived(); }, [sweepDerived, doc, ann.image, ann.annotations, ann.canUndo, ann.canRedo]);
  useEffect(() => { const t = setInterval(sweepDerived, 10_000); return () => clearInterval(t); }, [sweepDerived]);

  const runImage = useCallback((id: ImageCommand) => {
    if (mediaRef.current) { if (MEDIA_OPS.has(id)) runMediaOp(id as MediaOp); return; }
    const ad = annot.current.displayDoc;
    if (ad && animated.current.has(ad.path)) {
      if (MEDIA_OPS.has(id) && !coveredRef.current) void turnAnimation(id as MediaOp);
      // Resize… shrinks a video or an animation: the sheet, then every frame (applyEdit)
      else if (ANIM_EDITS.has(id) && !coveredRef.current) editsRef.current.run(id);
      return;
    }
    if (id === 'backdrop') { openBackdropRef.current(); return; }
    if (id === 'languages') { openLanguagesRef.current(); return; }
    if (!coveredRef.current) editsRef.current.run(id);
  }, [runMediaOp, turnAnimation]);

  const runSessionAction = useCallback((a: SessionKeyAction) => {
    const p = platformRef.current;
    switch (a) {
      case 'open': void pickFile(); break;
      case 'openFolder': void pickFolder(); break;
      case 'save': hostRef.current?.save(); break;
      case 'saveAs': hostRef.current?.saveAs(); break;
      case 'export': hostRef.current?.exportImage(); break;
      case 'saveDocument': hostRef.current?.saveDocument(); break;
      case 'shareLink': void shareLinkRef.current(); break;
      case 'pin': hostRef.current?.pinToScreen?.(); break;
      case 'paste': p.paste(); break;
      case 'pasteReplace': (p.pasteReplace ?? p.paste)(); break;
      case 'settings': p.openSettings(); break;
      case 'newWindow': p.newWindow(); break;
      case 'closeWindow': void closeWindow(); break;
      case 'closeImage': closeImage(); break;
    }
  }, [pickFile, pickFolder, saveFlow, closeWindow, closeImage]);
  const platformRef = useRef(platform); platformRef.current = platform;

  // keyboard (bubble phase; modal UI listens in the capture phase and consumes its own keys)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (dialogsRef.current.open || platformRef.current.modalOpen) {
        // a ⌘ chord ignored here must not reach the native menu either (copy, paste, select all and quit stay native)
        const tt = e.target as HTMLElement;
        if ((e.metaKey || e.ctrlKey) && !/^(INPUT|TEXTAREA|SELECT)$/.test(tt.tagName) && !tt.isContentEditable && !/^[qcxav]$/.test(e.key.toLowerCase())) e.preventDefault();
        return;
      }
      const a = annot.current;
      const t = e.target as HTMLElement;
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'k') { e.preventDefault(); showPalette(); return; }
      // PDF find: ⌘F opens the bar (or selects its text), ⌘G / ⇧⌘G step the matches while a find is open on a PDF page
      if (mod && !e.altKey && !(e.ctrlKey && e.metaKey) && pdfKeysRef.current.shown) {
        if (k === 'f' && !e.shiftKey) { e.preventDefault(); pdfKeysRef.current.find(); return; }
        if (k === 'g' && pdfKeysRef.current.findOpen) { e.preventDefault(); pdfKeysRef.current.step(e.shiftKey ? -1 : 1); return; }
      }
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable || t.closest?.('[role=menu], [role=dialog]')) return;
      if (overlayRef.current) return;
      const gate = { isEditing: a.isEditing, busy: busyRef.current, hasTextSelection: !!window.getSelection()?.toString() };
      const hasSel = a.selectedIds.length > 0;
      const sel = keyAllowed('selection', gate);
      /** The grid or a comparison covers the canvas: annotation and zoom keys must not act on the hidden document. */
      // Measure tool: the arrows move the measured points (⌥: the start point, ⇧: 10 px), ↩ copies the size, ⇧↩ stamps it
      if (a.tool === 'measure' && !mod && !coveredRef.current && keyAllowed('toolOrNav', gate)) {
        const step = RULER_ARROWS[e.key];
        if (step && !ownsArrowKeys(t)) { e.preventDefault(); const n = e.shiftKey ? 10 : 1; a.nudgeRuler(step[0] * n, step[1] * n, e.altKey); return; }
        if (e.key === 'Enter' && !e.altKey && a.ruler && !t.closest?.('button, a[href], summary, [role=button], [role=radio]')) {
          e.preventDefault(); if (e.shiftKey) a.stampRuler(); else a.copyRuler(); return;
        }
      }
      // PDF pages: PageDown / PageUp, ⌥↓ / ⌥↑
      if (pdfKeysRef.current.shown && !coveredRef.current && !mod && !e.shiftKey
        && (e.key === 'PageDown' || e.key === 'PageUp' || (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')))) {
        e.preventDefault(); pdfKeysRef.current.page(e.key === 'PageDown' || e.key === 'ArrowDown' ? 1 : -1); return;
      }
      if (mod) {
        const act = sessionKeyAction(e, nativeMenu);
        // ⌥ chords belong to the native menu on a Mac; without it (browser, Windows, Linux) the page takes ⌥⌘S
        if (e.altKey && (nativeMenu || !act)) return;
        // in a browser, ⌘W with nothing open is the browser's own (close the tab, or the installed app's window)
        if (act === 'closeImage' && !isTauri() && !docRef.current && !mediaRef.current && !compareRef.current) return;
        // ⇧⌘P pins only in the desktop app; in a browser the chord stays the browser's
        if (act === 'pin' && !canPin) return;
        if (act) { e.preventDefault(); if (keyAllowed(SESSION_KEY_CATEGORY[act], gate) && !(coveredRef.current && (act === 'save' || act === 'saveAs' || act === 'export'))) runSessionAction(act); return; }
        if (!e.shiftKey && k === 'j') { e.preventDefault(); toggleGrid(); return; }
        if (!e.shiftKey && k === 'i') { e.preventDefault(); toggleInspector(); return; }
        // over the grid or a comparison other chords do nothing, but the native menu's own (⌘W…) still reach it
        if (coveredRef.current && !(k === '/' || k === 'enter' || (k === 'h' && e.shiftKey))) { if (!isNativeMenuChord(e, nativeMenu)) e.preventDefault(); return; }
        if (k === 'c' && !e.shiftKey) { if (keyAllowed('copy', gate)) { e.preventDefault(); copyNow(); } }
        else if (k === 'x' && !e.shiftKey) {
          if (sel && hasSel && keyAllowed('copy', gate)) { e.preventDefault(); if (copyAnnotations()) a.deleteSelected(); }
          else if (a.pixelSelection && !hasSel && keyAllowed('export', gate)) { e.preventDefault(); void pixel.cut(); }
        }
        else if (k === '0') { e.preventDefault(); canvas.current?.fit(); }
        else if (k === '1') { e.preventDefault(); canvas.current?.actual(); }
        else if (k === '=' || k === '+') { e.preventDefault(); canvas.current?.zoomStep(1); }
        else if (k === '-') { e.preventDefault(); canvas.current?.zoomStep(-1); }
        else if (k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
        else if (k === 'a') { if (sel) { e.preventDefault(); if (!(pdfTextRef.current && !hasSel && selectAllPdfText())) a.selectAll(); } }
        else if (k === 'd') { e.preventDefault(); if (sel && hasSel) a.duplicateSelected(); }
        else if (e.code === 'BracketRight' || e.code === 'BracketLeft') {
          e.preventDefault();
          if (sel && hasSel) a.arrange(e.code === 'BracketRight' ? (e.shiftKey ? 'front' : 'forward') : (e.shiftKey ? 'back' : 'backward'));
        }
        else if (k === 'l' || k === 'r') { e.preventDefault(); if (mediaRef.current) runMediaOp(k === 'l' ? 'rotateLeft' : 'rotateRight'); else if (sel) runImage(k === 'l' ? 'rotateLeft' : 'rotateRight'); }
        else if (k === 'enter') { e.preventDefault(); toggleFullscreen(); }
        else if (k === '/') { e.preventDefault(); showShortcuts(); }
        return;
      }
      if (e.altKey) return;
      if (e.key === '?') { e.preventDefault(); showShortcuts(); return; }
      if (coveredRef.current) return; // the grid and the comparison handle their own keys
      // Enter on selected PDF text edits the line the selection starts in
      if (e.key === 'Enter' && !e.shiftKey && !hasSel && pdfTextRef.current && window.getSelection()?.isCollapsed === false && editPdfSelectionRef.current(false)) { e.preventDefault(); return; }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        if (sel && hasSel) { e.preventDefault(); a.deleteSelected(); }
        else if (sel && a.pixelSelection) { e.preventDefault(); pixel.del(); }
        return;
      }
      if (k === 'arrowleft' || k === 'arrowright') {
        // with a selection the annotator owns the arrows (nudge)
        if (!keyAllowed('toolOrNav', gate) || ownsArrowKeys(t) || hasSel) return;
        const go = arrowTarget(parentRef.current, index, k === 'arrowright' ? 1 : -1, pagesOpenRef.current);
        if (index == null && !go) return;
        e.preventDefault();
        if (go) void (go.in === 'folder' ? openFolderEntry(go.index) : openIndex(go.index));
        return;
      }
      // ↑ opens the pages of a several-page PDF opened from a folder, ↓ goes back to the folder
      if ((k === 'arrowup' || k === 'arrowdown') && !e.shiftKey) {
        if (!keyAllowed('toolOrNav', gate) || ownsArrowKeys(t) || hasSel) return;
        const open = pagesKeyTarget(parentRef.current, pagesOpenRef.current, k === 'arrowup' ? 'up' : 'down');
        if (open != null) { e.preventDefault(); setPagesOpen(open); }
        // no PDF pages to open or close: ↓ hides the filmstrip, ↑ brings it back
        else if (listingRef.current && stripRef.current === (k === 'arrowdown')) { e.preventDefault(); setStrip(k === 'arrowup'); }
        return;
      }
      if (e.shiftKey || !keyAllowed('toolOrNav', gate)) return;
      if (k === 'e') { toggleStickers(); return; }
      const tool = (Object.keys(TOOL_KEYS) as ToolId[]).find((id) => TOOL_KEYS[id] === k);
      if (tool && annot.current.displayDoc) a.setTool(tool);
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [index, openIndex, openFolderEntry, undo, redo, copyNow, copyAnnotations, pixel, runSessionAction, showPalette, showShortcuts, toggleFullscreen, toggleStickers, toggleInspector, toggleGrid]);

  // Measure tool: Space stamps the measurement. Space held also pans (ImageCanvas), so it stamps on release, and only
  // when no pointer was pressed and no other key came in between.
  useEffect(() => {
    let armed = false;
    const ready = (e: KeyboardEvent) => {
      const a = annot.current, el = e.target as HTMLElement;
      if (a.tool !== 'measure' || !a.ruler || a.rulerBusy || dialogsRef.current.open || platformRef.current.modalOpen || overlayRef.current || coveredRef.current) return false;
      if (!keyAllowed('toolOrNav', { isEditing: a.isEditing, busy: busyRef.current, hasTextSelection: !!window.getSelection()?.toString() })) return false;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable || el.closest?.('[role=menu], [role=dialog]')) return false;
      return !el.closest?.('button, a[href], summary, [role=button], [role=radio]'); // a focused control keeps Space: it presses it
    };
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space') { armed = false; return; }
      if (e.repeat) { if (armed) e.preventDefault(); return; }
      armed = !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && ready(e);
      if (armed) e.preventDefault();
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || !armed) return;
      armed = false;
      if (ready(e)) annot.current.stampRuler();
    };
    const off = () => { armed = false; };
    window.addEventListener('keydown', down); window.addEventListener('keyup', up);
    window.addEventListener('pointerdown', off, true); window.addEventListener('blur', off);
    return () => {
      window.removeEventListener('keydown', down); window.removeEventListener('keyup', up);
      window.removeEventListener('pointerdown', off, true); window.removeEventListener('blur', off);
    };
  }, []);
  // Esc from the page closes the PDF find bar first, whatever tool is active (capture phase: the annotator would otherwise
  // also drop the tool or the selection on the same key). Menus, dialogs and the text editor keep their own Esc.
  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || !pdfKeysRef.current.findOpen) return;
      if (dialogsRef.current.open || platformRef.current.modalOpen || overlayRef.current || annot.current.isEditing) return;
      const t = e.target as HTMLElement;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable || t.closest?.('[role=menu], [role=dialog]')) return;
      e.preventDefault(); e.stopImmediatePropagation(); pdfKeysRef.current.closeFind();
    };
    window.addEventListener('keydown', onEsc, true); return () => window.removeEventListener('keydown', onEsc, true);
  }, []);
  // Esc with nothing else to leave (pointer tool, no selection, no crop or text being edited) closes the PDF pages, then
  // hides the filmstrip. Capture phase, so the annotator's own Esc (same key) has not changed the tool yet.
  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (dialogsRef.current.open || platformRef.current.modalOpen || overlayRef.current || coveredRef.current || pdfKeysRef.current.findOpen) return;
      const t = e.target as HTMLElement;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable || t.closest?.('[role=menu], [role=dialog], [role=listbox]')) return;
      const a = annot.current;
      if (a.isEditing || a.tool !== 'select' || a.selectedIds.length || a.pixelSelection || a.cropDraft) return;
      if (window.getSelection()?.isCollapsed === false) return; // Esc first drops the selected text
      if (pagesOpenRef.current && parentRef.current) setPagesOpen(false);
      else if (stripRef.current && listingRef.current) setStrip(false);
    };
    window.addEventListener('keydown', onEsc, true); return () => window.removeEventListener('keydown', onEsc, true);
  }, []);

  const overlayRef = useRef(overlay); overlayRef.current = overlay;

  useEffect(() => {
    const set = new Set<string>(store.current.keys());
    if (doc && ann.annotations.length) set.add(doc.path); else if (doc) set.delete(doc.path);
    setAnnotated((o) => (o.size === set.size && [...set].every((p) => o.has(p)) ? o : set));
  }, [doc, ann.annotations]);

  const hasDoc = !!displayDoc;
  /** The editable document the picture shown belongs to, if any. */
  const docFile = doc ? docFiles.current.get(doc.path) ?? null : null;
  /** The picture file the image was last saved to (after Save As, another name than the image's own): shown as its name. */
  const savedTo = doc && !docFile ? saveFlow.targetPath(doc.path) : null;
  /** The PDF page shown, if the picture is one. */
  const pdfPage = doc ? pdfPages.current.get(doc.path) ?? null : null;

  // ---- PDF pages and find: the page shown, the page field of the status bar, the find bar and its highlights
  const pdfProxy = pdfPage ? pdfDocs.current.get(pdfPage.pdf)?.proxy ?? null : null;
  const pdfPageCount = pdfProxy?.numPages ?? 0;
  const pageInput = useRef<HTMLInputElement>(null);
  const findInput = useRef<HTMLInputElement>(null);
  /** Shows page `n` (0-based) of the PDF shown: waits for it while the pages are still being drawn. */
  const goToPdfPage = useCallback(async (n: number) => {
    const info = docRef.current ? pdfPages.current.get(docRef.current.path) : undefined, pdf = info && pdfDocs.current.get(info.pdf);
    if (!pdf) return;
    const target = Math.min(Math.max(n, 0), (pdf.proxy?.numPages ?? pdf.pages.length) - 1);
    const at = () => { const path = pdf.pages[target]; return path ? listingRef.current?.entries.findIndex((e) => e.path === path) ?? -1 : -1; };
    for (let tries = 0; tries < 150 && at() < 0; tries++) await new Promise((r) => setTimeout(r, 100));
    if (at() >= 0) await openIndex(at());
  }, [openIndex]);
  /** Follows a link of a PDF page: another page of it, or an address (opened only when it is a safe web or mail one, a PDF being untrusted). */
  const followPdfLink = useCallback((link: PdfLink) => {
    if (link.page !== undefined) { void goToPdfPage(link.page); return; }
    if (!link.url) return;
    const safe = safeLinkUrl(link.url);
    if (!safe) { push('pdf', t('This link cannot be opened'), link.url); return; }
    backend.openUrl(safe).catch(fail);
  }, [goToPdfPage, push, backend, fail]);
  const followPdfLinkRef = useRef(followPdfLink); followPdfLinkRef.current = followPdfLink;
  // ---- changing the links of a PDF page (pointer tool): the editor hangs under a link or under the text a link is made from
  type PdfBox = { x: number; y: number; w: number; h: number };
  const [linkEdit, setLinkEdit] = useState<{ link: PdfLink | null; boxes: PdfBox[] } | null>(null);
  const startAddLink = useCallback((boxes: PdfBox[]) => { if (boxes.length) setLinkEdit({ link: null, boxes }); }, []);
  const startEditLink = useCallback((link: PdfLink) => setLinkEdit({ link, boxes: [link] }), []);
  const removePdfLink = useCallback((link: PdfLink) => { const id = newId(); annot.current.changeLinks((l) => removeLink(l, link, id)); setLinkEdit(null); }, []);
  const saveLinkEdit = useCallback((target: LinkTarget) => {
    if (!linkEdit) return;
    const { link, boxes } = linkEdit;
    if (link) { const id = newId(); annot.current.changeLinks((l) => changeLink(l, link, target, id)); }
    else { const ids = boxes.map(() => newId()); annot.current.changeLinks((l) => addLinks(l, boxes, target, ids)); window.getSelection()?.removeAllRanges(); }
    setLinkEdit(null);
  }, [linkEdit]);
  /** The lines of page `index` the user edited (the shown page from the annotator, the others from their kept history). */
  const findEditsOf = useCallback((index: number): FindEdit[] => {
    const info = docRef.current ? pdfPages.current.get(docRef.current.path) : undefined, pdf = info && pdfDocs.current.get(info.pdf);
    const path = pdf?.pages[index];
    if (!path) return [];
    return findEdits(path === docRef.current?.path ? annot.current.annotations : store.current.get(path)?.list ?? []);
  }, []);
  const editsKey = useMemo(() => JSON.stringify(findEdits(ann.annotations)), [ann.annotations]);
  const find = usePdfFind({ doc: pdfProxy, page: pdfPage?.index ?? 0, editsOf: findEditsOf, editsKey, goTo: (i) => { void goToPdfPage(i); } });
  const findRef = useRef(find); findRef.current = find;
  const pdfShownRef = useRef(false); pdfShownRef.current = !!pdfPage;
  const showFind = useCallback(() => {
    if (!pdfShownRef.current) return;
    if (findRef.current.open) { findInput.current?.focus(); findInput.current?.select(); } else findRef.current.show();
  }, []);
  // the document is no longer a PDF page (closed, another file): the find bar goes away
  useEffect(() => { setLinkEdit(null); }, [doc?.path, ann.tool]);
  useEffect(() => { if (!pdfPage && find.open) find.close(); }, [pdfPage, find.open, find.close]);
  const stepPdfPage = useCallback((dir: 1 | -1) => { const info = docRef.current ? pdfPages.current.get(docRef.current.path) : undefined; if (info) void goToPdfPage(info.index + dir); }, [goToPdfPage]);
  const askPdfPage = useCallback(() => { pageInput.current?.focus(); }, []);
  pdfKeysRef.current = { shown: !!pdfPage, findOpen: find.open, closeFind: find.close, find: showFind, step: find.step, page: stepPdfPage };
  const pageFind = useMemo<PageFind | null>(() => {
    if (!find.open || !pdfPage) return null;
    const matches = find.matches.filter((m) => m.page === pdfPage.index);
    const first = find.matches.findIndex((m) => m.page === pdfPage.index);
    const cur = find.cursor >= 0 && find.matches[find.cursor]?.page === pdfPage.index ? find.cursor - first : -1;
    return { matches, current: cur, token: find.token };
  }, [find.open, find.matches, find.cursor, find.token, pdfPage?.index]);
  const revealRect = useCallback((r: { x: number; y: number; width: number; height: number }) => { canvas.current?.reveal(r); }, []);
  /** A text annotation of the user at a client point (with the Text tool it wins over the PDF line under it). */
  const textAnnotationAt = useCallback((cx: number, cy: number): boolean => {
    const p = canvas.current?.clientToDoc(cx, cy);
    if (!p) return false;
    const tol = 4 / Math.max(zoomRef.current.scale, 1e-6);
    return annot.current.annotations.some((a) => a.kind === 'text' && hitTest(a, p, tol, measureText));
  }, []);
  /** An annotation of the user, of any kind, at a client point (it wins over a PDF link under it). */
  const anyAnnotationAt = useCallback((cx: number, cy: number): boolean => {
    const p = canvas.current?.clientToDoc(cx, cy);
    if (!p) return false;
    const tol = 4 / Math.max(zoomRef.current.scale, 1e-6);
    return annot.current.annotations.some((a) => hitTest(a, p, tol, measureText));
  }, []);

  // ---- window modes, Share menu, About, notification center, action history
  const [aboutOpen, setAboutOpen] = useState(false);
  // SkitchCraft Cloud (lib/cloud.ts): desktop only (the browser build has no upload path), and only in a build that
  // offers it (lib/cloudSwitch.ts).
  const cloud = CLOUD_ENABLED && isTauri() && !!backend.cloudPublish;
  // The Cloud library explorer (cloud/library, #287 §3.5) and, over it or alone, the account panel or the sign-in
  // sheet (cloud/account, §3.7).
  const [linksOpen, setLinksOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [libraryScope, setLibraryScope] = useState<LibraryScope | undefined>(undefined);
  const [librarySort, setLibrarySort] = useState<LibrarySort | undefined>(undefined);
  const openLibrary = useCallback((scope?: LibraryScope, sort?: LibrarySort) => { setLibraryScope(scope); setLibrarySort(sort); setLinksOpen(true); }, []);
  /** The plan sheet (§3.8): from "Get Pro", "See plans" and the moments. */
  const [plansOpen, setPlansOpen] = useState(false);
  const plansOpenRef = useRef(false); plansOpenRef.current = plansOpen;
  // The shared chip of the top bar (#287 §3.3): the open document's link, from the local pairing.
  const chipFingerprint = useMemo(() => (doc ? fingerprintOf(hist) : null), [doc, hist.list, hist.crop, hist.image, hist.backdrop]); // eslint-disable-line react-hooks/exhaustive-deps
  const chip = useSharedChip({
    backend, enabled: cloud, docKey: doc?.path ?? null, fingerprint: chipFingerprint,
    shareLink: () => { void shareLinkRef.current(); }, openLibrary: () => openLibrary(),
  });
  const chipForget = chip.forget, chipPaired = chip.paired;
  const cloudList = useCallback(() => backend.cloudList!(), [backend]);
  /** The service configuration (limits, plans, notices): the last good copy or the defaults when it cannot be had. */
  const cloudConfig = useCallback(() => loadCloudConfig(backend.cloudConfig ? () => backend.cloudConfig!() : undefined), [backend]);
  const cloudAccount = useCallback(async () => {
    const [wire, config] = await Promise.all([backend.cloudAccount!(), cloudConfig()]);
    return accountFromWire(wire, config);
  }, [backend, cloudConfig]);
  // The figures of the messages come from the service: ask for them once the cloud is there (no error if it fails).
  useEffect(() => { if (cloud) void cloudConfig(); }, [cloud, cloudConfig]);
  /**
   * The next step of a refusal: reconnect this device (its key was revoked: forget it, then sign in again), update the app (the updater where this build has one, else the address the service gave or the site), or
   * open the service's address.
   */
  const runCloudFix = useCallback(async (fix: CloudFix) => {
    if (fix.kind === 'reconnect') { await backend.cloudSignOut!(); clearCopy(); clearAccountCopy(); setAccountOpen(true); return; }
    if (fix.kind === 'upgrade' && await backend.updateSupported().catch(() => false)) { setLinksOpen(false); setAccountOpen(false); setPlansOpen(false); support.checkUpdates(); return; }
    await backend.openUrl(fix.kind === 'upgrade' ? fix.url ?? currentConfig().urls.download : fix.url);
  }, [backend, support]);
  /** A failed cloud action, with its next step when the service offers one. */
  const cloudFail = useCallback((e: unknown) => {
    const fix = cloudErrorFix(e);
    push('error', cloudErrorMessage(e), undefined, fix ? { label: cloudFixLabel(fix), run: () => { void runCloudFix(fix).catch(fail); } } : undefined);
  }, [push, runCloudFix, fail]);
  /**
   * skitchcraft:// links (issue #287, 5.3 P; read and rate-limited in deep_link.rs, which also brings the window to the
   * front). `open` opens the picture's editable copy: in a new window when this one holds a picture (opening never
   * replaces a document), else here; without a copy, the Cloud library opens after a message. `library` opens the
   * Cloud library (in its `folder` when the link names one); `account` (back from a sign-in or a payment) opens the
   * account with everything read again. What a link shows is never left under another sheet.
   */
  const [linksReload, setLinksReload] = useState(0);
  const occupiedRef = useRef(false); occupiedRef.current = hasDoc || !!media;
  const followLink = useCallback(async (link: CloudLink) => {
    // Back from a payment while the plan sheet waits for it: the sheet reads the account again, nothing opens over it.
    if (link.action === 'account') { if (!plansOpenRef.current) setAccountOpen(true); setLinksReload((n) => n + 1); return; }
    if (link.action === 'library') { setAccountOpen(false); setPlansOpen(false); openLibrary(link.folder ? { type: 'folder', id: link.folder } : undefined); setLinksReload((n) => n + 1); return; }
    try {
      if (occupiedRef.current && backend.cloudOpenInNewWindow) { await backend.cloudOpenInNewWindow(link.id); return; }
      const opening = linkOpening(link.id, await cloudList());
      if (opening.kind === 'open') { await openCloudDocument(opening.publication); setLinksOpen(false); setAccountOpen(false); setPlansOpen(false); return; }
      push('share', opening.reason === 'missing' ? t('This picture is not in your cloud library.') : t('This picture has no editable copy to open.'));
      openLibrary();
    } catch (e) { cloudFail(e); }
  }, [backend, cloudList, openCloudDocument, push, cloudFail, openLibrary]);
  const followLinkRef = useRef(followLink); followLinkRef.current = followLink;
  useEffect(() => {
    if (!cloud || !backend.onCloudLink || !backend.takeCloudLinks) return;
    let live = true, off: (() => void) | null = null;
    const follow = (raw: unknown) => { const l = cloudLinkFromWire(raw); if (l && live) void followLinkRef.current(l); };
    // listen first, then take the links that came before (the app started by a link)
    void backend.onCloudLink(follow).then(async (o) => {
      if (!live) { o(); return; }
      off = o;
      (await backend.takeCloudLinks!()).forEach(follow);
    }).catch(() => {});
    return () => { live = false; off?.(); };
  }, [cloud, backend]);
  /** What SkitchCraft Cloud is: its page on the website (the address comes from the service's configuration). */
  const aboutCloud = useCallback(async () => {
    const config = await cloudConfig();
    await backend.openUrl(config.urls.cloud).catch(fail);
  }, [backend, fail, cloudConfig]);
  /**
   * The first-share sheet (issue #287 §3.2): the first share, or the first with an editable copy, shows the picture as
   * it will be uploaded and asks once. Resolves with the mode chosen, or null when canceled.
   */
  const [firstShare, setFirstShare] = useState<{ mode: ShareMode; snap: NonNullable<ReturnType<typeof exportSnap>>; size: { width: number; height: number }; done(m: ShareMode | null): void } | null>(null);
  const firstShareOpen = useRef(false);
  const askFirstShare = useCallback((mode: ShareMode, snap: NonNullable<ReturnType<typeof exportSnap>>, size: { width: number; height: number }) =>
    new Promise<ShareMode | null>((resolve) => {
      firstShareOpen.current = true;
      setFirstShare({ mode, snap, size, done: (m) => { firstShareOpen.current = false; setFirstShare(null); resolve(m); } });
    }), []);
  /**
   * The result popover (issue #287 §3.3): one share at a time, its progress, its link and its editable copy. It
   * replaces the "Publishing…" toast and the toast of the link; the notification center still gets an entry.
   */
  const [result, setResult] = useState<ResultSession | null>(null);
  const resultRef = useRef(result); resultRef.current = result;
  const [resultOpen, setResultOpen] = useState(false);
  const [resultKeyboard, setResultKeyboard] = useState(false);
  const [resultCopied, setResultCopied] = useState<CopyKind | null>(null);
  const [filing, setFiling] = useState<{ upload: string; id: string; folders: CloudFolder[]; known: CloudTag[]; folderId: string | null; tags: string[]; error: string | null } | null>(null);
  /** The share being made (its picture), for "Try again" and "Copy without uploading". */
  const shareCtx = useRef<{ upload: string; mode: ShareMode } | null>(null);
  /** The picture of a share is on its way: another Share link only shows the popover again. */
  const sharingRef = useRef(false);
  /** The upload that holds the editor (busy) while the picture is rendered; released at its first progress event. */
  const shareHold = useRef<string | null>(null);
  const previewed = useRef<string | null>(null);
  const pendingDelete = useRef<{ upload: string; id: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  /** How the last action came: the popover takes the focus only when the share was started from the keyboard. */
  const lastInput = useRef<'keyboard' | 'pointer'>('pointer');
  useEffect(() => {
    const key = () => { lastInput.current = 'keyboard'; };
    const pointer = () => { lastInput.current = 'pointer'; };
    window.addEventListener('keydown', key, true);
    window.addEventListener('pointerdown', pointer, true);
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('pointerdown', pointer, true); };
  }, []);
  const updateResult = useCallback((upload: string, f: (s: ResultSession) => ResultSession) => setResult((s) => (s && s.upload === upload ? f(s) : s)), []);
  const releaseShare = useCallback((upload: string) => {
    if (shareHold.current !== upload) return;
    shareHold.current = null; setBusy(false); busyRef.current = false;
  }, []);
  /** The thumbnail and the Free preview: the render of the first-share sheet, made once the upload's own render is done. */
  const startPreview = useCallback((upload: string, snap: NonNullable<ReturnType<typeof exportSnap>>) => {
    if (previewed.current === upload || !backend.cloudPreview) return;
    previewed.current = upload;
    backend.cloudPreview(snap.docId, snap.annotations, snap.crop ?? null, snap.pad ?? null)
      .then((preview) => updateResult(upload, (s) => ({ ...s, preview })), () => {});
  }, [backend, updateResult]);
  const snapRef = useRef<{ upload: string; snap: NonNullable<ReturnType<typeof exportSnap>> } | null>(null);
  // Progress of the picture and of the editable copy. The picture's first event means its render is done: the editor
  // is free again from then on (the upload sends bytes already made, so later changes cannot reach it).
  useEffect(() => {
    if (!cloud || !backend.onCloudUploadProgress) return;
    let live = true, off: (() => void) | null = null;
    void backend.onCloudUploadProgress((p) => {
      setResult((s) => (s ? withProgress(s, p) : s));
      if (p.part === 'picture') {
        releaseShare(p.upload);
        const sn = snapRef.current;
        if (sn && sn.upload === p.upload) startPreview(p.upload, sn.snap);
      }
    }).then((o) => { if (live) off = o; else o(); }).catch(() => {});
    return () => { live = false; off?.(); };
  }, [cloud, backend, releaseShare, startPreview]);
  /** Deletes the link now (its 5 s for Undo are over, or the popover closed). */
  const commitDelete = useCallback(async () => {
    const d = pendingDelete.current;
    if (!d) return;
    pendingDelete.current = null; clearTimeout(d.timer);
    try {
      await backend.cloudCancelUpload?.(d.upload).catch(() => {});
      await backend.cloudDelete!(d.id);
      chipForget(d.id);
      updateResult(d.upload, (s) => ({ ...s, state: { kind: 'deleted' } }));
      record('share', t('Deleted: the link no longer works.'));
    } catch (e) {
      const message = cloudErrorMessage(e);
      updateResult(d.upload, (s) => (s.state.kind === 'done' ? { ...s, state: { ...s.state, deleteAt: null, deleteError: message } } : s));
      record('error', message);
      if (resultRef.current?.upload === d.upload) setResultOpen(true);
    }
  }, [backend, updateResult, chipForget]);
  const closeResult = useCallback(() => { setResultOpen(false); void commitDelete(); }, [commitDelete]);
  /** Where the picture is filed: the account's folders and tags, read once the link is ready (none: no fields). */
  const loadFiling = useCallback(async (upload: string, r: Publication) => {
    if (!backend.cloudLibraryFolders || !backend.cloudLibraryTags || !backend.cloudUpdatePicture) return;
    try {
      const [folders, known] = await Promise.all([backend.cloudLibraryFolders(), backend.cloudLibraryTags()]);
      setFiling({ upload, id: r.id, folders, known, folderId: r.folderId ?? null, tags: r.tags ?? [], error: null });
    } catch { /* the folder and tags stay hidden: they can be set in the library */ }
  }, [backend]);
  const fileTo = useCallback((change: { folderId?: string | null; tags?: string[] }) => {
    const f = filing;
    if (!f || !backend.cloudUpdatePicture) return;
    const before = { folderId: f.folderId, tags: f.tags };
    setFiling({ ...f, ...change, error: null });
    backend.cloudUpdatePicture(f.id, change).then(
      (pub) => setFiling((x) => (x && x.id === f.id ? { ...x, folderId: pub.folderId ?? change.folderId ?? x.folderId, tags: pub.tags ?? change.tags ?? x.tags } : x)),
      (e) => setFiling((x) => (x && x.id === f.id ? { ...x, ...before, error: cloudErrorMessage(e) } : x)),
    );
  }, [backend, filing]);
  /** Sends the editable copy of a share apart (5.3 N): its own progress and stop in the popover; Try again when it fails. */
  const sendCopy = useCallback(async (upload: string, id: string) => {
    updateResult(upload, (s) => withCopy(s, { kind: 'sending', sent: 0, total: 0 }));
    try {
      await backend.cloudUploadDocument!(upload, id);
      updateResult(upload, (s) => withCopy(s, { kind: 'done' }));
      record('share', t('Editable copy uploaded'));
    } catch (e) {
      if (isCancelled(e)) { updateResult(upload, (s) => withCopy(s, { kind: 'stopped' })); return; }
      const message = cloudErrorMessage(e);
      updateResult(upload, (s) => withCopy(s, { kind: 'failed', message, retry: copyRetryable(e) }));
      record('error', t('Editable copy not uploaded'), message);
      // the link works, but the copy needs a decision: show the popover again (it is this share's)
      if (resultRef.current?.upload === upload) setResultOpen(true);
    }
  }, [backend, updateResult]);
  const sendCopyRef = useRef(sendCopy); sendCopyRef.current = sendCopy;
  /** One share's languages after the other: a picture shared again ends with its newest versions. */
  const languageQueue = useRef<Promise<void>>(Promise.resolve());
  /**
   * The versions of a picture just published (`id`) in its other languages, in the background: the share page shows each
   * visitor theirs. A version that fails never undoes the link: it stays as it was, and the user is told.
   */
  const sendLanguages = (id: string, all: LanguagesSource, langs: string[]) => {
    const docId = all.mainDoc.docId, pictures = languagesOf(all.annotations)?.pictures;
    sharingDocs.current.push(docId);
    const run = async () => {
      const opened: number[] = [];
      let sent = 0;
      try {
        if (!backend.cloudPublishLanguage || !(await cloudConfig()).features.languages) { record('share', t('Only the main language was shared'), t('The service does not take several languages yet.')); return; }
        for (const lang of langs) {
          const pic = pictures?.[lang];
          let own: ImageSummary | null = null;
          if (pic && fitsPicture(pic, all.mainDoc)) { own = await backend.openLayerImage(pic.src); opened.push(own.docId); }
          const s = languageSnapshot(all, lang, own);
          const width = s.size?.width ?? s.crop?.width ?? all.mainDoc.width, height = s.size?.height ?? s.crop?.height ?? all.mainDoc.height;
          await backend.cloudPublishLanguage(id, lang, s.docId, s.annotations, s.crop, s.pad ?? null, buildSidecar(s.annotations, s.crop, width, height, s.backdropPad ?? 0), newUploadId());
          sent++;
        }
        record('share', t('Languages shared: {n}', { n: sent + 1 }));
      } catch (e) {
        push('error', t('Languages not shared: {list}', { list: langs.slice(sent).map(languageName).join(', ') }), cloudErrorMessage(e));
      } finally {
        sharingDocs.current.splice(sharingDocs.current.indexOf(docId), 1); // another share may still need it
        const live = liveDocIds();
        for (const x of [...opened, docId]) if (x !== docRef.current?.docId && !live.has(x)) backend.closeImage(x).catch(() => {});
      }
    };
    languageQueue.current = languageQueue.current.then(run);
    return languageQueue.current;
  };
  const sendLanguagesRef = useRef(sendLanguages); sendLanguagesRef.current = sendLanguages;
  /**
   * Publishes the current picture to skitchcraft.com and copies its link (one action; the first-share sheet the first
   * time only). `mode`: the picture only, or also its editable copy; the default share mode of Settings otherwise.
   * The result popover shows the progress, then the link or what went wrong.
   */
  const shareLink = useCallback(async (mode: ShareMode = shareModePref()): Promise<boolean> => {
    if (!cloud) return false;
    if (sharingRef.current) { setResultOpen(true); return false; }
    if (mediaRef.current) { push('share', t('Share link is not available for animations and videos')); return false; }
    if (coveredRef.current || busyRef.current || firstShareOpen.current || annot.current.isEditing) return false;
    // the link is the main language's version; the others follow (sendLanguages)
    const d = annot.current.mainDoc;
    if (d && animated.current.has(d.path)) { push('share', t('Share link is not available for animations and videos')); return false; }
    const all: LanguagesSource | null = d && { mainDoc: d, annotations: mainForm(annot.current.annotations), crop: annot.current.crop, backdrop: annot.current.backdrop };
    const snap = all && snapshotForExport(d, all, undefined, { grow: isPlainPicture(all.mainDoc.path, pdfPages.current, animated.current) });
    const nav = docRef.current;
    if (!snap || !d || !nav) return false;
    const languages = { main: languagesOf(all.annotations)?.main ?? null, others: ownLanguages(all.annotations) };
    const keyboard = lastInput.current === 'keyboard';
    const width = snap.size?.width ?? snap.crop?.width ?? d.width ?? 0, height = snap.size?.height ?? snap.crop?.height ?? d.height ?? 0;
    // The first time (or the first time with an editable copy) the sheet shows what is shared; afterwards it goes straight.
    let viaSheet = false;
    if (needsFirstShare(mode)) {
      const chosen = await askFirstShare(mode, snap, { width, height });
      if (!chosen) return false;
      mode = chosen; viaSheet = true;
    }
    if (sharingRef.current || busyRef.current) return false;
    const full = mode === 'full';
    void commitDelete();
    // The picture goes first, alone (5.3 N): the link is ready as soon as it is up; the editable copy follows.
    const upload = newUploadId();
    // what is shared, for the shared chip ("Changed since shared" once the picture differs)
    const fingerprint = fingerprintOf(annot.current.snapshot()), docKey = nav.path;
    sharingRef.current = true;
    shareCtx.current = { upload, mode };
    snapRef.current = { upload, snap };
    setResult(newSession(upload)); setResultOpen(true); setResultKeyboard(keyboard); setResultCopied(null); setFiling(null);
    // The account (strip moment, storage figures), asked while the picture uploads.
    const accountP = backend.cloudAccount
      ? Promise.all([backend.cloudAccount(), cloudConfig()]).then(([w, c]) => ({ account: accountFromWire(w, c), config: c })).catch(() => null)
      : Promise.resolve(null);
    setBusy(true); busyRef.current = true; shareHold.current = upload;
    try {
      const sidecar = buildSidecar(snap.annotations, snap.crop ?? null, width, height, snap.backdropPad ?? 0);
      const r = await backend.cloudPublish!(snap.docId, snap.annotations, snap.crop ?? null, snap.pad ?? null, titleFromName(nav.fileName), sidecar, full ? snap.pictureAnnotations : null, upload, languages);
      releaseShare(upload);
      startPreview(upload, snap);
      chipPaired(docKey, r, fingerprint);
      let clipboard = true;
      await backend.writeClipboardText(r.url).catch(() => { clipboard = false; });
      record('share', !clipboard ? t('Link ready: the clipboard could not be used') : r.reused ? t('Link copied (this picture was already shared)') : t('Link ready and copied'), r.url);
      exported.current();
      updateResult(upload, (s) => withDone(s, r, clipboard));
      setResultCopied(clipboard ? 'link' : null);
      void loadFiling(upload, r);
      // The editable copy, in the background: the editor is free, and a copy that fails never undoes the link.
      if (r.copyPending && backend.cloudUploadDocument) void sendCopyRef.current(upload, r.id);
      if (languages.others.length) void sendLanguagesRef.current(r.id, all, languages.others);
      // Free (§3.8 moment 1): the picture with its strip and "Without the strip", at most once per period.
      if (r.watermarked) {
        void accountP.then((a) => {
          if (!a) return;
          const offers = planOffers(a.account, a.config);
          if (!showStripMoment({ watermarked: true, purchases: a.account.purchases, offers: offers.length, firstShare: viaSheet })) return;
          rememberStripMoment();
          updateResult(upload, (s) => ({ ...s, free: { price: offers[0]?.prices.month || null } }));
        });
      }
      return true;
    } catch (e) {
      if (isCancelled(e)) {
        if (resultRef.current?.upload === upload) setResultOpen(false);
        setResult((s) => (s?.upload === upload ? null : s));
        return false;
      }
      const v = errorViewOf(e);
      record('error', v.title, v.detail ?? undefined);
      updateResult(upload, (s) => withError(s, e) ?? s);
      setResultOpen(true);
      // Storage full: the figures come from the account.
      if (isQuotaError(e)) {
        void accountP.then((a) => {
          if (a && a.account.storage.limit > 0) updateResult(upload, (s) => ({ ...s, storage: { used: sizeText(a.account.storage.used), limit: sizeText(a.account.storage.limit) } }));
        });
      }
      return false;
    } finally { sharingRef.current = false; releaseShare(upload); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backend, cloud, push, askFirstShare, commitDelete, releaseShare, startPreview, updateResult, loadFiling, cloudConfig, chipPaired]);
  const shareLinkRef = useRef(shareLink); shareLinkRef.current = shareLink;
  /** The popover's buttons. */
  const resultActions = useMemo(() => {
    const current = () => { const s = resultRef.current; return s?.state.kind === 'done' ? { upload: s.upload, pub: s.state.pub } : null; };
    const leave = (then: () => void) => { closeResult(); then(); };
    return {
      onCancel: () => { const c = shareCtx.current; if (c) void backend.cloudCancelUpload?.(c.upload).catch(() => {}); },
      onClose: closeResult,
      onCopy: (kind: CopyKind) => {
        const c = current(); if (!c) return;
        backend.writeClipboardText(resultCopyText(c.pub, kind)).then(() => setResultCopied(kind), fail);
      },
      onOpen: () => { const c = current(); if (c) backend.openUrl(c.pub.url).catch(fail); },
      onDelete: () => {
        const c = current(); if (!c) return;
        void commitDelete();
        pendingDelete.current = { upload: c.upload, id: c.pub.id, timer: setTimeout(() => { void commitDelete(); }, UNDO_MS) };
        updateResult(c.upload, (s) => (s.state.kind === 'done' ? { ...s, state: { ...s.state, deleteAt: Date.now() + UNDO_MS, deleteError: null } } : s));
      },
      onUndo: () => {
        const d = pendingDelete.current; if (!d) return;
        clearTimeout(d.timer); pendingDelete.current = null;
        updateResult(d.upload, (s) => (s.state.kind === 'done' ? { ...s, state: { ...s.state, deleteAt: null } } : s));
      },
      onStopCopy: () => { const s = resultRef.current; if (s) void backend.cloudCancelUpload?.(s.upload).catch(() => {}); },
      onRetryCopy: () => { const c = current(); if (c) void sendCopyRef.current(c.upload, c.pub.id); },
      onRetry: () => { const c = shareCtx.current; void shareLinkRef.current(c?.mode); },
      onFix: (fix: CloudFix) => leave(() => { void runCloudFix(fix).catch(fail); }),
      onCopyPicture: () => leave(() => { void copyPicture(); }),
      onFreeUp: () => leave(() => openLibrary(undefined, { key: 'size', dir: -1 })),
      onPlans: () => leave(() => setPlansOpen(true)),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backend, closeResult, commitDelete, updateResult, runCloudFix, fail]);
  const notif = useNotifications();
  const fillScreen = useCallback(() => { backend.toggleFillScreen().catch(fail); }, [backend, fail]);
  /** Share menu: the annotated picture goes to a system service (by its title), or becomes the desktop picture. */
  const share = useCallback(async (service: string) => {
    const f = await prepareDragOut();
    if (!f) { push('share', t('Open an image first')); return; }
    try {
      if (service === '@desktop') await backend.setDesktopPicture(f.path);
      else await backend.shareFile(service, f.path);
      exported.current();
    } catch (e) { fail(e); }
  }, [prepareDragOut, backend, push, fail]);
  /** Pin to screen: the annotated picture, as it is now, in a small window that stays above the other windows. */
  const pinToScreen = useCallback(async () => {
    if (!canPin || !backend.pinToScreen) return;
    if (mediaRef.current) { push('share', t('Not available for animations and videos')); return; }
    if (coveredRef.current || busyRef.current || annot.current.isEditing) return;
    const snap = exportSnap(annot.current.displayDoc), d = docRef.current;
    if (!snap || !d) return;
    try {
      setBusy(true); busyRef.current = true;
      await backend.pinToScreen(snap.docId, snap.annotations, d.fileName, t('Pinned picture: {name}', { name: d.fileName }), snap.crop, snap.pad ?? null);
    } catch (e) { fail(e); } finally { setBusy(false); busyRef.current = false; }
  }, [backend, exportSnap, push, fail]);
  /** Share tiles of the Export sheet: copy, system services (macOS), social sites (copy + open the site), cloud folders (handled by useSave). */
  const shareServices = useRef<Promise<ShareService[]> | null>(null);
  /** The system services and cloud folders found here, as last listed (null: not listed yet): the quick share buttons need them. */
  const [sendSources, setSendSources] = useState<{ services: ShareService[]; clouds: SyncedFolder[] } | null>(null);
  const sendTargetsRef = useRef(async () => {
    shareServices.current ??= (backend.shareServices?.() ?? Promise.resolve([])).catch(() => []);
    const [services, clouds] = await Promise.all([shareServices.current, (backend.cloudFolders?.() ?? Promise.resolve([])).catch(() => [])]);
    setSendSources({ services, clouds });
    const d = annot.current.displayDoc;
    const canCopy = mediaRef.current || (d && animated.current.has(d.path)) ? t('Copy is not available for animations and videos') : true;
    const link = !cloud ? undefined : canCopy === true ? true : t('Share link is not available for animations and videos');
    return buildSendTargets({ canCopy, services, clouds, link });
  });
  const sendRef = useRef(async (_c: ExportChoice) => false);
  sendRef.current = async (c: ExportChoice) => {
    const target = c.send ? parseSendId(c.send) : null;
    if (!target) return false;
    if (target.kind === 'copy') return copyPicture();
    if (target.kind === 'link') return shareLinkRef.current(c.fullSync === undefined ? undefined : c.fullSync ? 'full' : 'picture');
    if (target.kind === 'social') {
      if (!(await copyPicture(true))) return false;
      await backend.openUrl(target.site.url).catch(fail);
      push('share', t('Picture copied: paste it into your {site} post', { site: target.site.label }));
      return true;
    }
    if (target.kind !== 'system') return false;
    // a PDF page or an animation goes as itself; a picture in the format chosen in the sheet
    const picture = !c.extra || c.extra === 'skitchcraft';
    const options: ExportOptions | undefined = picture && !c.extra ? { format: c.format, quality: c.quality, lossless: c.lossless, compress: c.compress } : undefined;
    const f = await prepareDragOut(options);
    if (!f) return false;
    try { await backend.shareFile(target.title, f.path); exported.current(); return true; } catch (e) { fail(e); return false; }
  };
  // Quick share (issue #327): the destinations used most, as one-click buttons next to Share. Nothing until one was used.
  const shareUsage = useShareUsage();
  const sharedBefore = Object.keys(shareUsage).length > 0;
  // the Export sheet lists the services and folders each time it opens; a window that has not opened it yet lists them once
  useEffect(() => { if (sharedBefore && !sendSources) void sendTargetsRef.current().catch(() => {}); }, [sharedBefore, sendSources]);
  /** An animation or a video goes to a system service as the file it is; it cannot be copied, posted or written as a picture. */
  const motionShown = !!media || (!!displayDoc && animated.current.has(displayDoc.path));
  const quickShare = !sharedBefore || !sendSources ? [] : quickShareTargets(shareUsage, buildSendTargets({
    canCopy: motionShown ? t('Copy is not available for animations and videos') : true, services: sendSources.services, clouds: sendSources.clouds,
  })).map((x) => (motionShown && x.group !== 'system' && !x.reason ? { ...x, reason: t('Not available for animations and videos') } : x));
  const quickShareRun = useCallback((id: string) => { void saveFlow.quickSend(id); }, [saveFlow.quickSend]);
  /** Opens a state of the history in a new window, as an editable document. */
  const forkState = useCallback(async (state: HistoryState) => {
    const nav = docRef.current, shown = annot.current.displayDoc; if (!nav || !shown) return;
    const docId = state.image?.docId ?? nav.docId;
    // the file itself when the step shows the file's own picture; otherwise the picture as edited
    const source = !state.image && !origins.current.has(nav.path) && !nav.derived ? nav.path : null;
    try {
      const path = await backend.forkDocument(docId, source, mainForm(state.list), state.crop, `${nav.fileName.replace(/\.[^.]+$/, '')} (${t('fork')})`, state.backdrop ?? null);
      platform.newWindow([path]);
    } catch (e) { fail(e); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backend, fail]);
  const forkStateRef = useRef(forkState); forkStateRef.current = forkState;
  const historyNow = stickers && panelTab === 'history' ? ann.timeline() : null;
  // changing a past step: keep going (the later steps go), cancel, or fork (the change goes to a new window)
  useEffect(() => {
    ann.setFutureGuard((q) => {
      void dialogsRef.current.confirm({
        title: t('Change a past version?'),
        message: t('You went back {n} steps. Changing this version drops those later steps, unless you fork it: the change then opens in a new window and this history stays as it is.', { n: q.dropped }),
        buttons: [{ id: 'cancel', label: t('Cancel') }, { id: 'fork', label: t('Fork') }, { id: 'go', label: t('Continue'), kind: 'danger' }], cancelId: 'cancel',
      }).then((r) => {
        if (r === 'go') q.proceed();
        else if (r === 'fork') void forkStateRef.current(q.fork());
        else q.cancel();
      });
    });
    return () => ann.setFutureGuard(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // the native menu speaks the interface language
  const lang = currentLang();
  useEffect(() => {
    let live = true;
    backend.menuStrings().then((strings) => {
      if (!live || !strings.length) return;
      void backend.setMenuLabels(Object.fromEntries(strings.map((x) => [x, t(x)])));
    }).catch(() => {});
    return () => { live = false; };
  }, [backend, lang]);

  // ---- text in the picture: select and copy it (any picture), click to edit it (a PDF's own text)
  const ocrCache = useRef(new Map<number, TextLine[] | 'pending' | 'none'>());
  const [ocrTick, setOcrTick] = useState(0);
  /** The recognized text of the picture shown: any picture, and a PDF page with no text of its own (a scan). A PDF
   * page's own text is its text layer, see PdfTextLayer. */
  const pictureText = useMemo((): TextLine[] | null => {
    if (!displayDoc || (pdfPage && !ann.image && pdfText.current.has(displayDoc.path))) return null;
    const c = ocrCache.current.get(displayDoc.docId);
    return Array.isArray(c) ? readingOrder(c) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayDoc?.docId, displayDoc?.path, ann.image, ocrTick, pdfPage]);
  // recognition runs when no tool is picked (that is when text can be selected), once per picture
  useEffect(() => {
    if (!displayDoc || ann.tool !== 'select' || media) return;
    if (pdfPage && !ann.image && pdfText.current.has(displayDoc.path)) return;
    const id = displayDoc.docId;
    if (ocrCache.current.has(id)) return;
    ocrCache.current.set(id, 'pending');
    backend.recognizeText(id).then((lines) => { ocrCache.current.set(id, lines); setOcrTick((n) => n + 1); },
      () => { ocrCache.current.set(id, 'none'); });
  }, [backend, displayDoc, ann.tool, ann.image, media, pdfPage]);
  const words = useMemo(() => (pictureText ? flatWords(pictureText) : []), [pictureText]);
  const [textSel, setTextSel] = useState<{ a: number; b: number } | null>(null);
  useEffect(() => { setTextSel(null); }, [displayDoc?.docId, ann.tool]);
  useEffect(() => { if (ann.selectedIds.length) setTextSel(null); }, [ann.selectedIds.length]);
  const copyText = useCallback((): boolean => {
    if (!textSel || !words.length) return false;
    const text = selectedText(words, textSel.a, textSel.b);
    if (!text) return false;
    void navigator.clipboard?.writeText(text).catch(() => {
      const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); ta.remove();
    });
    return true;
  }, [textSel, words]);
  copyTextRef.current = copyText;
  useEffect(() => {
    if (!textSel) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setTextSel(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [textSel]);
  // ---- QR codes and barcodes of the picture shown: read once per picture, in the background like its text (they act
  // as links, see below) or on demand (palette, context menu: all of them listed in a sheet)
  const codesRead = useRef(new Map<number, Promise<CodeHit[]>>());
  const codesFound = useRef(new Map<number, CodeHit[]>());
  const [codesTick, setCodesTick] = useState(0);
  const codesOf = useCallback((id: number): Promise<CodeHit[]> => {
    let p = codesRead.current.get(id);
    if (!p) {
      p = backend.readCodes(id).then((codes) => { codesFound.current.set(id, codes); setCodesTick((n) => n + 1); return codes; });
      p.catch(() => { codesRead.current.delete(id); }); // tried again next time
      codesRead.current.set(id, p);
    }
    return p;
  }, [backend]);
  useEffect(() => {
    if (!displayDoc || ann.tool !== 'select' || media) return;
    if (pdfPage && !ann.image && pdfText.current.has(displayDoc.path)) return;
    codesOf(displayDoc.docId).catch(() => {});
  }, [codesOf, displayDoc, ann.tool, ann.image, media, pdfPage]);
  /** The links of the picture shown: its codes and the web and mail addresses in its recognized text. */
  const links = useMemo((): PictureLink[] => {
    if (!displayDoc || (pdfPage && !ann.image && pdfText.current.has(displayDoc.path))) return [];
    return pictureLinks(codesFound.current.get(displayDoc.docId) ?? null, pictureText);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayDoc?.docId, displayDoc?.path, ann.image, pdfPage, codesTick, pictureText]);
  const [codesView, setCodesView] = useState<{ docId: number; codes: CodeHit[] | null } | null>(null);
  const readCodes = useCallback(() => {
    const d = annot.current.displayDoc; if (!d || mediaRef.current) return;
    const id = d.docId;
    setCodesView({ docId: id, codes: codesFound.current.get(id) ?? null });
    codesOf(id).then((codes) => { setCodesView((v) => (v?.docId === id ? { docId: id, codes } : v)); },
      (e) => { setCodesView((v) => (v?.docId === id ? null : v)); fail(e); });
  }, [codesOf, fail]);
  const readCodesRef = useRef(readCodes); readCodesRef.current = readCodes;
  const openLink = useCallback((url: string) => { backend.openUrl(url).catch(fail); }, [backend, fail]);
  const copyPlainText = useCallback((text: string) => {
    void navigator.clipboard?.writeText(text).catch(() => {
      const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); ta.remove();
    });
  }, []);
  /** What a link of the picture offers: what it holds (shortened, the whole of it in the tooltip), open, copy. */
  const linkEntries = useCallback((l: PictureLink): MenuEntry[] => [
    { label: shortLink(l.text), raw: true, disabled: l.text, run: () => {} },
    ...(l.url ? [{ label: 'Open link', run: () => openLink(l.url!) }] : []),
    { label: l.url ? 'Copy link address' : 'Copy text', run: () => copyPlainText(l.text) },
  ], [openLink, copyPlainText]);
  const linkEntriesRef = useRef(linkEntries); linkEntriesRef.current = linkEntries;
  /** Where the last press was (client px): a click on a link opens its menu there. */
  const pressAt = useRef({ x: 0, y: 0 });
  useEffect(() => {
    const f = (e: PointerEvent) => { pressAt.current = { x: e.clientX, y: e.clientY }; };
    window.addEventListener('pointerdown', f, true);
    return () => window.removeEventListener('pointerdown', f, true);
  }, []);
  /** The link under the pointer (no tool picked), for the context menu. */
  const hoverLink = useRef<PictureLink | null>(null);

  // the annotator hands presses on text and links (no tool picked) to these hooks: a click on a link offers to open or
  // copy it, a drag selects text (recognized text of plain pictures only: a PDF page's text is the browser's own
  // selection, see PdfTextLayer)
  const textHooks = useRef({ words, links });
  textHooks.current = { words, links };
  useEffect(() => {
    const anchor = { at: -1, link: null as PictureLink | null };
    const linkOf = (p: Point) => linkAt(textHooks.current.links, p);
    ann.setTextLayer({
      hit: (p) => !!linkOf(p) || wordAt(textHooks.current.words, p, true) >= 0,
      cursor: (p) => { const l = linkOf(p); hoverLink.current = l; return l ? 'pointer' : null; },
      down: (p) => {
        const i = wordAt(textHooks.current.words, p); anchor.at = i; anchor.link = linkOf(p);
        setTextSel(i >= 0 && !anchor.link ? { a: i, b: i } : null);
      },
      move: (p) => { const i = wordAt(textHooks.current.words, p); if (anchor.at >= 0 && i >= 0) setTextSel({ a: anchor.at, b: i }); },
      up: (_p, click) => {
        const l = anchor.link; anchor.link = null;
        if (click && l) setOverlay({ kind: 'menu', x: pressAt.current.x, y: pressAt.current.y, entries: linkEntriesRef.current(l) });
      },
      cancel: () => { anchor.at = -1; anchor.link = null; },
      miss: () => { anchor.at = -1; anchor.link = null; setTextSel(null); },
    });
    return () => ann.setTextLayer(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // ---- editing a line of a PDF page's own text in place (Text tool click, Enter on a selection, context menu, palette)
  const startLineEdit = useCallback((found: Promise<PdfLineHit | LineRefusal | null>, selectWord = false) => {
    const from = docRef.current?.path;
    void found.then((r) => {
      if (docRef.current?.path !== from) return; // the page changed while the line was being measured
      if (r === 'turned') push('pdf', t('This text is turned or not left to right: it can be copied, but not edited.'));
      else if (r && r !== 'unknown') { window.getSelection()?.removeAllRanges(); annot.current.editPdfLine(r, selectWord); }
    }, (e) => { console.error('PDF line could not be read for editing', e); });
  }, [push]);
  /** A double-click on a line of the page's own text edits it, the word under the pointer selected (whatever tool draws). */
  const editPdfTextAt = useCallback((cx: number, cy: number): boolean => {
    const tool = annot.current.tool;
    // these tools act on a single click (a text, a marker, a dot of the pen) or own the whole picture (crop)
    if (!pdfLayerRef.current || tool === 'text' || tool === 'marker' || tool === 'stamp' || tool === 'pen' || tool === 'crop') return false;
    const span = pdfSpanAtPoint(cx, cy);
    if (!span) return false;
    startLineEdit(pdfLineAtPoint(cx, cy, span), true);
    return true;
  }, [startLineEdit]);
  const editSelectedPdfLine = useCallback((remembered: boolean): boolean => {
    const s = remembered ? pdfSelectionStart() : selectionStart();
    if (!s) return false;
    startLineEdit(pdfLineAt(s.span, s.offset));
    return true;
  }, [startLineEdit]);
  editPdfSelectionRef.current = editSelectedPdfLine;
  // ---- crop tool: straighten (preview turns only the picture) and the options bar's placement
  /** Simple mode, pointer, crop and stamp tools: their options sit on the line of the Advanced switch (never over the image). */
  const optionsInBand = !advancedUi && !!doc && !covered && !edits.modeBar;
  const optionsPinned = advancedUi && !!doc && !covered;
  /** Simple mode: the comparison's toolbar goes on the line of the Advanced switch (CompareView renders into it). */
  const [compareBand, setCompareBand] = useState<HTMLDivElement | null>(null);
  const compareInBand = !advancedUi && !!compareState;
  const cropping = ann.tool === 'crop' && !!ann.cropDraft;
  // a new picture (turned, flipped, another image) or leaving the crop tool ends the straightening preview;
  // the crop tool stays open on the new picture
  useEffect(() => { setCorr(NO_CORRECTIONS); tiltBase.current = null; }, [displayDoc?.docId, ann.tool]);
  useEffect(() => { if (ann.tool === 'crop' && !ann.cropDraft && displayDoc && !covered) ann.setTool('crop'); }, [ann, displayDoc, covered]);
  const tilt = cropping ? corr.tilt : 0;
  /** The picture's live preview transform while correcting (document px), or null. */
  const warp = cropping && displayDoc && !isIdentity(corr) ? correctionMatrix(displayDoc.width, displayDoc.height, corr) : null;
  const onCorrection = (kind: CorrectionKind, v: number) => {
    const d = displayDoc, cd = ann.cropDraft; if (!d || !cd) return;
    if (kind === 'tilt') {
      // the crop box shrinks to keep only picture (like a phone's editor), and grows back towards where it was
      if (!tiltBase.current || !sameRect(cd, tiltSet.current)) tiltBase.current = cd;
      const next = v === 0 ? tiltBase.current : intersect(tiltBase.current, inscribed(d.width, d.height, v));
      tiltSet.current = next;
      ann.setCropRect(next);
    }
    setCorr((c) => ({ ...c, [kind]: v }));
  };
  const [findingContent, setFindingContent] = useState(false);
  /** Crop to content: the crop box shrinks to the picture's content and the annotations (the box stays open to adjust). */
  const cropToContent = async () => {
    const d = displayDoc; if (!d || !ann.cropDraft) return;
    setFindingContent(true);
    try {
      const found = await backend.contentBounds(d.docId);
      const a = annot.current;
      if (a.displayDoc?.docId !== d.docId || !a.cropDraft) return;
      const box = contentCrop(found, a.annotations.map((x) => drawnBounds(x, measureText)), d.width, d.height);
      if (!box) { notify('edit', found ? 'No margin to trim' : 'No plain margin found', found ? 'The content already fills the picture.' : 'Draw the crop box by hand.'); return; }
      a.setCropRatio({ id: 'free', portrait: false });
      a.setCropRect(box);
    } catch (e) {
      notify('error', 'Crop to content failed', errorMessage(e).message);
    } finally { setFindingContent(false); }
  };
  const cropRotation: CropRotation | undefined = displayDoc ? {
    onCropToContent: animated.current.has(displayDoc.path) ? null : () => { void cropToContent(); }, findingContent,
    values: corr, kind: corrKind, onKind: setCorrKind, onChange: onCorrection, busy: busy || edits.busy,
    onReset: () => { onCorrection('tilt', 0); setCorr(NO_CORRECTIONS); },
    onTurn: (c) => { setCorr(NO_CORRECTIONS); tiltBase.current = null; runImage(c); },
    onApplyCorrections: () => {
      const d = displayDoc, cd = ann.cropDraft, c = corr; if (!d || !cd) return;
      // perspective first, then the straightening, then the crop (kept as shares of the picture-only area)
      const quad = keystoneQuad(d.width, d.height, c);
      const ins = inscribed(d.width, d.height, c.tilt), share = shareOf(intersect(cd, ins), ins);
      setCorr(NO_CORRECTIONS); tiltBase.current = null;
      ann.setTool('select');
      const finish = (next: ImageSummary) => {
        const rr = { x: share.x * next.width, y: share.y * next.height, width: share.w * next.width, height: share.h * next.height };
        if (rr.x > 0.5 || rr.y > 0.5 || rr.width < next.width - 0.5 || rr.height < next.height - 0.5) annot.current.setCrop(rr);
      };
      const straighten = (next: ImageSummary) => (c.tilt
        ? applyEdit({ op: 'rotateAngle', degrees: c.tilt, fill: 'crop' }, finish)
        : finish(next));
      if (quad) applyEdit({ op: 'perspective', quad }, straighten);
      else straighten(d);
    },
  } : undefined;
  // Enter while straightening / correcting perspective applies the corrections, then the crop
  const applyCorrectionsRef = useRef<(() => void) | null>(null);
  applyCorrectionsRef.current = cropping && !isIdentity(corr) ? cropRotation?.onApplyCorrections ?? null : null;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const go = applyCorrectionsRef.current;
      if (!go || e.key !== 'Enter' || e.metaKey || e.ctrlKey || e.altKey) return;
      const tg = e.target as HTMLElement | null;
      if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.tagName === 'BUTTON')) return;
      e.preventDefault(); e.stopPropagation(); go();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  const anim = displayDoc ? animated.current.get(displayDoc.path) : undefined;
  const isVideo = anim?.kind === 'video';
  const player = anim ? players.current.get(anim.path) ?? null : null;
  // PDF pages, animations, videos and the grid have no picture pixels to select
  useEffect(() => { annot.current.setPixelAllowed(!pdfPage && !anim && !media && !covered); }, [pdfPage, anim, media, covered]);
  // the canvas grown by annotations past the picture (not for PDF pages and animations: their exports keep the page / frame)
  const growAnnotations = ann.annotations;
  const canvasGrown = useMemo(() => {
    if (!displayDoc || pdfPage || anim) return null;
    const e = canvasExtent(displayDoc.width, displayDoc.height, growAnnotations, null, measureText);
    return isGrown(e, displayDoc.width, displayDoc.height) ? e : null;
  }, [displayDoc, pdfPage, anim, growAnnotations]);
  // an applied crop is the picture: the view shows only it, until the crop tool opens on the whole picture again
  const shownCrop = ann.tool === 'crop' || ann.cropDraft ? null : ann.crop;
  // ---- the backdrop: a property of a picture (PDF pages, animations and videos export their page / frames as they are).
  // The screen shows the document's, or the one being set in the Backdrop panel; not while the crop tool or an image
  // edit shows the whole picture with its own overlay.
  // The same test as `exportSnap` (a PDF page's picture opened without its PDF is not a plain picture either), and never
  // on a page of an open PDF: after an image edit the page shows a derived picture whose path is a plain one, but the
  // page is still saved into its PDF (`pdfSpecs`), which has no backdrop, and `canvasGrown` keeps the page's size.
  const backdropAllowed = !!displayDoc && !pdfPage && plainPicture(displayDoc.path) && !media && !covered;
  const pdfPicture = !!displayDoc && !anim && (!!pdfPage || !plainPicture(displayDoc.path));
  openBackdropRef.current = () => {
    if (!backdropAllowed || busy || edits.busy) return;
    edits.cancel();
    if (ann.tool === 'crop') ann.setTool('select');
    setLanguagesOpen(false);
    setBackdropDraft((d) => d ?? ann.backdrop ?? lastBackdrop());
  };
  const docPath = doc?.path;
  useEffect(() => { setBackdropDraft(null); }, [docPath]);
  useEffect(() => { if (edits.mode || ann.tool === 'crop' || !backdropAllowed) setBackdropDraft(null); }, [edits.mode, ann.tool, backdropAllowed]);
  const shownBackdrop = backdropAllowed && !edits.mode && ann.tool !== 'crop' && !ann.cropDraft ? backdropDraft ?? ann.backdrop : null;
  const backdropBox = useMemo(
    // the corners and the shadow are the picture's (the crop, else the picture itself); a canvas grown by annotations only moves the padding out
    () => (shownBackdrop && displayDoc ? backdropLayout(shownBackdrop, shownCrop ?? { x: 0, y: 0, width: displayDoc.width, height: displayDoc.height }, shownCrop ? null : canvasGrown) : null),
    [shownBackdrop, displayDoc, shownCrop, canvasGrown],
  );
  // What the backdrop cuts of the annotations, as the export does: all of them outside the raster they are drawn on (the
  // crop, else the canvas grown by annotations, else the picture: a redaction or a drop shadow that passes it does not
  // grow it), and the four corners of the picture. Only what is committed is cut: the drawing in progress, the
  // selection frame and handles and the text box stay whole.
  const paintClip = useMemo(
    () => (backdropBox ? annotationClipPath(backdropBox.picture, backdropBox.geometry.radius, shownCrop ? null : canvasGrown) : null),
    [backdropBox, shownCrop, canvasGrown],
  );
  const applyBackdrop = (b: Backdrop | null) => {
    if (b) rememberBackdrop(b);
    ann.setBackdrop(b);
    setBackdropDraft(null);
  };
  // ---- the languages of a picture (issue #258): the list reads in the language shown (languages/languages.ts); a language
  // with a picture of its own shows it in the place of the main one, opened in the engine like the result of an edit
  openLanguagesRef.current = () => {
    if (!backdropAllowed || busy || edits.busy) return;
    if (ann.tool === 'crop') ann.setTool('select');
    setBackdropDraft(null);
    setLanguagesOpen(true);
  };
  const openLanguageDoc = async (src: string): Promise<ImageSummary> => {
    const open = languageDocs.current.get(src);
    if (open) return open;
    const path = docRef.current?.path, s = await backend.openLayerImage(src);
    onDocCreated(s);
    if (docRef.current?.path === path) languageDocs.current.set(src, s); // else the sweep closes it
    return s;
  };
  useEffect(() => { setLanguagesOpen(false); return () => { languageDocs.current.clear(); annot.current.setLanguageDoc(null); }; }, [docPath]);
  useEffect(() => { if (edits.mode || ann.tool === 'crop' || !backdropAllowed) setLanguagesOpen(false); }, [edits.mode, ann.tool, backdropAllowed]);
  const languageSrc = ann.languagePicture?.src ?? null;
  useEffect(() => {
    if (!languageSrc || ann.languageDoc?.src === languageSrc) return;
    let live = true;
    openLanguageDoc(languageSrc).then((s) => { if (live) annot.current.setLanguageDoc({ src: languageSrc, doc: s }); }, (e) => { if (live) fail(e); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [languageSrc, docPath]);
  /** Shows the document in `lang`; its picture is opened first, so its texts are never on the wrong picture. */
  const showDocLanguage = async (lang: string) => {
    const src = languagesOf(ann.annotations)?.pictures?.[lang]?.src, path = docRef.current?.path;
    try {
      if (src) {
        const s = await openLanguageDoc(src);
        if (docRef.current?.path !== path) return;
        annot.current.setLanguageDoc({ src, doc: s });
      }
      annot.current.showLanguage(lang);
    } catch (e) { fail(e); }
  };
  const addDocLanguage = (lang: string, main: string) => { ann.changeLanguages((l) => addLanguage(l, lang, main)); void showDocLanguage(lang); };
  const pickLanguagePicture = async (lang: string, set: boolean) => {
    const main = ann.mainDoc, path = docRef.current?.path;
    if (!main) return;
    if (!set) { ann.changeLanguages((l) => setLanguagePicture(l, lang, null)); return; }
    try {
      const file = await backend.pickFile();
      const layer = file ? await backend.imageFileLayer(file) : null;
      if (!file || docRef.current?.path !== path) return;
      if (!layer) { push('edit', t('This file is not a picture SkitchCraft can use here')); return; }
      if (!fitsPicture(layer, main)) {
        push('edit', t('The picture must have the size of the main picture'), `${layer.width}×${layer.height} ≠ ${main.width}×${main.height}`);
        return;
      }
      annot.current.changeLanguages((l) => setLanguagePicture(l, lang, { src: layer.dataUrl, width: layer.width, height: layer.height }));
    } catch (e) { fail(e); }
  };
  /** One file per language in a folder, in the format of the export settings. */
  const exportAllLanguages = async () => {
    const mainDoc = ann.mainDoc, nav = docRef.current, l = languagesOf(ann.annotations);
    if (!mainDoc || !nav || !l || busyRef.current) return;
    const source = { mainDoc, annotations: ann.annotations, crop: ann.crop, backdrop: ann.backdrop };
    const unfit = unfitPictures(l, mainDoc);
    if (unfit.length) { push('error', t('The picture must have the size of the main picture'), unfit.map(languageName).join(', ')); return; }
    try {
      const folder = await backend.pickFolder();
      if (!folder || busyRef.current) return;
      const options = buildExportOptions(await storedExportPrefs(backend));
      const files = languageFiles(source.annotations, folder, nav.fileName, options);
      const there = (await Promise.all(files.map((f) => backend.fileStat(f.path).then((st) => st.exists, () => false)))).flatMap((x, i) => (x ? [files[i].path] : []));
      if (there.length) {
        const r = await dialogsRef.current.confirm({
          title: t('Replace the existing files?'), message: there.map((p) => p.split(/[\\/]/).pop()).join('\n'),
          buttons: [{ id: 'cancel', label: 'Cancel', kind: 'primary' }, { id: 'replace', label: 'Replace', kind: 'danger' }], cancelId: 'cancel',
        });
        if (r !== 'replace' || busyRef.current) return;
      }
      setBusy(true); busyRef.current = true;
      const written: string[] = [], warnings = new Set<string>();
      try {
        await exportLanguages(
          (snap, path) => backend.exportFlattened(snap.docId, snap.annotations, path, snap.crop, options, snap.pad ?? null), source, files,
          async (lang) => { const pic = l.pictures?.[lang]; return pic ? await openLanguageDoc(pic.src) : null; },
          (r) => { written.push(r.outPath); r.warnings.forEach((w) => warnings.add(w)); if (!r.redactionsVerified) warnings.add('Redactions NOT verified'); },
        );
        push('save', t('Languages exported: {n}', { n: written.length }), [...written, ...warnings].join('\n'), revealAction(written[0]));
      } catch (e) {
        if (written.length) push('save', t('Languages exported: {n}', { n: written.length }), written.join('\n'), revealAction(written[0]));
        throw e;
      } finally { setBusy(false); busyRef.current = false; }
    } catch (e) { fail(e); }
  };
  const imageItems: ImageCmdItem[] = IMAGE_COMMANDS.map((c) => ({ ...c, reason: (c.id === 'backdrop' || c.id === 'languages') && pdfPicture && !media && !covered ? 'Not available for PDF pages' : media || anim ? (MEDIA_OPS.has(c.id) || (anim && !media && ANIM_EDITS.has(c.id)) ? (anim && busy ? t('Another edit is running') : null) : isVideo && !media ? t('Not available for videos') : t('Not available for animations and videos'))
    : covered ? COVERED_REASON : hasDoc ? edits.disabledReason(c.id) : 'Open an image first' }));
  const pct = Math.round(zoom.scale * zoom.dpr * 100);
  const hasSelection = ann.selectedIds.length > 0;
  if (!displayDoc || media) pictureRef.current = null; // nothing drawn: the background switches are all reachable
  pdfLayerRef.current = !!pdfPage && !ann.image && !warp && !!pdfDocs.current.get(pdfPage.pdf)?.proxy;
  pdfTextRef.current = pdfLayerRef.current && ann.tool === 'select';

  const openContextMenu = useCallback((info: { clientX: number; clientY: number }) => {
    const a = annot.current;
    const none = a.selectedIds.length === 0;
    const pdfSel = selectedPdfText();
    const pdfOn = pdfTextRef.current;
    // the PDF text under the pointer (the layer takes the pointer with the pointer and Text tools)
    const overSpan = pdfSpanOf(document.elementFromPoint(info.clientX, info.clientY));
    const picked = a.annotations.filter((x) => a.selectedIds.includes(x.id));
    const selText = picked.length === 1 && picked[0].kind === 'text';
    const bentArrow = picked.some((x) => x.kind === 'arrow' && !!x.via);
    const link = pdfLayerRef.current ? pdfLinkAtPoint(info.clientX, info.clientY) : null;
    const picLink = a.tool === 'select' ? hoverLink.current : null;
    const entries: MenuEntry[] = none ? [
      ...(picLink ? [...linkEntriesRef.current(picLink), { separator: true } as const] : []),
      ...(link ? [
        { label: 'Open link', run: () => followPdfLinkRef.current(link) } as const,
        ...(link.url ? [{ label: 'Copy link address', run: () => { void navigator.clipboard?.writeText(link.url!).catch(() => {}); } } as const] : []),
        ...(pdfOn ? [{ label: 'Edit link…', run: () => startEditLink(link) } as const, { label: 'Remove link', run: () => removePdfLink(link) } as const] : []),
        { separator: true } as const,
      ] : []),
      ...(pdfSel ? [{ label: 'Copy', shortcut: displayShortcut('⌘C', mac), run: () => { void navigator.clipboard?.writeText(pdfSel).catch(() => {}); } } as const] : []),
      ...(pdfSel && pdfOn ? [{ label: 'Add link…', run: () => startAddLink(selectedPdfBoxes()) } as const] : []),
      ...(overSpan ? [{ label: 'Edit text', run: () => startLineEdit(pdfLineAtPoint(info.clientX, info.clientY, overSpan)) } as const] : []),
      { label: 'Select all', shortcut: displayShortcut('⌘A', mac), disabled: a.annotations.some((x) => !isLinkNote(x)) || pdfOn ? null : 'No annotations', run: () => { if (!(pdfOn && selectAllPdfText())) a.selectAll(); } },
      { label: 'Paste', shortcut: displayShortcut('⌘V', mac), run: () => platformRef.current.paste() },
      { label: 'Paste and replace image', shortcut: displayShortcut('⇧⌘V', mac), run: () => (platformRef.current.pasteReplace ?? platformRef.current.paste)() },
      { separator: true },
      // export: the Save As and Export sheets, and SkitchCraft Cloud's link (desktop only; not for animations and videos)
      { label: 'Save As…', shortcut: displayShortcut('⇧⌘S', mac), run: () => hostRef.current?.saveAs() },
      { label: 'Export…', shortcut: displayShortcut('⇧⌘E', mac), run: () => hostRef.current?.exportImage() },
      ...(cloud ? [{ label: 'Share link', shortcut: displayShortcut('⇧⌘U', mac), run: () => { void shareLinkRef.current(); },
        disabled: a.displayDoc && animated.current.has(a.displayDoc.path) ? 'Share link is not available for animations and videos' : null } as const] : []),
      ...(canPin ? [{ label: 'Pin to screen', shortcut: displayShortcut('⇧⌘P', mac), run: () => hostRef.current?.pinToScreen?.() } as const] : []),
      { separator: true },
      { label: 'Zoom to fit', shortcut: displayShortcut('⌘0', mac), run: () => canvas.current?.fit() },
      { label: 'Read QR codes and barcodes', run: () => readCodesRef.current() },
      { separator: true },
      { label: 'Rotate image left', shortcut: displayShortcut('⌘L', mac), disabled: editsRef.current.disabledReason('rotateLeft'), run: () => runImage('rotateLeft') },
      { label: 'Rotate image right', shortcut: displayShortcut('⌘R', mac), disabled: editsRef.current.disabledReason('rotateRight'), run: () => runImage('rotateRight') },
    ] : [
      { label: 'Duplicate', shortcut: displayShortcut('⌘D', mac), run: () => a.duplicateSelected() },
      { label: 'Delete', shortcut: '⌫', run: () => a.deleteSelected() },
      { separator: true },
      { label: 'Bring to front', shortcut: displayShortcut('⇧⌘]', mac), run: () => a.arrange('front') },
      { label: 'Send to back', shortcut: displayShortcut('⇧⌘[', mac), run: () => a.arrange('back') },
      { separator: true },
      { label: 'Rotate 90° left', run: () => a.rotateSelected(-90) },
      { label: 'Rotate 90° right', run: () => a.rotateSelected(90) },
      { label: 'Reset rotation', run: () => a.resetRotation() },
      ...(selText ? [{ separator: true } as const, { label: 'Edit text', run: () => a.editSelectedText() }] : []),
      ...(bentArrow ? [{ label: 'Straighten arrow', run: () => a.straightenSelected() }] : []),
    ];
    setOverlay({ kind: 'menu', x: info.clientX, y: info.clientY, entries });
  }, [startLineEdit, startEditLink, removePdfLink, startAddLink, cloud]);

  const openStripMenu = useCallback((i: number, x: number, y: number) => {
    const es = listingRef.current?.entries; const e = es?.[i]; if (!es || !e) return;
    // side by side: with exactly two pictures, the two of them; with more, a second menu picks the other one (PDFs and their pages are not compared)
    const comparable = (p: string) => !isPdfPath(p) && !pdfPages.current.has(p);
    const others = comparable(e.path) ? es.flatMap((o, j) => (j !== i && comparable(o.path) ? [j] : [])) : [];
    const pickOther = () => setOverlay({ kind: 'menu', x, y, entries: others.map((j) => ({ label: es[j].name, raw: true, run: () => compareIndices(i, j) })) });
    setOverlay({ kind: 'menu', x, y, entries: [
      { label: 'Open', run: () => { void openIndex(i); } },
      { label: 'Open in New Window', run: () => platformRef.current.newWindow([e.path]) },
      ...(others.length ? [{ separator: true } as const] : []),
      ...(others.length === 1 ? [{ label: 'Compare side by side', run: () => compareIndices(Math.min(i, others[0]), Math.max(i, others[0])) }] : []),
      ...(others.length > 1 ? [{ label: 'Compare with…', run: pickOther }] : []),
    ] });
  }, [openIndex, compareIndices]);

  const host: CommandHost = {
    // About sits over the support windows: it closes, so the update or release notes window shows
    about: () => setAboutOpen(true), ...(cloud ? { aboutCloud: () => { void aboutCloud(); } } : {}), sendFeedback: () => support.sendFeedback('idea'),
    checkUpdates: () => { setAboutOpen(false); support.checkUpdates(); },
    releaseNotes: () => { setAboutOpen(false); support.showReleaseNotes(); }, openSurvey: () => { void support.openSurvey(); },
    rateApp: () => { setAboutOpen(false); void support.rate(); }, rateInStore: support.rateInStore,
    copyDiagnostics: () => { void support.copyDiagnostics(); }, showLog: () => { void support.showLog(); }, fillScreen, centerWindow: () => { backend.centerWindow().catch(fail); },
    showNotifications: () => { const p = panelRef.current; showPanel(p.open && p.tab === 'notifications' ? null : 'notifications'); },
    showHistory: () => { const p = panelRef.current; showPanel(p.open && p.tab === 'history' ? null : 'history'); },
    share: (service: string) => { void share(service); },
    ...(canPin && backend.pinToScreen ? { pinToScreen: () => { void pinToScreen(); } } : {}),
    ...(cloud ? {
      shareLink: () => { void shareLinkRef.current(); }, sharedLinks: () => openLibrary(),
      shareLinkPicture: () => { void shareLinkRef.current('picture'); }, shareLinkFull: () => { void shareLinkRef.current('full'); },
    } : {}),
    covered: covered ? COVERED_REASON : null,
    hasDoc, hasMedia: !!media, hasSelection, hasAnnotations: ann.annotations.some((a) => !isLinkNote(a)), hasFolder: !!listing, canUndo: ann.canUndo, canRedo: ann.canRedo, wheelMode, recentFiles: recentPaths,
    inPdf: !!pdfPage, showFind, findCount: find.matches.length, findStep: find.step, stepPage: stepPdfPage, goToPage: askPdfPage,
    readCodes,
    editPdfText: () => { editSelectedPdfLine(true); }, addPdfLink: () => { startAddLink(selectedPdfBoxes()); }, pdfTextEditable: !!pdfPage && !ann.image && !warp && !!pdfSelectionStart(),
    unsaved: recoveryList.sessions ?? [], unsavedBlocked, restoreUnsaved, discardUnsaved, lastOpenPath: lastOpen?.path ?? null, reopenLast,
    setTool: ann.setTool, smartDraw: () => { ann.setStyle({ pen: 'smart' }); ann.setTool('pen'); }, openImage: pickFile, openFolder: pickFolder, copy: copyNow, closeImage, openPath,
    undo, redo, clearAnnotations,
    selectAll: ann.selectAll, duplicate: ann.duplicateSelected, deleteSelected: ann.deleteSelected, arrange: ann.arrange, rotateSelected: ann.rotateSelected, resetRotation: ann.resetRotation,
    fit: () => canvas.current?.fit(), actual: () => canvas.current?.actual(), zoomIn: () => canvas.current?.zoomStep(1), zoomOut: () => canvas.current?.zoomStep(-1),
    imageCommands: imageItems, runImage,
    toggleStickers, toggleGrid, toggleInspector, compareWith: () => { void compareWith(); }, toggleFilmstrip: () => setStrip((s) => !s), toggleFullscreen, showShortcuts, setWheelMode,
    captureModes: platform.captureModes, captureShortcuts: platform.captureShortcuts, videoModes: platform.videoModes, record: platform.record, recordScreenAsks: platform.recordScreenAsks,
    save: () => { const nav = docRef.current; if (mediaRef.current) void saveMediaCopy(); else if (nav && pdfPages.current.has(nav.path)) void savePdf(false); else if (nav && docFiles.current.has(nav.path)) void saveDocument(false); else if (isAnimatedDoc()) void saveAnimated(); else void saveFlow.save(); },
    saveDocument: () => { if (!mediaRef.current) void saveDocument(true); },
    saveAs: () => { if (mediaRef.current) void saveMediaCopy(); else void saveFlow.saveAs(); }, // the sheet picks the format (PDF, picture, document…)
    exportImage: () => { if (mediaRef.current) void saveMediaCopy(); else void saveFlow.exportItem(); },
    newWindow: () => platform.newWindow(), closeWindow: () => { void closeWindow(); },
    pasteImage: platform.paste, pasteReplace: platform.pasteReplace ?? platform.paste, capture: platform.capture, captureTimed: platform.captureTimed, openSettings: platform.openSettings,
    advanced: advancedUi,
    captureSized: advancedUi && platform.sizedWindow ? platform.captureSized : undefined, captureScrolling: advancedUi ? platform.captureScrolling : undefined,
    recordSized: advancedUi && platform.sizedWindow ? platform.recordSized : undefined, clearRecents: () => { void clearRecentHistory(); },
  };
  hostRef.current = host;
  // the context bar's Clear also tells how to bring the annotations back
  const annBar = { ...ann, clear: clearAnnotations };

  const trafficInset = mac && isTauri() && !fullscreen;
  const winState = useWindowState((windows || linux) && isTauri());
  const fullScreen = fullscreen || winState.fullscreen;
  // Windows and Linux: the app's own title bar (no system frame), but not in full screen
  const winChrome = (windows || linux) && isTauri() && !fullScreen;
  // Linux: the window is see-through only when the desktop composites windows (X11 may not)
  const [seeThrough, setSeeThrough] = useState(!linux);
  useEffect(() => {
    if (!linux || !isTauri()) return;
    let live = true;
    void backend.windowTransparent().then((v) => { if (live) setSeeThrough(v); }).catch(() => {});
    return () => { live = false; };
  }, [backend]);
  // desktop windows are transparent below the status bar so the drag tab can hang out of the window; a maximized window
  // fills the screen, the tab stays inside
  const overhang = (mac || ((windows || (linux && seeThrough)) && !winState.maximized)) && isTauri() && !fullScreen;
  // Linux when the tab cannot hang out of the window (no compositor, maximized): it hangs into a gray strip instead.
  // Web: the page cannot be see-through, so the tab hangs into a black strip, as if out of the window
  const web = !isTauri();
  const tabStrip = ((linux && winChrome) || web) && !overhang;
  useEffect(() => { document.documentElement.classList.toggle('overhang', overhang); }, [overhang]);
  useEffect(() => { document.documentElement.classList.toggle('tab-strip', tabStrip); }, [tabStrip]);
  useEffect(() => { document.documentElement.classList.toggle('web', web); }, [web]);
  useEffect(() => { document.documentElement.classList.toggle('win-chrome', winChrome); }, [winChrome]);

  return (
    <div className="app">
      {winChrome && <TitleBar commands={() => buildCommands(hostRef.current!)} run={(id) => platform.menuCommand?.(id)} recents={recentPaths}
        recordScreenAsks={platform.recordScreenAsks} maximized={winState.maximized} />}
      <TopBar docName={pdfPage ? t('{name} — page {n} of {count}', { name: baseName(pdfPage.pdf), n: pdfPage.index + 1, count: pdfDocs.current.get(pdfPage.pdf)?.pages.length ?? pdfPage.index + 1 }) : docFile ? baseName(docFile) : savedTo ? baseName(savedTo) : doc?.fileName ?? media?.fileName ?? null} docPath={pdfPage?.pdf ?? docFile ?? savedTo ?? doc?.path ?? media?.path ?? null} onSaveDocument={media ? undefined : () => { void saveDocument(true); }} onFillScreen={winChrome ? undefined : fillScreen} onNotifications={host.showNotifications} notificationsOpen={stickers && panelTab === 'notifications'} unread={notif.unread} onHistory={host.showHistory} historyOpen={stickers && panelTab === 'history'} onReveal={webDemo ? undefined : () => { const p = pdfPage?.pdf ?? docFile ?? savedTo ?? doc?.path ?? media?.path; if (p) backend.revealInFolder(p).catch(fail); }} mock={backend.isMock && !webDemo} busy={busy || edits.busy}
        trafficInset={trafficInset} mac={mac}
        stickersOpen={stickers && panelTab === 'stickers'} onToggleStickers={toggleStickers} inspectorOpen={stickers && panelTab === 'info'} onToggleInspector={toggleInspector}
        onExport={host.exportImage} onClose={host.closeImage} covered={covered} quickShare={quickShare} onQuickShare={quickShareRun}
        captureModes={platform.captureModes} captureShortcuts={platform.captureShortcuts} capturing={platform.capturing} onCapture={platform.capture} videoModes={platform.videoModes} onRecord={platform.record} recordScreenAsks={platform.recordScreenAsks}
        onCaptureTimed={platform.captureTimed}
        onCaptureSized={platform.sizedWindow ? platform.captureSized : undefined} onCaptureScrolling={platform.captureScrolling}
        onRecordSized={platform.sizedWindow ? platform.recordSized : undefined}
        onSave={host.save} dirty={currentDirty} onShareLink={cloud ? host.shareLink : undefined} onSharedLinks={cloud ? host.sharedLinks : undefined} sharedChip={chip.element} onReportBug={support.reportBug} reporting={support.reporting} />

      {error && (
        <div className="banner" role="alert">
          <span><strong>{error.code}</strong>: {t(error.message)}</span>
          <button type="button" onClick={() => setError(null)} aria-label={t('Dismiss error')}>{t('Dismiss')}</button>
        </div>
      )}

      {queued.length > 0 && (
        <div className="banner" role="status">
          <span>{t(queued.length === 1 ? '{n} more recovered image waiting.' : '{n} more recovered images waiting.', { n: queued.length })}</span>
          <button type="button" onClick={() => { void showNextRestored(); }}>{t('Show next')}</button>
        </div>
      )}

      <div className="workspace">
        {/* annotation tools do nothing over the grid or a comparison: keep the layout, disable the palette */}
        <div className={`palette-slot${gridMode || compareState || media ? ' palette-off' : ''}`} inert={gridMode || !!compareState || !!media}>
          <ToolPalette annot={ann} disabled={!displayDoc} />
        </div>
        {/* the band above the image is always there: switching advanced mode moves nothing below it */}
        <main className="stage-col">
        <StageBand imageCommands={imageItems} onImageCommand={runImage}
          options={compareInBand ? <div className="compare-band" ref={setCompareBand} /> : optionsInBand && <ContextBar annot={annBar} rotation={cropRotation} inBand modeOptions={edits.options} />} tall={optionsInBand && cropping} />
        <div className="stage" {...bgControls}>
          <ImageCanvas
            ref={canvas} {...ann.canvasBindings} cursor={displayDoc ? ann.canvasBindings.cursor : 'default'} doc={displayDoc} backend={backend} wheelMode={wheelMode}
            onZoom={(scale, dpr, fit) => setZoom((z) => (z.scale === scale && z.dpr === dpr && z.fit === fit ? z : { scale, dpr, fit }))}
            onError={(m) => setError({ code: 'io', message: m })}
            onViewRotate={(deg) => rotateBy(deg, 'expand')} onContextMenu={openContextMenu} onTextDoubleClick={editPdfTextAt} imageWarp={warp}
            adjust={edits.preview.adjust} previewRotation={edits.preview.rotation} hideImage={!!anim} extent={canvasGrown} clip={shownCrop} backdrop={shownBackdrop}
          >
            {(view, vp, ctx) => (<><div className="crop-clip" style={{ clipPath: backdropBox ? undefined : clipInset(shownCrop, view, vp) }}>{pdfPage && !ann.image && !warp && pdfDocs.current.get(pdfPage.pdf)?.proxy && <PdfPageUnderlay doc={pdfDocs.current.get(pdfPage.pdf)!.proxy!} index={pdfPage.index} pageScale={pdfPage.scale} size={ctx.doc} view={view} vp={vp} />}{anim && (isVideo ? <VideoUnderlay url={anim.url} doc={ctx.doc} view={view} vp={vp} warp={warp} onElement={setVideoEl} /> : <AnimatedUnderlay url={anim.url} player={player} doc={ctx.doc} view={view} vp={vp} warp={warp} />)}<AnnotationLayer annotator={ann} ctx={ctx} view={view} vp={vp} player={player} tilt={tilt} layerPreview={edits.layerPreview} canvas={canvasGrown} paintClip={paintClip} />{pdfPage && !ann.image && !warp && pdfDocs.current.get(pdfPage.pdf)?.proxy && <PdfTextLayer doc={pdfDocs.current.get(pdfPage.pdf)!.proxy!} index={pdfPage.index} pageScale={pdfPage.scale} view={view} vp={vp} active={ann.tool === 'select'} editing={ann.tool === 'text'} inert={!!ann.editor} onEditLine={startLineEdit} onAddLink={startAddLink} annotationAt={textAnnotationAt} find={pageFind} onReveal={revealRect} />}{pdfPage && !ann.image && !warp && pdfDocs.current.get(pdfPage.pdf)?.proxy && <PdfLinkLayer doc={pdfDocs.current.get(pdfPage.pdf)!.proxy!} index={pdfPage.index} pageScale={pdfPage.scale} view={view} vp={vp} notes={ann.annotations} active={ann.tool === 'select' && !ann.editor} annotationAt={anyAnnotationAt} onOpen={followPdfLink} />}</div>{linkEdit && pdfPage && !ann.image && !warp && ann.tool === 'select' && (() => {
              const b = linkEdit.boxes[linkEdit.boxes.length - 1];
              return <LinkEditor key={`${b.x},${b.y}`} box={{ left: (b.x - view.cx) * view.scale + vp.width / 2, top: (b.y - view.cy) * view.scale + vp.height / 2, width: b.w * view.scale, height: b.h * view.scale }} bounds={vp}
                initial={linkEdit.link ? linkTargetText(linkEdit.link) : ''} existing={!!linkEdit.link} pages={pdfDocs.current.get(pdfPage.pdf)?.pages.length ?? 1}
                onSave={saveLinkEdit} onRemove={linkEdit.link ? () => removePdfLink(linkEdit.link!) : undefined} onCancel={() => setLinkEdit(null)} />;
            })()}{textSel && <TextSelectionView words={words} sel={textSel} view={view} vp={vp} onCopy={copyText} />}{ann.tool === 'measure' && <RulerReadout annotator={ann} view={view} vp={vp} />}{ann.shapeSuggestion && <ShapeSuggestions annotator={ann} view={view} vp={vp} />}{ann.pixelSelection && ann.tool === 'select' && !ann.editor && !ann.isEditing && <PixelSelectionBar rect={ann.pixelSelection} view={view} vp={vp} ops={pixel} disabled={edits.disabledReason} busy={busy || edits.busy} />}<PictureProbe into={pictureRef} rect={pictureOnScreen(view, vp, ctx.doc, backdropBox?.frame ?? shownCrop ?? canvasGrown)} />{edits.overlay(view, vp, ctx)}</>)}
          </ImageCanvas>
          {optionsPinned && <ContextBar annot={annBar} rotation={cropRotation} pinned modeOptions={edits.options} />}
          {edits.modeBar && <div className="mode-bar-slot">{edits.modeBar}</div>}
          {backdropDraft && backdropAllowed && !edits.modeBar && (
            <div className="mode-bar-slot">
              <BackdropBar value={backdropDraft} size={backdropBox ? { width: backdropBox.frame.width, height: backdropBox.frame.height } : null} canRemove={!!ann.backdrop}
                onChange={setBackdropDraft} onApply={() => applyBackdrop(backdropDraft)} onCancel={() => setBackdropDraft(null)} onRemove={() => applyBackdrop(null)} />
            </div>
          )}
          {languagesOpen && backdropAllowed && ann.mainDoc && !edits.modeBar && (
            <div className="mode-bar-slot">
              <LanguagesBar annotations={ann.annotations} main={ann.mainDoc} disabled={busy || edits.busy} onShow={(lang) => { void showDocLanguage(lang); }}
                onAdd={addDocLanguage} onMain={(lang) => ann.changeLanguages((l) => renameMain(l, lang))} onRemove={(lang) => ann.changeLanguages((l) => removeLanguage(l, lang))}
                onPicture={(lang, set) => { void pickLanguagePicture(lang, set); }} onExport={() => { void exportAllLanguages(); }} onClose={() => setLanguagesOpen(false)} />
            </div>
          )}
          {ann.tool === 'stamp' && ann.stampItem && displayDoc && !covered && <StampPreview item={ann.stampItem} />}
          {doc && !covered && !media && !gridMode && !compareState && <ToolKeys tool={ann.tool} shape={ann.style.shape} pen={ann.style.pen} selected={ann.selectedIds.length > 0} mac={mac} />}
          {!gridMode && !compareState && <StageCorners />}
          {edits.progressView}{videoJob.view}
          {isVideo && !covered && !!doc && <VideoTransport video={videoEl} cut={videoCuts[doc.path] ?? { range: null, speed: 1 }} onCut={(c) => setVideoCuts((m) => ({ ...m, [doc.path]: c }))} />}
          {find.open && pdfPage && !covered && <PdfFindBar query={find.query} onQuery={find.setQuery} count={find.matches.length} cursor={find.cursor} busy={find.busy} onStep={find.step} onClose={() => { find.close(); }} inputRef={findInput} />}
          {media && <MediaView media={media} tx={mediaTx} angle={mediaAngle} onSize={onMediaSize} />}
          {!doc && !media && <EmptyState mac={mac} recent={recentPaths} unsaved={recoveryList.sessions ?? []} unsavedBusy={restoring}
            onRestoreUnsaved={restoreUnsaved} onDiscardUnsaved={discardUnsaved} onOpenImage={pickFile} onOpenPath={openPath}
            lastOpen={lastOpen && { path: lastOpen.path, page: lastOpen.page, annotations: lastOpen.annotations.length }} onReopenLast={reopenLast} onClearRecent={() => { void clearRecentHistory(); }}
            onPaste={platform.paste} onNew={newBlank} />}
          {gridMode && listing && (
            <div className="stage-overlay">
              {parent && (parentMode(parent) === 'single' || !pagesOpen)
                ? <GridView listing={parent.listing} backend={folderThumbBackend} current={parent.index} annotated={annotated}
                  sort={sort} onSort={(s) => { void sortListing(s); }} thumbSize={thumbSize} onThumbSize={setThumbSize}
                  onOpen={(i) => { void openFromGrid(i); }} onClose={() => setGridMode(false)} />
                : <GridView listing={listing} backend={thumbBackend} current={index} annotated={annotated}
                  sort={sort} onSort={(s) => { void sortListing(s); }} thumbSize={thumbSize} onThumbSize={setThumbSize}
                  onOpen={(i) => { void openFromGrid(i); }} onClose={() => setGridMode(false)} onCompare={compareIndices} />}
            </div>
          )}
          {compareState && (
            <div className="stage-overlay">
              <CompareView backend={backend} left={compareState.left} right={compareState.right} onClose={closeCompare} onSwap={swapCompare} wheelMode={wheelMode}
                toolbarHost={compareInBand ? compareBand : null} />
            </div>
          )}
          {busy && <div className="busy" role="status">{t('Working…')}</div>}
          <Toasts toasts={toasts} dismiss={dismiss} clear={clearToasts} onShowAll={() => showPanel('notifications')} />
          <ResultAnnouncer session={result} />
          {chip.announcer}
          {result && resultOpen && (
            <ResultPopover session={result} keyboard={resultKeyboard} copied={resultCopied} anchor={() => document.querySelector<HTMLElement>('[data-share-link]')}
              purchases={currentConfig().features.purchases} canCopyPicture={!!snapRef.current}
              filing={filing && filing.upload === result.upload ? {
                folders: filing.folders, known: filing.known, folderId: filing.folderId, tags: filing.tags, error: filing.error,
                maxTags: currentConfig().limits.tagsPerPicture, tagLength: currentConfig().limits.tagNameLength,
                onFolder: (folderId) => fileTo({ folderId }), onTags: (tags) => fileTo({ tags }),
              } : null}
              {...resultActions} />
          )}
        </div>
        </main>
        <div className={`panel-wrap${stickers ? ' open' : ''}`} inert={!stickers}>
          <div className="panel-shell">
            <PanelTabs tab={panelTab} onClose={() => showPanel(null)} />
            <div className="panel-body" id="panel-body-stickers" hidden={panelTab !== 'stickers'}>
              <StickerPanel annotator={ann} canvas={canvas} hasDoc={hasDoc && !covered} />
            </div>
            <div className="panel-body" id="panel-body-notifications" hidden={panelTab !== 'notifications'}>
              {stickers && panelTab === 'notifications' && <NotificationCenter onReport={support.reportError} />}
            </div>
            <div className="panel-body" id="panel-body-history" hidden={panelTab !== 'history'}>
              {historyNow && <HistoryPanel states={historyNow.states} cursor={historyNow.cursor} onGo={(i) => ann.goToStep(i)}
                onFork={(i) => { void forkState(historyNow.states[i]); }} hasDoc={hasDoc} />}
            </div>
            <div className="panel-body" id="panel-body-info" hidden={panelTab !== 'info'}>
              {stickers && panelTab === 'info' && <InspectorPanel backend={backend} summary={displayDoc} sourcePath={doc && !origins.current.has(doc.path) ? doc.path : null} />}
            </div>
          </div>
        </div>
      </div>

      {strip && listing && parent && <PdfStrips parent={parent} pages={listing} pageIndex={index} pageBackend={thumbBackend} folderBackend={folderThumbBackend}
        pagesOpen={pagesOpen} onPagesOpen={setPagesOpen}
        onFolderSelect={(i) => { if (i === parent.index && parentMode(parent) === 'sub') setPagesOpen((o) => !o); else void openFolderEntry(i); }} onPageSelect={(i) => { void openIndex(i); }}
        annotated={annotated} onPageMenu={openStripMenu} onGrid={toggleGrid} gridShortcut={displayShortcut('⌘G', mac)} />}
      {strip && listing && !parent && <Filmstrip numbered={!!pdfPage} listing={listing} current={index} backend={thumbBackend} onGrid={toggleGrid} gridShortcut={displayShortcut('⌘G', mac)} onSelect={(i) => { void openIndex(i); }} annotated={annotated} onContextMenu={openStripMenu}
        trail={lockedFolder && lockedFolder.listing === listing ? (
          <div className="strip-locked">
            <span>{t('Only this picture can be shown.')}</span>
            <button type="button" onClick={() => { void allowFolder(); }}>{t('Allow access to the folder')}</button>
          </div>
        ) : undefined} />}

      <StatusBar hasDoc={hasDoc || !!media} pct={pct} fileName={pdfPage ? baseName(pdfPage.pdf) : docFile ? baseName(docFile) : savedTo ? baseName(savedTo) : doc?.fileName ?? media?.fileName ?? null}
        dims={displayDoc ? `${displayDoc.width} × ${displayDoc.height}` : media && mediaSize ? turnedSize(mediaSize.w, mediaSize.h, mediaTx.rotate).join(' × ') : null}
        formatLabel={media ? (media.path.split('.').pop() ?? media.format).toUpperCase() : pdfPage ? 'PDF' : anim ? (anim.path.split('.').pop() ?? anim.format).toUpperCase() : undefined}
        page={pdfPage && pdfPageCount ? { n: pdfPage.index + 1, count: pdfPageCount, onGo: (n) => { void goToPdfPage(n - 1); }, inputRef: pageInput } : undefined}
        crop={ann.crop} onClearCrop={ann.clearCrop} edited={ann.image != null} onShortcuts={showShortcuts}
        format={exportFormat} onZoom={setZoomChoice} onExport={host.exportImage}
        onDragPrepare={(media ? canDragMedia : canDragOut) ? () => prepareDragOut() : undefined} onDragStart={startDragOut}
        hasFolder={!!listing} filmstrip={strip} onFilmstrip={() => setStrip((s) => !s)} />

      {(overhang || (tabStrip && !winState.maximized)) && <WindowEdges native={windows || linux} />}
      {overlay?.kind === 'palette' && <CommandPalette commands={buildCommands(host)} mac={mac} onClose={closeOverlay} />}
      {codesView && <CodesSheet codes={codesView.codes} onCopy={copyPlainText} onOpenLink={(url) => { setCodesView(null); openLink(url); }} onClose={() => setCodesView(null)} />}
      {overlay?.kind === 'shortcuts' && <ShortcutsSheet mac={mac} onClose={closeOverlay} captureShortcuts={platform.captureShortcuts} />}
      {overlay?.kind === 'menu' && <ContextMenu x={overlay.x} y={overlay.y} entries={overlay.entries} onClose={closeOverlay} />}
      {support.render({
        covered: aboutOpen,
        busy: aboutOpen || overlay != null || platform.modalOpen || platform.capturing || dialogs.open,
        editing: busy || edits.busy || edits.mode != null || ann.isEditing || linksOpen || accountOpen || plansOpen || resultOpen || codesView != null,
        hasPicture: hasDoc && !media,
        occupied: hasDoc || !!media,
        canCapture: (platform.capabilities?.modes.length ?? 0) > 0 && !!platform.captureWindow,
        captureWindow: () => platform.captureWindow?.() ?? Promise.resolve(null),
        openCapture: (summary) => showDocument(summary, 'capture'),
        openWindow: () => platform.newWindow(),
        snapshot: async () => {
          const snap = mediaRef.current ? null : exportSnap(annot.current.displayDoc);
          return snap ? backend.feedbackImage(snap.docId, snap.annotations, snap.crop ?? null, snap.pad ?? null) : null;
        },
      })}
      {/* over the feedback sheet when both are open */}
      {linksOpen && cloud && <CloudLibrary reload={linksReload} scope={libraryScope} page={(query) => backend.cloudListPage!(query)}
        rename={backend.cloudRename ? (id, title) => backend.cloudRename!(id, title) : undefined}
        remove={backend.cloudDelete ? (id) => backend.cloudDelete!(id) : undefined}
        removeMany={backend.cloudBatch ? (ids) => backend.cloudBatch!(ids, { delete: true }) : undefined}
        batchMax={currentConfig().limits.batchMax} onDeleted={(ids) => ids.forEach(chipForget)}
        folders={backend.cloudLibraryFolders ? () => backend.cloudLibraryFolders!() : undefined}
        tags={backend.cloudLibraryTags ? () => backend.cloudLibraryTags!() : undefined}
        filing={backend.cloudBatch && backend.cloudFolderCreate && backend.cloudTagUpdate ? {
          change: (ids, change) => backend.cloudBatch!(ids, change),
          createFolder: (name, parent) => backend.cloudFolderCreate!(name, parent), renameFolder: (id, name) => backend.cloudFolderRename!(id, name),
          moveFolder: (id, parent) => backend.cloudFolderMove!(id, parent), deleteFolder: (id, withPictures) => backend.cloudFolderDelete!(id, withPictures),
          updateTag: (name, change) => backend.cloudTagUpdate!(name, change), deleteTag: (name) => backend.cloudTagDelete!(name),
          limits: currentConfig().limits,
        } : undefined}
        account={cloudAccount} copy={(text) => backend.writeClipboardText(text)}
        open={(url) => { void backend.openUrl(url).catch(fail); }}
        openDocument={async (p) => { await openCloudDocument(p); setLinksOpen(false); }}
        onAccount={() => setAccountOpen(true)} onPlans={() => setPlansOpen(true)} sort={librarySort}
        onOpenPicture={() => { setLinksOpen(false); void pickFile(); }}
        onHow={() => { void backend.openUrl(currentConfig().urls.cloud).catch(fail); }}
        fix={runCloudFix} covered={accountOpen || plansOpen} onClose={() => setLinksOpen(false)} />}
      {plansOpen && cloud && <PlanSheet account={cloudAccount} config={cloudConfig} reload={linksReload} covered={accountOpen}
        billing={async (period, plan) => { await backend.openUrl(await backend.cloudBillingPage!(period, plan)); }}
        onSignIn={() => setAccountOpen(true)} onClose={() => setPlansOpen(false)} />}
      {accountOpen && cloud && <AccountSheet reload={linksReload} account={cloudAccount} config={cloudConfig}
        devices={async () => (backend.cloudDevices ? devicesFromWire(await backend.cloudDevices()) : null)}
        disconnect={(id) => backend.cloudDeviceSignOut!(id)}
        signIn={async (email) => signInStartFromWire(await backend.cloudSignIn!(email, currentLang()))}
        signInStatus={async (request) => signInStatusFromWire(await backend.cloudSignInStatus!(request))}
        signInCode={async (request, code) => codeResultFromWire(await backend.cloudSignInCode!(request, code))}
        cancelSignIn={(request) => backend.cloudSignInCancel!(request)}
        // known to be signed in: the key goes even when the service does not answer
        signOut={async () => { await backend.cloudSignOut!(readAccountCopy() !== null); clearCopy(); }}
        deleteAccount={async () => { await backend.cloudDeleteAccount!(); clearCopy(); }}
        manage={async () => { await backend.openUrl(await backend.cloudBillingPage!(null)); }}
        openWeb={async () => { await backend.openUrl(await backend.cloudWebLink!()); }}
        open={(url) => { void backend.openUrl(url).catch(fail); }}
        onPlans={() => { setAccountOpen(false); setPlansOpen(true); }}
        onLibrary={() => { setAccountOpen(false); setPlansOpen(false); openLibrary(); }}
        onFreeUp={() => { setAccountOpen(false); setPlansOpen(false); openLibrary(undefined, { key: 'size', dir: -1 }); }}
        onChanged={() => setLinksReload((n) => n + 1)} fix={runCloudFix} onClose={() => setAccountOpen(false)} />}
      {firstShare && (
        <FirstShareSheet mode={firstShare.mode} size={firstShare.size} howUrl={currentConfig().urls.cloud}
          preview={() => backend.cloudPreview ? backend.cloudPreview(firstShare.snap.docId, firstShare.snap.annotations, firstShare.snap.crop ?? null, firstShare.snap.pad ?? null) : Promise.reject(new Error('no preview'))}
          strip={async () => (backend.cloudAccount ? accountFromWire(await backend.cloudAccount()).watermark : true)}
          onHow={() => { void backend.openUrl(currentConfig().urls.cloud).catch(fail); }}
          onShare={(m) => firstShare.done(m)} onCancel={() => firstShare.done(null)} />
      )}
      {aboutOpen && <AboutSheet version={APP_VERSION} onOpenUrl={(url) => void backend.openUrl(url).catch(fail)} onFeedback={() => { setAboutOpen(false); support.sendFeedback('praise'); }}
        onReleaseNotes={() => { setAboutOpen(false); support.showReleaseNotes(); }} onClose={() => setAboutOpen(false)} />}
      {platform.ui}
      {dialogs.ui}
    </div>
  );
}
