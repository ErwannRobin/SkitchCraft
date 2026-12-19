// The result popover (issue #287 §3.3, docs/ui/cloud.md §4.8, mock-up docs/mockups/cloud/result-popover.html): anchored
// to the Share link button of the top bar, it replaces the "Publishing…" toast and the toast of the link. It shows the
// upload with its progress and Cancel, then the link (already copied) with the copy actions, Open, Delete and where the
// picture is filed; the editable copy's own progress; every refusal with a way out; and, on Free, the picture with its
// strip and a "Without the strip" preview (§3.8 moment 1).
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { t } from '../i18n';
import { countdownText, sizeText, withTag, tagKey, type CloudFix, type CloudFolder, type CloudTag } from '../lib/cloud';
import { PreviewPicture, textDirection } from './FirstShareSheet';
import { announcement, shownLink, type CopyKind, type ResultSession } from './resultPopoverModel';
import './cloud.css';

// Icons (16 px, from the mock-up kit). "Try again" points, so it is mirrored in right-to-left languages.
const Icon = ({ children, mirror, size = 16 }: { children: ReactNode; mirror?: boolean; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className={mirror ? 'sc-mirror' : undefined}>{children}</svg>
);
export const CheckIcon = () => <Icon><path d="M3.5 8.5l3 3 6-7" /></Icon>;
const CloseIcon = ({ size }: { size?: number }) => <Icon size={size}><path d="M4 4l8 8M12 4l-8 8" /></Icon>;
export const CopyIcon = () => <Icon><rect x="5.5" y="5.5" width="8" height="8" rx="1.5" /><path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2" /></Icon>;
export const ImageIcon = () => <Icon><rect x="2" y="3" width="12" height="10" rx="1.5" /><circle cx="6" cy="6.5" r="1.2" /><path d="M2.5 12l3.5-3.5 2.5 2.5 2-2 3 3" /></Icon>;
export const MarkdownIcon = () => <Icon><rect x="1.5" y="3.5" width="13" height="9" rx="1.5" /><path d="M4 10V6l1.5 2L7 6v4M10.5 6v4M9 8.5l1.5 1.5L12 8.5" /></Icon>;
export const OpenIcon = () => <Icon mirror><path d="M9 2.5h4.5V7M13.5 2.5L7.5 8.5" /><path d="M12 9.5v3a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3" /></Icon>;
export const TrashIcon = () => <Icon><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" /></Icon>;
export const FolderIcon = () => <Icon><path d="M2 4.5a1 1 0 0 1 1-1h3l1.5 1.5H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z" /></Icon>;
const TagIcon = () => <Icon><path d="M2.5 3.5v4l6 6 5-5-6-6h-4a1 1 0 0 0-1 1z" /><circle cx="5.5" cy="5.5" r="1" /></Icon>;
const PlusIcon = () => <Icon><path d="M8 3v10M3 8h10" /></Icon>;
const CloudIcon = () => <Icon><path d="M4.5 12.5a3 3 0 0 1-.3-6 4 4 0 0 1 7.6-.8 3.4 3.4 0 0 1 .2 6.8z" /></Icon>;
const AlertIcon = () => <Icon><path d="M8 2l6.5 11.5h-13z" /><path d="M8 6.5v3M8 11.5v.5" /></Icon>;
const ErrorIcon = () => <Icon><circle cx="8" cy="8" r="6.2" /><path d="M8 4.8v4M8 10.8v.4" /></Icon>;
const UpdateIcon = () => <Icon><path d="M8 2.5v8M4.8 7.5L8 10.7l3.2-3.2" /><path d="M3 13.5h10" /></Icon>;
const KeyIcon = () => <Icon><circle cx="5.5" cy="10.5" r="3" /><path d="M7.7 8.3L13.5 2.5M11 5l1.8 1.8" /></Icon>;
const ClockIcon = () => <Icon><circle cx="8" cy="8" r="6.2" /><path d="M8 4.5V8l2.5 1.5" /></Icon>;
export const OfflineIcon = () => <Icon><path d="M2 6a9 9 0 0 1 3-1.8M14 6a9 9 0 0 0-6.4-2.4M4.2 8.4a5.5 5.5 0 0 1 2-1.1M11.8 8.4a5.5 5.5 0 0 0-1.6-1M6.5 10.8a2.2 2.2 0 0 1 3 0M8 13h0M2.5 2.5l11 11" /></Icon>;
const RetryIcon = () => <Icon mirror><path d="M13 8a5 5 0 1 1-1.5-3.6" /><path d="M13 2.5v3h-3" /></Icon>;
const ProIcon = () => <Icon><path d="M2.5 11.5L3.5 5l3 3L8 3.5 9.5 8l3-3 1 6.5z" /></Icon>;
const DotsIcon = () => <Icon><circle cx="4" cy="8" r=".9" /><circle cx="8" cy="8" r=".9" /><circle cx="12" cy="8" r=".9" /></Icon>;

/** Where the picture is filed: a folder and tags, both optional (5.3 R; limits from the configuration). */
export interface Filing {
  folders: CloudFolder[];
  /** The account's tags (suggestions and colours). */
  known: CloudTag[];
  folderId: string | null;
  tags: string[];
  maxTags: number;
  tagLength: number;
  error: string | null;
  onFolder(id: string | null): void;
  onTags(tags: string[]): void;
}

export interface ResultPopoverViewProps {
  session: ResultSession;
  /** Now (ms): the 429 countdown. */
  now: number;
  /** The button whose text was copied last ("Copied" beside it). */
  copied: CopyKind | null;
  /** Free: the switch "Without the strip" is on. */
  stripOff: boolean;
  /** Free: the further actions are shown ("More"). */
  more: boolean;
  filing: Filing | null;
  /** "See plans" can be shown (not in the Mac App Store build). */
  purchases: boolean;
  /** "Copy without uploading" can be offered. */
  canCopyPicture: boolean;
  /** Position beside the anchor (CSS px) and the arrow's offset from the popover's start edge. */
  place?: { top: number; left: number; arrow: number } | null;
  onCancel(): void;
  onClose(): void;
  onCopy(kind: CopyKind): void;
  onOpen(): void;
  onDelete(): void;
  onUndo(): void;
  onStopCopy(): void;
  onRetryCopy(): void;
  onRetry(): void;
  onFix(fix: CloudFix): void;
  onCopyPicture(): void;
  onFreeUp(): void;
  onPlans(): void;
  onStripOff(on: boolean): void;
  onMore(): void;
}

/** The figures of an upload: "1.2 MB of 3.4 MB" (sizes through Intl). */
const figures = (sent: number, total: number) => t('{done} of {total}', { done: sizeText(sent), total: sizeText(total) });
const percent = (sent: number, total: number) => (total > 0 ? Math.min(100, Math.floor((sent * 100) / total)) : 0);

function Progress({ sent, total, label }: { sent: number; total: number; label: string }) {
  const v = percent(sent, total);
  return (
    <div className="sc-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={v} aria-label={label}>
      <i style={{ inlineSize: `${v}%` }} />
    </div>
  );
}

/** The small picture of the header: the preview render, else the service's thumbnail. */
function Thumb({ url }: { url: string | null }) {
  return <span className="sc-thumb">{url && <img src={url} alt="" draggable={false} />}</span>;
}

function CopyButton({ kind, copied, primary, onCopy, children }: { kind: CopyKind; copied: CopyKind | null; primary?: boolean; onCopy(k: CopyKind): void; children: ReactNode }) {
  const done = copied === kind && kind !== 'link';
  return (
    <button type="button" className={`sc-btn small ${primary ? 'primary' : 'secondary'}`} onClick={() => onCopy(kind)}>
      {done ? <CheckIcon /> : kind === 'link' ? <CopyIcon /> : kind === 'image' ? <ImageIcon /> : <MarkdownIcon />}
      <span>{children}</span>
    </button>
  );
}

/** The folder's name with its parents ("Clients / X"), for the picker. */
export function folderLabels(folders: CloudFolder[]): { id: string; label: string }[] {
  const by = new Map(folders.map((f) => [f.id, f]));
  const label = (f: CloudFolder) => {
    const parts = [f.name];
    let p = f.parentId ? by.get(f.parentId) : undefined;
    for (let i = 0; p && i < 32; i++) { parts.unshift(p.name); p = p.parentId ? by.get(p.parentId) : undefined; }
    return parts.join(' / ');
  };
  return folders.map((f) => ({ id: f.id, label: label(f) })).sort((a, b) => a.label.localeCompare(b.label));
}

function FilingFields({ f }: { f: Filing }) {
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState('');
  const colour = (name: string) => f.known.find((k) => tagKey(k.name) === tagKey(name))?.color ?? null;
  const add = () => {
    const name = text.trim();
    if (name) f.onTags(withTag(f.tags, name));
    setText(''); setAdding(false);
  };
  const full = f.tags.length >= f.maxTags;
  return (
    <div className="sc-file-row">
      <label className="sc-file-key" htmlFor="sc-result-folder"><FolderIcon /><span>{t('Folder')}</span></label>
      <select id="sc-result-folder" className="sc-input" value={f.folderId ?? ''} onChange={(e) => f.onFolder(e.target.value || null)}>
        <option value="">{t('No folder')}</option>
        {folderLabels(f.folders).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
      <span className="sc-file-key" id="sc-result-tags"><TagIcon /><span>{t('Tags')}</span></span>
      <span className="sc-tags" role="group" aria-labelledby="sc-result-tags">
        {f.tags.map((name) => (
          <span key={name} className="sc-chip tag" style={{ '--c': colour(name) ?? undefined } as CSSProperties}>
            <span className="dot" aria-hidden="true" /><span dir="auto">{name}</span>
            <button type="button" className="x" aria-label={t('Remove the tag {name}', { name })} onClick={() => f.onTags(f.tags.filter((x) => x !== name))}><CloseIcon size={10} /></button>
          </span>
        ))}
        {adding ? (
          <input className="sc-input sc-tag-input" autoFocus list="sc-result-known-tags" maxLength={f.tagLength} value={text} aria-label={t('New tag')}
            onChange={(e) => setText(e.target.value)} onBlur={add}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); add(); }
              if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setText(''); setAdding(false); }
            }} />
        ) : !full && (
          <button type="button" className="sc-btn quiet small link" onClick={() => setAdding(true)}><PlusIcon /><span>{t('Add tag')}</span></button>
        )}
        <datalist id="sc-result-known-tags">{f.known.filter((k) => !f.tags.some((x) => tagKey(x) === tagKey(k.name))).map((k) => <option key={k.name} value={k.name} />)}</datalist>
      </span>
      {f.error && <p className="sc-err" role="alert">{f.error}</p>}
    </div>
  );
}

