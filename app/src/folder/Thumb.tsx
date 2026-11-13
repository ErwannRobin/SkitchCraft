import { useEffect, useState } from 'react';
import type { Backend } from '../lib/backend';
import type { FolderEntry } from '../lib/types';
import { pdfThumbLoader } from './pdfThumbs';
import type { PdfThumbInfo } from './pdfThumbs';
import { isPdfPath, pageCountHint } from './stripState';

const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

/**
 * The picture of a folder entry: the backend's thumbnail, or for a PDF its first page drawn by pdf.js (lazily, cached),
 * plus a small "PDF" badge (and the page count once known). Renders an <img> and the badge, to sit inside a positioned box.
 */
export function Thumb({ entry, url, backend, loading = 'lazy' }: { entry: FolderEntry; url: string; backend: Backend; loading?: 'lazy' | 'eager' }) {
  const pdf = isPdfPath(entry.path);
  const [info, setInfo] = useState<PdfThumbInfo | null>(null);
  useEffect(() => {
    if (!pdf) return;
    setInfo(null);
    return pdfThumbLoader(backend).request(entry, setInfo);
  }, [pdf, backend, entry.path, entry.modifiedMs, entry.size]);
  if (!pdf) return <img src={url} alt="" decoding="async" loading={loading} draggable={false} />;
  const hint = pageCountHint(info?.pages);
  return (
    <>
      <img src={info?.url ?? BLANK} alt="" decoding="async" draggable={false} className={info?.url ? undefined : 'thumb-pdf-blank'} />
      <i className="pdf-badge" aria-hidden="true">PDF{hint ? ` · ${hint}` : ''}</i>
    </>
  );
}
