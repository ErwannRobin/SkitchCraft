import { useCallback, useEffect, useRef, useState } from 'react';
import { t as tr } from '../i18n';

export interface ToastAction { label: string; run(): void }
export interface Toast { id: number; kind: 'info' | 'error'; text: string; detail?: string; action?: ToastAction }

/** Most notifications kept at once; older ones are dropped. */
export const TOAST_MAX = 5;
/** Older notifications drawn behind the newest one while the stack is collapsed. */
export const STACK_DEPTH = 2;

/** The list after adding `t`: newest last, at most TOAST_MAX. */
export const addToast = (list: Toast[], t: Toast): Toast[] => [...list, t].slice(-TOAST_MAX);

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(1);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const clear = useCallback(() => setToasts([]), []);
  const push = useCallback((kind: Toast['kind'], text: string, detail?: string, action?: ToastAction) => {
    const id = next.current++;
    setToasts((t) => addToast(t, { id, kind, text, detail, action }));
    return id;
  }, []);
  return { toasts, push, dismiss, clear };
}

const lifetime = (t: Toast) => (t.kind === 'error' ? 9000 : t.action ? 8000 : 4500);

function Item({ t, onDismiss, paused, depth }: { t: Toast; onDismiss(id: number): void; paused: boolean; depth: number }) {
  // the timer stops while the stack is open (being read), and starts again when it closes
  useEffect(() => {
    if (paused) return undefined;
    const h = setTimeout(() => onDismiss(t.id), lifetime(t));
    return () => clearTimeout(h);
  }, [t, onDismiss, paused]);
  const hidden = depth > 0; // a card behind the newest one: only its edge shows
  return (
    <div className={`toast ${t.kind}`} role={t.kind === 'error' ? 'alert' : 'status'} style={{ '--depth': depth } as React.CSSProperties}
      aria-hidden={hidden || undefined} inert={hidden || undefined}>
      <div className="toast-body"><strong>{tr(t.text)}</strong>{t.detail && <small>{tr(t.detail)}</small>}</div>
      {t.action && <button type="button" className="toast-action" onClick={() => { t.action?.run(); onDismiss(t.id); }}>{tr(t.action.label)}</button>}
      <button type="button" className="toast-x" onClick={() => onDismiss(t.id)} aria-label={tr('Dismiss notification')}>×</button>
    </div>
  );
}

/**
 * Notifications, bottom right. One shows in full; when several are waiting they form a compact stack (the newest in
 * front, the older ones as edges behind it, with a count). Pointing at the stack opens it into a list with "Clear all".
 */
export function Toasts({ toasts, dismiss, clear }: { toasts: Toast[]; dismiss(id: number): void; clear?(): void }) {
  const [open, setOpen] = useState(false);
  const many = toasts.length > 1;
  useEffect(() => { if (!many) setOpen(false); }, [many]);
  const expanded = open && many;
  // newest first in the DOM so it sits in front of the stack
  const ordered = [...toasts].reverse();
  return (
    <div className={`toasts${many ? ' stacked' : ''}${expanded ? ' open' : ''}`} aria-live="polite"
      onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)} onFocus={() => setOpen(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false); }}>
      {expanded && (
        <div className="toasts-head">
          <span>{tr('{n} notifications', { n: toasts.length })}</span>
          <button type="button" className="toasts-clear" onClick={() => { clear ? clear() : toasts.forEach((x) => dismiss(x.id)); setOpen(false); }}>{tr('Clear all')}</button>
        </div>
      )}
      <div className="toasts-list">
        {ordered.map((x, i) => (expanded || i <= STACK_DEPTH) && (
          <Item key={x.id} t={x} onDismiss={dismiss} paused={expanded} depth={expanded ? 0 : i} />
        ))}
      </div>
      {many && !expanded && <span className="toasts-count" aria-label={tr('{n} notifications', { n: toasts.length })}>{toasts.length}</span>}
    </div>
  );
}
