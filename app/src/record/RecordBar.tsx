// The small always-on-top window shown while a screen recording runs (label `rec-bar`): elapsed time, Camera, Draw, Pause / Resume,
// Discard and Stop; with Draw on, a second row of drawing tools. macOS and Windows keep it out of the recording. The bar is the
// source of truth of the studio (docs/recording-studio.md): the overlay and the camera bubble follow it through events.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { TOOL_KEYS, type ToolStyle } from '../annotate/toolState';
import { t } from '../i18n';
import { isTauri, type Backend } from '../lib/backend';
import { ClearAllIcon, GlyphIcon } from '../ui/icons';
import { SIZE_SCALE_PX, sizeContext, sizeTitle, sizeToolGlyph } from '../ui/sizeGlyphs';
import { PEN_GLYPH, toolGlyph } from '../ui/toolGlyphs';
import { formatElapsed } from './elapsed';
import {
  EV, itemActive, itemForTool, liveToolForKey, listenStudio, loadToolStyle, nextSize, resizeWindow, sameColor, saveToolStyle, sendTo, START_TOOL, styleForItem,
  SWATCHES, TOOL_ITEMS, type LiveTool, type StudioHello, type StudioLabel, type ToolItem,
} from './studio';
import { CameraIcon, FullscreenIcon, MicIcon, UndoIcon } from './StudioIcons';
import { useRecording } from './useRecording';
import './record.css';
import { keyTip } from '../ui/shortcutHints';

const keyLabel = (tool: LiveTool) => TOOL_KEYS[tool].toUpperCase();

function ToolButton({ item, active, style, onPick }: { item: ToolItem; active: boolean; style: ToolStyle; onPick(i: ToolItem): void }) {
  const label = `${t(item.label)} (${keyLabel(item.tool)})`;
  const g = toolGlyph(item.tool, item.patch?.shape ?? style.shape, item.patch?.pen ?? style.pen, style.redact);
  return (
    <button type="button" className="rec-tool" aria-pressed={active} title={label} aria-label={label} onClick={() => onPick(item)}>
      <GlyphIcon g={g} size={18} />
    </button>
  );
}

