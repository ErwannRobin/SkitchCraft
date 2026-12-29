// The small always-on-top window shown while a screen recording runs (label `rec-bar`), centered just above the recorded area
// (else below it, else inside it at the top): Cancel (a round ✕ at the top left); Microphone, Sounds, Camera, Fullscreen; elapsed time,
// Record / Pause (a recording starts paused, the user starts it when ready) and Stop. The choices are kept for the next recording. A second row
// (the mode: Annotate or Use apps, then the drawing tools, then how the video shows the pointer; rectangle / ellipse,
// pen / highlighter / smart draw and the emoji share a button whose small arrow opens a popup with the choices, the emoji's a picker;
// advanced mode adds the other shapes and the fills to the shapes' popup, the stamps and the Draft style)
// of drawing tools, always there (picking a tool draws with it, picking it again stops drawing; with the camera selected,
// colors and size go to its border; with drawings selected, the size button shows and changes theirs). Nothing in the first row moves or changes width when the state changes. macOS and Windows keep it out of the recording. The bar is the
// source of truth of the studio (docs/recording-studio.md): the overlay and the camera bubble follow it through events.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { STAMPS, TOOL_KEYS, shapeFillPatch, sizeVariant, type ShapeFill, type StampId, type ToolStyle } from '../annotate/toolState';
import { t } from '../i18n';
import { isTauri, type Backend } from '../lib/backend';
import { emojiInfo } from '../lib/emoji';
import { emojiImage } from '../lib/nativeEmoji';
import { ClearAllIcon, GlyphIcon } from '../ui/icons';
import { EMOJI_GLYPH, SIZE_SCALE_PX, sizeContext, sizeSubject, sizeTitle, sizeToolGlyph } from '../ui/sizeGlyphs';
import { FILL_GLYPH, PEN_GLYPH, STAMP_GLYPH, STYLE_GLYPH, toolGlyph } from '../ui/toolGlyphs';
import { isAdvanced, useAdvanced } from '../ui/advancedMode';
import { ShapeChoices } from '../annotate/ShapeSuggestions';
import { EmojiPicker } from './EmojiPicker';
import { formatElapsed } from './elapsed';
import {
  cameraChoices, EV, groupHasMenu, groupItem, growForPopup, isDeviceId, itemActive, itemForTool, LIVE_EMOJI_KEY, LIVE_FILLS, LIVE_STAMP_KEY, liveFill, liveToolForKey, listenStudio, loadCameraDevices, loadFade,
  loadLiveEmoji, loadLiveStamp, loadToolStyle, nextSize, POINTER_MODES, RECORD_AUDIO_KEY, RECORD_CAMERA_DEVICE_KEY, RECORD_CAMERA_KEY, RECORD_FADE_KEY, RECORD_MIC_DEVICE_KEY, RECORD_POINTER_KEY,
  RECORD_SYSTEM_AUDIO_KEY, resizeWindow, sameColor, saveRecordPref, saveToolStyle, sendTo, shrinkAfterPopup, STAMP_IDS, START_TOOL, studioDrawShortcut, styleForFill, styleForItem, SWATCHES, toolGroups,
  type Box, type LiveTool, type Placing, type StudioHello, type StudioKey, type StudioLabel, type StudioSelection, type StudioShapePick, type StudioShapes, type StudioStyle, type ToolGroup, type ToolItem,
} from './studio';
import { CameraIcon, ChevronDownIcon, FadeIcon, FullscreenIcon, MicIcon, PointerHiddenIcon, PointerIcon, SpeakerIcon, UndoIcon } from './StudioIcons';
import { popupSourceMenu } from './sourceMenu';
import { loadJson, saveJson } from '../ui/storage';
import type { AudioInput, PointerMode } from '../lib/types';

/** The pointer settings' names (the bar's Pointer button shows the current one). */
export const POINTER_LABELS: Record<PointerMode, string> = { normal: 'Normal', big: 'Big', hidden: 'Hidden' };
import { useRecording } from './useRecording';
import './record.css';
import { keyTip, useKeysShown } from '../ui/shortcutHints';

