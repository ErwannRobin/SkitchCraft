// Software update: checks the update server (or shows what a check found), then downloads, installs and restarts.
import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { errorMessage, type Backend } from '../lib/backend';
import type { UpdateInfo } from '../lib/types';
import { useModal } from '../ui/useModal';
import { failureTitle, fetchReleases, publishedNotes, ReleaseNotesBody, type Release } from './ReleaseNotesSheet';
import './support.css';

type State =
  | { kind: 'checking' }
  | { kind: 'unavailable' }
  | { kind: 'latest' }
  | { kind: 'found'; info: UpdateInfo }
  | { kind: 'installing'; pct: number | null }
  | { kind: 'failed'; message: string };

/** Title of the failure, in the sheet and in its notification. */
export const UPDATE_FAILED = 'The update check failed.';

interface Props {
  backend: Backend;
  version: string;
  /** An update an automatic check already found: shown without checking again. */
  found?: UpdateInfo | null;
  /** The release notes sheet sits over this one: it leaves the keyboard to it. */
  behind?: boolean;
  onReleaseNotes?(): void;
  /** The check or the install failed: `message` says why. */
  onFailed?(message: string): void;
  /** Opens a bug report that quotes the failure. */
  onReport?(message: string): void;
  onClose(): void;
  /** The published notes of every version, with their translations (tests replace it). */
  loadReleases?: () => Promise<Release[]>;
}

/** How long the update window waits for the notes in its language before it shows the English ones. */
export const NOTES_WAIT_MS = 1500;

/** A check that has not answered after this long is shown as failed: the window always ends with an answer. */
export const CHECK_TIMEOUT_MS = 30_000;

/** `p`, or a rejection with `message` once `ms` have passed. */
export function withTimeout<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    p.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
  });
}

/** Percent of a download, or null when the size is unknown. */
export function downloadPercent(downloaded: number, total: number | null): number | null {
  if (!total || total <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((downloaded / total) * 100)));
}

export function UpdateSheet({ backend, version, found, behind, onReleaseNotes, onFailed, onReport, onClose, loadReleases = fetchReleases }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<State>(found ? { kind: 'found', info: found } : { kind: 'checking' });
  const busy = state.kind === 'installing';
  const onFailedRef = useRef(onFailed); onFailedRef.current = onFailed;
  const fail = (e: unknown) => {
    const { message } = errorMessage(e);
    setState({ kind: 'failed', message });
    onFailedRef.current?.(message);
  };
  // an install cannot be stopped half way: Esc and clicks outside do nothing then
  useModal(root, () => { if (!busy) onClose(); }, undefined, !behind);

  useEffect(() => {
    if (found) return undefined;
    let live = true;
    // builds that cannot update themselves (development, stores, Flatpak) say so instead of checking
    withTimeout(backend.updateSupported(), CHECK_TIMEOUT_MS, t('The update server did not answer in time.'))
      .then(async (supported) => {
        if (!supported) return { kind: 'unavailable' } as const;
        const info = await withTimeout(backend.updateCheck(), CHECK_TIMEOUT_MS, t('The update server did not answer in time.'));
        return info ? { kind: 'found', info } as const : { kind: 'latest' } as const;
      })
      .then(
        (next: State) => { if (live) setState(next); },
        (e) => { if (live) fail(e); },
      );
    return () => { live = false; };
  }, [backend, found]);

  useEffect(() => {
    if (!busy) return undefined;
    let off: (() => void) | undefined;
    let live = true;
    void backend.onUpdateProgress((p) => { if (live) setState({ kind: 'installing', pct: downloadPercent(p.downloaded, p.total) }); }).then((f) => { if (live) off = f; else f(); });
    return () => { live = false; off?.(); };
  }, [backend, busy]);

  // The update manifest holds the English notes only: the site has them in every language (notes/<version>.json).
  const foundVersion = state.kind === 'found' ? state.info.version : null;
  const [notes, setNotes] = useState<{ version: string; text: string | null } | null>(null);
  // once per version found: the state changes while it downloads, the notes do not
  useEffect(() => {
    if (state.kind !== 'found') return undefined;
    const { version: v, notes: english } = state.info;
    let live = true;
    const show = (text: string | null) => { if (live) setNotes((n) => (n?.version === v ? n : { version: v, text })); };
    const timer = setTimeout(() => show(english), NOTES_WAIT_MS);
    loadReleases().then(
      (releases) => { if (live) setNotes({ version: v, text: publishedNotes(releases, v, english ?? '') || null }); },
      () => show(english),
    ).finally(() => clearTimeout(timer));
    return () => { live = false; clearTimeout(timer); };
  }, [foundVersion, loadReleases]);
  const shownNotes = notes && notes.version === foundVersion ? notes.text : null;

  const install = () => {
    setState({ kind: 'installing', pct: null });
    // on success the app restarts; nothing comes back
    backend.updateInstall().catch(fail);
  };

  return (
    <div className="overlay about-overlay" onPointerDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div ref={root} tabIndex={-1} className="about-card support-card" role="dialog" aria-modal="true" aria-labelledby="up-title">
        <h2 id="up-title">{t('Software update')}</h2>
        {state.kind === 'checking' && <p role="status">{t('Checking for updates…')}</p>}
        {state.kind === 'latest' && <p role="status">{t('SkitchCraft is up to date ({v}).', { v: version })}</p>}
        {state.kind === 'unavailable' && (<>
          <p role="status">{t('This copy of SkitchCraft ({v}) does not update itself.', { v: version })}</p>
          <p className="set-note">{t('Get new versions where you installed it: skitchcraft.com, an app store, Flatpak or your package manager.')}</p>
        </>)}
        {state.kind === 'failed' && (<>
          <p role="alert">{t(failureTitle(UPDATE_FAILED, state.message))}</p>
          <p className="set-note support-reason">{state.message}</p>
        </>)}
        {state.kind === 'found' && (<>
          <p role="status"><strong>{t('SkitchCraft {v} is available', { v: state.info.version })}</strong></p>
          <p className="about-version">{t('You have {v}.', { v: state.info.currentVersion })}</p>
          {shownNotes && <div className="support-notes notes-release"><ReleaseNotesBody notes={shownNotes} /></div>}
          <p className="set-note">{t('SkitchCraft restarts to finish. You are asked about unsaved work first.')}</p>
        </>)}
        {state.kind === 'installing' && (<>
          <p role="status">{state.pct == null ? t('Downloading…') : t('Downloading… {pct}%', { pct: state.pct })}</p>
          <progress className="support-progress" max={100} value={state.pct ?? undefined} />
        </>)}
        {onReleaseNotes && state.kind !== 'installing' && (
          <button type="button" className="link-btn support-notes-link" onClick={onReleaseNotes}>{t('Past release notes')}</button>
        )}
        <div className="about-actions">
          {state.kind === 'found' ? (<>
            <button type="button" className="ctx-btn" onClick={onClose}>{t('Later')}</button>
            <button type="button" className="ctx-btn primary" onClick={install} autoFocus>{t('Install and restart')}</button>
          </>) : (<>
            {state.kind === 'failed' && onReport && <button type="button" className="ctx-btn" onClick={() => onReport(state.message)}>{t('Report this error')}</button>}
            <button type="button" className="ctx-btn primary" onClick={onClose} disabled={busy} autoFocus>{t('Close')}</button>
          </>)}
        </div>
      </div>
    </div>
  );
}
