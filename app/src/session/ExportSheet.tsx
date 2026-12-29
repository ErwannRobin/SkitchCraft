// Export (the Share button): the places a picture can go to, right under the title bar; the format is a menu in it.
import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../i18n';
import { ChevronIcon, CloseIcon, Svg } from '../ui/icons';
import { useModal } from '../ui/useModal';
import type { ExportFormatId } from '../lib/types';
import { FORMATS, ORA_MERGE_NOTE } from './save';
import type { SendGroup, SendTarget } from './sendTargets';
import { shareUsage, usedFirst } from './shareUsage';
import { MARK_VIEWBOX } from './socialMarks';
import { shareModePref } from '../lib/cloud';
import { GifOptionsFields, LossNotes, Note, PictureOptions, SheetActions, extraName, formatName, useExportChoice, type ExportChoiceState, type ExportSheetProps } from './exportChoice';
import './session.css';

const NONE: readonly ExportFormatId[] = [];

const groupCaption = (k: 'system' | 'social' | 'cloud'): string => (k === 'system' ? t('Copy & system') : k === 'social' ? t('Social networks') : t('Cloud'));
const sectionOf = (g: SendGroup): 'system' | 'social' | 'cloud' => (g === 'copy' ? 'system' : g);

/** A chain link (the Share link tile, the top bar button). */
export function LinkGlyph({ size = 18 }: { size?: number }) {
  return <Svg size={size}><path d="M10 14a4 4 0 005.66 0l3-3a4 4 0 00-5.66-5.66l-1 1" /><path d="M14 10a4 4 0 00-5.66 0l-3 3a4 4 0 005.66 5.66l1-1" /></Svg>;
}

/** The picture of a destination (a tile, a quick button of the top bar): its own icon, else a glyph, a brand mark or a monogram. */
export function SendBadge({ target }: { target: SendTarget }) {
  return target.icon
    ? <img className="send-icon" src={target.icon} alt="" draggable={false} />
    : target.id === 'copy'
      ? <span className="send-icon send-mono copy" aria-hidden="true"><Svg size={18}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 012-2h9" /></Svg></span>
      : target.id === 'link'
        ? <span className="send-icon send-mono copy" aria-hidden="true"><LinkGlyph /></span>
      : target.mark
        ? <span className="send-icon send-mono" style={{ background: target.tint }} aria-hidden="true"><svg width="18" height="18" viewBox={MARK_VIEWBOX} fill="#fff"><path d={target.mark} /></svg></span>
        : <span className="send-icon send-mono" style={{ background: target.tint }} aria-hidden="true">{target.monogram}</span>;
}

function Tile({ target, off, onSend }: { target: SendTarget; off?: string; onSend(): void }) {
  const reason = target.reason ?? off;
  return (
    <button type="button" className="send-tile" disabled={!!reason} title={reason ?? target.hint ?? target.label} aria-label={reason ? `${target.label} (${reason})` : undefined} onClick={onSend}>
      <SendBadge target={target} />
      <span className="send-label">{target.label}</span>
    </button>
  );
}

/** The format as a compact menu, for the title bar. */
function FormatMenu({ c }: { c: ExportChoiceState }) {
  const pictures = c.pictures && FORMATS.map((f) => <option key={f.id} value={`p:${f.id}`}>{formatName(f.id, f.label)}</option>);
  const extras = c.extras.map((x) => <option key={x.id} value={`x:${x.id}`}>{extraName(x)}</option>);
  const pick = (v: string) => { if (v.startsWith('x:')) c.selectExtra(v.slice(2)); else c.selectPicture(v.slice(2) as ExportFormatId); };
  return (
    <span className="fmt-menu">
      <select aria-label={t('Format')} title={t('Format')} value={c.extra ? `x:${c.extra}` : `p:${c.format}`} onChange={(e) => pick(e.target.value)}>
        {pictures && extras.length > 0
          ? <><optgroup label={t('Picture')}>{pictures}</optgroup><optgroup label={t('Document')}>{extras}</optgroup></>
          : <>{pictures}{extras}</>}
      </select>
      <ChevronIcon />
    </span>
  );
}