/** What the other windows get of the tool. */
const stylePayload = (l: { tool: LiveTool; style: ToolStyle; emoji: string; stamp: StampId; placing: Placing }): StudioStyle =>
  ({ tool: l.tool, style: l.style, emoji: l.emoji, ...(l.placing === 'stamp' ? { stamp: l.stamp } : {}) });
/** The tool's name with its key, if it has one. */
const toolLabel = (item: ToolItem) => (TOOL_KEYS[item.tool] ? `${t(item.label)} (${TOOL_KEYS[item.tool].toUpperCase()})` : t(item.label));
/** The popup of the shapes a smart drawing can become (no tool group has this id). */
const SHAPES_POP = 'shapes';
const emojiName = (id: string) => t(emojiInfo(id)?.name ?? 'Emoji');

/** An emoji as the canvas draws it (the platform's own emoji, else the bundled art). */
const EmojiFace = ({ id }: { id: string }) => {
  const src = emojiImage(id);
  return src ? <img className="rec-emoji" src={src} alt="" draggable={false} /> : <GlyphIcon g={EMOJI_GLYPH} size={18} />;
};

/** A stamp's disc: its color and its symbol. */
const StampFace = ({ id }: { id: StampId }) => {
  const { color: c, symbol } = STAMPS[id];
  return <span className="stamp-disc" style={{ '--stamp': `rgb(${c.r}, ${c.g}, ${c.b})` } as CSSProperties} aria-hidden="true"><GlyphIcon g={STAMP_GLYPH[symbol]} size={11} /></span>;
};

function ToolFace({ item, style, emoji, stamp }: { item: ToolItem; style: ToolStyle; emoji: string; stamp: StampId }) {
  if (item.places === 'stamp') return <StampFace id={stamp} />;
  if (item.tool === 'stamp') return <EmojiFace id={emoji} />;
  return <GlyphIcon g={toolGlyph(item.tool, item.patch?.shape ?? style.shape, item.patch?.pen ?? style.pen, style.redact)} size={18} />;
}

/** A button of row 2: the group's current tool; a group with choices has a small arrow that opens them in a popup. */
function GroupButton({ group, item, active, open, style, emoji, stamp, onPick, onMenu }: {
  group: ToolGroup; item: ToolItem; active: boolean; open: boolean; style: ToolStyle; emoji: string; stamp: StampId; onPick(i: ToolItem): void; onMenu(g: ToolGroup, anchor: HTMLElement): void;
}) {
  const label = item.places === 'stamp' ? `${t('Stamp')}: ${t(STAMPS[stamp].label)}` : item.places ? `${t('Emoji')}: ${emojiName(emoji)}` : toolLabel(item);
  const tool = (
    <button type="button" className="rec-tool" aria-pressed={active} title={label} aria-label={label} onClick={() => onPick(item)}>
      <ToolFace item={item} style={style} emoji={emoji} stamp={stamp} />
    </button>
  );
  if (!groupHasMenu(group)) return tool;
  return (
    <span className="rec-group">
      {tool}
      <button type="button" className="rec-more" aria-haspopup="dialog" aria-expanded={open} title={t('More choices')} aria-label={`${t('More choices')}: ${t(item.label)}`}
        onClick={(e) => onMenu(group, e.currentTarget)}><ChevronDownIcon size={11} /></button>
    </span>
  );
}

