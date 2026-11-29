// The small always-on-top window shown while a screen recording runs (label `rec-bar`), centred just above the recorded area
// (else below it, else inside it at the top): Cancel; Microphone, Sounds, Camera, Fullscreen; elapsed time,
// Record / Pause (a recording starts paused, the user starts it when ready) and Stop. The choices are kept for the next recording. A second row
// (the drawing tools, then how the video shows the pointer)
// of drawing tools, always there (picking a tool draws with it, picking it again stops drawing; with the camera selected,
// colours and size go to its border). Nothing in the first row moves or changes width when the state changes. macOS and Windows keep it out of the recording. The bar is the
// source of truth of the studio (docs/recording-studio.md): the overlay and the camera bubble follow it through events.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { TOOL_KEYS, type ToolStyle } from '../annotate/toolState';
import { t } from '../i18n';
import { isTauri, type Backend } from '../lib/backend';
import { ClearAllIcon, GlyphIcon } from '../ui/icons';
import { SIZE_SCALE_PX, sizeContext, sizeTitle, sizeToolGlyph } from '../ui/sizeGlyphs';
import { toolGlyph } from '../ui/toolGlyphs';
import { formatElapsed } from './elapsed';
import {
  cameraChoices, EV, isDeviceId, itemActive, itemForTool, liveToolForKey, listenStudio, loadCameraDevices, loadToolStyle, nextSize, POINTER_MODES,
  RECORD_AUDIO_KEY, RECORD_CAMERA_DEVICE_KEY, RECORD_CAMERA_KEY, RECORD_MIC_DEVICE_KEY, RECORD_POINTER_KEY, RECORD_SYSTEM_AUDIO_KEY, resizeWindow, sameColor, saveRecordPref, saveToolStyle, sendTo, START_TOOL, styleForItem,
  SWATCHES, TOOL_ITEMS, type Box, type LiveTool, type StudioHello, type StudioKey, type StudioLabel, type ToolItem,
} from './studio';
import { CameraIcon, ChevronDownIcon, FullscreenIcon, MicIcon, PointerIcon, SpeakerIcon, UndoIcon } from './StudioIcons';
import { popupSourceMenu } from './sourceMenu';
import { loadJson, saveJson } from '../ui/storage';
import type { AudioInput, PointerMode } from '../lib/types';

