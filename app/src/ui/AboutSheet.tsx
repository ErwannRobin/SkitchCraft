// About SkitchCraft: a small window centered on the app — what it is for, what it does, what it is made with.
import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import appIcon from '../assets/app-icon.png';
import { buildParts } from '../lib/buildInfo';
import { isWindowsPlatform } from '../lib/shortcuts';

export const REPO_URL = 'https://github.com/ErwannRobin/SkitchCraft';
const FFMPEG_URL = 'https://ffmpeg.org/legal.html';

export function AboutSheet({ version, onOpenUrl, onFeedback, onReleaseNotes, onClose }: { version: string; onOpenUrl(url: string): void; onFeedback?(): void; onReleaseNotes?(): void; onClose(): void }) {
  const root = useRef<HTMLDivElement>(null);
  const [before, commit, after] = buildParts();
  const [copied, setCopied] = useState(false);
  const copyCommit = async () => {
    try { await navigator.clipboard.writeText(commit); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* the line stays selectable */ }
  };
  useEffect(() => { root.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="overlay about-overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={root} tabIndex={-1} className="about-card" role="dialog" aria-modal="true" aria-label={t('About SkitchCraft')}>
        <img src={appIcon} alt="" className="about-icon" width={72} height={72} />
        <h2>SkitchCraft</h2>
        <p className="about-version">
          {t('Version {v}', { v: version })}
          {onReleaseNotes && <>{' · '}<button type="button" className="about-link" onClick={onReleaseNotes}>{t('Release notes')}</button></>}
          {' · '}<button type="button" className="about-link" title={REPO_URL} onClick={() => onOpenUrl(REPO_URL)}>{t('Source code')}</button>
        </p>
        <p>{t('SkitchCraft brings back the simplicity of Skitch with a fast, native and modern macOS experience.')}</p>
        <p>{t('Capture the screen, annotate pictures, animated GIFs and PDFs, then drag the result anywhere.')}</p>
        <p className="about-tech">{t('Crafted with Rust, Tauri and React.')}</p>
        {/* the Windows app ships ffmpeg.exe, whose license asks for this notice (decision D25) */}
        {isWindowsPlatform() && <p className="about-tech">{t('Videos use FFmpeg, under the LGPL 2.1 license.')}{' '}<button type="button" className="about-link" title={FFMPEG_URL} onClick={() => onOpenUrl(FFMPEG_URL)}>ffmpeg.org</button></p>}
        <div className="about-actions">
          {onFeedback && <button type="button" className="ctx-btn" onClick={onFeedback}>{t('Send feedback')}</button>}
          <button type="button" className="ctx-btn primary" onClick={onClose}>{t('Close')}</button>
        </div>
        {(before || commit) && (
          <p className="about-build">
            {before}
            {commit && <button type="button" className="about-commit" title={t('Copy')} onClick={() => void copyCommit()}>{copied ? t('Copied') : commit}</button>}
            {after}
          </p>
        )}
      </div>
    </div>
  );
}