export function RecordBar({ backend }: { backend: Backend }) {
  const r = useRecording(backend);
  const [tool, setTool] = useState<LiveTool>(START_TOOL);
  const [style, setStyle] = useState<ToolStyle>(loadToolStyle);
  const [drawOn, setDrawOn] = useState(false);
  const [camera, setCamera] = useState(false);
  const [audio, setAudio] = useState(false);
  const [cameraFs, setCameraFs] = useState(false);
  const live = useRef({ tool, style, drawOn });
  live.current = { tool, style, drawOn };
  const root = useRef<HTMLDivElement>(null);

  // initial studio state, and the other windows' events
  useEffect(() => {
    let alive = true;
    const offs: (() => void)[] = [];
    void backend.studioInfo().then((i) => { if (alive && i) { setCamera(i.camera); setAudio(i.audio); } }).catch(() => {});
    void (async () => {
      const list = await Promise.all([
        listenStudio<StudioHello>(EV.hello, ({ label }) => {
          const l = label as StudioLabel;
          void sendTo(l, EV.style, { tool: live.current.tool, style: live.current.style });
          if (l === 'rec-draw') void sendTo(l, EV.draw, { on: live.current.drawOn });
        }),
        listenStudio<unknown>(EV.drawOff, () => { setDrawOn(false); void backend.studioDraw(false).catch(() => {}); }),
        listenStudio<{ fullscreen: boolean }>(EV.cameraState, (p) => setCameraFs(p.fullscreen)),
      ]);
      if (!alive) { list.forEach((f) => f()); return; }
      offs.push(...list);
      // the windows may have said hello before this listener existed: tell them the state now
      for (const l of ['rec-draw', 'rec-camera'] as const) void sendTo(l, EV.style, { tool: live.current.tool, style: live.current.style });
      void sendTo('rec-draw', EV.draw, { on: live.current.drawOn });
    })();
    return () => { alive = false; offs.forEach((f) => f()); };
  }, [backend]);

  const pushStyle = useCallback((nextTool: LiveTool, nextStyle: ToolStyle) => {
    setTool(nextTool); setStyle(nextStyle); saveToolStyle(nextStyle);
    void sendTo('rec-draw', EV.style, { tool: nextTool, style: nextStyle });
    void sendTo('rec-camera', EV.style, { tool: nextTool, style: nextStyle });
  }, []);
  const setDraw = useCallback((on: boolean) => {
    setDrawOn(on);
    void backend.studioDraw(on).catch(() => {}).then(async () => {
      // the style goes along with every "on", so the overlay never draws with a stale tool
      if (on) await sendTo('rec-draw', EV.style, { tool: live.current.tool, style: live.current.style });
      await sendTo('rec-draw', EV.draw, { on });
    });
  }, [backend]);
  const pickItem = (item: ToolItem) => { pushStyle(item.tool, styleForItem(item, style)); };
  const toggleCamera = () => {
    const on = !camera;
    setCamera(on);
    if (!on) setCameraFs(false);
    void backend.studioCamera(on).catch(() => setCamera(!on));
  };

  // fit the window to the rows: the content decides the width, 44 points per row; the top-left corner stays put
  useEffect(() => {
    const el = root.current;
    if (!el || !isTauri()) return;
    let last = '';
    // a drag of the bar (the system moves the window): its position is left alone while it lasts
    let pressedAt = 0, movedAt = 0;
    const dragging = () => pressedAt > 0 && Date.now() - Math.max(pressedAt, movedAt) < 500;
    const down = (e: PointerEvent) => { if (e.button === 0) pressedAt = Date.now(); };
    const up = () => { pressedAt = 0; };
    el.addEventListener('pointerdown', down); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    let offMoved: (() => void) | null = null, gone = false;
    void import('@tauri-apps/api/window').then((m) => m.getCurrentWindow().onMoved(() => { movedAt = Date.now(); })).then((f) => { if (gone) f(); else offMoved = f; }).catch(() => {});
    const fit = () => {
      const w = Math.ceil(el.offsetWidth), h = Math.ceil(el.offsetHeight), key = `${w}x${h}`;
      if (!w || !h || key === last) return;
      last = key;
      void resizeWindow(w, h, dragging).catch(() => {});
    };
    const ro = new ResizeObserver(fit);
    ro.observe(el); fit();
    return () => {
      ro.disconnect(); gone = true; offMoved?.();
      el.removeEventListener('pointerdown', down); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
    };
  }, []);

  // keys while the bar has focus: tool keys, D = Draw, ⌘Z / ⇧⌘Z
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        void sendTo('rec-draw', EV.cmd, { cmd: e.shiftKey ? 'redo' : 'undo' });
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const k = e.key.toLowerCase();
      if (k === 'd') { e.preventDefault(); setDraw(!live.current.drawOn); return; }
      const picked = liveToolForKey(k);
      if (!picked) return;
      e.preventDefault();
      const item = itemForTool(picked, live.current.style);
      pushStyle(picked, item ? styleForItem(item, live.current.style) : live.current.style);
      if (!live.current.drawOn) setDraw(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pushStyle, setDraw]);

  if (r.phase === 'stopping') {
    return (
      <div ref={root} className="rec-bar rec-bar-stopping" role="status" aria-live="polite" data-tauri-drag-region>
        <div className="rec-row" data-tauri-drag-region>
          <span className="rec-spinner" aria-hidden="true" />
          <span className="rec-time" data-tauri-drag-region>{t('Stopping recording…')}</span>
        </div>
      </div>
    );
  }
  const paused = r.phase === 'paused' || r.phase === 'pausing';
  const busy = r.phase === 'pausing' || r.phase === 'resuming';
  const ctx = sizeContext(tool, tool === 'pen' ? style.pen : style.shape);
  const sizeLabel = ctx ? sizeTitle(ctx, style.size) : t('Size');
  const toggle = (on: boolean, label: string, icon: ReactNode, onClick: () => void, key?: string) => (
    <button type="button" className="rec-toggle" aria-pressed={on} title={keyTip(label, key)} onClick={onClick}>{icon}<span>{label}</span></button>
  );
  return (
    <div ref={root} className={`rec-bar${paused ? ' rec-paused' : ''}`} role="toolbar" aria-label={t('Recording')} data-tauri-drag-region>
      <div className="rec-row" data-tauri-drag-region>
        <span className="record-dot" aria-hidden="true" data-tauri-drag-region />
        <span className="rec-time" data-tauri-drag-region>
          {formatElapsed(r.seconds)}
          {r.phase !== 'recording' && <small className="rec-phase">{t(r.phase === 'paused' ? 'Paused' : r.phase === 'pausing' ? 'Pausing…' : 'Resuming…')}</small>}
        </span>
        {audio && <span className="rec-mic" role="img" title={t('Recording with the microphone')} aria-label={t('Recording with the microphone')}><MicIcon /></span>}
        {toggle(camera, t('Camera'), <CameraIcon />, toggleCamera)}
        {camera && (
          <button type="button" className="rec-icon" aria-pressed={cameraFs} title={t(cameraFs ? 'Exit fullscreen' : 'Fullscreen')} aria-label={t(cameraFs ? 'Exit fullscreen' : 'Fullscreen')}
            onClick={() => void sendTo('rec-camera', EV.cmd, { cmd: 'fullscreen' })}><FullscreenIcon /></button>
        )}
        {toggle(drawOn, t('Draw'), <GlyphIcon g={PEN_GLYPH.pen} size={16} />, () => setDraw(!drawOn), 'D')}
        <button type="button" className="rec-discard" title={t('Discard')} aria-label={t('Discard')} onClick={r.discard}>✕</button>
        {r.canPause && (
          <button type="button" className="rec-pause" disabled={busy} title={t(paused ? 'Resume' : 'Pause')} aria-label={t(paused ? 'Resume' : 'Pause')} onClick={r.togglePause}>
            <span className={paused ? 'rec-resume-icon' : 'rec-pause-icon'} aria-hidden="true" />
          </button>
        )}
        <button type="button" className="rec-stop" onClick={r.stop}>
          <span className="rec-stop-square" aria-hidden="true" />{t('Stop')}
        </button>
      </div>
      {drawOn && (
        <div className="rec-row rec-tools" role="group" aria-label={t('Draw')} data-tauri-drag-region>
          {TOOL_ITEMS.map((i) => <ToolButton key={i.id} item={i} active={itemActive(i, tool, style)} style={style} onPick={pickItem} />)}
          <span className="rec-sep" aria-hidden="true" />
          {SWATCHES.map((s) => (
            <button key={s.name} type="button" className="rec-swatch" aria-pressed={sameColor(s.color, style.color)} title={t(s.name)} aria-label={t(s.name)}
              style={{ background: `rgb(${s.color.r}, ${s.color.g}, ${s.color.b})` }} onClick={() => pushStyle(tool, { ...style, color: s.color })} />
          ))}
          <span className="rec-sep" aria-hidden="true" />
          <button type="button" className="rec-tool rec-size" disabled={!ctx} title={sizeLabel} aria-label={sizeLabel}
            onClick={() => pushStyle(tool, { ...style, size: nextSize(style.size) })}>
            <GlyphIcon g={sizeToolGlyph(tool, style.shape, style.pen)} size={SIZE_SCALE_PX[style.size]} />
          </button>
          <span className="rec-sep" aria-hidden="true" />
          <button type="button" className="rec-tool" title={keyTip(t('Undo'), '⌘Z')} aria-label={t('Undo')} onClick={() => void sendTo('rec-draw', EV.cmd, { cmd: 'undo' })}><UndoIcon /></button>
          <button type="button" className="rec-tool" title={t('Clear')} aria-label={t('Clear')} onClick={() => void sendTo('rec-draw', EV.cmd, { cmd: 'clear' })}><ClearAllIcon size={16} /></button>
        </div>
      )}
    </div>
  );
}