/** The pointer settings' names (the bar's Pointer button shows the current one). */
export const POINTER_LABELS: Record<PointerMode, string> = { normal: 'Normal', big: 'Big', hidden: 'Hidden' };
import { useRecording } from './useRecording';
import './record.css';
import { keyTip, useKeysShown } from '../ui/shortcutHints';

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
  useKeysShown(); // tooltips follow the "Show shortcuts" switch
  const r = useRecording(backend);
  const [tool, setTool] = useState<LiveTool>(START_TOOL);
  const [style, setStyle] = useState<ToolStyle>(loadToolStyle);
  const [drawOn, setDrawOn] = useState(false);
  const [camera, setCamera] = useState(false);
  const [audio, setAudio] = useState(false);
  const [canAudio, setCanAudio] = useState(false);
  /** The microphone and the camera picked in the arrows' menus (null: the default ones). */
  const [micDevice, setMicDevice] = useState<string | null>(null);
  const [camDevice, setCamDevice] = useState<string | null>(() => loadJson(RECORD_CAMERA_DEVICE_KEY, null, isDeviceId));
  const [sysAudio, setSysAudio] = useState(false);
  const [canSysAudio, setCanSysAudio] = useState(false);
  const [pointer, setPointerState] = useState<PointerMode>('normal');
  const [canPointer, setCanPointer] = useState(false);
  /** The recorded area (logical points, global): the bar sits centred above it. */
  const area = useRef<Box | null>(null);
  const [cameraFs, setCameraFs] = useState(false);
  /** The camera bubble is selected (a click on it): the colours and the size apply to its border until a tool is picked. */
  const [camSel, setCamSel] = useState(false);
  /** Fullscreen was asked with the camera off: the bubble goes fullscreen as soon as it says hello. */
  const fullOnHello = useRef(false);
  const live = useRef({ tool, style, drawOn, camSel });
  live.current = { tool, style, drawOn, camSel };
  const root = useRef<HTMLDivElement>(null);

  // initial studio state, and the other windows' events
  useEffect(() => {
    let alive = true;
    const offs: (() => void)[] = [];
    void backend.studioInfo().then((i) => {
      if (!alive || !i) return;
      setCamera(i.camera); setAudio(i.audio); setCanAudio(!!i.canAudio || i.audio); setMicDevice(i.micDevice ?? null);
      setSysAudio(!!i.systemAudio); setCanSysAudio(!!i.canSystemAudio || !!i.systemAudio);
      setPointerState(i.pointer ?? 'normal'); setCanPointer(!!i.canHidePointer);
      area.current = i.area;
    }).catch(() => {});
    void (async () => {
      const list = await Promise.all([
        listenStudio<StudioHello>(EV.hello, ({ label }) => {
          const l = label as StudioLabel;
          // a camera that (re)appears takes the current style; afterwards only while it is selected
          void sendTo(l, EV.style, { tool: live.current.tool, style: live.current.style });
          if (l === 'rec-draw') void sendTo(l, EV.draw, { on: live.current.drawOn });
          if (l === 'rec-camera' && fullOnHello.current) { fullOnHello.current = false; void sendTo(l, EV.cmd, { cmd: 'fullscreen' }); }
        }),
        listenStudio<unknown>(EV.cameraPick, () => setCamSel((v) => !v)),
        listenStudio<unknown>(EV.drawOff, () => { setDrawOn(false); void backend.studioDraw(false).catch(() => {}); }),
        listenStudio<{ fullscreen: boolean }>(EV.cameraState, (p) => setCameraFs(p.fullscreen)),
        // keys pressed in the drawing overlay while drawing: the same shortcuts as here
        listenStudio<StudioKey>(EV.key, (k) => keyRef.current(k)),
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
    // the camera's border keeps its look once shown: it changes only while the camera is selected
    if (live.current.camSel) void sendTo('rec-camera', EV.style, { tool: nextTool, style: nextStyle });
  }, []);
  const setDraw = useCallback((on: boolean) => {
    setDrawOn(on);
    void backend.studioDraw(on).catch(() => {}).then(async () => {
      // the style goes along with every "on", so the overlay never draws with a stale tool
      if (on) await sendTo('rec-draw', EV.style, { tool: live.current.tool, style: live.current.style });
      await sendTo('rec-draw', EV.draw, { on });
    });
  }, [backend]);
  // picking a tool draws with it (and leaves the camera's border alone); the tool in use again stops drawing, so the
  // apps under the overlay take the clicks (no Draw button: D still toggles)
  const pickItem = (item: ToolItem) => {
    if (drawOn && !camSel && itemActive(item, tool, style)) { setDraw(false); return; }
    setCamSel(false); live.current.camSel = false;
    pushStyle(item.tool, styleForItem(item, style));
    if (!drawOn) setDraw(true);
  };
  // each choice also becomes the default of the next recording
  const setMic = (on: boolean) => {
    setAudio(on); saveRecordPref(RECORD_AUDIO_KEY, on);
    void backend.studioAudio(on).catch(() => setAudio(!on));
  };
  const setSys = (on: boolean) => {
    setSysAudio(on); saveRecordPref(RECORD_SYSTEM_AUDIO_KEY, on);
    void backend.studioSystemAudio(on).catch(() => setSysAudio(!on));
  };
  const setPointer = (p: PointerMode) => {
    const old = pointer;
    setPointerState(p); saveJson(RECORD_POINTER_KEY, p);
    void backend.studioPointer(p).catch(() => setPointerState(old));
  };
  const toggleCamera = () => {
    const on = !camera;
    setCamera(on); saveRecordPref(RECORD_CAMERA_KEY, on);
    if (!on) { setCameraFs(false); setCamSel(false); fullOnHello.current = false; }
    // the camera takes the microphone too (it can be turned off again)
    if (on && canAudio && !audio) setMic(true);
    void backend.studioCamera(on).catch(() => setCamera(!on));
  };
  // the arrows next to Microphone and Camera: picking a source also turns it on
  const pickMic = (id: string | null) => {
    setMicDevice(id); saveJson(RECORD_MIC_DEVICE_KEY, id);
    void backend.studioAudioInput(id).catch(() => {});
    if (!audio) setMic(true);
  };
  const micMenu = async (anchor: HTMLElement) => {
    const inputs = await backend.studioAudioInputs().catch((): AudioInput[] => []);
    await popupSourceMenu(anchor, [{ id: null, label: t('System default') }, ...inputs.map((i) => ({ id: i.id, label: i.name }))], micDevice, pickMic);
  };
  const pickCamera = (id: string | null) => {
    setCamDevice(id); saveJson(RECORD_CAMERA_DEVICE_KEY, id);
    // an open bubble switches; a closed one opens with it (it reads the choice when it starts)
    if (camera) void sendTo('rec-camera', EV.cameraDevice, { id }); else toggleCamera();
  };
  const cameraMenu = async (anchor: HTMLElement) => {
    let here: MediaDeviceInfo[] = [];
    try { here = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'); } catch { /* none listed */ }
    const cams = cameraChoices(here, loadCameraDevices(), (n) => t('Camera {n}', { n }));
    await popupSourceMenu(anchor, [{ id: null, label: t('Default camera') }, ...cams], camDevice, pickCamera,
      cams.length ? undefined : t('Turn the camera on once to see the others'));
  };
  const fullscreen = () => {
    if (camera) { void sendTo('rec-camera', EV.cmd, { cmd: 'fullscreen' }); return; }
    // with the camera off, Fullscreen turns it on, full
    fullOnHello.current = true;
    toggleCamera();
  };

  // fit the window to the rows: the content decides the width, 44 points per row; the top-left corner stays put
  useEffect(() => {
    const el = root.current;
    if (!el || !isTauri()) return;
    let last = '';
    // a drag of the bar (the system moves the window): its position is left alone while it lasts
    let pressedAt = 0, movedAt = 0, userMoved = false;
    // once the user has moved the bar, it stays where they put it
    const dragging = () => userMoved || (pressedAt > 0 && Date.now() - Math.max(pressedAt, movedAt) < 500);
    const down = (e: PointerEvent) => { if (e.button === 0) pressedAt = Date.now(); };
    const up = () => { pressedAt = 0; };
    el.addEventListener('pointerdown', down); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    let offMoved: (() => void) | null = null, gone = false;
    void import('@tauri-apps/api/window').then((m) => m.getCurrentWindow().onMoved(() => { movedAt = Date.now(); if (pressedAt > 0) userMoved = true; })).then((f) => { if (gone) f(); else offMoved = f; }).catch(() => {});
    const fit = () => {
      const w = Math.ceil(el.offsetWidth), h = Math.ceil(el.offsetHeight), key = `${w}x${h}`;
      if (!w || !h || key === last) return;
      last = key;
      void resizeWindow(w, h, dragging, area.current).catch(() => {});
    };
    const ro = new ResizeObserver(fit);
    ro.observe(el); fit();
    return () => {
      ro.disconnect(); gone = true; offMoved?.();
      el.removeEventListener('pointerdown', down); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
    };
  }, []);

  // keys while the bar has focus, or forwarded by the drawing overlay: tool keys, D = Draw, ⌘Z / ⇧⌘Z, Space = record / pause
  const onKey = (k: StudioKey): boolean => {
    if (k.mod && !k.alt && k.key === 'z') { void sendTo('rec-draw', EV.cmd, { cmd: k.shift ? 'redo' : 'undo' }); return true; }
    if (k.mod || k.alt) return false;
    if (k.key === 'd') { if (!live.current.drawOn) setCamSel(false); setDraw(!live.current.drawOn); return true; }
    if (k.key === ' ' && !k.fromOverlay) { r.togglePause(); return true; }
    const picked = liveToolForKey(k.key);
    if (!picked) return false;
    const item = itemForTool(picked, live.current.style);
    setCamSel(false); live.current.camSel = false;
    pushStyle(picked, item ? styleForItem(item, live.current.style) : live.current.style);
    if (!live.current.drawOn) setDraw(true);
    return true;
  };
  const keyRef = useRef(onKey); keyRef.current = onKey;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (keyRef.current({ key: e.key.toLowerCase(), mod: e.metaKey || e.ctrlKey, shift: e.shiftKey, alt: e.altKey })) e.preventDefault();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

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
  const ctx = sizeContext(tool, tool === 'pen' ? style.pen : style.shape);
  const sizeLabel = ctx ? sizeTitle(ctx, style.size) : t('Size');
  const toggle = (on: boolean, label: string, icon: ReactNode, onClick: () => void, key?: string, extra = '', tip = keyTip(label, key)) => (
    <button type="button" className={`rec-toggle${extra}`} aria-pressed={on} title={tip} onClick={onClick}>{icon}<span>{label}</span></button>
  );
  // a switch and, at its right, the small arrow of its menu of sources
  const split = (button: ReactNode, label: string, open: (anchor: HTMLElement) => Promise<void>) => (
    <span className="rec-split">
      {button}
      <button type="button" className="rec-source" aria-haspopup="menu" title={label} aria-label={label}
        onClick={(e) => { void open(e.currentTarget).catch(() => {}); }}><ChevronDownIcon /></button>
    </span>
  );
  // the labels take the same room (stacked, one shown), so the button keeps its width
  const recLabel = r.seconds > 0 ? t('Resume') : t('Record');
  const playTitle = paused ? keyTip(recLabel, t('Space')) : keyTip(t('Pause'), t('Space'));
  return (
    <div ref={root} className={`rec-bar${paused ? ' rec-paused' : ''}`} role="toolbar" aria-label={t('Recording')} data-tauri-drag-region>
      <div className="rec-row" data-tauri-drag-region>
        <button type="button" className="rec-discard" title={t('Discard the recording')} onClick={r.discard}><span aria-hidden="true">✕</span>{t('Cancel')}</button>
        <span className="rec-sep" aria-hidden="true" />
        {canAudio && split(toggle(audio, t('Microphone'), <MicIcon />, () => setMic(!audio)), t('Choose the microphone'), micMenu)}
        {canSysAudio && toggle(sysAudio, t('Sounds'), <SpeakerIcon />, () => setSys(!sysAudio), undefined, '',
          t('Sounds: what this computer plays'))}
        {split(toggle(camera, t('Camera'), <CameraIcon />, toggleCamera, undefined, camSel ? ' rec-selected' : '',
          camSel ? t('Camera selected: the colours and the size change its border') : t('Camera')), t('Choose the camera'), cameraMenu)}
        {/* always there and never greyed out: with the camera off it turns the camera on, full */}
        <button type="button" className="rec-icon" aria-pressed={camera && cameraFs} title={t(cameraFs ? 'Exit fullscreen' : 'Fullscreen')} aria-label={t(cameraFs ? 'Exit fullscreen' : 'Fullscreen')}
          onClick={fullscreen}><FullscreenIcon /></button>
        <span className="rec-sep" aria-hidden="true" />
        <span className="record-dot" aria-hidden="true" data-tauri-drag-region />
        <span className="rec-time" data-tauri-drag-region title={t(paused ? 'Paused' : 'Recording')}>{formatElapsed(r.seconds)}</span>
        {r.canPause && (
          <button type="button" className={`rec-play${paused ? ' ready' : ''}`} title={playTitle} aria-label={paused ? recLabel : t('Pause')} onClick={r.togglePause}>
            <span className={paused ? 'rec-resume-icon' : 'rec-pause-icon'} aria-hidden="true" />
            <span className="rec-swap" aria-hidden="true">
              {([t('Record'), t('Resume'), t('Pause')]).map((l) => <span key={l} className={l === (paused ? recLabel : t('Pause')) ? '' : 'off'}>{l}</span>)}
            </span>
          </button>
        )}
        <button type="button" className="rec-stop" onClick={r.stop}>
          <span className="rec-stop-square" aria-hidden="true" />{t('Stop')}
        </button>
      </div>
      {/* the drawing tools are always there (picking one draws with it, picking it again stops drawing) */}
      <div className="rec-row rec-tools" role="group" aria-label={t('Draw')} data-tauri-drag-region>
        {TOOL_ITEMS.map((i) => <ToolButton key={i.id} item={i} active={drawOn && !camSel && itemActive(i, tool, style)} style={style} onPick={pickItem} />)}
        <span className="rec-sep" aria-hidden="true" />
        {SWATCHES.map((s) => (
          <button key={s.name} type="button" className="rec-swatch" aria-pressed={sameColor(s.color, style.color)} title={t(s.name)} aria-label={t(s.name)}
            style={{ background: `rgb(${s.color.r}, ${s.color.g}, ${s.color.b})` }} onClick={() => pushStyle(tool, { ...style, color: s.color })} />
        ))}
        <span className="rec-sep" aria-hidden="true" />
        <button type="button" className="rec-tool rec-size" disabled={!ctx && !camSel} title={sizeLabel} aria-label={sizeLabel}
          onClick={() => pushStyle(tool, { ...style, size: nextSize(style.size) })}>
          <GlyphIcon g={sizeToolGlyph(tool, style.shape, style.pen)} size={SIZE_SCALE_PX[style.size]} />
        </button>
        <span className="rec-sep" aria-hidden="true" />
        <button type="button" className="rec-tool" title={keyTip(t('Undo'), '⌘Z')} aria-label={t('Undo')} onClick={() => void sendTo('rec-draw', EV.cmd, { cmd: 'undo' })}><UndoIcon /></button>
        <button type="button" className="rec-tool" title={t('Clear')} aria-label={t('Clear')} onClick={() => void sendTo('rec-draw', EV.cmd, { cmd: 'clear' })}><ClearAllIcon size={16} /></button>
        {canPointer && (
          <>
            <span className="rec-sep" aria-hidden="true" />
            {/* how the video shows the mouse pointer: one of three, a segmented control (not a switch like the sound and camera) */}
            <div className="rec-pointer" role="radiogroup" aria-label={t('Pointer in the video')} title={t('Pointer in the video')}>
              <PointerIcon size={15} />
              {POINTER_MODES.map((m) => (
                <button key={m} type="button" role="radio" aria-checked={pointer === m} onClick={() => setPointer(m)}>{t(POINTER_LABELS[m])}</button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