/** The popover as it looks in each state (no effects: ResultPopover runs it). */
export function ResultPopoverView(p: ResultPopoverViewProps) {
  const s = p.session, st = s.state;
  const titleId = 'sc-result-title', descId = 'sc-result-desc';
  const style = p.place ? { top: p.place.top, left: p.place.left, '--sc-arrow': `${p.place.arrow}px` } as CSSProperties : undefined;
  const thumb = s.preview?.url ?? (st.kind === 'done' ? st.pub.thumbUrl ?? null : null);
  const close = <button type="button" className="sc-close" aria-label={t('Close')} onClick={p.onClose}><CloseIcon /></button>;
  const frame = (role: 'dialog' | 'alertdialog', body: ReactNode, busy = false) => (
    <div className="sc-popover" dir={textDirection()} role={role} aria-labelledby={titleId} aria-describedby={role === 'alertdialog' ? descId : undefined}
      aria-busy={busy || undefined} style={style} data-result={st.kind}>
      <div className="sc-pop-body">{body}</div>
    </div>
  );

  if (st.kind === 'uploading') {
    return frame('dialog', <>
      <div className="sc-pop-row">
        <Thumb url={thumb} />
        <div className="sc-grow">
          <p className="sc-pop-title" id={titleId}>{t('Uploading…')}</p>
          <p className="sc-figs">{st.total > 0 ? figures(st.sent, st.total) : '\u00a0'}</p>
        </div>
        <button type="button" className="sc-btn quiet small" onClick={p.onCancel}>{t('Cancel')}</button>
      </div>
      <Progress sent={st.sent} total={st.total} label={t('Uploading…')} />
    </>, true);
  }

  if (st.kind === 'deleted') {
    return frame('dialog', <div className="sc-pop-row">
      <Thumb url={thumb} />
      <div className="sc-grow"><p className="sc-pop-title" id={titleId}>{t('Deleted: the link no longer works.')}</p></div>
      {close}
    </div>);
  }

  if (st.kind === 'error') {
    const e = st.error;
    const wait = e.retryAt !== null ? Math.max(0, e.retryAt - p.now) : 0;
    const waiting = wait > 0;
    const icon = e.kind === 'upgrade' ? <UpdateIcon /> : e.kind === 'revoked' ? <KeyIcon /> : e.kind === 'rate' ? <ClockIcon /> : e.kind === 'offline' ? <OfflineIcon /> : <ErrorIcon />;
    const tone = e.kind === 'upgrade' || e.kind === 'revoked' ? ' warn' : e.kind === 'rate' || e.kind === 'offline' ? ' info' : '';
    const copyPicture = p.canCopyPicture && e.kind !== 'quota'
      ? <button type="button" className="sc-btn quiet small" onClick={p.onCopyPicture}>{t('Copy without uploading')}</button> : null;
    let actions: ReactNode;
    if (e.kind === 'quota') {
      actions = <>
        <button type="button" className="sc-btn secondary small" onClick={p.onFreeUp}>{t('Free up space')}</button>
        {p.purchases && <button type="button" className="sc-btn secondary small" onClick={p.onPlans}>{t('See plans')}</button>}
      </>;
    } else if (e.kind === 'upgrade' || e.kind === 'revoked') {
      actions = <>{copyPicture}
        <button type="button" className="sc-btn primary small" onClick={() => p.onFix(e.fix ?? (e.kind === 'upgrade' ? { kind: 'upgrade', url: null } : { kind: 'reconnect' }))}>
          {e.kind === 'upgrade' ? <><UpdateIcon /><span>{t('Update SkitchCraft')}</span></> : <><KeyIcon /><span>{t('Reconnect this device')}</span></>}
        </button></>;
    } else {
      actions = <>{copyPicture}
        {e.fix?.kind === 'open' && <button type="button" className="sc-btn quiet small" onClick={() => p.onFix(e.fix!)}>{e.fix.label}</button>}
        {e.canRetry && (
          <button type="button" className="sc-btn primary small" aria-disabled={waiting || undefined} onClick={() => { if (!waiting) p.onRetry(); }}>
            {e.kind === 'rate' && waiting ? <><ClockIcon /><span>{t('Try again in {wait}', { wait: countdownText(wait) })}</span></> : <><RetryIcon /><span>{t('Try again')}</span></>}
          </button>
        )}</>;
    }
    return frame('alertdialog', <>
      <div className="sc-pop-row top">
        <span className={`sc-err-icon${tone}`}>{icon}</span>
        <div className="sc-grow">
          <p className="sc-pop-title" id={titleId}>{e.title}</p>
          <div id={descId}>
            {e.kind === 'quota' && s.storage && <p className="sc-pop-sub">{t('{used} of {limit} used.', s.storage)}</p>}
            {e.kind === 'rate' && e.retryAt !== null
              ? <p className="sc-svc" role="timer" aria-live="off">{waiting ? t('You can try again in {wait}.', { wait: countdownText(wait) }) : t('You can try again now.')}</p>
              : e.detail && <p className={e.kind === 'offline' ? 'sc-pop-sub' : 'sc-svc'}>{e.detail}</p>}
          </div>
        </div>
        {close}
      </div>
      <div className="sc-actions end">{actions}</div>
    </>);
  }

  // done
  const pub = st.pub;
  const free = s.free;
  const pending = st.deleteAt !== null;
  const linkCopied = p.copied === 'link';
  const linkbox = (
    <div className="sc-linkbox">
      <span title={pub.url}>{shownLink(pub.url)}</span>
      {linkCopied && <span className="sc-copied"><CheckIcon /><span>{t('Copied')}</span></span>}
    </div>
  );
  const head = (
    <div className="sc-pop-row">
      {!free && <Thumb url={thumb} />}
      <div className="sc-grow">
        <p className="sc-pop-title" id={titleId}>{st.clipboard ? t('Your link is ready') : t('Link ready: the clipboard could not be used')}</p>
        {!free && <p className="sc-pop-sub">{t('Anyone with the link can see this picture.')}</p>}
      </div>
      {close}
    </div>
  );
  const copyRow = (all: boolean) => (
    <div className="sc-actions">
      <CopyButton kind="link" copied={p.copied} primary onCopy={p.onCopy}>{t('Copy link')}</CopyButton>
      <CopyButton kind="image" copied={p.copied} onCopy={p.onCopy}>{p.copied === 'image' ? t('Copied') : t('Copy image link')}</CopyButton>
      {all
        ? <CopyButton kind="markdown" copied={p.copied} onCopy={p.onCopy}>{p.copied === 'markdown' ? t('Copied') : t('Copy Markdown')}</CopyButton>
        : <button type="button" className="sc-btn quiet small" aria-expanded={p.more} onClick={p.onMore}><DotsIcon /><span>{t('More')}</span></button>}
    </div>
  );
  const moreRow = (
    <>
      {free && <div className="sc-actions"><CopyButton kind="markdown" copied={p.copied} onCopy={p.onCopy}>{p.copied === 'markdown' ? t('Copied') : t('Copy Markdown')}</CopyButton></div>}
      <div className="sc-actions">
        <button type="button" className="sc-btn quiet small" onClick={p.onOpen}><OpenIcon /><span>{t('Open')}</span></button>
        <button type="button" className="sc-btn quiet danger small" onClick={p.onDelete}><TrashIcon /><span>{t('Delete')}</span></button>
      </div>
      {p.filing && <><div className="sc-pop-sep" /><FilingFields f={p.filing} /></>}
    </>
  );
  const copy = st.copy;
  const copySection = copy.kind === 'sending' ? (
    <>
      <div className="sc-pop-sep" />
      <div className="sc-pop-row">
        <CloudIcon />
        <div className="sc-grow"><p className="sc-pop-title">{t('Editable copy')}</p><p className="sc-figs">{copy.total > 0 ? figures(copy.sent, copy.total) : '\u00a0'}</p></div>
        <button type="button" className="sc-close" aria-label={t('Stop uploading the editable copy')} onClick={p.onStopCopy}><CloseIcon /></button>
      </div>
      <Progress sent={copy.sent} total={copy.total} label={t('Editable copy')} />
    </>
  ) : copy.kind === 'done' ? (
    <p className="sc-pop-sub sc-copy-done"><CheckIcon /><span>{t('Editable copy uploaded')}</span></p>
  ) : null;
  const partial = copy.kind === 'failed' && (
    <div className="sc-banner warning stack" role="alert">
      <AlertIcon />
      <div className="sc-grow"><p>{t('The editable copy could not be uploaded.')}</p><p>{t('The link works. Only the editable copy is missing.')} {copy.message}</p></div>
      {copy.retry && <button type="button" className="sc-btn quiet small" onClick={p.onRetryCopy}><RetryIcon /><span>{t('Try again')}</span></button>}
    </div>
  );
  const undo = pending && (
    <div className="sc-banner" role="status">
      <TrashIcon />
      <div className="sc-grow"><p>{t('Link deleted.')}</p></div>
      <button type="button" className="sc-btn quiet small" onClick={p.onUndo}>{t('Undo')}</button>
    </div>
  );
  const deleteError = st.deleteError && <div className="sc-banner danger" role="alert"><ErrorIcon /><div className="sc-grow"><p>{st.deleteError}</p></div></div>;

  if (free) {
    const preview = s.preview;
    return frame('dialog', <>
      {head}
      {preview && <div className="sc-pop-big"><PreviewPicture preview={preview} strip={!p.stripOff} /></div>}
      {linkbox}
      {partial}
      <label className="sc-switch">
        <input type="checkbox" role="switch" checked={p.stripOff} onChange={(e) => p.onStripOff(e.target.checked)} />
        <span className="sc-switch-text"><b>{t('Without the strip')}</b><span>{t('See this picture as it would be on Pro.')}</span></span>
      </label>
      {p.stripOff ? (
        <div className="sc-banner">
          <ProIcon />
          <div className="sc-grow"><p>{free.price ? t('Pro removes the strip, also from pictures already shared. From {price} a month.', { price: free.price }) : t('Pro removes the strip, also from pictures already shared.')}</p></div>
          <button type="button" className="sc-btn quiet small link" onClick={p.onPlans}>{t('See plans')}</button>
        </div>
      ) : <>
        {undo || deleteError}
        {!pending && copyRow(false)}
        {!pending && p.more && moreRow}
      </>}
      {copySection}
    </>);
  }

  return frame('dialog', <>
    {head}
    {linkbox}
    {partial}
    {undo || deleteError}
    {!pending && <>{copyRow(true)}{moreRow}</>}
    {copySection}
  </>);
}

