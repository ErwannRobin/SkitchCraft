import { ChevronIcon, CopyIcon, DocIcon, ExportIcon, OpenIcon, TrashIcon } from './icons';
import { PopList, usePopover } from './Popover';

interface Props {
  docName: string | null;
  mock: boolean; busy: boolean; canClear: boolean;
  onOpenImage(): void; onOpenFolder(): void; onCopy(): void; onExport(): void; onClear(): void; onClose(): void;
}

export function TopBar({ docName, mock, busy, canClear, onOpenImage, onOpenFolder, onCopy, onExport, onClear, onClose }: Props) {
  const name = usePopover();
  const open = usePopover();
  const has = docName != null;
  return (
    <header className="topbar" role="toolbar" aria-label="Main toolbar">
      <div className="top-left" ref={name.root}>
        <button type="button" data-trigger className="doc-name" disabled={!has} aria-haspopup="menu" aria-expanded={name.open} onClick={() => name.setOpen(!name.open)} title="Document menu">
          <DocIcon /><span className="doc-title">{docName ?? 'No image'}</span><ChevronIcon />
        </button>
        {name.open && (
          <PopList label="Document">
            <button type="button" data-item role="menuitem" className="pop-item" onClick={() => { name.close(false); onClose(); }}>Close image</button>
          </PopList>
        )}
      </div>

      <div className="top-centre" ref={open.root}>
        <div className="split">
          <button type="button" className="split-main" onClick={onOpenImage} title="Open image (⌘O)"><OpenIcon /><span>Open image…</span></button>
          <button type="button" data-trigger className="split-arrow" aria-label="More open options" aria-haspopup="menu" aria-expanded={open.open} onClick={() => open.setOpen(!open.open)}><ChevronIcon /></button>
        </div>
        {open.open && (
          <PopList label="Open" align="center">
            <button type="button" data-item role="menuitem" className="pop-item" onClick={() => { open.close(false); onOpenImage(); }}>Open image…<kbd>⌘O</kbd></button>
            <button type="button" data-item role="menuitem" className="pop-item" onClick={() => { open.close(false); onOpenFolder(); }}>Open folder…<kbd>⇧⌘O</kbd></button>
          </PopList>
        )}
      </div>

      <div className="top-right">
        {mock && <span className="badge" title="No Tauri backend detected: synthetic image and folder">MOCK</span>}
        <button type="button" className="icon-btn" onClick={onCopy} disabled={!has || busy} aria-label="Copy flattened image" title="Copy (⌘C)"><CopyIcon /></button>
        <button type="button" className="icon-btn" onClick={onExport} disabled={!has || busy} aria-label="Export" title="Export… (⌘S)"><ExportIcon /></button>
        <button type="button" className="icon-btn" onClick={onClear} disabled={!has || !canClear} aria-label="Clear annotations" title="Clear annotations (undoable)"><TrashIcon /></button>
      </div>
    </header>
  );
}
