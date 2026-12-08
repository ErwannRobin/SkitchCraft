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

/** One line of the notes: an emoji that says what kind of change it is, a short title, and details shown on demand. */
export interface NoteItem { emoji: string | null; title: string; details: string[] }
export type NoteBlock = { list: NoteItem[] } | { text: string };

// An emoji at the start of an item: a pictograph with its variation selector, skin tone or joined pictographs (👩‍💻).
const LEADING_EMOJI = /^(\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic})*)\s*(.*)$/u;

/** Splits "✨ Title" into its emoji and its title; lines without an emoji keep the whole text as title. */
export function noteItem(text: string): NoteItem {
  const m = LEADING_EMOJI.exec(text);
  return m && m[2] ? { emoji: m[1], title: m[2], details: [] } : { emoji: null, title: text, details: [] };
}

/** Notes as written in the release tag (scripts/release/notes.sh): lines starting with "- " or "* " make a list, an
 * item's indented lines below it are its details, other lines are paragraphs. */
export function noteBlocks(notes: string): NoteBlock[] {
  const blocks: NoteBlock[] = [];
  for (const raw of notes.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const item = /^[-*•]\s+(.*)$/.exec(line);
    const last = blocks[blocks.length - 1];
    const lastItem = last && 'list' in last ? last.list[last.list.length - 1] : undefined;
    if (item) {
      if (last && 'list' in last) last.list.push(noteItem(item[1]));
      else blocks.push({ list: [noteItem(item[1])] });
    } else if (lastItem && /^\s/.test(raw)) lastItem.details.push(line);
    else blocks.push({ text: line });
  }
  return blocks;
}

function NoteRow({ item }: { item: NoteItem }) {
  const head = (<>
    <span className="notes-emoji" aria-hidden={item.emoji ? undefined : true}>{item.emoji ?? '•'}</span>
    <span className="notes-title">{item.title}</span>
  </>);
  if (!item.details.length) return <li className="notes-item"><div className="notes-head">{head}</div></li>;
  return (
    <li className="notes-item">
      <details>
        <summary className="notes-head">{head}<span className="notes-chevron" aria-hidden="true" /></summary>
        <div className="notes-details">{item.details.map((d, i) => <p key={i}>{d}</p>)}</div>
      </details>
    </li>
  );
}

/** The notes of one version: one row per change (emoji, title), its details opening on a click. */
export function ReleaseNotesBody({ notes }: { notes: string }) {
  return (<>
    {noteBlocks(notes).map((b, i) => ('list' in b
      ? <ul key={i} className="notes-items">{b.list.map((item, j) => <NoteRow key={j} item={item} />)}</ul>
      : <p key={i}>{b.text}</p>))}
  </>);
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
                  ? <ReleaseNotesBody notes={r.notes} />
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