export function RecordBar({ backend }: { backend: Backend }) {
  useKeysShown(); // tooltips follow the "Show shortcuts" switch
  const r = useRecording(backend);
  const [tool, setTool] = useState<LiveTool>(START_TOOL);
  const [style, setStyle] = useState<ToolStyle>(loadToolStyle);
  /** The emoji the emoji tool places. */
  const [emoji, setEmoji] = useState(loadLiveEmoji);
  /** The stamp the stamp button places, and which of the two the stamp tool places now. */
  const [stamp, setStamp] = useState(loadLiveStamp);
  const [placing, setPlacing] = useState<Placing>('emoji');
  const [advanced] = useAdvanced();
  const groups = toolGroups(advanced);
  const [drawOn, setDrawOn] = useState(false);
  /** New drawings fade out by themselves. */
  const [fade, setFadeState] = useState(loadFade);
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
  /** The recorded area (logical points, global): the bar sits centered above it. */
  const area = useRef<Box | null>(null);
  const [cameraFs, setCameraFs] = useState(false);
  /** The camera bubble is selected (a click on it): the colors and the size apply to its border until a tool is picked. */
  const [camSel, setCamSel] = useState(false);
  /** The drawings selected in the overlay: the size button shows and changes theirs. */
  const [selItem, setSelItem] = useState<StudioSelection | null>(null);
  /** The popup of a tool's choices: the group, where it opens (left, under its arrow) and whether it is above the bar. */
  const [pop, setPop] = useState<{ group: string; left: number } | null>(null);
  const [popUp, setPopUp] = useState(false);
  const popEl = useRef<HTMLDivElement>(null);
  /** The shapes the smart drawing brought back by an undo can become (the overlay sends them): a popup under Undo. */
  const [shapes, setShapes] = useState<StudioShapes['matches']>(null);
  const undoBtn = useRef<HTMLButtonElement>(null);
  /** Room the window took for the popup, to give back when it closes (null: the window is the bar alone). */
  const popRoom = useRef<{ up: boolean; h: number; bar: { w: number; h: number } } | null>(null);
  /** The window's resizes for the popup run one after the other (closing one popup and opening another). */
  const winQueue = useRef<Promise<void>>(Promise.resolve());
  /** Fullscreen was asked with the camera off: the bubble goes fullscreen as soon as it says hello. */
  const fullOnHello = useRef(false);
  const live = useRef({ tool, style, drawOn, camSel, emoji, stamp, placing, fade });
  live.current = { tool, style, drawOn, camSel, emoji, stamp, placing, fade };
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
          void sendTo(l, EV.style, stylePayload(live.current));
          if (l === 'rec-draw' || l === 'rec-ui') void sendTo(l, EV.draw, { on: live.current.drawOn });
          if (l === 'rec-draw') void sendTo(l, EV.fade, { on: live.current.fade });
          // the camera's selection shows in rec-ui: either one (re)appearing asks the camera where it is
          if (l === 'rec-camera' || l === 'rec-ui') void sendTo('rec-camera', EV.cameraSelected, { on: live.current.camSel });
          if (l === 'rec-camera' && fullOnHello.current) { fullOnHello.current = false; void sendTo(l, EV.cmd, { cmd: 'fullscreen' }); }
        }),
        listenStudio<unknown>(EV.cameraPick, () => setCamSel((v) => !v)),
        listenStudio<unknown>(EV.drawOff, () => { setDrawOn(false); void backend.studioDraw(false).catch(() => {}); }),
        listenStudio<{ fullscreen: boolean }>(EV.cameraState, (p) => setCameraFs(p.fullscreen)),
        // keys pressed in the drawing overlay while drawing: the same shortcuts as here
        listenStudio<StudioKey>(EV.key, (k) => keyRef.current(k)),
        listenStudio<StudioSelection | null>(EV.selection, (p) => setSelItem(p ?? null)),
        listenStudio<StudioShapes>(EV.shapes, ({ matches }) => {
          setShapes(matches);
          if (matches) setPop({ group: SHAPES_POP, left: Math.max(0, (undoBtn.current?.getBoundingClientRect().left ?? 0) - 6) });
          else setPop((p) => (p?.group === SHAPES_POP ? null : p));
        }),
        // the global shortcut, from any app: the same switch as D
        listenStudio<unknown>(EV.toggleDraw, () => keyRef.current({ key: 'd', mod: false, shift: false, alt: false })),
      ]);
      if (!alive) { list.forEach((f) => f()); return; }
      offs.push(...list);
      // the windows may have said hello before this listener existed: tell them the state now
      for (const l of ['rec-draw', 'rec-camera'] as const) void sendTo(l, EV.style, stylePayload(live.current));
      for (const l of ['rec-draw', 'rec-ui'] as const) void sendTo(l, EV.draw, { on: live.current.drawOn });
      void sendTo('rec-draw', EV.fade, { on: live.current.fade });
    })();
    return () => { alive = false; offs.forEach((f) => f()); };
  }, [backend]);

  const pushStyle = useCallback((nextTool: LiveTool, nextStyle: ToolStyle) => {
    setTool(nextTool); setStyle(nextStyle); saveToolStyle(nextStyle);
    const p = stylePayload({ ...live.current, tool: nextTool, style: nextStyle });
    void sendTo('rec-draw', EV.style, p);
    // the camera's border keeps its look once shown: it changes only while the camera is selected
    if (live.current.camSel) void sendTo('rec-camera', EV.style, p);
  }, []);
  const setDraw = useCallback((on: boolean) => {
    setDrawOn(on);
    void backend.studioDraw(on).catch(() => {}).then(async () => {
      // the style goes along with every "on", so the overlay never draws with a stale tool
      if (on) await sendTo('rec-draw', EV.style, stylePayload(live.current));
      await sendTo('rec-draw', EV.draw, { on });
    });
  }, [backend]);
  // rec-ui frames the area while drawing is on; the camera shows its selection there while selected
  useEffect(() => { void sendTo('rec-ui', EV.draw, { on: drawOn }); if (!drawOn) setSelItem(null); }, [drawOn]);
  useEffect(() => { void sendTo('rec-camera', EV.cameraSelected, { on: camSel }); }, [camSel]);
  // the emoji and the stamps share the stamp tool: it places what was picked last
  const place = (item: ToolItem) => { if (item.places) { setPlacing(item.places); live.current.placing = item.places; } };
  // picking a tool draws with it (and leaves the camera's border alone); the tool in use again stops drawing, so the
  // apps under the overlay take the clicks (no Draw button: D still toggles)
  const pickItem = (item: ToolItem) => {
    if (drawOn && !camSel && itemActive(item, tool, style, placing)) { setDraw(false); return; }
    setCamSel(false); live.current.camSel = false;
    place(item);
    pushStyle(item.tool, styleForItem(item, style));
    if (!drawOn) setDraw(true);
  };
  // a choice of a tool's popup: draws with it (even when it is already the tool) and closes the popup
  const pickChoice = (item: ToolItem) => {
    setPop(null);
    setCamSel(false); live.current.camSel = false;
    place(item);
    pushStyle(item.tool, styleForItem(item, live.current.style));
    if (!live.current.drawOn) setDraw(true);
  };
  const pickEmoji = (item: ToolItem, id: string) => { setEmoji(id); live.current.emoji = id; saveJson(LIVE_EMOJI_KEY, id); pickChoice(item); };
  const pickStamp = (item: ToolItem, id: StampId) => { setStamp(id); live.current.stamp = id; saveJson(LIVE_STAMP_KEY, id); pickChoice(item); };
  // a fill goes to the selected drawings and leaves the tool alone (another tool would unselect them), else the shapes are drawn with it
  const pickFill = (g: ToolGroup, fill: ShapeFill) => {
    setPop(null);
    setCamSel(false); live.current.camSel = false;
    const l = live.current;
    if (selItem) pushStyle(l.tool, { ...l.style, ...shapeFillPatch(fill) });
    else pushStyle('shape', styleForFill(g, fill, l.tool, l.style));
    if (!l.drawOn) setDraw(true);
  };
  const openChoices = (g: ToolGroup, anchor: HTMLElement) => {
    const left = Math.max(0, anchor.getBoundingClientRect().left - 6);
    setPop((p) => (p?.group === g.id ? null : { group: g.id, left }));
  };
  const pickShape = (shape: StudioShapePick['shape']) => { setShapes(null); void sendTo('rec-draw', EV.shapePick, { shape }); };
  // the popup of shapes was closed without a choice: the overlay stops offering them too
  const shapesOpen = pop?.group === SHAPES_POP;
  useEffect(() => { if (!shapesOpen && shapes) pickShape(null); }, [shapesOpen, shapes]);
  // each choice also becomes the default of the next recording
  const setMic = (on: boolean) => {
    setAudio(on); saveRecordPref(RECORD_AUDIO_KEY, on);
    void backend.studioAudio(on).catch(() => setAudio(!on));
  };
  const setSys = (on: boolean) => {
    setSysAudio(on); saveRecordPref(RECORD_SYSTEM_AUDIO_KEY, on);
    void backend.studioSystemAudio(on).catch(() => setSysAudio(!on));
  };
  const setFade = (on: boolean) => {
    setFadeState(on); saveRecordPref(RECORD_FADE_KEY, on);
    void sendTo('rec-draw', EV.fade, { on });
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
      // the popup sized the window: the bar keeps its place until it closes
      if (popRoom.current) return;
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
    const item = itemForTool(picked, live.current.style, toolGroups(isAdvanced()));
    setCamSel(false); live.current.camSel = false;
    pushStyle(picked, item ? styleForItem(item, live.current.style) : live.current.style);
    if (!live.current.drawOn) setDraw(true);
    return true;
  };
  const keyRef = useRef(onKey); keyRef.current = onKey;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && popRoom.current) { e.preventDefault(); setPop(null); return; }
      // typing in the emoji search is not a tool key
      if (e.repeat || e.target instanceof HTMLInputElement) return;
      if (keyRef.current({ key: e.key.toLowerCase(), mod: e.metaKey || e.ctrlKey, shift: e.shiftKey, alt: e.altKey })) e.preventDefault();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  // the popup needs room: the window grows under the bar (above it at the bottom of the screen) while it is open, and gives
  // the room back when it closes; a press outside the popup or the window losing the focus closes it
  useLayoutEffect(() => {
    const bar = root.current, el = popEl.current;
    if (!pop || !bar || !el) return;
    const room = { up: false, h: el.offsetHeight + 8, bar: { w: bar.offsetWidth, h: bar.offsetHeight } };
    popRoom.current = room;
    let gone = false;
    winQueue.current = winQueue.current.then(() => growForPopup(room.bar, pop.left + el.offsetWidth, room.h))
      .then((up) => { room.up = up; if (!gone) setPopUp(up); }).catch(() => {});
    const close = () => setPop(null);
    const down = (e: PointerEvent) => { if (!(e.target as Element).closest('.rec-pop, .rec-more')) close(); };
    window.addEventListener('pointerdown', down); window.addEventListener('blur', close);
    return () => {
      gone = true;
      window.removeEventListener('pointerdown', down); window.removeEventListener('blur', close);
      popRoom.current = null; setPopUp(false);
      winQueue.current = winQueue.current.then(() => shrinkAfterPopup(room.bar, room.up, room.h)).catch(() => {});
    };
  }, [pop]);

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
  const placesEmoji = tool === 'stamp' && placing === 'emoji';
  // the selected drawings' size (they change with it), else the tool's
  const ctx = selItem ? sizeContext('select', undefined, sizeSubject(selItem.item))
    : placesEmoji ? sizeContext('select', undefined, 'emoji') : sizeContext(tool, sizeVariant(tool, style));
  const shownSize = selItem?.size ?? style.size;
  const sizeLabel = ctx ? sizeTitle(ctx, shownSize) : t('Size');
  const sizeGlyph = selItem ? sizeToolGlyph('select', style.shape, style.pen, selItem.item) : placesEmoji ? EMOJI_GLYPH : sizeToolGlyph(tool, style.shape, style.pen);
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

  const popGroup = pop && groups.find((g) => g.id === pop.group);
  const popTop = popUp ? 0 : null;
  return (
    <>
    <div ref={root} className={`rec-bar${paused ? ' rec-paused' : ''}`} data-mode={drawOn ? 'draw' : 'apps'} role="toolbar" aria-label={t('Recording')}
      style={popUp && popRoom.current ? { top: popRoom.current.h } : undefined} data-tauri-drag-region>
      <div className="rec-row" data-tauri-drag-region>
        <button type="button" className="rec-discard" title={t('Discard the recording')} aria-label={t('Discard the recording')} onClick={r.discard}>
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 1.5l7 7M8.5 1.5l-7 7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
        </button>
        {canAudio && split(toggle(audio, t('Microphone'), <MicIcon />, () => setMic(!audio)), t('Choose the microphone'), micMenu)}
        {canSysAudio && toggle(sysAudio, t('Sounds'), <SpeakerIcon />, () => setSys(!sysAudio), undefined, '',
          t('Sounds: what this computer plays'))}
        {split(toggle(camera, t('Camera'), <CameraIcon />, toggleCamera, undefined, '',
          camSel ? t('Camera selected: the colors and the size change its border') : t('Camera')), t('Choose the camera'), cameraMenu)}
        {/* always there and never grayed out: with the camera off it turns the camera on, full */}
        <button type="button" className="rec-icon" aria-pressed={camera && cameraFs} title={t(cameraFs ? 'Exit fullscreen' : 'Fullscreen')} aria-label={t(cameraFs ? 'Exit fullscreen' : 'Fullscreen')}
          onClick={fullscreen}><FullscreenIcon /></button>
        {/* the time, Record and Stop sit at the right end of the bar */}
        <span className="rec-spacer" aria-hidden="true" data-tauri-drag-region />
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
        {/* the mode, plain to see: drawing on the screen, or using the apps under the drawings */}
        <div className="rec-mode" role="radiogroup" aria-label={t('Draw')}>
          {/* the tooltips always give the global shortcut: it is how to come back from another app */}
          <button type="button" role="radio" aria-checked={drawOn} title={`${t('Annotate')} (D, ${studioDrawShortcut()})`} aria-label={t('Annotate')}
            onClick={() => { if (!drawOn) { setCamSel(false); setDraw(true); } }}><GlyphIcon g={PEN_GLYPH.pen} size={16} /></button>
          <button type="button" role="radio" aria-checked={!drawOn} title={`${t('Use apps')} (Esc, ${studioDrawShortcut()})`} aria-label={t('Use apps')}
            onClick={() => { if (drawOn) setDraw(false); }}><PointerIcon size={16} /></button>
        </div>
        <span className="rec-sep" aria-hidden="true" />
        {groups.map((g) => {
          const item = groupItem(g, tool, style);
          return <GroupButton key={g.id} group={g} item={item} active={drawOn && !camSel && itemActive(item, tool, style, placing)} open={pop?.group === g.id}
            style={style} emoji={emoji} stamp={stamp} onPick={pickItem} onMenu={openChoices} />;
        })}
        <span className="rec-sep" aria-hidden="true" />
        {SWATCHES.map((s) => (
          <button key={s.name} type="button" className="rec-swatch" aria-pressed={sameColor(s.color, style.color)} title={t(s.name)} aria-label={t(s.name)}
            style={{ background: `rgb(${s.color.r}, ${s.color.g}, ${s.color.b})` }} onClick={() => pushStyle(tool, { ...style, color: s.color })} />
        ))}
        <span className="rec-sep" aria-hidden="true" />
        <button type="button" className="rec-tool rec-size" disabled={!ctx && !camSel} title={sizeLabel} aria-label={sizeLabel}
          onClick={() => pushStyle(tool, { ...style, size: nextSize(shownSize) })}>
          <GlyphIcon g={sizeGlyph} size={SIZE_SCALE_PX[shownSize]} />
        </button>
        {advanced && (
          <button type="button" className="rec-tool rec-style" aria-pressed={style.draft} title={`${t('Style')}: ${t(style.draft ? 'Draft' : 'Clean')}`} aria-label={`${t('Style')}: ${t('Draft')}`}
            onClick={() => pushStyle(tool, { ...style, draft: !style.draft })}><GlyphIcon g={STYLE_GLYPH.draft} size={18} /></button>
        )}
        <span className="rec-sep" aria-hidden="true" />
        <button ref={undoBtn} type="button" className="rec-tool" title={keyTip(t('Undo'), '⌘Z')} aria-label={t('Undo')} onClick={() => void sendTo('rec-draw', EV.cmd, { cmd: 'undo' })}><UndoIcon /></button>
        <button type="button" className="rec-tool" title={t('Clear')} aria-label={t('Clear')} onClick={() => void sendTo('rec-draw', EV.cmd, { cmd: 'clear' })}><ClearAllIcon size={16} /></button>
        <button type="button" className="rec-tool rec-fade" aria-pressed={fade} title={t('Fade out: new drawings disappear by themselves')} aria-label={t('Fade out')} onClick={() => setFade(!fade)}><FadeIcon size={18} /></button>
        {canPointer && (
          <>
            <span className="rec-sep" aria-hidden="true" />
            {/* how the video shows the mouse pointer: one of three, a segmented control (not a switch like the sound and camera) */}
            <div className="rec-pointer" role="radiogroup" aria-label={t('Pointer in the video')} title={t('Pointer in the video')}>
              {POINTER_MODES.map((m) => (
                <button key={m} type="button" role="radio" aria-checked={pointer === m} title={`${t('Pointer in the video')}: ${t(POINTER_LABELS[m])}`}
                  aria-label={t(POINTER_LABELS[m])} onClick={() => setPointer(m)}>
                  {m === 'hidden' ? <PointerHiddenIcon size={15} /> : <PointerIcon size={m === 'big' ? 20 : 13} />}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
    {shapesOpen && shapes && (
      <div ref={popEl} className="rec-pop rec-shapes" role="dialog" aria-label={t('Similar shapes')} style={{ left: pop!.left, top: popTop ?? (root.current?.offsetHeight ?? 88) + 8 }}>
        <ShapeChoices matches={shapes} onPick={(s) => { pickShape(s); setPop(null); }} />
      </div>
    )}
    {popGroup && (
      <div ref={popEl} className="rec-pop" role="dialog" aria-label={t('More choices')}
        style={{ left: pop!.left, ...(popTop === 0 ? { top: 0 } : { top: (root.current?.offsetHeight ?? 88) + 8 }) }}>
        {popGroup.id === 'emoji'
          ? <EmojiPicker current={emoji} onPick={(id) => pickEmoji(popGroup.items[0], id)} />
          : popGroup.id === 'stamp' ? (
            <div className="rec-stamps">
              {STAMP_IDS.map((id) => (
                <button key={id} type="button" className="rec-stamp" aria-pressed={id === stamp} onClick={() => pickStamp(popGroup.items[0], id)}><StampFace id={id} />{t(STAMPS[id].label)}</button>
              ))}
            </div>
          ) : (
            <>
            <div className="rec-pop-row">
              {popGroup.items.map((i) => (
                <button key={i.id} type="button" className="rec-tool" aria-pressed={itemActive(i, tool, style)} title={toolLabel(i)} aria-label={toolLabel(i)}
                  onClick={() => pickChoice(i)}><ToolFace item={i} style={style} emoji={emoji} stamp={stamp} /></button>
              ))}
            </div>
            {popGroup.fills && (
              <div className="rec-pop-row rec-fills" role="group" aria-label={t('Fill')}>
                {LIVE_FILLS.map((f) => (
                  <button key={f.id} type="button" className="rec-tool" aria-pressed={liveFill(style) === f.id} title={t(f.label)} aria-label={t(f.label)}
                    onClick={() => pickFill(popGroup, f.id)}><GlyphIcon g={FILL_GLYPH[f.id]} size={18} /></button>
                ))}
              </div>
            )}
            </>
          )}
      </div>
    )}
    </>
  );
}
