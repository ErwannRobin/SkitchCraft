// The first-share sheet (issue #287 §3.2, mock-up docs/mockups/cloud/first-share.html): shown the first time a
// picture is shared, in place of the two confirm dialogs and the "Learn more" dialog. It shows the exact picture that
// will be uploaded (redactions burned in, the SkitchCraft strip on Free), three facts, the editable copy switch and
// "How it works". Limits are not listed here: they are explained when one is met, with the service's figures.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { currentLang, t } from '../i18n';
import { useModal } from '../ui/useModal';
import { hasConsented, hasFullSyncConsent, rememberConsent, rememberFullSyncConsent, setShareModePref, type ShareMode } from '../lib/cloud';
import './cloud.css';

/** The picture as the upload will make it: a small copy (data URL) and the size of the real one. */
export interface CloudPreview { url: string; width: number; height: number }

/** Whether sharing in `mode` must first show the sheet: the first share, or the first one with an editable copy. */
export const needsFirstShare = (mode: ShareMode): boolean => !hasConsented() || (mode === 'full' && !hasFullSyncConsent());

/**
 * The person pressed Share link: the same local preference keys as before record the consent, and the switch becomes
 * the default mode (⇧⌘U then shares this way). Returns the mode of this share.
 */
export function acceptFirstShare(keepCopy: boolean): ShareMode {
  const mode: ShareMode = keepCopy ? 'full' : 'picture';
  rememberConsent();
  if (keepCopy) rememberFullSyncConsent();
  setShareModePref(mode);
  return mode;
}

/**
 * The SkitchCraft strip as the service draws it under a picture `width` pixels wide (site/src/share-plans.js, recipe
 * strip-1), as fractions of the width so the preview can draw it at any size. The words are part of the picture: they
 * are never translated.
 */
export function stripLook(width: number) {
  const w = Math.max(1, width);
  const height = Math.max(22, Math.min(56, Math.round(w * 0.035)));
  return {
    height: height / w,
    font: Math.round(height * 0.42) / w,
    margin: Math.round(height * 0.45) / w,
    label: w >= 360 ? 'Made with SkitchCraft · skitchcraft.com' : 'skitchcraft.com',
  };
}

