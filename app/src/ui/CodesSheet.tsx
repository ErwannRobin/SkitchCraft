// The QR codes and barcodes read in the picture: what each says, with Copy and (for a web or mail address) Open link.
import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import type { CodeHit } from '../lib/types';
import { safeLinkUrl } from '../viewer/pdfLinks';

/** The address a code holds, as it may be opened (http, https, mailto), or null. */
export const codeLink = (text: string): string | null => safeLinkUrl(text.trim());

/** `codes` null while the picture is being read. */
export function CodesSheet({ codes, onCopy, onOpenLink, onClose }: {
  codes: CodeHit[] | null; onCopy(text: string): void; onOpenLink(url: string): void; onClose(): void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(-1);
  useEffect(() => { root.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const copy = (i: number, text: string) => { onCopy(text); setCopied(i); setTimeout(() => setCopied((c) => (c === i ? -1 : c)), 1500); };
  return (
    <div className="overlay about-overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={root} tabIndex={-1} className="about-card codes-card" role="dialog" aria-modal="true" aria-label={t('QR codes and barcodes')}>
        <h2>{t('QR codes and barcodes')}</h2>
        {!codes && <p className="codes-note" role="status">{t('Reading the picture…')}</p>}
        {codes && !codes.length && <p className="codes-note" role="status">{t('No QR code or barcode found in this picture.')}</p>}
        {codes && codes.length > 0 && (
          <ul className="codes-list">
            {codes.map((c, i) => {
              const link = codeLink(c.text);
              return (
                <li key={i} className="codes-item">
                  <span className="codes-format">{t(c.format)}</span>
                  <p className="codes-text">{c.text}</p>
                  <div className="codes-actions">
                    <button type="button" className="ctx-btn" onClick={() => copy(i, c.text)}>{copied === i ? t('Copied') : t('Copy')}</button>
                    {link && <button type="button" className="ctx-btn" title={link} onClick={() => onOpenLink(link)}>{t('Open link')}</button>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <div className="about-actions">
          <button type="button" className="ctx-btn primary" onClick={onClose}>{t('Close')}</button>
        </div>
      </div>
    </div>
  );
}
