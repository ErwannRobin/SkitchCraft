// About SkitchCraft: a small window centred on the app — what it is for, what it does, what it is made with.
import { useEffect, useRef } from 'react';
import { t } from '../i18n';
import appIcon from '../assets/app-icon.png';
import { buildLabel } from '../lib/buildInfo';

export function AboutSheet({ version, onFeedback, onClose }: { version: string; onFeedback?(): void; onClose(): void }) {
  const root = useRef<HTMLDivElement>(null);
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
        <p className="about-version">{t('Version {v}', { v: version })}</p>
        {buildLabel() && <p className="about-build">{buildLabel()}</p>}
        <p>{t('SkitchCraft brings back the simplicity of Skitch, which is no longer maintained and no longer keeps up with recent macOS versions: a fast, native and modern take on it.')}</p>
        <p>{t('Capture the screen, annotate pictures, animated GIFs and PDFs with arrows, text, shapes, stamps, emoji and blur, then drag the result anywhere.')}</p>
        <p className="about-tech">{t('Made with Rust and Tauri for a fast native engine, and React for the interface.')}</p>
        <div className="about-actions">
          {onFeedback && <button type="button" className="ctx-btn" onClick={onFeedback}>{t('Send feedback…')}</button>}
          <button type="button" className="ctx-btn primary" onClick={onClose}>{t('Close')}</button>
        </div>
      </div>
    </div>
  );
}
