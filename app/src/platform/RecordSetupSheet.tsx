// Help for installing the screen recording tools (ffmpeg on Windows and X11, wf-recorder + slurp on Wayland), shown
// when a recording is asked for and the tools are missing; with `kind: 'capture'`, the same for the screenshot tool
// Linux captures with (spectacle, gnome-screenshot, grim + slurp, maim…).
import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { errorMessage, type Backend } from '../lib/backend';
import type { RecordSetup } from '../lib/types';
import { CloseIcon } from '../ui/icons';
import { useModal } from '../ui/useModal';
import './platform.css';

interface Props {
  backend: Backend;
  /** What is set up: video recording (default) or screenshots. */
  kind?: 'record' | 'capture';
  /** Reads the capabilities again; true when recording now works. */
  onCheckAgain(): Promise<boolean>;
  /** Starts the recording (or takes the screenshot) that was asked for. */
  onStart(): void;
  onClose(): void;
}

type Phase = { kind: 'loading' } | { kind: 'help'; note?: 'still' | 'failed'; detail?: string } | { kind: 'installing' } | { kind: 'ready' };

const TEXT = {
  record: {
    title: 'Set up video recording', ready: 'Video recording is ready.', start: 'Start recording',
    none: 'Screen recording is not available on this computer',
    needs: 'To record videos, SkitchCraft needs {tools}. It is free, but it is not installed on this computer.',
  },
  capture: {
    title: 'Set up screenshots', ready: 'Screenshots are ready.', start: 'Take screenshot',
    none: 'Screenshots are not available on this computer',
    needs: 'To take screenshots, SkitchCraft needs {tools}. It is free, but it is not installed on this computer.',
  },
} as const;

export function RecordSetupSheet({ backend, kind = 'record', onCheckAgain, onStart, onClose }: Props) {
  const text = TEXT[kind];
  const root = useRef<HTMLDivElement>(null);
  const [setup, setSetup] = useState<RecordSetup | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [copied, setCopied] = useState(false);
  const [checking, setChecking] = useState(false);
  useModal(root, onClose);
  useEffect(() => {
    let live = true;
    void (kind === 'capture' ? backend.captureSetup() : backend.recordSetup())
      .then((s) => { if (live) { setSetup(s); setPhase({ kind: 'help' }); } })
      .catch(() => { if (live) { setSetup({ missing: [], command: null, canInstall: false, downloadUrl: null, blocked: false }); setPhase({ kind: 'help' }); } });
    return () => { live = false; };
  }, [backend, kind]);

  const check = async () => {
    setChecking(true);
    try { setPhase((await onCheckAgain()) ? { kind: 'ready' } : { kind: 'help', note: 'still' }); } finally { setChecking(false); }
  };
  const install = async () => {
    setPhase({ kind: 'installing' });
    try {
      await backend.installRecordTools();
      setPhase((await onCheckAgain()) ? { kind: 'ready' } : { kind: 'help', note: 'still' });
    } catch (e) {
      setPhase({ kind: 'help', note: 'failed', detail: errorMessage(e).message });
    }
  };
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* the command stays selectable */ }
  };

  const tools = setup?.missing.join(' + ') ?? '';
  const installing = phase.kind === 'installing';
  return (
    <div className="overlay" onPointerDown={(e) => { if (e.target === e.currentTarget && !installing) onClose(); }}>
      <div ref={root} className="sheet permission record-setup" role="dialog" aria-modal="true" aria-label={t(text.title)}>
        <header className="sheet-head">
          <h2>{t(text.title)}</h2>
          <button type="button" className="icon-btn small" onClick={onClose} aria-label={t('Close')}><CloseIcon /></button>
        </header>
        <div className="sheet-body">
          <section aria-live="polite">
            {phase.kind === 'loading' && <p><span className="capture-spinner inline" aria-hidden="true" /></p>}
            {phase.kind === 'ready' && <>
              <p className="setup-ready">{t(text.ready)}</p>
              <div className="perm-actions">
                <button type="button" className="primary" onClick={onStart} autoFocus>{t(text.start)}</button>
                <button type="button" onClick={onClose}>{t('Close')}</button>
              </div>
            </>}
            {setup && (phase.kind === 'help' || installing) && (setup.blocked ? <>
              <p>{t('This desktop does not let apps capture the screen.')}</p>
              <p className="set-note">{t('SkitchCraft cannot take screenshots or record videos here. This depends on the desktop, not on SkitchCraft.')}</p>
              <div className="perm-actions"><button type="button" onClick={onClose} autoFocus>{t('Close')}</button></div>
            </> : setup.missing.length === 0 ? <>
              <p>{t(text.none)}</p>
              <div className="perm-actions"><button type="button" onClick={onClose} autoFocus>{t('Close')}</button></div>
            </> : <>
              <p>{t(text.needs, { tools })}</p>
              {setup.canInstall && (
                <p className="setup-install">
                  <button type="button" className="primary" disabled={installing} onClick={() => void install()} autoFocus>{t('Install for me')}</button>
                  {installing && <span className="setup-progress"><span className="capture-spinner" aria-hidden="true" />{t('Installing… This can take a few minutes.')}</span>}
                </p>
              )}
              {setup.command ? <>
                <p>{t(setup.canInstall ? 'Or run this command in a terminal:' : 'Run this command in a terminal:')}</p>
                <div className="setup-command">
                  <code>{setup.command}</code>
                  <button type="button" onClick={() => void copy(setup.command!)}>{t(copied ? 'Copied' : 'Copy')}</button>
                </div>
              </> : <p>{t('Install {tools} with your system’s package manager.', { tools })}</p>}
              {setup.downloadUrl && (
                <p className="set-note">
                  <button type="button" className="link-btn" onClick={() => void backend.openUrl(setup.downloadUrl!)}>{t('Download page')}</button>
                </p>
              )}
              {phase.kind === 'help' && phase.note === 'still' && (
                <p className="set-error" role="alert">{t('Still not found. If you just installed it, wait a moment and try again, or restart SkitchCraft.')}</p>
              )}
              {phase.kind === 'help' && phase.note === 'failed' && (
                <p className="set-error" role="alert">{t('Installation failed')}{phase.detail ? `: ${phase.detail}` : ''}</p>
              )}
              <div className="perm-actions">
                <button type="button" className={setup.canInstall ? undefined : 'primary'} disabled={installing || checking} onClick={() => void check()} autoFocus={!setup.canInstall}>{t('Check again')}</button>
                <button type="button" onClick={onClose}>{t('Cancel')}</button>
              </div>
            </>)}
          </section>
        </div>
      </div>
    </div>
  );
}
