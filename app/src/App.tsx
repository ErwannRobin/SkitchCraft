import { useCallback, useEffect, useRef, useState } from 'react';
import { AnnotationLayer } from './annotate/AnnotationLayer';
import { TOOL_KEYS, type ToolId } from './annotate/toolState';
import { historyDocIds, useAnnotator, type History } from './annotate/useAnnotator';
import { IMAGE_COMMANDS, useImageEdits, type ImageCommand, type Notify } from './edit/useImageEdits';
import { Filmstrip } from './folder/Filmstrip';
import { displayShortcut, isMacPlatform, keyAllowed, ownsArrowKeys, snapshotForExport } from './lib/shortcuts';
import { errorMessage, isTauri, type Backend } from './lib/backend';
import type { EngineStats, FolderListing, ImageSummary } from './lib/types';
import { runSelftest } from './selftest';
import { ImageCanvas, type CanvasHandle } from './viewer/ImageCanvas';
import { buildCommands, type CommandHost, type ImageCmdItem, type WheelMode } from './ui/commands';
import { CommandPalette } from './ui/CommandPalette';
import { ContextMenu, type MenuEntry } from './ui/ContextMenu';
import { EmptyState } from './ui/EmptyState';
import { ShortcutsSheet } from './ui/ShortcutsSheet';
import { StatusBar, loadFormat, saveFormat, type ExportFormat, type ZoomChoice } from './ui/StatusBar';
import { StickerPanel } from './ui/StickerPanel';
import { isStringList, loadJson, pushRecent, saveJson } from './ui/storage';
import { Toasts, useToasts } from './ui/Toasts';
import { TopBar } from './ui/TopBar';
import { ToolPalette } from './ui/ToolPalette';