/** The polite live region of the popover: progress and results are read out without moving the focus. */
export function ResultAnnouncer({ session }: { session: ResultSession | null }) {
  return <div className="sc-visually-hidden" role="status" aria-live="polite">{session ? announcement(session) : ''}</div>;
}

export interface ResultPopoverProps extends Omit<ResultPopoverViewProps, 'now' | 'place' | 'copied' | 'stripOff' | 'more' | 'onStripOff' | 'onMore'> {
  /** The button the popover hangs from (focus goes back to it on Esc). */
  anchor(): HTMLElement | null;
  /** Opened by the keyboard: the focus moves into the popover. */
  keyboard: boolean;
  /** Copied text (the link right after the share). */
  copied: CopyKind | null;
  /** Free: the switch starts on (test harness). */
  startStripOff?: boolean;
}

const GAP = 8;
const WIDTH = 360;

/** Runs the popover: placement under the anchor, Esc, a click outside, focus, the 429 countdown and the Free switch. */
export function ResultPopover(p: ResultPopoverProps) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ top: number; left: number; arrow: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [stripOff, setStripOff] = useState(!!p.startStripOff);
  const [more, setMore] = useState(false);
  const props = useRef(p); props.current = p;
  const st = p.session.state;

  useLayoutEffect(() => {
    const measure = () => {
      const a = props.current.anchor()?.getBoundingClientRect();
      const vw = window.innerWidth;
      const width = Math.min(WIDTH, vw - 16);
      const centre = a ? a.left + a.width / 2 : vw / 2;
      const left = Math.max(8, Math.min(vw - width - 8, centre - width / 2));
      setPlace({ top: (a ? a.bottom : 40) + GAP, left, arrow: Math.max(14, Math.min(width - 14, centre - left)) });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Esc closes and gives the focus back to the button; a click elsewhere closes (the upload goes on).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // the tag field takes its own Esc (it stops adding a tag)
      if ((e.target as HTMLElement | null)?.classList?.contains('sc-tag-input')) return;
      e.preventDefault(); e.stopPropagation();
      props.current.onClose();
      props.current.anchor()?.focus();
    };
    const down = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target || box.current?.contains(target) || props.current.anchor()?.contains(target)) return;
      props.current.onClose();
    };
    window.addEventListener('keydown', key, true);
    document.addEventListener('pointerdown', down, true);
    return () => { window.removeEventListener('keydown', key, true); document.removeEventListener('pointerdown', down, true); };
  }, []);

  // Opened by the keyboard: the focus goes to the first control of each new state.
  useEffect(() => {
    if (!p.keyboard) return;
    const el = box.current?.querySelector<HTMLElement>('.sc-btn.primary') ?? box.current?.querySelector<HTMLElement>('button, input, select');
    if (el && !box.current?.contains(document.activeElement)) el.focus();
  }, [p.keyboard, st.kind]);

  // The 429 countdown: "Try again" turns on by itself at zero.
  const retryAt = st.kind === 'error' ? st.error.retryAt : null;
  useEffect(() => {
    if (retryAt === null) return;
    setNow(Date.now());
    const h = setInterval(() => { const n = Date.now(); setNow(n); if (n >= retryAt) clearInterval(h); }, 1000);
    return () => clearInterval(h);
  }, [retryAt]);

  return (
    <div ref={box} className="sc-popover-layer">
      <ResultPopoverView {...p} now={now} place={place} stripOff={stripOff} more={more} onStripOff={setStripOff} onMore={() => setMore((m) => !m)} />
    </div>
  );
}
