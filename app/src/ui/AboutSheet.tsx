// About SkitchCraft: what it is, how it was made, and where its code lives.
import { useEffect, useRef } from 'react';
import { t } from '../i18n';
import appIcon from '../assets/app-icon.png';

export const REPO_URL = 'https://github.com/ErwannRobin/Skitch-clone';

export function AboutSheet({ version, onOpenUrl, onClose }: { version: string; onOpenUrl(url: string): void; onClose(): void }) {
  const root = useRef<HTMLDivElement>(null);
  // focus the sheet itself (not its last button): it opens at the top
  useEffect(() => { root.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={root} tabIndex={-1} className="sheet about" role="dialog" aria-modal="true" aria-label={t('About SkitchCraft')}>
        <img src={appIcon} alt="" className="about-icon" width={96} height={96} />
        <h2>SkitchCraft</h2>
        <p className="about-tag">{t('Capture. Annotate. Share.')}</p>
        <p className="about-version">{t('Version {v}', { v: version })}</p>
        <section>
          <h3>{t('What it is')}</h3>
          <p>{t('A fast screenshot and image annotator in the spirit of Skitch: arrows, text, shapes, stamps, emoji, blur and crop on pictures, animated GIFs and PDFs, then drag the result anywhere.')}</p>
        </section>
        <section>
          <h3>{t('How it was built')}</h3>
          <p>{t('SkitchCraft is a native desktop app made with Tauri: a Rust engine decodes, edits and exports the images (tiled rendering for very large pictures, PDF and animation support, on-device text recognition), and a React interface draws the annotations.')}</p>
          <p>{t('It was designed by its author and built with an AI coding assistant (Claude Code), one request at a time, each change tested and reviewed in a pull request.')}</p>
        </section>
        <section>
          <h3>{t('Source code')}</h3>
          <p>{t('The code will be open source soon.')}</p>
          <button type="button" className="ctx-btn primary about-link" onClick={() => onOpenUrl(REPO_URL)}>{t('Open the repository')} ↗</button>
        </section>
        <button type="button" className="ctx-btn about-close" onClick={onClose}>{t('Close')}</button>
      </div>
    </div>
  );
}