/** Room for the preview in the sheet (CSS px). */
const ROOM = { width: 280, height: 200 };
/** The size a picture is shown at in the sheet. */
export function previewBox(width: number, height: number) {
  const w = Math.max(1, width), h = Math.max(1, height);
  const k = Math.min(1, ROOM.width / w, ROOM.height / h);
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

// Icons of the sheet (16 px, from the mock-up kit). The picture and the strip are never mirrored; "Try again" is.
const Icon = ({ children, mirror }: { children: ReactNode; mirror?: boolean }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className={mirror ? 'sc-mirror' : undefined}>{children}</svg>
);
const GlobeIcon = () => <Icon><circle cx="8" cy="8" r="6" /><path d="M2 8h12M8 2c1.8 1.8 2.5 3.8 2.5 6S9.8 12.2 8 14M8 2C6.2 3.8 5.5 5.8 5.5 8s.7 4.2 2.5 6" /></Icon>;
const RedactIcon = () => <Icon><rect x="2" y="4" width="12" height="8" rx="1.5" /><path d="M5 4v8M8 4v8M11 4v8M2 8h12" /></Icon>;
const TrashIcon = () => <Icon><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" /></Icon>;
const LinkIcon = () => <Icon><path d="M6.5 9.5a3 3 0 0 0 4.2 0l2.1-2.1a3 3 0 0 0-4.2-4.2l-.9.9" /><path d="M9.5 6.5a3 3 0 0 0-4.2 0L3.2 8.6a3 3 0 0 0 4.2 4.2l.9-.9" /></Icon>;
const CloseIcon = () => <Icon><path d="M4 4l8 8M12 4l-8 8" /></Icon>;
const OfflineIcon = () => <Icon><path d="M2 6a9 9 0 0 1 3-1.8M14 6a9 9 0 0 0-6.4-2.4M4.2 8.4a5.5 5.5 0 0 1 2-1.1M11.8 8.4a5.5 5.5 0 0 0-1.6-1M6.5 10.8a2.2 2.2 0 0 1 3 0M8 13h0M2.5 2.5l11 11" /></Icon>;
const ErrorIcon = () => <Icon><circle cx="8" cy="8" r="6.2" /><path d="M8 4.8v4M8 10.8v.4" /></Icon>;
const RetryIcon = () => <Icon mirror><path d="M13 8a5 5 0 1 1-1.5-3.6" /><path d="M13 2.5v3h-3" /></Icon>;

export type PreviewState = { kind: 'loading'; skeleton: boolean } | { kind: 'ready'; preview: CloudPreview } | { kind: 'error' };

export interface FirstShareViewProps {
  /** The size of the picture to share (for the skeleton, before the preview is there). */
  size: { width: number; height: number };
  state: PreviewState;
  /** The account's pictures get the SkitchCraft strip (Free). */
  strip: boolean;
  online: boolean;
  keepCopy: boolean;
  /** The /cloud page of the service's configuration. */
  howUrl: string;
  onKeepCopy(on: boolean): void;
  onRetry(): void;
  onShare(): void;
  onCancel(): void;
  onHow(): void;
}

/** The picture with the strip drawn under it exactly as the service will (proportions of recipe strip-1). */
export function PreviewPicture({ preview, strip }: { preview: CloudPreview; strip: boolean }) {
  const box = previewBox(preview.width, preview.height);
  const look = stripLook(preview.width);
  const px = (f: number) => `${Math.max(1, f * box.width)}px`;
  return (
    <span className="sc-preview-pic" style={{ width: box.width }}>
      <img src={preview.url} width={box.width} height={box.height} alt={t('The picture as it will be shared')} draggable={false} />
      {strip && (
        <span className="sc-strip" aria-hidden="true" style={{ height: px(look.height), fontSize: px(look.font), paddingInlineStart: px(look.margin) }}>{look.label}</span>
      )}
    </span>
  );
}

/** Right-to-left interface languages: the cloud surfaces mirror their layout (cloud.md §6). */
export const textDirection = (lang = currentLang()): 'rtl' | 'ltr' => (['ar', 'he', 'fa', 'ur'].includes(lang) ? 'rtl' : 'ltr');

/** The sheet as it looks in each state (no effects: FirstShareSheet runs it). */
export function FirstShareView(p: FirstShareViewProps) {
  const s = p.state;
  const blocked = !p.online || s.kind === 'error';
  const reasonId = 'first-share-offline';
  const box = previewBox(p.size.width, p.size.height);
  return (
    <div className="sc-sheet" dir={textDirection()} role="dialog" aria-modal="true" aria-labelledby="first-share-title" aria-busy={s.kind === 'loading' || undefined}>
      <header className="sc-sheet-head">
        <h2 id="first-share-title">{t('Share a link to this picture')}</h2>
        <button type="button" className="sc-close" aria-label={t('Close')} onClick={p.onCancel}><CloseIcon /></button>
      </header>
      <div className="sc-sheet-body">
        {!p.online && (
          <div className="sc-banner warning" role="status">
            <OfflineIcon />
            <div className="sc-grow"><p id={reasonId}>{t('You are offline. Share link needs a connection.')}</p></div>
          </div>
        )}
        {s.kind === 'error' ? (
          <div className="sc-preview error">
            <div className="sc-banner danger" role="alert" style={{ width: '100%' }}>
              <ErrorIcon />
              <div className="sc-grow"><p>{t('The preview could not be made.')}</p><p>{t('Nothing was uploaded.')}</p></div>
              <button type="button" className="sc-btn quiet small" onClick={p.onRetry}><RetryIcon /><span>{t('Try again')}</span></button>
            </div>
          </div>
        ) : (
          <div className="sc-preview">
            {s.kind === 'ready'
              ? <PreviewPicture preview={s.preview} strip={p.strip} />
              : <div className={s.skeleton ? 'sc-skel' : undefined} style={{ width: box.width, maxWidth: '100%', aspectRatio: `${box.width} / ${box.height}` }} />}
            {p.online && (
              <p className="sc-preview-cap" role={s.kind === 'loading' ? 'status' : undefined}>
                {s.kind === 'loading' ? t('Preparing the preview…') : t('This is exactly what people with the link will see.')}
              </p>
            )}
          </div>
        )}
        <ul className="sc-facts">
          <li><GlobeIcon /><span>{t('Anyone with the link can see this picture.')}</span></li>
          <li><RedactIcon /><span>{t('Hidden parts are burned in. Nobody can recover them.')}</span></li>
          <li><TrashIcon /><span>{t('You can delete the link at any time.')}</span></li>
        </ul>
        {s.kind !== 'error' && (
          <label className="sc-switch">
            <input type="checkbox" role="switch" checked={p.keepCopy} onChange={(e) => p.onKeepCopy(e.target.checked)} />
            <span className="sc-switch-text">
              <b>{t('Keep an editable copy (private to you)')}</b>
              <span>{t('Open it again later with its annotations, on any device.')}</span>
            </span>
          </label>
        )}
      </div>
      <footer className="sc-sheet-foot">
        <a className="sc-btn quiet link" href={p.howUrl} onClick={(e) => { e.preventDefault(); p.onHow(); }}>{t('How it works')}</a>
        <span className="sc-grow" />
        <button type="button" className="sc-btn quiet" onClick={p.onCancel}>{t('Cancel')}</button>
        <button type="button" className="sc-btn primary" data-first-share-go autoFocus
          aria-disabled={blocked || undefined} aria-describedby={!p.online ? reasonId : undefined}
          onClick={() => { if (!blocked) p.onShare(); }}>
          <LinkIcon /><span>{t('Share link')}</span>
        </button>
      </footer>
    </div>
  );
}

/** Whether the computer is online, kept up to date (it turns Share link back on by itself). */
export function useOnline(): boolean {
  const read = () => typeof navigator === 'undefined' || navigator.onLine !== false;
  const [online, setOnline] = useState(read);
  useEffect(() => {
    const update = () => setOnline(read());
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  return online;
}

export interface FirstShareSheetProps {
  /** The mode asked for: the switch starts there. */
  mode: ShareMode;
  size: { width: number; height: number };
  /** Renders the picture as the upload will (the same render pipeline as publishing). */
  preview(): Promise<CloudPreview>;
  /** Whether the account's new pictures get the strip (the account's `watermark`); true when not known. */
  strip(): Promise<boolean>;
  howUrl: string;
  onHow(): void;
  /** Share link pressed: the consent is recorded, `mode` is this share's. */
  onShare(mode: ShareMode): void;
  onCancel(): void;
}

/** Skeleton only after 150 ms: no flash for a fast preview (cloud.md §4.5). */
const SKELETON_DELAY = 150;

export function FirstShareSheet(p: FirstShareSheetProps) {
  const root = useRef<HTMLDivElement>(null);
  const [keepCopy, setKeepCopy] = useState(p.mode === 'full');
  const [state, setState] = useState<PreviewState>({ kind: 'loading', skeleton: false });
  const [strip, setStrip] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const online = useOnline();
  const props = useRef(p); props.current = p;
  useModal(root, p.onCancel);

  useEffect(() => {
    let live = true;
    setState({ kind: 'loading', skeleton: false });
    const timer = setTimeout(() => { if (live) setState((s) => (s.kind === 'loading' ? { kind: 'loading', skeleton: true } : s)); }, SKELETON_DELAY);
    props.current.preview().then(
      (preview) => { if (live) setState({ kind: 'ready', preview }); },
      () => { if (live) setState({ kind: 'error' }); },
    ).finally(() => clearTimeout(timer));
    return () => { live = false; clearTimeout(timer); };
  }, [attempt]);
  useEffect(() => {
    let live = true;
    props.current.strip().then((s) => { if (live) setStrip(s); }, () => {});
    return () => { live = false; };
  }, []);

  return (
    <div ref={root} className="sc-scrim" onPointerDown={(e) => { if (e.target === e.currentTarget) p.onCancel(); }}>
      <FirstShareView size={p.size} state={state} strip={strip} online={online} keepCopy={keepCopy} howUrl={p.howUrl}
        onKeepCopy={setKeepCopy} onRetry={() => setAttempt((n) => n + 1)} onHow={p.onHow} onCancel={p.onCancel}
        onShare={() => p.onShare(acceptFirstShare(keepCopy))} />
    </div>
  );
}
