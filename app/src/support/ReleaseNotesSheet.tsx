// Release notes of every published version, newest first, from skitchcraft.com/download/releases.json (built by the
// site from each version's update manifest, site/src/downloads.js). Opened from Help ▸ Release Notes, the update
// window and About.
import { useCallback, useEffect, useRef, useState } from 'react';
import { currentLang, t } from '../i18n';
import { useModal } from '../ui/useModal';
import './support.css';

export const RELEASES_URL = 'https://skitchcraft.com/download/releases.json';

export interface Release { version: string; date: string | null; notes: string }

/** The releases of the site's answer; entries that are not a release are left out. */
export function parseReleases(data: unknown): Release[] {
  const list = (data as { releases?: unknown } | null)?.releases;
  if (!Array.isArray(list)) throw new Error('unexpected answer');
  return list.flatMap((r): Release[] => {
    if (!r || typeof r !== 'object' || typeof r.version !== 'string') return [];
    return [{ version: r.version, date: typeof r.date === 'string' ? r.date : null, notes: typeof r.notes === 'string' ? r.notes : '' }];
  });
}

export type NoteBlock = { list: string[] } | { text: string };

/** Notes as written in the release tag: lines starting with "- " or "* " make a list, other lines paragraphs. */
export function noteBlocks(notes: string): NoteBlock[] {
  const blocks: NoteBlock[] = [];
  for (const raw of notes.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const item = /^[-*•]\s+(.*)$/.exec(line);
    const last = blocks[blocks.length - 1];
    if (item) {
      if (last && 'list' in last) last.list.push(item[1]);
      else blocks.push({ list: [item[1]] });
    } else blocks.push({ text: line });
  }
  return blocks;
}

function formatDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try { return d.toLocaleDateString(currentLang(), { year: 'numeric', month: 'long', day: 'numeric' }); } catch { return d.toISOString().slice(0, 10); }
}

async function fetchReleases(): Promise<Release[]> {
  const r = await fetch(RELEASES_URL, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return parseReleases(await r.json());
}

type State = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; releases: Release[] };

export function ReleaseNotesSheet({ version, onClose, load = fetchReleases }: { version: string; onClose(): void; load?: () => Promise<Release[]> }) {
  const root = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<State>({ kind: 'loading' });
  useModal(root, onClose);
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);
  const fetchNotes = useCallback(() => {
    setState({ kind: 'loading' });
    load().then(
      (releases) => { if (live.current) setState({ kind: 'ready', releases }); },
      () => { if (live.current) setState({ kind: 'failed' }); },
    );
  }, [load]);
  useEffect(() => { live.current = true; fetchNotes(); }, [fetchNotes]);
  useEffect(() => { root.current?.focus({ preventScroll: true }); }, []);

  return (
    <div className="overlay about-overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={root} tabIndex={-1} className="about-card support-card notes-card" role="dialog" aria-modal="true" aria-labelledby="notes-title">
        <h2 id="notes-title">{t('Release notes')}</h2>
        {state.kind === 'loading' && <p role="status" className="set-note">{t('Loading release notes…')}</p>}
        {state.kind === 'failed' && <p role="alert">{t('The release notes could not be loaded. Check your connection.')}</p>}
        {state.kind === 'ready' && (
          <div className="notes-list">
            {state.releases.length === 0 && <p className="set-note">{t('No release notes yet.')}</p>}
            {state.releases.map((r) => (
              <section key={r.version} className="notes-release" aria-labelledby={`notes-${r.version}`}>
                <h3 id={`notes-${r.version}`}>
                  <span>{t('Version {v}', { v: r.version })}</span>
                  {r.version === version && <span className="notes-badge">{t('Installed')}</span>}
                  <span className="notes-date">{formatDate(r.date)}</span>
                </h3>
                {r.notes
                  ? noteBlocks(r.notes).map((b, i) => ('list' in b
                    ? <ul key={i}>{b.list.map((item, j) => <li key={j}>{item}</li>)}</ul>
                    : <p key={i}>{b.text}</p>))
                  : <p className="set-note">{t('No notes for this version.')}</p>}
              </section>
            ))}
          </div>
        )}
        <div className="about-actions">
          {state.kind === 'failed' && <button type="button" className="ctx-btn" onClick={fetchNotes}>{t('Try Again')}</button>}
          <button type="button" className="ctx-btn primary" onClick={onClose} autoFocus>{t('Close')}</button>
        </div>
      </div>
    </div>
  );
}
