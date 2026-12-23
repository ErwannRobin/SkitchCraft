// The dialogs of folders and tags in the Cloud library (docs/ui/cloud.md §4.11): deleting a folder (what it holds moves
// up, or its pictures are deleted too, asked twice), deleting a tag, and naming a new tag.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '../../i18n';
import type { CloudFolder } from '../../lib/cloud';
import { useModal } from '../../ui/useModal';
import { numText } from './Items';
import { CloseIcon, ErrorIcon, TrashIcon } from './icons';

function Sheet({ title, alert, onClose, children }: { title: string; alert?: boolean; onClose(): void; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useModal(root, onClose);
  return (
    <div className="lw-dialog" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={root} tabIndex={-1} className="sc-sheet" role={alert ? 'alertdialog' : 'dialog'} aria-modal="true" aria-labelledby="lw-dlg-t">
        <div className="sc-sheet-head"><h2 id="lw-dlg-t">{title}</h2><button type="button" className="sc-close" aria-label={t('Close')} onClick={onClose}><CloseIcon /></button></div>
        {children}
      </div>
    </div>
  );
}

export function DeleteFolderDialog({ folder, parentName, pictures, folders, allPictures, onDelete, onClose }: {
  folder: CloudFolder; parentName: string;
  /** Pictures directly in it, folders directly in it, and pictures in it and in every folder inside it. */
  pictures: number; folders: number; allPictures: number;
  onDelete(withPictures: boolean): void; onClose(): void;
}) {
  const [all, setAll] = useState(false);
  const [sure, setSure] = useState(false);
  const back = useRef<HTMLButtonElement>(null);
  const radio = useRef<HTMLInputElement>(null);
  useEffect(() => { (sure ? back.current : radio.current)?.focus(); }, [sure]);
  if (sure) {
    return (
      <Sheet key="sure" alert title={t('Delete the pictures of “{name}” for good?', { name: folder.name })} onClose={onClose}>
        <div className="sc-sheet-body">
          <div className="sc-banner danger"><ErrorIcon /><div className="sc-grow">
            <p>{t('Their links stop working at once. People who open them see that the picture is gone.')}</p>
            <p>{t('Editable copies are deleted too. This cannot be undone.')}</p></div></div>
          <p className="lw-dlg-p lw-muted">{t('Pictures: {n}', { n: numText(allPictures) })} · {t('The folder “{name}” and the folders inside it are deleted as well.', { name: folder.name })}</p>
        </div>
        <div className="sc-sheet-foot"><span className="sc-grow" />
          <button ref={back} type="button" className="sc-btn quiet" onClick={() => setSure(false)}>{t('Go back')}</button>
          <button type="button" className="sc-btn secondary danger" onClick={() => onDelete(true)}><TrashIcon size={14} /><span>{t('Delete folder and pictures')}</span></button>
        </div>
      </Sheet>
    );
  }
  const choice = (on: boolean, title: string, note: string) => (
    <label className={`lw-choice${all === on ? ' on' : ''}`}>
      <input ref={on ? undefined : radio} type="radio" name="lw-dlg-choice" checked={all === on} onChange={() => setAll(on)} />
      <span><b>{title}</b><span className="lw-muted">{note}</span></span>
    </label>
  );
  return (
    <Sheet key="ask" title={t('Delete the folder “{name}”?', { name: folder.name })} onClose={onClose}>
      <div className="sc-sheet-body">
        <p className="lw-dlg-p lw-muted">{t('Pictures: {n}', { n: numText(pictures) })} · {t('Folders: {n}', { n: numText(folders) })}</p>
        <div className="lw-choices" role="radiogroup" aria-labelledby="lw-dlg-t">
          {choice(false, t('Move what it holds to “{folder}”', { folder: parentName }), t('No picture is deleted and no link changes. This is the usual choice.'))}
          {choice(true, t('Delete the folder and its pictures'), t('Its pictures and their links are deleted for good.'))}
        </div>
      </div>
      <div className="sc-sheet-foot"><span className="sc-grow" />
        <button type="button" className="sc-btn quiet" onClick={onClose}>{t('Cancel')}</button>
        {all ? <button type="button" className="sc-btn secondary danger" onClick={() => setSure(true)}>{t('Delete folder and pictures…')}</button>
          : <button type="button" className="sc-btn primary" onClick={() => onDelete(false)}>{t('Delete folder')}</button>}
      </div>
    </Sheet>
  );
}

export function DeleteTagDialog({ name, onDelete, onClose }: { name: string; onDelete(): void; onClose(): void }) {
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => { cancel.current?.focus(); }, []);
  return (
    <Sheet alert title={t('Delete the tag “{name}”?', { name })} onClose={onClose}>
      <div className="sc-sheet-body"><p className="lw-dlg-p">{t('It is removed from every picture. No picture is deleted.')}</p></div>
      <div className="sc-sheet-foot"><span className="sc-grow" />
        <button ref={cancel} type="button" className="sc-btn quiet" onClick={onClose}>{t('Cancel')}</button>
        <button type="button" className="sc-btn secondary danger" onClick={onDelete}><TrashIcon size={14} /><span>{t('Delete tag')}</span></button>
      </div>
    </Sheet>
  );
}

export function NewTagDialog({ maxLength, onAdd, onClose }: { maxLength: number; onAdd(name: string): void; onClose(): void }) {
  const [text, setText] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);
  const name = text.replace(/\s+/g, ' ').trim();
  return (
    <Sheet title={t('New tag')} onClose={onClose}>
      <form className="lw-dlg-form" onSubmit={(e) => { e.preventDefault(); if (name) onAdd(name); }}>
        <div className="sc-sheet-body">
          <label className="lw-dlg-field"><span>{t('Tag name')}</span>
            <input ref={input} className="sc-input" type="text" value={text} maxLength={maxLength} autoComplete="off" dir="auto" onChange={(e) => setText(e.target.value)} /></label>
        </div>
        <div className="sc-sheet-foot"><span className="sc-grow" />
          <button type="button" className="sc-btn quiet" onClick={onClose}>{t('Cancel')}</button>
          <button type="submit" className="sc-btn primary" aria-disabled={!name || undefined}>{t('Add tag')}</button>
        </div>
      </form>
    </Sheet>
  );
}
