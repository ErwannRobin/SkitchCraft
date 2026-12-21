import { useCallback, useRef, useState, type ReactNode } from 'react';
import { t } from '../i18n';
import { useModal } from '../ui/useModal';
import { ExportSheet } from './ExportSheet';
import { SaveAsSheet } from './SaveAsSheet';
import type { ExportChoice, ExportSheetProps } from './exportChoice';
import { PasswordDialog } from './PasswordDialog';
import './session.css';

export interface DialogButton { id: string; label: string; kind?: 'primary' | 'danger' }
export interface ConfirmSpec {
  title: string; message?: string;
  buttons: DialogButton[];
  /** Returned for Esc and a click on the scrim; default: the last button. */
  cancelId?: string;
  /** Button that gets the initial focus; default: the first primary button, else the cancel button. */
  focusId?: string;
}

function ConfirmDialog({ spec, onChoose }: { spec: ConfirmSpec; onChoose(id: string): void }) {
  const root = useRef<HTMLDivElement>(null);
  const cancel = spec.cancelId ?? spec.buttons[spec.buttons.length - 1].id;
  useModal(root, () => onChoose(cancel));
  const focus = spec.focusId ?? spec.buttons.find((b) => b.kind === 'primary')?.id ?? cancel;
  return (
    <div className="overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) onChoose(cancel); }}>
      <div ref={root} className="sheet dlg dlg-narrow" role="dialog" aria-modal="true" aria-labelledby="dlg-title" aria-describedby={spec.message ? 'dlg-msg' : undefined}>
        <div className="dlg-body">
          <h2 id="dlg-title">{t(spec.title)}</h2>
          {spec.message && <p id="dlg-msg" className="dlg-info">{t(spec.message)}</p>}
          <div className="dlg-actions">
            {spec.buttons.map((b) => (
              <button key={b.id} type="button" className={`dlg-btn${b.kind ? ` ${b.kind}` : ''}`} autoFocus={b.id === focus} onClick={() => onChoose(b.id)}>{t(b.label)}</button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

type Req =
  | { id: number; kind: 'confirm'; spec: ConfirmSpec; resolve(v: string): void }
  | { id: number; kind: 'password'; name: string; wrong: boolean; resolve(v: string | null): void }
  | { id: number; kind: 'export'; spec: Omit<ExportSheetProps, 'onSubmit' | 'onCancel'>; resolve(v: ExportChoice | null): void };

export interface Dialogs {
  /** Resolves with the id of the chosen button. */
  confirm(spec: ConfirmSpec): Promise<string>;
  /** The Save As or the Export sheet (`spec.mode`). Resolves with the chosen options, or null when cancelled. */
  exportSheet(spec: Omit<ExportSheetProps, 'onSubmit' | 'onCancel'>): Promise<ExportChoice | null>;
  /** Asks for a PDF's password; resolves with it, or null when cancelled. */
  askPassword(name: string, wrong: boolean): Promise<string | null>;
  /** Render once at the app root. */
  ui: ReactNode;
  /** A dialog is showing or queued: the app's own shortcuts must stand down. */
  open: boolean;
}

/** Promise-based dialogs; requests made while one is showing wait their turn. */
export function useDialogs(): Dialogs {
  const [queue, setQueue] = useState<Req[]>([]);
  const next = useRef(1);
  const confirm = useCallback((spec: ConfirmSpec) => new Promise<string>((resolve) => setQueue((q) => [...q, { id: next.current++, kind: 'confirm', spec, resolve }])), []);
  const exportSheet = useCallback((spec: Omit<ExportSheetProps, 'onSubmit' | 'onCancel'>) =>
    new Promise<ExportChoice | null>((resolve) => setQueue((q) => [...q, { id: next.current++, kind: 'export', spec, resolve }])), []);
  const askPassword = useCallback((name: string, wrong: boolean) =>
    new Promise<string | null>((resolve) => setQueue((q) => [...q, { id: next.current++, kind: 'password', name, wrong, resolve }])), []);
  const head = queue[0];
  const settle = (id: number) => setQueue((q) => q.filter((r) => r.id !== id));
  let ui: ReactNode = null;
  if (head?.kind === 'confirm') ui = <ConfirmDialog key={head.id} spec={head.spec} onChoose={(v) => { head.resolve(v); settle(head.id); }} />;
  else if (head?.kind === 'password') ui = <PasswordDialog key={head.id} name={head.name} wrong={head.wrong} onSubmit={(v) => { head.resolve(v); settle(head.id); }} onCancel={() => { head.resolve(null); settle(head.id); }} />;
  else if (head?.kind === 'export') {
    const Sheet = head.spec.mode === 'save' ? SaveAsSheet : ExportSheet;
    ui = <Sheet key={head.id} {...head.spec} onSubmit={(o) => { head.resolve(o); settle(head.id); }} onCancel={() => { head.resolve(null); settle(head.id); }} />;
  }
  return { confirm, exportSheet, askPassword, ui, open: queue.length > 0 };
}
