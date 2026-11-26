import { useState } from 'react';
import type { RecoverySession } from '../lib/types';
import { t } from '../i18n';
import { displayShortcut } from '../lib/shortcuts';
import { baseName, unsavedDetail, unsavedLabel } from './commands';
import { OpenIcon } from './icons';
import { loadJson, saveJson } from './storage';
import { keyTip, useKeysShown } from './shortcutHints';
import appIcon from '../assets/app-icon.png';
import { CameraIcon, MicIcon, SpeakerIcon } from '../record/StudioIcons';
import { askMediaAccess, RECORD_AUDIO_KEY, RECORD_CAMERA_KEY, RECORD_SYSTEM_AUDIO_KEY } from '../record/studio';
import { NewDocIcon, PasteIcon } from './platformIcons';
import { useAdvanced } from './advancedMode';

interface Props {
  mac: boolean; recent: string[]; onOpenImage(): void; onOpenPath(path: string): void;
  onPaste?(): void;
  /** Screen recording is offered (the Camera / Microphone switches show in advanced mode). */
  canRecord?: boolean;
  /** The recorder can take the microphone (the Microphone toggle is only offered then). */
  videoAudio?: boolean;
  /** The recorder can take the computer's own sound (the Computer sound toggle is only offered then). */
  videoSystemAudio?: boolean;
  /** A blank white page to draw on (no shortcut: ⌘N opens a new window). */
  onNew?(): void;
  /** Unsaved work left by a previous run (crash or forced quit): offered at the top of the recent files, never as a prompt. */
  unsaved?: RecoverySession[]; unsavedBusy?: boolean; onRestoreUnsaved?(id: string | null): void; onDiscardUnsaved?(id: string): void;
  /** The image left open when the app last quit: offered first among the recent files (the app starts blank). */
  lastOpen?: LastOpen | null; onReopenLast?(): void;
  /** Forgets the recent files and the image left open (advanced mode; unsaved work stays until discarded). */
  onClearRecent?(): void;
}

/** What the start screen shows of the image left open at the last quit. */
export interface LastOpen { path: string; annotations: number; page?: number }

const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const TOGGLE_TIPS: Record<string, string> = {
  cam: 'Show your camera in screen recordings', mic: 'Record your voice in screen recordings',
  sys: 'Record what this computer plays (videos, calls, apps) in screen recordings',
};

export function EmptyState({ mac, recent, onOpenImage, onOpenPath, canRecord = false, videoAudio = false, videoSystemAudio = false, onPaste, onNew, unsaved = [], unsavedBusy = false, onRestoreUnsaved, onDiscardUnsaved, lastOpen, onReopenLast, onClearRecent }: Props) {
  // key badges: advanced mode with "Show shortcuts" on (the switch is in the status bar)
  const showKeys = useKeysShown();
  // the recording switches and Clear of the recent files are advanced options
  const [advanced] = useAdvanced();
  // recording studio options: per-viewer, read again by every record command (usePlatform)
  const [mic, setMicState] = useState(() => videoAudio && loadJson(RECORD_AUDIO_KEY, false, isBool));
  const [cam, setCamState] = useState(() => loadJson(RECORD_CAMERA_KEY, false, isBool));
  const [sys, setSysState] = useState(() => videoSystemAudio && loadJson(RECORD_SYSTEM_AUDIO_KEY, false, isBool));
  // the computer's sound needs no permission of its own (macOS: the Screen Recording one)
  const setSys = (v: boolean) => { setSysState(v); saveJson(RECORD_SYSTEM_AUDIO_KEY, v); };
  const [refused, setRefused] = useState<('camera' | 'audio')[]>([]);
  const ask = (o: { camera: boolean; audio: boolean }) => { void askMediaAccess(o).then((r) => setRefused((old) => [...old.filter((k) => !(k === 'camera' ? o.camera : o.audio)), ...r])); };
  const setMic = (v: boolean) => { setMicState(v); saveJson(RECORD_AUDIO_KEY, v); if (v) ask({ camera: false, audio: true }); };
  // turning the camera on takes the microphone too (it can be turned off again)
  const setCam = (v: boolean) => {
    setCamState(v); saveJson(RECORD_CAMERA_KEY, v);
    const withMic = v && videoAudio && !mic;
    if (withMic) { setMicState(true); saveJson(RECORD_AUDIO_KEY, true); }
    if (v) ask({ camera: true, audio: withMic });
  };
  const studioToggles = [
    { key: 'cam', label: 'Camera', icon: CameraIcon, on: cam, set: setCam, refused: refused.includes('camera') },
    ...(videoAudio ? [{ key: 'mic', label: 'Microphone', icon: MicIcon, on: mic, set: setMic, refused: refused.includes('audio') }] : []),
    ...(videoSystemAudio ? [{ key: 'sys', label: 'Computer sound', icon: SpeakerIcon, on: sys, set: setSys, refused: false }] : []),
  ];
  /** Shortcut badge on a button, and in its tooltip, only while shortcut hints are shown. */
  const key = (s: string) => (showKeys && s ? <kbd>{s}</kbd> : null);
  const tip = keyTip;
  const openKeys = displayShortcut('⌘O', mac), pasteKeys = displayShortcut('⌘V', mac);
  const actions = [
    { key: 'open', node: <button type="button" className="primary" aria-label={t('Open')} title={tip(t('Open pictures or a folder'), openKeys)} onClick={onOpenImage}><OpenIcon /><span>{t('Open')}</span>{key(openKeys)}</button> },
    ...(onNew ? [{ key: 'new', node: <button type="button" aria-label={t('New')} title={t('New')} onClick={onNew}><NewDocIcon /><span>{t('New')}</span></button> }] : []),
    ...(onPaste ? [{ key: 'paste', node: <button type="button" aria-label={t('Paste')} title={tip(t('Paste'), pasteKeys)} onClick={onPaste}><PasteIcon /><span>{t('Paste')}</span>{key(pasteKeys)}</button> }] : []),
  ];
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
        <div className="empty-actions-row">
          {actions.map((b) => <div key={b.key} className="empty-cell">{b.node}</div>)}
        </div>
        {/* capture and record are in the top bar; here only the options a screen recording takes */}
        {canRecord && advanced && (
          <div className="empty-studio" role="group" aria-label={t('Screen recording options')}>
            {studioToggles.map((b) => (
              <button key={b.key} type="button" role="switch" className="empty-toggle" aria-checked={b.on} onClick={() => b.set(!b.on)}
                title={b.refused ? t('Access refused: allow it in the system settings') : t(TOGGLE_TIPS[b.key])}>
                <b.icon size={16} /><span>{t(b.label)}</span><span className="adv-knob" aria-hidden="true" />{b.refused && <span className="empty-refused" aria-hidden="true">!</span>}
              </button>
            ))}
          </div>
        )}
        {(resume.length > 0 || last || plain.length > 0) && (
          <section aria-label={t('Recent files')} className="empty-recent">
            <div className="empty-recent-head">
              <h2>{t('Recent')}</h2>
              {advanced && onClearRecent && (last || plain.length > 0) && (
                <button type="button" className="empty-clear" title={t('Clear recent files')} aria-label={t('Clear recent files')} onClick={onClearRecent}>{t('Clear')}</button>
              )}
            </div>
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
    </div>
  );
}
