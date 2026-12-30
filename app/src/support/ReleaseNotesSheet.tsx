// Release notes of every published version, newest first, from skitchcraft.com/download/releases.json (built by the
// site from each version's update manifest, site/src/downloads.js). Opened from Help ▸ Release Notes, the update
// window and About. Only the newest version opens with its notes; a click on another version's heading shows them.
import { useCallback, useEffect, useRef, useState } from 'react';
import { baseLang, currentLang, t } from '../i18n';
import { errorMessage } from '../lib/backend';
import { useModal } from '../ui/useModal';
import './support.css';

export const RELEASES_URL = 'https://skitchcraft.com/download/releases.json';

export interface Release { version: string; date: string | null; notes: string; notesI18n: Record<string, string> }

/** The translations of a version's notes, by language code: only strings ({} for versions before translations). */
export function readTranslations(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1].trim() !== ''));
}

/** The notes of `version` in the interface language, from the site (notes/<version>.json, which may have been
 * translated or fixed since the release), or `fallback`, the notes of the update manifest, when it has none. */
export function publishedNotes(releases: Release[], version: string, fallback: string, lang = currentLang()): string {
  const r = releases.find((x) => x.version === version);
  return r ? localNotes(r.notes || fallback, r.notesI18n, lang) : fallback;
}

/** The notes in the interface language, else in its base language (`zh` for `zh-Hant`), else the English notes. */
export function localNotes(notes: string, i18n: Record<string, string> | undefined, lang = currentLang()): string {
  return i18n?.[lang]?.trim() || i18n?.[baseLang(lang)]?.trim() || notes;
}

/** The releases of the site's answer; entries that are not a release are left out. */
export function parseReleases(data: unknown): Release[] {
  const list = (data as { releases?: unknown } | null)?.releases;
  if (!Array.isArray(list)) throw new Error('unexpected answer');
  return list.flatMap((r): Release[] => {
    if (!r || typeof r !== 'object' || typeof r.version !== 'string') return [];
    return [{ version: r.version, date: typeof r.date === 'string' ? r.date : null, notes: typeof r.notes === 'string' ? r.notes : '', notesI18n: readTranslations(r.notes_i18n) }];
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

export async function fetchReleases(): Promise<Release[]> {
  const r = await fetch(RELEASES_URL, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return parseReleases(await r.json());
}

/** Every version, newest first: the newest opens with its notes, the older ones are folded to their heading. */
export function ReleaseList({ releases, installed }: { releases: Release[]; installed: string }) {
  return (<>
    {releases.map((r, i) => (
      <section key={r.version} className="notes-release" aria-labelledby={`notes-${r.version}`}>
        <details className="notes-version" open={i === 0}>
          <summary>
            <h3 id={`notes-${r.version}`}>
              <span className="notes-chevron" aria-hidden="true" />
              <span>{t('Version {v}', { v: r.version })}</span>
              {r.version === installed && <span className="notes-badge">{t('Installed')}</span>}
              <span className="notes-date">{formatDate(r.date)}</span>
            </h3>
          </summary>
          {r.notes
            ? <ReleaseNotesBody notes={localNotes(r.notes, r.notesI18n)} />
            : <p className="set-note">{t('No notes for this version.')}</p>}
        </details>
      </section>
    ))}
  </>);
}

/** Title of the failure, in the sheet and in its notification. */
export const NOTES_FAILED = 'The release notes could not be loaded. Check your connection.';

/** Shown in place of the general failure when the clock is the likely cause. */
export const CLOCK_WRONG = 'The date of this computer looks wrong. Correct it, then try again.';

/** The title of a failure. A certificate refused as expired or not valid yet nearly always means a wrong clock here: the
 * site's certificate is renewed well before its end. The words are those of rustls (its `Error` and `CertificateError`). */
export function failureTitle(title: string, reason: string | null): string {
  return reason && /invalid peer certificate: (certificate )?(expired|not valid yet|NotValidYet)\b/i.test(reason) ? CLOCK_WRONG : title;
}

/** Why the notes could not be loaded: the webview's own words ("Failed to fetch", whatever the reason), then what the
 * app gets when it asks the site itself, which names the reason (DNS, certificate, refused connection…). */
export async function failureReason(e: unknown, siteCheck?: () => Promise<string>): Promise<string> {
  const { message } = errorMessage(e);
  const native = await siteCheck?.().catch(() => null);
  return native ? `${message} (${native})` : message;
}

type State = { kind: 'loading' } | { kind: 'failed'; reason: string | null } | { kind: 'ready'; releases: Release[] };

interface SheetProps {
  version: string;
  onClose(): void;
  load?: () => Promise<Release[]>;
  /** Asks the site from the app itself (Backend.siteCheck). */
  siteCheck?: () => Promise<string>;
  /** The notes could not be loaded: `reason` says why. */
  onFailed?(reason: string): void;
  /** Opens a bug report that quotes the failure. */
  onReport?(reason: string): void;
}

export function ReleaseNotesSheet({ version, onClose, load = fetchReleases, siteCheck, onFailed, onReport }: SheetProps) {
  const root = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<State>({ kind: 'loading' });
  useModal(root, onClose);
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);
  const cbs = useRef({ siteCheck, onFailed }); cbs.current = { siteCheck, onFailed };
  /** The load in progress: a late reason of an earlier one is dropped. */
  const run = useRef(0);
  const fetchNotes = useCallback(() => {
    const id = ++run.current;
    const current = () => live.current && run.current === id;
    setState({ kind: 'loading' });
    load().then(
      (releases) => { if (current()) setState({ kind: 'ready', releases }); },
      async (e) => {
        if (!current()) return;
        setState({ kind: 'failed', reason: null }); // the reason may take a while: say at once that it failed
        const reason = await failureReason(e, cbs.current.siteCheck);
        if (!current()) return;
        setState({ kind: 'failed', reason });
        cbs.current.onFailed?.(reason);
      },
    );
  }, [load]);
  useEffect(() => { live.current = true; fetchNotes(); }, [fetchNotes]);
  useEffect(() => { root.current?.focus({ preventScroll: true }); }, []);

  return (
    <div className="overlay about-overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={root} tabIndex={-1} className="about-card support-card notes-card" role="dialog" aria-modal="true" aria-labelledby="notes-title">
        <h2 id="notes-title">{t('Release notes')}</h2>
        {state.kind === 'loading' && <p role="status" className="set-note">{t('Loading release notes…')}</p>}
        {state.kind === 'failed' && (<>
          <p role="alert">{t(failureTitle(NOTES_FAILED, state.reason))}</p>
          {state.reason && <p className="set-note support-reason">{state.reason}</p>}
        </>)}
        {state.kind === 'ready' && (
          <div className="notes-list">
            {state.releases.length === 0 && <p className="set-note">{t('No release notes yet.')}</p>}
            <ReleaseList releases={state.releases} installed={version} />
          </div>
        )}
        <div className="about-actions">
          {state.kind === 'failed' && state.reason && onReport && <button type="button" className="ctx-btn" onClick={() => onReport(state.reason!)}>{t('Report this error')}</button>}
          {state.kind === 'failed' && <button type="button" className="ctx-btn" onClick={fetchNotes}>{t('Try Again')}</button>}
          <button type="button" className="ctx-btn primary" onClick={onClose} autoFocus>{t('Close')}</button>
        </div>
      </div>
    </div>
  );
}