const fmtBytes = (n: number) => (n >= 1073741824 ? `${(n / 1073741824).toFixed(2)} GiB` : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MiB` : `${(n / 1024).toFixed(0)} KiB`);
const params = new URLSearchParams(window.location.search);
const mac = isMacPlatform();
const RECENT_FILES = 'skitch.recentFiles';
const WHEEL_KEY = 'skitch.wheelMode';
const PANEL_KEY = 'skitch.stickersOpen';
/** A derived document nobody has referenced yet (an edit still being applied) is spared for this long. */
const DERIVED_GRACE_MS = 30_000;

const isWheelMode = (v: unknown): v is WheelMode => v === 'auto' || v === 'zoom' || v === 'pan';
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
type Overlay = { kind: 'palette' } | { kind: 'shortcuts' } | { kind: 'menu'; x: number; y: number; entries: MenuEntry[] } | null;

export default function App({ backend }: { backend: Backend }) {
  const [doc, setDoc] = useState<ImageSummary | null>(null);
  const [listing, setListing] = useState<FolderListing | null>(null);
  const [index, setIndex] = useState<number | null>(null);
  const [format, setFormat] = useState<ExportFormat>(loadFormat);
  const [strip, setStrip] = useState(false);
  const [hud, setHud] = useState(false);
  const { toasts, push, dismiss } = useToasts();
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [stats, setStats] = useState<EngineStats | null>(null);
  const [openMs, setOpenMs] = useState<number | null>(null);
  const [zoom, setZoom] = useState({ scale: 1, dpr: 1, fit: true });
  const [busy, setBusy] = useState(false);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [wheelMode, setWheelModeState] = useState<WheelMode>(() => loadJson(WHEEL_KEY, 'auto', isWheelMode));
  const [stickers, setStickers] = useState<boolean>(() => loadJson(PANEL_KEY, window.innerWidth >= 1000, isBool));
  const [recentFiles, setRecentFiles] = useState<string[]>(() => loadJson(RECENT_FILES, [], isStringList));
  const [fullscreen, setFullscreen] = useState(false);
  const canvas = useRef<CanvasHandle>(null);
  const token = useRef(0);
  const docRef = useRef(doc); docRef.current = doc;
  const listingRef = useRef(listing); listingRef.current = listing;
  const ann = useAnnotator(doc);
  const annot = useRef(ann); annot.current = ann;
  /** Undo histories per NAVIGATION path (the summary path changes after image edits). */
  const store = useRef(new Map<string, History>());
  /** Derived documents reported by the edit flows, closed once nothing references them. */
  const derived = useRef(new Map<number, { born: number }>());
  const [annotated, setAnnotated] = useState<ReadonlySet<string>>(new Set());
  const fail = useCallback((e: unknown) => { const m = errorMessage(e); setError(m); push('error', m.code, m.message); }, [push]);
  const displayDoc = ann.displayDoc;

  const liveDocIds = useCallback(() => {
    const live = new Set<number>(annot.current.referencedDocIds());
    for (const h of store.current.values()) for (const id of historyDocIds(h)) live.add(id);
    return live;
  }, []);
  const isReferenced = useCallback((id: number) => liveDocIds().has(id), [liveDocIds]);
  const sweepDerived = useCallback(() => {
    const live = liveDocIds();
    const now = Date.now();
    for (const [id, info] of derived.current) {
      if (live.has(id)) info.born = now; // referenced: from now on it is closed as soon as it is not
      else if (now - info.born > DERIVED_GRACE_MS || info.born === 0) { derived.current.delete(id); backend.closeImage(id).catch(() => {}); }
    }
  }, [backend, liveDocIds]);
  const onDocCreated = useCallback((s: ImageSummary) => { if (s.docId !== docRef.current?.docId) derived.current.set(s.docId, { born: Date.now() }); }, []);
  const notify = useCallback<Notify>((kind, title, detail, action) => { push(kind, title, detail, action); }, [push]);
  const edits = useImageEdits({ backend, annotator: ann, displayDoc, onDocCreated, notify });
  const editsRef = useRef(edits); editsRef.current = edits;
  /** True (with a toast) while an image edit runs: the document under it must not change. */
  const editBusy = useCallback(() => {
    if (!editsRef.current.busy) return false;
    push('info', 'Finish or cancel the current edit first');
    return true;
  }, [push]);
  const undo = useCallback(() => { if (!editBusy()) annot.current.undo(); }, [editBusy]);
  const redo = useCallback(() => { if (!editBusy()) annot.current.redo(); }, [editBusy]);

  const preloadAround = useCallback((l: FolderListing, i: number) => {
    const paths = [l.entries[i + 1]?.path, l.entries[i - 1]?.path].filter((p): p is string => !!p);
    if (paths.length) backend.preloadImages(paths).catch(() => {});
  }, [backend]);

  const show = useCallback(async (summary: ImageSummary, t0: number) => {
    const prev = docRef.current;
    if (prev) {
      const snap = annot.current.snapshot();
      if (snap.list.length || snap.past.length || snap.future.length || snap.crop) store.current.set(prev.path, snap); else store.current.delete(prev.path);
    }
    setDoc(summary); setOpenMs(performance.now() - t0);
    annot.current.restore(store.current.get(summary.path) ?? null);
    store.current.delete(summary.path); // the annotator owns it now; a stale copy would keep derived docs alive
    if (prev && prev.docId !== summary.docId && !isReferenced(prev.docId)) backend.closeImage(prev.docId).catch(() => {});
  }, [backend, isReferenced]);

  const rememberFile = useCallback((path: string) => {
    setRecentFiles((r) => { const next = pushRecent(r, path, 10); saveJson(RECENT_FILES, next); return next; });
  }, []);

  /** Open a file (and list its folder in parallel). */
  const openFile = useCallback(async (path: string) => {
    if (editBusy()) return;
    const my = ++token.current; const t0 = performance.now(); setBusy(true); setError(null);
    try {
      const lstP = backend.listFolder(path).then((l) => ({ l }), (e: unknown) => ({ e }));
      const summary = await backend.openImage(path);
      if (my !== token.current) return;
      await show(summary, t0); rememberFile(summary.path);
      const r = await lstP;
      if (my !== token.current) return;
      if ('l' in r) {
        setListing(r.l); setIndex(r.l.selectedIndex);
        if (r.l.selectedIndex != null) preloadAround(r.l, r.l.selectedIndex);
      } else fail(r.e);
    } catch (e) { if (my === token.current) fail(e); } finally { if (my === token.current) setBusy(false); }
  }, [backend, show, preloadAround, fail, rememberFile, editBusy]);

  const openIndex = useCallback(async (i: number) => {
    const l = listingRef.current; if (!l || i < 0 || i >= l.entries.length || editBusy()) return;
    const my = ++token.current; const t0 = performance.now(); setBusy(true); setError(null); setIndex(i);
    try {
      const summary = await backend.openImage(l.entries[i].path);
      if (my !== token.current) return;
      await show(summary, t0); preloadAround(l, i);
    } catch (e) { if (my === token.current) fail(e); } finally { if (my === token.current) setBusy(false); }
  }, [backend, show, preloadAround, fail, editBusy]);

  /** Path may be a folder or a file (drag and drop). */
  const openPath = useCallback(async (path: string) => {
    if (editBusy()) return;
    try {
      const l = await backend.listFolder(path);
      if (l.selectedIndex != null) return openFile(path);
      setListing(l); setIndex(null); listingRef.current = l; setStrip(true);
      if (l.entries.length) await openIndex(0);
      else setError({ code: 'invalid', message: 'No supported images in that folder.' });
    } catch (e) { fail(e); }
  }, [backend, openFile, openIndex, fail, editBusy]);

  const pickFile = useCallback(async () => { try { const p = await backend.pickFile(); if (p) await openFile(p); } catch (e) { fail(e); } }, [backend, openFile, fail]);
  const pickFolder = useCallback(async () => { try { const p = await backend.pickFolder(); if (p) await openPath(p); } catch (e) { fail(e); } }, [backend, openPath, fail]);

  const busyRef = useRef(busy); busyRef.current = busy || edits.busy;
  const exportNow = useCallback(async () => {
    if (busyRef.current) return;
    // snapshot BEFORE any await: the image may change while the save dialog is open
    const snap = snapshotForExport(annot.current.displayDoc, annot.current); const d = docRef.current;
    if (!snap || !d) return;
    try {
      const stem = d.fileName.replace(/\.[^.]+$/, '');
      const out = await backend.pickSavePath(`${stem}-annotated.${format}`);
      if (!out) return;
      setBusy(true); busyRef.current = true;
      const r = await backend.exportFlattened(snap.docId, snap.annotations, out, snap.crop);
      push('info', `Exported ${r.width}×${r.height} · ${fmtBytes(r.bytes)}`, [r.outPath, ...r.warnings, r.redactionsVerified ? '' : 'Redactions NOT verified'].filter(Boolean).join('\n'));
    } catch (e) { fail(e); } finally { setBusy(false); busyRef.current = false; }
  }, [backend, fail, format, push]);

  const copyNow = useCallback(async () => {
    if (busyRef.current) return;
    const snap = snapshotForExport(annot.current.displayDoc, annot.current);
    if (!snap) return;
    try {
      setBusy(true); busyRef.current = true;
      const r = await backend.copyFlattened(snap.docId, snap.annotations, snap.crop);
      push('info', `Copied ${r.width}×${r.height} to the clipboard`, [...r.warnings, r.redactionsVerified ? '' : 'Redactions NOT verified'].filter(Boolean).join('\n'));
    } catch (e) { fail(e); } finally { setBusy(false); busyRef.current = false; }
  }, [backend, fail, push]);

  const closeDoc = useCallback(() => {
    const d = docRef.current; token.current++;
    editsRef.current.cancel();
    if (d) backend.closeImage(d.docId).catch(() => {});
    for (const id of derived.current.keys()) backend.closeImage(id).catch(() => {});
    derived.current.clear();
    annot.current.restore(null); store.current.clear();
    setDoc(null); setListing(null); setIndex(null); setStrip(false);
  }, [backend]);

  const setZoomChoice = useCallback((z: ZoomChoice) => {
    const c = canvas.current; if (!c) return;
    if (z === 'fit') c.fit(); else if (z === 100) c.actual(); else c.zoomToPercent(z);
  }, []);
  const changeFormat = useCallback((f: ExportFormat) => { setFormat(f); saveFormat(f); }, []);
  const setWheelMode = useCallback((m: WheelMode) => { setWheelModeState(m); saveJson(WHEEL_KEY, m); }, []);
  const toggleStickers = useCallback(() => setStickers((o) => { saveJson(PANEL_KEY, !o); return !o; }), []);
  const toggleFullscreen = useCallback(() => { backend.toggleFullscreen().then(setFullscreen).catch(fail); }, [backend, fail]);
  const showPalette = useCallback(() => setOverlay((o) => (o?.kind === 'palette' ? null : { kind: 'palette' })), []);
  const showShortcuts = useCallback(() => setOverlay((o) => (o?.kind === 'shortcuts' ? null : { kind: 'shortcuts' })), []);
  const closeOverlay = useCallback(() => setOverlay(null), []);

  // native fullscreen (green button, F11) changes the window size without going through toggleFullscreen
  useEffect(() => {
    const sync = () => setFullscreen(!!document.fullscreenElement || (isTauri() && window.innerWidth === screen.width && window.innerHeight >= screen.height - 1));
    window.addEventListener('resize', sync); return () => window.removeEventListener('resize', sync);
  }, []);

  // drag and drop
  useEffect(() => {
    if (!isTauri()) return;
    let un: (() => void) | undefined; let dead = false;
    import('@tauri-apps/api/webview').then(({ getCurrentWebview }) =>
      getCurrentWebview().onDragDropEvent((e) => { if (e.payload.type === 'drop' && e.payload.paths[0]) openPath(e.payload.paths[0]); }),
    ).then((u) => { if (dead) u(); else un = u; }).catch(fail);
    return () => { dead = true; un?.(); };
  }, [openPath, fail]);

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
    backend.selftestEnabled().catch(() => false)
      .then((en) => { selftestArmed.current = en; return backend.takeInitialPaths(); })
      .then((paths) => { if (paths.length) openPath(paths[0]); else if (selftestArmed.current) reportOpenFailure('no initial path'); })
      .catch(fail);
  }, [backend, openPath, fail, reportOpenFailure]);

  // self-test: once the initial open has produced an ImageSummary, run the probes once
  useEffect(() => {
    if (!doc || !selftestArmed.current || selftestStarted.current) return;
    selftestStarted.current = true;
    runSelftest(backend, annot.current.displayDoc ?? doc, openMs, canvas.current).catch((e) => reportOpenFailure(errorMessage(e).message));
  }, [doc, openMs, backend, reportOpenFailure]);
  useEffect(() => {
    if (error && selftestArmed.current && !selftestStarted.current) reportOpenFailure(`${error.code}: ${error.message}`);
  }, [error, reportOpenFailure]);

  // engine stats
  useEffect(() => {
    let live = true;
    const tick = () => backend.engineStats().then((s) => live && setStats(s)).catch(() => {});
    tick(); const t = setInterval(tick, 2000); return () => { live = false; clearInterval(t); };
  }, [backend]);

  // demo mode
  useEffect(() => {
    if (backend.isMock && params.get('demo')) { openFile('/mock/photos/IMG_0001.jpg'); }
  }, [backend, openFile]);
  useEffect(() => { if (params.get('demo') && doc && ann.annotations.length === 0) ann.addDemo(); }, [doc]);

  // close derived documents nothing references any more (after every history change, and periodically for the grace period)
  useEffect(() => { sweepDerived(); }, [sweepDerived, doc, ann.image, ann.annotations, ann.canUndo, ann.canRedo]);
  useEffect(() => { const t = setInterval(sweepDerived, 10_000); return () => clearInterval(t); }, [sweepDerived]);

  const runImage = useCallback((id: ImageCommand) => editsRef.current.run(id), []);

  // keyboard (bubble phase; modal UI listens in the capture phase and consumes its own keys)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const a = annot.current;
      const t = e.target as HTMLElement;
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'k') { e.preventDefault(); showPalette(); return; }
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable || t.closest?.('[role=menu], [role=dialog]')) return;
      if (overlayRef.current) return;
      const gate = { isEditing: a.isEditing, busy: busyRef.current, hasTextSelection: !!window.getSelection()?.toString() };
      const hasSel = a.selectedIds.length > 0;
      const sel = keyAllowed('selection', gate);
      if (mod) {
        if (e.altKey) return;
        if (k === 'o') { e.preventDefault(); e.shiftKey ? pickFolder() : pickFile(); }
        else if (k === 'c' && !e.shiftKey) { if (keyAllowed('copy', gate)) { e.preventDefault(); copyNow(); } }
        else if (k === 's') { e.preventDefault(); if (keyAllowed('export', gate)) exportNow(); }
        else if (k === 'h' && e.shiftKey) { e.preventDefault(); setHud((h) => !h); }
        else if (k === '0') { e.preventDefault(); canvas.current?.fit(); }
        else if (k === '1') { e.preventDefault(); canvas.current?.actual(); }
        else if (k === '=' || k === '+') { e.preventDefault(); canvas.current?.zoomStep(1); }
        else if (k === '-') { e.preventDefault(); canvas.current?.zoomStep(-1); }
        else if (k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
        else if (k === 'a') { if (sel) { e.preventDefault(); a.selectAll(); } }
        else if (k === 'd') { e.preventDefault(); if (sel && hasSel) a.duplicateSelected(); }
        else if (e.code === 'BracketRight' || e.code === 'BracketLeft') {
          e.preventDefault();
          if (sel && hasSel) a.arrange(e.code === 'BracketRight' ? (e.shiftKey ? 'front' : 'forward') : (e.shiftKey ? 'back' : 'backward'));
        }
        else if (k === 'l' || k === 'r') { e.preventDefault(); if (sel) editsRef.current.run(k === 'l' ? 'rotateLeft' : 'rotateRight'); }
        else if (k === 'enter') { e.preventDefault(); toggleFullscreen(); }
        else if (k === '/') { e.preventDefault(); showShortcuts(); }
        return;
      }
      if (e.altKey) return;
      if (e.key === '?') { e.preventDefault(); showShortcuts(); return; }
      if (e.key === 'Backspace' || e.key === 'Delete') { if (sel && hasSel) { e.preventDefault(); a.deleteSelected(); } return; }
      if (k === 'arrowleft' || k === 'arrowright') {
        // with a selection the annotator owns the arrows (nudge)
        if (!keyAllowed('toolOrNav', gate) || ownsArrowKeys(t) || hasSel || index == null) return;
        e.preventDefault(); openIndex(index + (k === 'arrowright' ? 1 : -1)); return;
      }
      if (e.shiftKey || !keyAllowed('toolOrNav', gate)) return;
      if (k === 'e') { toggleStickers(); return; }
      const tool = (Object.keys(TOOL_KEYS) as ToolId[]).find((id) => TOOL_KEYS[id] === k);
      if (tool && annot.current.displayDoc) a.setTool(tool);
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [index, openIndex, undo, redo, pickFile, pickFolder, copyNow, exportNow, showPalette, showShortcuts, toggleFullscreen, toggleStickers]);

  const overlayRef = useRef(overlay); overlayRef.current = overlay;

  useEffect(() => {
    const set = new Set<string>(store.current.keys());
    if (doc && ann.annotations.length) set.add(doc.path); else if (doc) set.delete(doc.path);
    setAnnotated((o) => (o.size === set.size && [...set].every((p) => o.has(p)) ? o : set));
  }, [doc, ann.annotations]);

  const hasDoc = !!displayDoc;
  const imageItems: ImageCmdItem[] = IMAGE_COMMANDS.map((c) => ({ ...c, reason: hasDoc ? edits.disabledReason(c.id) : 'Open an image first' }));
  const pct = Math.round(zoom.scale * zoom.dpr * 100);
  const hasSelection = ann.selectedIds.length > 0;

  const openContextMenu = useCallback((info: { clientX: number; clientY: number }) => {
    const a = annot.current;
    const none = a.selectedIds.length === 0;
    const picked = a.annotations.filter((x) => a.selectedIds.includes(x.id));
    const selText = picked.length === 1 && picked[0].kind === 'text';
    const bentArrow = picked.some((x) => x.kind === 'arrow' && !!x.via);
    const entries: MenuEntry[] = none ? [
      { label: 'Select all', shortcut: displayShortcut('⌘A', mac), disabled: a.annotations.length ? null : 'No annotations', run: () => a.selectAll() },
      { label: 'Paste', disabled: 'Nothing to paste', run: () => {} },
      { separator: true },
      { label: 'Zoom to fit', shortcut: displayShortcut('⌘0', mac), run: () => canvas.current?.fit() },
      { separator: true },
      { label: 'Rotate image left', shortcut: displayShortcut('⌘L', mac), disabled: editsRef.current.disabledReason('rotateLeft'), run: () => editsRef.current.run('rotateLeft') },
      { label: 'Rotate image right', shortcut: displayShortcut('⌘R', mac), disabled: editsRef.current.disabledReason('rotateRight'), run: () => editsRef.current.run('rotateRight') },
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
  }, []);

  const host: CommandHost = {
    hasDoc, hasSelection, hasAnnotations: ann.annotations.length > 0, hasFolder: !!listing, canUndo: ann.canUndo, canRedo: ann.canRedo, wheelMode, recentFiles,
    setTool: ann.setTool, openImage: pickFile, openFolder: pickFolder, copy: copyNow, exportImage: exportNow, closeImage: closeDoc, openPath,
    undo, redo, clearAnnotations: ann.clear,
    selectAll: ann.selectAll, duplicate: ann.duplicateSelected, deleteSelected: ann.deleteSelected, arrange: ann.arrange, rotateSelected: ann.rotateSelected, resetRotation: ann.resetRotation,
    fit: () => canvas.current?.fit(), actual: () => canvas.current?.actual(), zoomIn: () => canvas.current?.zoomStep(1), zoomOut: () => canvas.current?.zoomStep(-1),
    imageCommands: imageItems, runImage,
    toggleStickers, toggleFilmstrip: () => setStrip((s) => !s), toggleHud: () => setHud((h) => !h), toggleFullscreen, showShortcuts, setWheelMode,
    // P0 completion: wired by the session/platform work (docs/p0-completion.md)
    captureModes: [], save: exportNow, saveAs: exportNow, newWindow: () => {}, closeWindow: () => {}, pasteImage: () => {}, capture: () => {}, openSettings: () => {}, clearRecents: () => {},
  };

  const trafficInset = mac && isTauri() && !fullscreen;

  return (
    <div className={`app${hud ? ' show-hud' : ''}`}>
      <TopBar docName={doc?.fileName ?? null} docPath={doc?.path ?? null} mock={backend.isMock} busy={busy || edits.busy} canClear={ann.annotations.length > 0}
        trafficInset={trafficInset} mac={mac} imageCommands={imageItems} onImageCommand={runImage}
        stickersOpen={stickers} onToggleStickers={toggleStickers}
        onOpenImage={pickFile} onOpenFolder={pickFolder} onCopy={copyNow} onExport={exportNow} onClear={ann.clear} onClose={closeDoc} />

      {error && (
        <div className="banner" role="alert">
          <span><strong>{error.code}</strong>: {error.message}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">Dismiss</button>
        </div>
      )}

      <div className="workspace">
        <ToolPalette annot={ann} />
        <main className="stage">
          <ImageCanvas
            ref={canvas} {...ann.canvasBindings} doc={displayDoc} backend={backend} wheelMode={wheelMode}
            onZoom={(scale, dpr, fit) => setZoom((z) => (z.scale === scale && z.dpr === dpr && z.fit === fit ? z : { scale, dpr, fit }))}
            onError={(m) => setError({ code: 'io', message: m })}
            onViewRotate={(q: 1 | 2 | 3) => edits.rotate(q)} onContextMenu={openContextMenu}
            adjust={edits.preview.adjust} previewRotation={edits.preview.rotation}
          >
            {(view, vp, ctx) => (<><AnnotationLayer annotator={ann} ctx={ctx} view={view} vp={vp} />{edits.overlay(view, vp, ctx)}</>)}
          </ImageCanvas>
          {edits.modeBar && <div className="mode-bar-slot">{edits.modeBar}</div>}
          {edits.progressView}
          {!doc && <EmptyState mac={mac} recent={recentFiles} onOpenImage={pickFile} onOpenPath={openPath} onPalette={showPalette} />}
          {busy && <div className="busy" role="status">Working…</div>}
          {hud && displayDoc && stats && (
            <div className="hud hud-engine" aria-label="Engine statistics">
              <div>open {openMs?.toFixed(0)} ms{displayDoc.fromCache ? ' (cached)' : ` · engine ${displayDoc.timings.totalMs.toFixed(0)} ms`}</div>
              <div>mem {fmtBytes(stats.residentBytes)}/{fmtBytes(stats.budgetBytes)}</div>
              <div>tiles {stats.tilesServed} @ {stats.avgTileMs.toFixed(1)} ms · thumbs {stats.thumbsServed}</div>
              <div>ICC {displayDoc.iccProfile ?? 'none'} · {fmtBytes(displayDoc.fileSize)}</div>
            </div>
          )}
          <Toasts toasts={toasts} dismiss={dismiss} />
        </main>
        <div className={`panel-wrap${stickers ? ' open' : ''}`} inert={!stickers}>
          <StickerPanel annotator={ann} canvas={canvas} hasDoc={hasDoc} onClose={toggleStickers} />
        </div>
      </div>

      {strip && listing && <Filmstrip listing={listing} current={index} backend={backend} onSelect={openIndex} annotated={annotated} />}

      <StatusBar hasDoc={hasDoc} pct={pct} fileName={doc?.fileName ?? null} dims={displayDoc ? `${displayDoc.width} × ${displayDoc.height}` : null}
        crop={ann.crop} onClearCrop={ann.clearCrop} edited={ann.image != null} onShortcuts={showShortcuts}
        format={format} onFormat={changeFormat} onZoom={setZoomChoice} onExport={exportNow}
        hasFolder={!!listing} filmstrip={strip} onFilmstrip={() => setStrip((s) => !s)} hud={hud} onHud={() => setHud((h) => !h)} />

      {overlay?.kind === 'palette' && <CommandPalette commands={buildCommands(host)} mac={mac} onClose={closeOverlay} />}
      {overlay?.kind === 'shortcuts' && <ShortcutsSheet mac={mac} onClose={closeOverlay} />}
      {overlay?.kind === 'menu' && <ContextMenu x={overlay.x} y={overlay.y} entries={overlay.entries} onClose={closeOverlay} />}
    </div>
  );
}
