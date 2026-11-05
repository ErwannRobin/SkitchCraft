import { useCallback, useEffect, useRef, useState } from 'react';
import { AnnotationLayer } from './annotate/AnnotationLayer';
import { TOOL_KEYS, type AnnotatorApi, type ToolId } from './annotate/toolState';
import { useAnnotator, type History } from './annotate/useAnnotator';
import { Filmstrip } from './folder/Filmstrip';
import { keyAllowed, ownsArrowKeys, snapshotForExport } from './lib/shortcuts';
import { errorMessage, isTauri, type Backend } from './lib/backend';
import type { EngineStats, FolderListing, ImageSummary } from './lib/types';
import { runSelftest } from './selftest';
import { ImageCanvas, type CanvasHandle } from './viewer/ImageCanvas';
import { StatusBar, loadFormat, saveFormat, type ExportFormat, type ZoomChoice } from './ui/StatusBar';
import { Toasts, useToasts } from './ui/Toasts';
import { TopBar } from './ui/TopBar';
import { ToolPalette } from './ui/ToolPalette';
import { DocIcon } from './ui/icons';

const fmtBytes = (n: number) => (n >= 1073741824 ? `${(n / 1073741824).toFixed(2)} GiB` : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MiB` : `${(n / 1024).toFixed(0)} KiB`);
const params = new URLSearchParams(window.location.search);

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
  const canvas = useRef<CanvasHandle>(null);
  const token = useRef(0);
  const docRef = useRef(doc); docRef.current = doc;
  const listingRef = useRef(listing); listingRef.current = listing;
  const ann = useAnnotator(doc);
  const annot = useRef(ann); annot.current = ann;
  const store = useRef(new Map<string, History>());
  const [annotated, setAnnotated] = useState<ReadonlySet<string>>(new Set());
  const annApi = ann as unknown as AnnotatorApi;
  const fail = useCallback((e: unknown) => { const m = errorMessage(e); setError(m); push('error', m.code, m.message); }, [push]);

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
    if (prev && prev.docId !== summary.docId) backend.closeImage(prev.docId).catch(() => {});
  }, [backend]);

  /** Open a file (and list its folder in parallel). */
  const openFile = useCallback(async (path: string) => {
    const my = ++token.current; const t0 = performance.now(); setBusy(true); setError(null);
    try {
      const lstP = backend.listFolder(path).then((l) => ({ l }), (e: unknown) => ({ e }));
      const summary = await backend.openImage(path);
      if (my !== token.current) return;
      await show(summary, t0);
      const r = await lstP;
      if (my !== token.current) return;
      if ('l' in r) {
        setListing(r.l); setIndex(r.l.selectedIndex);
        if (r.l.selectedIndex != null) preloadAround(r.l, r.l.selectedIndex);
      } else fail(r.e);
    } catch (e) { if (my === token.current) fail(e); } finally { if (my === token.current) setBusy(false); }
  }, [backend, show, preloadAround, fail]);

  const openIndex = useCallback(async (i: number) => {
    const l = listingRef.current; if (!l || i < 0 || i >= l.entries.length) return;
    const my = ++token.current; const t0 = performance.now(); setBusy(true); setError(null); setIndex(i);
    try {
      const summary = await backend.openImage(l.entries[i].path);
      if (my !== token.current) return;
      await show(summary, t0); preloadAround(l, i);
    } catch (e) { if (my === token.current) fail(e); } finally { if (my === token.current) setBusy(false); }
  }, [backend, show, preloadAround, fail]);

  /** Path may be a folder or a file (drag and drop). */
  const openPath = useCallback(async (path: string) => {
    try {
      const l = await backend.listFolder(path);
      if (l.selectedIndex != null) return openFile(path);
      setListing(l); setIndex(null); listingRef.current = l; setStrip(true);
      if (l.entries.length) await openIndex(0);
      else setError({ code: 'invalid', message: 'No supported images in that folder.' });
    } catch (e) { fail(e); }
  }, [backend, openFile, openIndex, fail]);

  const pickFile = useCallback(async () => { try { const p = await backend.pickFile(); if (p) await openFile(p); } catch (e) { fail(e); } }, [backend, openFile, fail]);
  const pickFolder = useCallback(async () => { try { const p = await backend.pickFolder(); if (p) await openPath(p); } catch (e) { fail(e); } }, [backend, openPath, fail]);

  const busyRef = useRef(busy); busyRef.current = busy;
  const exportNow = useCallback(async () => {
    if (busyRef.current) return;
    // snapshot BEFORE any await: the image may change while the save dialog is open
    const snap = snapshotForExport(docRef.current, annot.current as unknown as AnnotatorApi); const d = docRef.current;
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
    const snap = snapshotForExport(docRef.current, annot.current as unknown as AnnotatorApi);
    if (!snap) return;
    try {
      setBusy(true); busyRef.current = true;
      const r = await backend.copyFlattened(snap.docId, snap.annotations, snap.crop);
      push('info', `Copied ${r.width}×${r.height} to the clipboard`, [...r.warnings, r.redactionsVerified ? '' : 'Redactions NOT verified'].filter(Boolean).join('\n'));
    } catch (e) { fail(e); } finally { setBusy(false); busyRef.current = false; }
  }, [backend, fail, push]);

  const closeDoc = useCallback(() => {
    const d = docRef.current; token.current++;
    if (d) backend.closeImage(d.docId).catch(() => {});
    annot.current.restore(null); store.current.clear();
    setDoc(null); setListing(null); setIndex(null); setStrip(false);
  }, [backend]);

  const setZoomChoice = useCallback((z: ZoomChoice) => {
    const c = canvas.current as (CanvasHandle & { zoomToPercent?(p: number): void }) | null; if (!c) return;
    if (z === 'fit') c.fit();
    else if (z === 100) c.actual();
    else if (c.zoomToPercent) c.zoomToPercent(z);
    else { c.actual(); const n = Math.round(Math.log(z / 100) / Math.log(1.25)); for (let i = 0; i < Math.abs(n); i++) c.zoomStep(n > 0 ? 1 : -1); }
  }, []);
  const changeFormat = useCallback((f: ExportFormat) => { setFormat(f); saveFormat(f); }, []);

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
    runSelftest(backend, doc, openMs, canvas.current).catch((e) => reportOpenFailure(errorMessage(e).message));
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

  // keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const a = annot.current as unknown as AnnotatorApi;
      const t = e.target as HTMLElement;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable || t.closest?.('[role=menu]')) return;
      const gate = { isEditing: a.isEditing, busy: busyRef.current, hasTextSelection: !!window.getSelection()?.toString() };
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'o') { e.preventDefault(); e.shiftKey ? pickFolder() : pickFile(); }
      else if (mod && k === 'c' && !e.shiftKey) { if (keyAllowed('copy', gate)) { e.preventDefault(); copyNow(); } }
      else if (mod && k === 's') { e.preventDefault(); if (keyAllowed('export', gate)) exportNow(); }
      else if (mod && k === 'h' && e.shiftKey) { e.preventDefault(); setHud((h) => !h); }
      else if (mod && k === '0') { e.preventDefault(); canvas.current?.fit(); }
      else if (mod && k === '1') { e.preventDefault(); canvas.current?.actual(); }
      else if (mod && (k === '=' || k === '+')) { e.preventDefault(); canvas.current?.zoomStep(1); }
      else if (mod && k === '-') { e.preventDefault(); canvas.current?.zoomStep(-1); }
      else if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? a.redo() : a.undo(); }
      else if (!mod && !e.altKey && (k === 'arrowright' || k === 'arrowleft') && (!keyAllowed('toolOrNav', gate) || ownsArrowKeys(t))) return;
      else if (!mod && !e.altKey && k === 'arrowright' && index != null) { e.preventDefault(); openIndex(index + 1); }
      else if (!mod && !e.altKey && k === 'arrowleft' && index != null) { e.preventDefault(); openIndex(index - 1); }
      else if (!mod && !e.altKey && !e.shiftKey && keyAllowed('toolOrNav', gate)) {
        const tool = (Object.keys(TOOL_KEYS) as ToolId[]).find((id) => TOOL_KEYS[id] === k);
        if (tool) a.setTool(tool);
      }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [index, openIndex, pickFile, pickFolder, copyNow, exportNow]);

  useEffect(() => {
    const set = new Set<string>(store.current.keys());
    if (doc && ann.annotations.length) set.add(doc.path); else if (doc) set.delete(doc.path);
    setAnnotated((o) => (o.size === set.size && [...set].every((p) => o.has(p)) ? o : set));
  }, [doc, ann.annotations]);

  const pct = Math.round(zoom.scale * zoom.dpr * 100);

  return (
    <div className={`app${hud ? ' show-hud' : ''}`}>
      <TopBar docName={doc?.fileName ?? null} mock={backend.isMock} busy={busy} canClear={annApi.annotations.length > 0}
        onOpenImage={pickFile} onOpenFolder={pickFolder} onCopy={copyNow} onExport={exportNow} onClear={annApi.clear} onClose={closeDoc} />

      {error && (
        <div className="banner" role="alert">
          <span><strong>{error.code}</strong>: {error.message}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">Dismiss</button>
        </div>
      )}

      <div className="workspace">
        <ToolPalette annot={annApi} />
        <main className="stage">
          <ImageCanvas
            ref={canvas} doc={doc} backend={backend} annotating={annApi.tool !== 'select'} selecting={annApi.tool === 'select'}
            onToolDown={ann.down} onToolMove={ann.move} onToolUp={ann.up} onToolCancel={ann.cancel}
            onZoom={(scale, dpr, fit) => setZoom((z) => (z.scale === scale && z.dpr === dpr && z.fit === fit ? z : { scale, dpr, fit }))}
            onError={(m) => setError({ code: 'io', message: m })}
          >
            {(view, vp, ctx) => <AnnotationLayer annotator={ann} ctx={ctx} view={view} vp={vp} />}
          </ImageCanvas>
          {!doc && (
            <div className="empty-state">
              <DocIcon /><p>Drop an image here</p><p className="hint">or press <kbd>⌘O</kbd> to open one</p>
            </div>
          )}
          {busy && <div className="busy" role="status">Working…</div>}
          {hud && doc && stats && (
            <div className="hud hud-engine" aria-label="Engine statistics">
              <div>open {openMs?.toFixed(0)} ms{doc.fromCache ? ' (cached)' : ` · engine ${doc.timings.totalMs.toFixed(0)} ms`}</div>
              <div>mem {fmtBytes(stats.residentBytes)}/{fmtBytes(stats.budgetBytes)}</div>
              <div>tiles {stats.tilesServed} @ {stats.avgTileMs.toFixed(1)} ms · thumbs {stats.thumbsServed}</div>
              <div>ICC {doc.iccProfile ?? 'none'} · {fmtBytes(doc.fileSize)}</div>
            </div>
          )}
          <Toasts toasts={toasts} dismiss={dismiss} />
        </main>
      </div>

      {strip && listing && <Filmstrip listing={listing} current={index} backend={backend} onSelect={openIndex} annotated={annotated} />}

      <StatusBar hasDoc={!!doc} pct={pct} fileName={doc?.fileName ?? null} dims={doc ? `${doc.width} × ${doc.height}` : null}
        crop={annApi.crop} onClearCrop={annApi.clearCrop}
        format={format} onFormat={changeFormat} onZoom={setZoomChoice} onExport={exportNow}
        hasFolder={!!listing} filmstrip={strip} onFilmstrip={() => setStrip((s) => !s)} hud={hud} onHud={() => setHud((h) => !h)} />
    </div>
  );
}
