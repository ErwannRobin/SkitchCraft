import { useCallback, useEffect, useRef, useState } from 'react';
import { AnnotationLayer } from './annotate/AnnotationLayer';
import { TOOLS, useAnnotator, type History } from './annotate/useAnnotator';
import { Filmstrip } from './folder/Filmstrip';
import { errorMessage, isTauri, type Backend } from './lib/backend';
import type { EngineStats, ExportReport, FolderListing, ImageSummary } from './lib/types';
import { runSelftest } from './selftest';
import { ImageCanvas, type CanvasHandle } from './viewer/ImageCanvas';

const fmtBytes = (n: number) => (n >= 1073741824 ? `${(n / 1073741824).toFixed(2)} GiB` : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MiB` : `${(n / 1024).toFixed(0)} KiB`);
const params = new URLSearchParams(window.location.search);

export default function App({ backend }: { backend: Backend }) {
  const [doc, setDoc] = useState<ImageSummary | null>(null);
  const [listing, setListing] = useState<FolderListing | null>(null);
  const [index, setIndex] = useState<number | null>(null);
  const [mode, setMode] = useState<'view' | 'annotate'>('view');
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [toast, setToast] = useState<ExportReport | null>(null);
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
  const fail = useCallback((e: unknown) => setError(errorMessage(e)), []);

  const preloadAround = useCallback((l: FolderListing, i: number) => {
    const paths = [l.entries[i + 1]?.path, l.entries[i - 1]?.path].filter((p): p is string => !!p);
    if (paths.length) backend.preloadImages(paths).catch(() => {});
  }, [backend]);

  const show = useCallback(async (summary: ImageSummary, t0: number) => {
    const prev = docRef.current;
    if (prev) {
      const snap = annot.current.snapshot();
      if (snap.list.length || snap.past.length || snap.future.length) store.current.set(prev.path, snap); else store.current.delete(prev.path);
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
      setListing(l); setIndex(null); listingRef.current = l;
      if (l.entries.length) await openIndex(0);
      else setError({ code: 'invalid', message: 'No supported images in that folder.' });
    } catch (e) { fail(e); }
  }, [backend, openFile, openIndex, fail]);

  const pickFile = useCallback(async () => { try { const p = await backend.pickFile(); if (p) await openFile(p); } catch (e) { fail(e); } }, [backend, openFile, fail]);
  const pickFolder = useCallback(async () => { try { const p = await backend.pickFolder(); if (p) await openPath(p); } catch (e) { fail(e); } }, [backend, openPath, fail]);

  const exportNow = useCallback(async () => {
    const d = docRef.current; if (!d) return;
    try {
      const stem = d.fileName.replace(/\.[^.]+$/, '');
      const out = await backend.pickSavePath(`${stem}-annotated.png`);
      if (!out) return;
      setBusy(true);
      setToast(await backend.exportFlattened(d.docId, annot.current.annotations, out));
    } catch (e) { fail(e); } finally { setBusy(false); }
  }, [backend, fail]);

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

  // toast auto-dismiss
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 15000); return () => clearTimeout(t); }, [toast]);

  // demo mode
  useEffect(() => {
    if (backend.isMock && params.get('demo')) { setMode('annotate'); openFile('/mock/photos/IMG_0001.jpg'); }
  }, [backend, openFile]);
  useEffect(() => { if (params.get('demo') && doc && ann.annotations.length === 0) ann.addDemo(); }, [doc]);

  // keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key;
      if (mod && k === 'o') { e.preventDefault(); e.shiftKey ? pickFolder() : pickFile(); }
      else if (mod && k === '0') { e.preventDefault(); canvas.current?.fit(); }
      else if (mod && k === '1') { e.preventDefault(); canvas.current?.actual(); }
      else if (mod && (k === '=' || k === '+')) { e.preventDefault(); canvas.current?.zoomStep(1); }
      else if (mod && k === '-') { e.preventDefault(); canvas.current?.zoomStep(-1); }
      else if (mod && k.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? annot.current.redo() : annot.current.undo(); }
      else if (!mod && k === 'ArrowRight' && index != null) { e.preventDefault(); openIndex(index + 1); }
      else if (!mod && k === 'ArrowLeft' && index != null) { e.preventDefault(); openIndex(index - 1); }
      else if (!mod && !e.altKey && mode === 'annotate') {
        const tool = TOOLS.find((x) => x.key.toLowerCase() === k.toLowerCase());
        if (tool) annot.current.setTool(tool.id);
      }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [index, mode, openIndex, pickFile, pickFolder]);

  useEffect(() => {
    const set = new Set<string>(store.current.keys());
    if (doc && ann.annotations.length) set.add(doc.path); else if (doc) set.delete(doc.path);
    setAnnotated((o) => (o.size === set.size && [...set].every((p) => o.has(p)) ? o : set));
  }, [doc, ann.annotations]);

  const textSize = doc ? Math.max(16, Math.round(Math.min(doc.width, doc.height) / 40)) : 16;
  const annotating = mode === 'annotate';
  const pct = Math.round(zoom.scale * zoom.dpr * 100);

  return (
    <div className="app">
      <header className="topbar" role="toolbar" aria-label="Main toolbar">
        <div className="group">
          <button onClick={pickFile} title="Open file (Ctrl/Cmd+O)" aria-label="Open file">Open file</button>
          <button onClick={pickFolder} title="Open folder (Shift+Ctrl/Cmd+O)" aria-label="Open folder">Open folder</button>
        </div>
        <div className="group seg" role="group" aria-label="Mode">
          <button aria-pressed={!annotating} onClick={() => setMode('view')} title="View mode: drag to pan">View</button>
          <button aria-pressed={annotating} onClick={() => setMode('annotate')} title="Annotate mode: hold Space to pan">Annotate</button>
        </div>
        {annotating && (
          <div className="group seg" role="group" aria-label="Annotation tools">
            {TOOLS.map((t) => (
              <button key={t.id} aria-pressed={ann.tool === t.id} onClick={() => ann.setTool(t.id)} title={`${t.label} (${t.key})`} aria-label={t.label}>{t.label.split(' ')[0]}</button>
            ))}
            <button onClick={ann.undo} disabled={!ann.canUndo} title="Undo (Ctrl/Cmd+Z)" aria-label="Undo">Undo</button>
            <button onClick={ann.redo} disabled={!ann.canRedo} title="Redo (Shift+Ctrl/Cmd+Z)" aria-label="Redo">Redo</button>
          </div>
        )}
        <div className="group">
          <button onClick={() => canvas.current?.fit()} disabled={!doc} title="Fit (Ctrl/Cmd+0)" aria-label="Fit to window">Fit</button>
          <button onClick={() => canvas.current?.actual()} disabled={!doc} title="100% (Ctrl/Cmd+1)" aria-label="Actual size">100%</button>
          <button onClick={() => canvas.current?.zoomStep(-1)} disabled={!doc} title="Zoom out (Ctrl/Cmd+-)" aria-label="Zoom out">−</button>
          <button onClick={() => canvas.current?.zoomStep(1)} disabled={!doc} title="Zoom in (Ctrl/Cmd+=)" aria-label="Zoom in">+</button>
        </div>
        <div className="group">
          <button onClick={ann.addDemo} disabled={!doc} title="Add one of every annotation kind" aria-label="Demo annotations">Demo annotations</button>
          <button className="primary" onClick={exportNow} disabled={!doc || busy} title="Export flattened PNG/JPEG" aria-label="Export">Export</button>
        </div>
        {backend.isMock && <span className="badge" title="No Tauri backend detected: synthetic image and folder">MOCK</span>}
      </header>

      {error && (
        <div className="banner" role="alert">
          <span><strong>{error.code}</strong>: {error.message}</span>
          <button onClick={() => setError(null)} aria-label="Dismiss error">Dismiss</button>
        </div>
      )}

      <main className="stage">
        <ImageCanvas
          ref={canvas} doc={doc} backend={backend} annotating={annotating}
          onToolDown={ann.down} onToolMove={ann.move} onToolUp={ann.up} onToolCancel={ann.cancel}
          onZoom={(scale, dpr, fit) => setZoom((z) => (z.scale === scale && z.dpr === dpr && z.fit === fit ? z : { scale, dpr, fit }))}
          onError={(m) => setError({ code: 'io', message: m })}
        >
          {(view, vp) => (
            <AnnotationLayer annotations={ann.annotations} draft={ann.draft} view={view} vp={vp} textAt={ann.textAt} textSize={textSize}
              onTextCommit={ann.commitText} onTextCancel={ann.cancelText} />
          )}
        </ImageCanvas>
        {busy && <div className="busy" role="status">Working…</div>}
        {toast && (
          <div className="toast" role="status">
            <div>
              <strong>Exported</strong> {toast.width}×{toast.height} · {fmtBytes(toast.bytes)}<br />
              render {toast.renderMs.toFixed(0)} ms · encode {toast.encodeMs.toFixed(0)} ms · redactions {toast.redactionsVerified ? 'verified' : 'NOT verified'}<br />
              <small>{toast.outPath}</small>
              {toast.warnings.map((w, i) => <div key={i}><small>⚠ {w}</small></div>)}
            </div>
            <button onClick={() => setToast(null)} aria-label="Dismiss export report">×</button>
          </div>
        )}
      </main>

      {listing && <Filmstrip listing={listing} current={index} backend={backend} onSelect={openIndex} annotated={annotated} />}

      <footer className="statusbar" aria-live="off">
        <span>{doc ? `${pct}%${zoom.fit ? ' (fit)' : ''}` : '—'}</span>
        {doc && <>
          <span>{doc.width}×{doc.height}</span>
          <span>{doc.format.toUpperCase()} · {fmtBytes(doc.fileSize)}</span>
          <span>ICC {doc.iccProfile ?? 'none'}{doc.colorConverted ? '→sRGB' : ''} · orient {doc.exifOrientation}</span>
          <span title="UI round trip / engine total (decode, orient, colour, pyramid)">
            open {openMs?.toFixed(0)} ms{doc.fromCache ? ' (cached)' : ` · engine ${doc.timings.totalMs.toFixed(0)} ms (dec ${doc.timings.decodeMs.toFixed(0)}, pyr ${doc.timings.pyramidMs.toFixed(0)})`}
          </span>
        </>}
        <span className="spacer" />
        {stats && <span title="engine_stats">mem {fmtBytes(stats.residentBytes)}/{fmtBytes(stats.budgetBytes)} · tiles {stats.tilesServed} @ {stats.avgTileMs.toFixed(1)} ms · thumbs {stats.thumbsServed} @ {stats.avgThumbMs.toFixed(1)} ms</span>}
        {listing && <span>{index != null ? index + 1 : '–'}/{listing.entries.length}</span>}
      </footer>
    </div>
  );
}
