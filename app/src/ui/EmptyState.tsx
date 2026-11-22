import { useState } from 'react';
import type { CaptureMode, CaptureShortcuts, RecoverySession } from '../lib/types';
import { t } from '../i18n';
import { displayShortcut } from '../lib/shortcuts';
import { formatAccelerator } from '../platform/accelerator';
import { baseName, unsavedDetail, unsavedLabel } from './commands';
import { OpenIcon } from './icons';
import { loadJson, saveJson } from './storage';
import appIcon from '../assets/app-icon.png';
import { CameraIcon, MicIcon } from '../record/StudioIcons';
import { RECORD_AUDIO_KEY, RECORD_CAMERA_KEY } from '../record/studio';
import { CaptureIcon, NewDocIcon, PasteIcon, ScreenCaptureIcon, WindowCaptureIcon } from './platformIcons';

interface Props {
  mac: boolean; recent: string[]; onOpenImage(): void; onOpenPath(path: string): void;
  captureModes?: CaptureMode[]; onCapture?(mode: CaptureMode): void; onPaste?(): void;
  /** Modes that can be recorded as a video, and the recorder (the Image / Video switch picks between capture and recording). */
  videoModes?: CaptureMode[]; onRecord?(mode: CaptureMode): void;
  /** The recorder can take the microphone (the Microphone toggle is only offered then). */
  videoAudio?: boolean;
  /** A blank white page to draw on (no shortcut: ⌘N opens a new window). */
  onNew?(): void;
  /** Configured global capture shortcuts (Tauri accelerators), shown on the capture buttons. */
  captureShortcuts?: CaptureShortcuts;
  /** Unsaved work left by a previous run (crash or forced quit): offered at the top of the recent files, never as a prompt. */
  unsaved?: RecoverySession[]; unsavedBusy?: boolean; onRestoreUnsaved?(id: string | null): void; onDiscardUnsaved?(id: string): void;
  /** The image left open when the app last quit: offered first among the recent files (the app starts blank). */
  lastOpen?: LastOpen | null; onReopenLast?(): void;
}

/** What the start screen shows of the image left open at the last quit. */
export interface LastOpen { path: string; annotations: number; page?: number }

const CAPTURE_BUTTONS = [
  { mode: 'region', label: 'Region', icon: CaptureIcon }, { mode: 'window', label: 'Window', icon: WindowCaptureIcon }, { mode: 'screen', label: 'Screen', icon: ScreenCaptureIcon },
] as const;

/** Whether the start screen buttons show their keyboard shortcut (per-viewer preference). */
export const SHOW_KEYS_KEY = 'skitch.emptyShowShortcuts';
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
/** What the start screen capture buttons take: a picture or a video recording. Per-viewer preference. */
export const CAPTURE_KIND_KEY = 'skitch.emptyCaptureKind';
type CaptureKind = 'image' | 'video';
const isKind = (v: unknown): v is CaptureKind => v === 'image' || v === 'video';

