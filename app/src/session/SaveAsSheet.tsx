// Save As: which file to write. A format (and, in advanced mode, its options), then the native save dialog.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { t } from '../i18n';
import { CloseIcon } from '../ui/icons';
import { useModal } from '../ui/useModal';
import type { ExportFormatId } from '../lib/types';
import { FORMATS, ORA_MERGE_NOTE } from './save';
import { formatBytes } from './fileSize';
import { GifOptionsFields, LossNotes, Note, PictureOptions, SheetActions, extraCaption, extraName, formatCaption, formatName, useExportChoice, type ExportSheetProps } from './exportChoice';
import './session.css';

const ALL = FORMATS.map((f) => f.id);
/** The picture formats of the simple sheet; "More formats…" shows the others and the options. */
const SIMPLE: readonly ExportFormatId[] = ['png', 'jpeg'];

function Card(p: { label: string; caption: string; size?: number | null; checked: boolean; onSelect(): void }) {
  return (
    <button type="button" role="radio" aria-checked={p.checked} tabIndex={p.checked ? 0 : -1} className="fmt-card" autoFocus={p.checked} onClick={p.onSelect}>
      <span className="fmt-top">
        <span className="fmt-name">{p.label}</span>
        {p.size != null && <span className="fmt-size">≈ {formatBytes(p.size)}</span>}
      </span>
      <span className="fmt-cap">{p.caption}</span>
    </button>
  );
}

export function SaveAsSheet(p: ExportSheetProps) {
  const root = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const simple = !!p.simple && !expanded;
  const listed = simple ? SIMPLE : ALL;
  const c = useExportChoice(p, listed, true);
  useModal(root, p.onCancel);
  // the button that expands the sheet goes away: the keyboard continues on the chosen card
  useEffect(() => { if (expanded) root.current?.querySelector<HTMLElement>('.fmt-card[aria-checked="true"]')?.focus(); }, [expanded]);

  // Arrow keys move the choice across every card (pictures, then documents).
  const onKeys = (e: KeyboardEvent) => {
    const cards = Array.from(root.current?.querySelectorAll<HTMLElement>('.fmt-card') ?? []);
    const i = cards.indexOf(document.activeElement as HTMLElement);
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (i < 0 || !step) return;
    e.preventDefault();
    const next = cards[(i + step + cards.length) % cards.length];
    next.click(); next.focus();
  };

  const pictureCards = c.pictures && FORMATS.filter((f) => listed.includes(f.id)).map((f) => (
    <Card key={f.id} label={formatName(f.id, f.label)} caption={formatCaption(f.id)} size={c.pictureSize(f.id)} checked={!c.extra && c.format === f.id} onSelect={() => c.selectPicture(f.id)} />
  ));
  const extraCards = c.extras.map((x) => (
    <Card key={x.id} label={extraName(x)} caption={extraCaption(x)} size={c.extraSize(x)} checked={c.extra === x.id} onSelect={() => c.selectExtra(x.id)} />
  ));
  const both = c.pictures && c.extras.length > 0;

  return (
    <div className="overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) p.onCancel(); }}>
      <div ref={root} className="sheet dlg dlg-export" role="dialog" aria-modal="true" aria-labelledby="save-as-title">
        <header className="sheet-head">
          <h2 id="save-as-title">{t('Save As')}</h2>
          <button type="button" className="icon-btn small" onClick={p.onCancel} aria-label={t('Close')}><CloseIcon /></button>
        </header>
        <form className="dlg-body" onSubmit={(e) => { e.preventDefault(); p.onSubmit(c.choice()); }}>
          <div className="export-formats" role="radiogroup" aria-label={t('Format')} onKeyDown={onKeys}>
            {simple || !both ? (
              <div className="fmt-grid">{pictureCards}{extraCards}</div>
            ) : (<>
              <div className="dlg-field"><span className="dlg-label">{t('Picture')}</span><div className="fmt-grid">{pictureCards}</div></div>
              <div className="dlg-field"><span className="dlg-label">{t('Document')}</span><div className="fmt-grid">{extraCards}</div></div>
            </>)}
          </div>
          {simple && c.pictures && <button type="button" className="link-btn" onClick={() => setExpanded(true)}>{t('More formats…')}</button>}
          <GifOptionsFields p={p} c={c} />
          {!simple && (<>
            <PictureOptions c={c} notes />
            {c.chosenExtra?.note && <Note>{c.chosenExtra.note}</Note>}
            {!c.extra && c.format === 'ora' && <Note>{t('Keeps annotations on their own layer; they become pixels when reopened.')}</Note>}
            {!c.extra && c.format === 'ora' && p.sourceOra && <Note>{t(ORA_MERGE_NOTE)}</Note>}
            {!c.extra && c.format !== 'ora' && p.annotated && <Note>{t('Annotations are flattened into the exported image.')}</Note>}
          </>)}
          <LossNotes p={p} c={c} />
          <SheetActions p={p} c={c} focusSave={!!p.simple} />
        </form>
      </div>
    </div>
  );
}
