// The shared chip (issue #287 §3.3, docs/ui/cloud.md §4.3, mock-up docs/mockups/cloud/shared-chip.html): next to the
// picture's name in the top bar when the open picture has a link. It shows from local data (the pairing in SQLite),
// so it needs no request; the views are read when its menu opens. Its menu has the link's actions; when the picture
// changed since it was shared, it says so and offers "Share a new link". Offline, the actions that need the network
// are disabled with the reason.
import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { t } from '../i18n';
import { textDirection } from './FirstShareSheet';
import { CheckIcon, CopyIcon, FolderIcon, ImageIcon, MarkdownIcon, OfflineIcon, OpenIcon, TrashIcon } from './ResultPopover';
import { shownLink, type CopyKind } from './resultPopoverModel';
import { chipLabel, dateText, fileViewsText, pageViewsText, viewsText, type ChipKind, type SharedLink, type ViewsState } from './sharedChipModel';
import './cloud.css';

const Icon = ({ children, size = 16 }: { children: ReactNode; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{children}</svg>
);
const LinkIcon = ({ size }: { size?: number }) => <Icon size={size}><path d="M6.5 9.5l3-3M7 4.5l1-1a2.8 2.8 0 0 1 4 4l-1 1M9 11.5l-1 1a2.8 2.8 0 0 1-4-4l1-1" /></Icon>;
const ChevronIcon = () => <Icon size={12}><path d="M4.5 6.5L8 10l3.5-3.5" /></Icon>;
const EyeIcon = () => <Icon><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" /><circle cx="8" cy="8" r="2" /></Icon>;

export interface SharedChipViewProps {
  link: SharedLink;
  kind: ChipKind;
  online: boolean;
  views: ViewsState;
  open: boolean;
  /** A copy just went to the clipboard: the chip says "Copied" for a moment. */
  copied: boolean;
  /** Delete waits for Undo (5 s): the chip is replaced by "Link deleted" and Undo. */
  deleting: boolean;
  onToggle(): void;
  onCopy(kind: CopyKind): void;
  onOpen(): void;
  /** Shows the picture in the Cloud library (absent: not offered). */
  onLibrary?(): void;
  onDelete(): void;
  onUndo(): void;
  onShareNew(): void;
}

const MENU_ID = 'sc-chip-menu';

function Item({ icon, label, why, danger, onClick }: { icon: ReactNode; label: string; why?: string | null; danger?: boolean; onClick(): void }) {
  return (
    <button type="button" role="menuitem" tabIndex={-1} className={`sc-menu-item${danger ? ' danger' : ''}`} aria-disabled={why ? true : undefined}
      onClick={() => { if (!why) onClick(); }}>
      {icon}<span>{label}</span>{why && <span className="sc-why">{why}</span>}
    </button>
  );
}

/** The views of the page and of the file (skeletons while they are read). */
function Views({ views }: { views: ViewsState }) {
  if (views.kind === 'unknown') return null;
  if (views.kind === 'loading') {
    return <div className="sc-views" aria-busy="true"><span className="sc-skel" style={{ inlineSize: 90, blockSize: 14 }} /><span className="sc-skel" style={{ inlineSize: 76, blockSize: 14 }} /></div>;
  }
  return (
    <div className="sc-views">
      <span><EyeIcon /><span>{pageViewsText(views.page)}</span></span>
      <span><ImageIcon /><span>{fileViewsText(views.raw)}</span></span>
    </div>
  );
}

/** The chip and its menu, as drawn (SharedChip runs them). */
export function SharedChipView(p: SharedChipViewProps) {
  const { link, kind, online, views } = p;
  if (p.deleting) {
    return (
      <span className="sc-chip-undo">
        <TrashIcon /><span>{t('Link deleted.')}</span>
        <button type="button" className="sc-btn quiet small" onClick={p.onUndo}>{t('Undo')}</button>
      </span>
    );
  }
  const changed = kind === 'changed';
  const offline = !online;
  const why = offline ? t('Needs a connection') : null;
  const tone = changed ? ' warning' : offline ? '' : ' accent';
  const shownViews = views.kind === 'known' && !changed ? viewsText(views.page + views.raw) : null;
  return (
    <>
      <button type="button" className={`sc-chip sc-shared-chip${tone}`} data-shared-chip aria-haspopup="menu" aria-expanded={p.open} aria-controls={p.open ? MENU_ID : undefined}
        aria-label={chipLabel(kind, views)} title={link.url} onClick={p.onToggle}>
        {p.copied ? <CheckIcon /> : <LinkIcon size={14} />}
        <span>{p.copied ? t('Copied') : changed ? t('Changed since shared') : t('Shared')}</span>
        {shownViews && !p.copied && <><span aria-hidden="true">·</span><span>{shownViews}</span></>}
        <ChevronIcon />
      </button>
      {p.open && (
        <div className="sc-chip-menu">
          <div className="sc-menu-head">
            {changed ? <>
              <p className="sc-pop-sub">{t('You changed this picture after sharing it on {date}. The link still shows the old version.', { date: dateText(link.sharedAt) })}</p>
              <button type="button" className="sc-btn primary small block" aria-disabled={offline || undefined} aria-describedby={offline ? 'sc-chip-why' : undefined}
                onClick={() => { if (!offline) p.onShareNew(); }}><LinkIcon /><span>{t('Share a new link')}</span></button>
              {offline && <p className="sc-pop-sub" id="sc-chip-why">{t('Needs a connection')}</p>}
            </> : <>
              {offline && <div className="sc-banner warning"><OfflineIcon /><div className="sc-grow"><p>{t('You are offline. Views may be out of date.')}</p></div></div>}
              <div className="sc-linkbox"><span title={link.url}>{shownLink(link.url)}</span></div>
              <Views views={views} />
              {offline && views.kind === 'known' && <p className="sc-pop-sub">{t('As of {date}', { date: dateText(views.at) })}</p>}
            </>}
          </div>
          <div className="sc-menu-sep" />
          <div role="menu" id={MENU_ID} aria-label={t('Link')}>
            {changed ? <>
              <Item icon={<CopyIcon />} label={t('Copy the old link')} onClick={() => p.onCopy('link')} />
              <Item icon={<OpenIcon />} label={t('Open')} why={why} onClick={p.onOpen} />
              <div role="separator" className="sc-menu-sep" />
              <Item icon={<TrashIcon />} label={t('Delete the old link')} why={why} danger onClick={p.onDelete} />
            </> : <>
              <Item icon={<CopyIcon />} label={t('Copy link')} onClick={() => p.onCopy('link')} />
              {!offline && link.rawUrl && <Item icon={<ImageIcon />} label={t('Copy image link')} onClick={() => p.onCopy('image')} />}
              {link.rawUrl && <Item icon={<MarkdownIcon />} label={t('Copy Markdown')} onClick={() => p.onCopy('markdown')} />}
              <Item icon={<OpenIcon />} label={t('Open')} why={why} onClick={p.onOpen} />
              {p.onLibrary && !offline && <Item icon={<FolderIcon />} label={t('Show in the Cloud library')} onClick={p.onLibrary} />}
              <div role="separator" className="sc-menu-sep" />
              <Item icon={<TrashIcon />} label={t('Delete link')} why={why} danger onClick={p.onDelete} />
            </>}
          </div>
        </div>
      )}
    </>
  );
}

/** The live region of the chip: "Link copied", "Link deleted." (polite, the focus does not move). */
export function SharedChipAnnouncer({ message }: { message: string }) {
  return <div className="sc-visually-hidden" role="status" aria-live="polite">{message}</div>;
}

export interface SharedChipProps extends SharedChipViewProps {
  /** Close the menu (Esc, a click elsewhere, Tab, an action). */
  onClose(): void;
  /** The menu was opened from the keyboard: the focus goes to its first item. */
  keyboard: boolean;
}

/** Runs the chip: Esc and a click elsewhere close the menu, arrow keys move in it, the focus comes back to the chip. */
export function SharedChip(p: SharedChipProps) {
  const root = useRef<HTMLSpanElement>(null);
  const props = useRef(p); props.current = p;
  const items = () => [...(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
  const chip = () => root.current?.querySelector<HTMLElement>('[data-shared-chip]') ?? null;

  useEffect(() => {
    if (!p.open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault(); e.stopPropagation();
      props.current.onClose();
      chip()?.focus();
    };
    const down = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && !root.current?.contains(target)) props.current.onClose();
    };
    window.addEventListener('keydown', key, true);
    document.addEventListener('pointerdown', down, true);
    if (props.current.keyboard) {
      const head = root.current?.querySelector<HTMLElement>('.sc-menu-head .sc-btn.primary:not([aria-disabled="true"])');
      (head ?? items()[0])?.focus();
    }
    return () => { window.removeEventListener('keydown', key, true); document.removeEventListener('pointerdown', down, true); };
  }, [p.open]);

  // the keys of the chip and of its menu: arrows move between the items (from the chip too), Tab closes
  const onKey = (e: ReactKeyboardEvent<HTMLSpanElement>) => {
    if (!props.current.open) return;
    const list = items();
    if (!list.length) return;
    const at = list.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => { e.preventDefault(); list[(i + list.length) % list.length].focus(); };
    if (e.key === 'ArrowDown') go(at + 1);
    else if (e.key === 'ArrowUp') go(at < 0 ? list.length - 1 : at - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(list.length - 1);
    else if (e.key === 'Tab') { props.current.onClose(); }
  };

  return (
    <span ref={root} className="sc-chip-wrap" dir={textDirection()} onKeyDown={onKey}>
      <SharedChipView {...p} />
    </span>
  );
}