export function EmptyState({ mac, recent, onOpenImage, onOpenPath, captureModes = [], onCapture, videoModes = [], onRecord, videoAudio = false, onPaste, onNew, captureShortcuts, unsaved = [], unsavedBusy = false, onRestoreUnsaved, onDiscardUnsaved, lastOpen, onReopenLast }: Props) {
  const [showKeys, setShowKeys] = useState(() => loadJson(SHOW_KEYS_KEY, true, isBool));
  const toggleKeys = (v: boolean) => { setShowKeys(v); saveJson(SHOW_KEYS_KEY, v); };
  const [kind, setKindState] = useState<CaptureKind>(() => loadJson(CAPTURE_KIND_KEY, 'image', isKind));
  const setKind = (v: CaptureKind) => { setKindState(v); saveJson(CAPTURE_KIND_KEY, v); };
  // the Video side only exists with a recorder
  const video = kind === 'video' && !!onRecord;
  // recording studio options: per-viewer, read again by every record command (usePlatform)
  const [mic, setMic] = useState(() => loadJson(RECORD_AUDIO_KEY, false, isBool));
  const [cam, setCam] = useState(() => loadJson(RECORD_CAMERA_KEY, false, isBool));
  const studioToggles = [
    ...(videoAudio ? [{ key: 'mic', label: 'Microphone', icon: MicIcon, on: mic, set: (v: boolean) => { setMic(v); saveJson(RECORD_AUDIO_KEY, v); } }] : []),
    { key: 'cam', label: 'Camera', icon: CameraIcon, on: cam, set: (v: boolean) => { setCam(v); saveJson(RECORD_CAMERA_KEY, v); } },
  ];
  /** Shortcut badge on a button; also in its tooltip so it stays discoverable when badges are hidden. */
  const key = (s: string) => (showKeys && s ? <kbd>{s}</kbd> : null);
  const tip = (label: string, s: string) => (s ? `${label} (${s})` : label);
  const openKeys = displayShortcut('⌘O', mac), pasteKeys = displayShortcut('⌘V', mac);
  const captures = onCapture ? CAPTURE_BUTTONS.filter((b) => captureModes.includes(b.mode)) : [];
  const actions = [
    { key: 'open', node: <button type="button" className="primary" title={tip(t('Open'), openKeys)} onClick={onOpenImage}><OpenIcon />{t('Open')}{key(openKeys)}</button> },
    ...(onNew ? [{ key: 'new', node: <button type="button" title={t('New')} onClick={onNew}><NewDocIcon />{t('New')}</button> }] : []),
    ...(onPaste ? [{ key: 'paste', node: <button type="button" title={tip(t('Paste'), pasteKeys)} onClick={onPaste}><PasteIcon />{t('Paste')}{key(pasteKeys)}</button> }] : []),
  ];
  const cols = Math.max(actions.length, captures.length);
  // Picking up where the last run stopped is a choice in the recent files, never automatic or a prompt:
  // unsaved work first, then the image that was open (unless that unsaved work already brings it back), then the rest.
  const resume = onRestoreUnsaved ? unsaved : [];
  const last = lastOpen && onReopenLast && !resume.some((s) => s.items.some((i) => i.sourcePath === lastOpen.path)) ? lastOpen : null;
  const plain = recent.filter((p) => p !== last?.path).slice(0, Math.max(2, 5 - (last ? 1 : 0) - resume.length));
  const lastDetail = last ? [
    t('Open when you quit'),
    ...(last.page != null ? [t('Page {n}', { n: last.page + 1 })] : []),
    ...(last.annotations ? [t(last.annotations === 1 ? '{n} annotation' : '{n} annotations', { n: last.annotations })] : []),
  ].join(' · ') : '';
  return (
    <div className="empty-state">
      <div className="empty-card">
        <img className="empty-logo" src={appIcon} alt="" draggable={false} />
        <p className="empty-brand">{t('SkitchCraft')}</p>
        {/* Brand tagline: stays in English in every language, like the product name. */}
        <p className="empty-slogan">Capture. Annotate. Share.</p>
        <h1>{t('Drop an image to start')}</h1>
        {/* One grid for both rows: the action and capture buttons share columns (aligned, centred on the card);
            the capture label sits in the left gutter and the Image/Video switch in the right one. */}
        <div className="empty-grid" style={{ gridTemplateColumns: `var(--gutter) repeat(${cols}, auto) var(--gutter)` }}>
          {actions.map((b, i) => <div key={b.key} className="empty-cell" style={{ gridRow: 1, gridColumn: i + 2 }}>{b.node}</div>)}
          {captures.length > 0 && <>
            <span className="empty-row-label" style={{ gridRow: 2, gridColumn: 1 }} id="empty-capture-label">{t(video ? 'Record' : 'Capture')}</span>
            {captures.map((b, i) => {
              const keys = formatAccelerator(captureShortcuts?.[b.mode], mac);
              // no recorder found: Region and Screen open the setup help (window recording does not exist yet)
              const setupFirst = video && videoModes.length === 0 && b.mode !== 'window';
              const noVideo = video && !setupFirst && !videoModes.includes(b.mode);
              const title = !video ? tip(t(b.label), keys)
                : noVideo ? t('Not available for videos')
                : setupFirst ? t('Set up video recording')
                : t(b.mode === 'screen' ? 'Record the screen' : 'Record a region');
              return (
                <div key={b.mode} className="empty-cell" style={{ gridRow: 2, gridColumn: i + 2 }}>
                  <button type="button" disabled={noVideo} aria-describedby="empty-capture-label"
                    title={title} onClick={() => (video ? onRecord! : onCapture!)(b.mode)}>
                    <b.icon />{t(b.label)}{!video && key(keys)}
                  </button>
                </div>
              );
            })}
            {video && videoModes.length > 0 && studioToggles.map((b, i) => (
              <div key={b.key} className="empty-cell" style={{ gridRow: 3, gridColumn: i + 2 }}>
                <button type="button" className="empty-toggle" aria-pressed={b.on} onClick={() => b.set(!b.on)}><b.icon size={16} />{t(b.label)}</button>
              </div>
            ))}
            {onRecord && (
              <div className="empty-kind" role="radiogroup" aria-label={t('Capture')} style={{ gridRow: 2, gridColumn: cols + 2 }}>
                {(['image', 'video'] as const).map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
                    title={t(k === 'image' ? 'Take a screenshot' : 'Record a video')}>{t(k === 'image' ? 'Image' : 'Video')}</button>
                ))}
              </div>
            )}
          </>}
        </div>
        {(resume.length > 0 || last || plain.length > 0) && (
          <section aria-label={t('Recent files')} className="empty-recent">
            <h2>{t('Recent')}</h2>
            <ul>
              {resume.map((s) => (
                <li key={s.id} className="empty-resume">
                  <button type="button" disabled={unsavedBusy} title={s.items.map((i) => i.sourcePath ?? i.fileName).join('\n')} onClick={() => onRestoreUnsaved!(s.id)}>
                    <span className="name">{unsavedLabel(s)}</span><span className="meta">{t('Unsaved changes')} · {unsavedDetail(s)}</span>
                  </button>
                  {onDiscardUnsaved && (
                    <button type="button" className="empty-forget" disabled={unsavedBusy} aria-label={t('Discard unsaved changes')} title={t('Discard unsaved changes')}
                      onClick={() => onDiscardUnsaved(s.id)}>×</button>
                  )}
                </li>
              ))}
              {last && (
                <li className="empty-resume">
                  <button type="button" title={last.path} onClick={onReopenLast}>
                    <span className="name">{baseName(last.path)}</span><span className="meta">{lastDetail}</span>
                  </button>
                </li>
              )}
              {plain.map((p) => <li key={p}><button type="button" title={p} onClick={() => onOpenPath(p)}>{baseName(p)}</button></li>)}
            </ul>
          </section>
        )}
      </div>
      <label className="empty-keys-toggle">
        <input type="checkbox" checked={showKeys} onChange={(e) => toggleKeys(e.target.checked)} />
        {t('Show shortcuts on buttons')}
      </label>
    </div>
  );
}