export function ExportSheet(p: ExportSheetProps) {
  const root = useRef<HTMLDivElement>(null);
  const c = useExportChoice(p, NONE, false);
  useModal(root, p.onCancel);

  // Share tiles: may arrive after the sheet opened.
  const [targets, setTargets] = useState<SendTarget[]>(Array.isArray(p.send) ? p.send : []);
  useEffect(() => {
    let live = true;
    if (Array.isArray(p.send)) setTargets(p.send);
    else if (p.send) p.send.then((v) => { if (live) setTargets(Array.isArray(v) ? v : []); }, () => {});
    return () => { live = false; };
  }, [p.send]);
  // The destinations used most come first in their group (issue #327), in the order they had when the sheet opened.
  const [used] = useState(shareUsage);
  const sections = useMemo(() => {
    const by: Record<'system' | 'social' | 'cloud', SendTarget[]> = { system: [], social: [], cloud: [] };
    for (const x of usedFirst(targets, used)) by[sectionOf(x.group)].push(x);
    return (Object.keys(by) as (keyof typeof by)[]).filter((k) => by[k].length > 0).map((k) => ({ key: k, items: by[k] }));
  }, [targets, used]);
  /** Only a picture can be copied, posted or put in a cloud folder: with a document destination chosen those tiles wait. */
  const offFor = (g: SendGroup): string | undefined => (c.chosenExtra?.estimateGif ? t('Save the GIF, then share the file') : c.extra && g !== 'system' ? t('Choose a picture format to use this') : undefined);


  // Share link: the picture only, or also its editable document (full sync); starts from the default of Settings.
  const linkTile = targets.find((x) => x.id === 'link');
  const [fullSync, setFullSync] = useState(() => shareModePref() === 'full');

  return (
    <div className="overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) p.onCancel(); }}>
      <div ref={root} className="sheet dlg dlg-export dlg-share" role="dialog" aria-modal="true" aria-labelledby="export-title">
        <header className="sheet-head">
          <h2 id="export-title">{t('Export')}</h2>
          <FormatMenu c={c} />
          <button type="button" className="icon-btn small" onClick={p.onCancel} aria-label={t('Close')}><CloseIcon /></button>
        </header>
        <form className="dlg-body" onSubmit={(e) => { e.preventDefault(); p.onSubmit(c.choice()); }}>
          <LossNotes p={p} c={c} />
          {!c.extra && c.format === 'ora' && p.sourceOra && <Note>{t(ORA_MERGE_NOTE)}</Note>}
          {!p.simple && <PictureOptions c={c} />}
          <GifOptionsFields p={p} c={c} />
          {sections.length > 0 && (
            <div className="export-send share">
              <span className="dlg-label">{t('Share')}</span>
              {sections.map((sec) => (
                <div key={sec.key} className="send-group" role="group" aria-label={sections.length > 1 ? groupCaption(sec.key) : t('Share')}>
                  {sections.length > 1 && <span className="send-cap">{groupCaption(sec.key)}</span>}
                  <div className="send-grid">
                    {sec.items.map((x) => <Tile key={x.id} target={x} off={offFor(x.group)} onSend={() => p.onSubmit({ ...c.choice(), send: x.id, ...(x.id === 'link' ? { fullSync } : {}) })} />)}
                  </div>
                </div>
              ))}
              {linkTile && (
                <label className="send-option" title={t('Only you can open the editable copy; redactions are burned into it first')}>
                  <input type="checkbox" checked={fullSync} disabled={!!linkTile.reason} onChange={(e) => setFullSync(e.target.checked)} />
                  {t('Share link: keep an editable copy (private to you)')}
                </label>
              )}
            </div>
          )}
          <SheetActions p={p} c={c} focusSave />
        </form>
      </div>
    </div>
  );
}
