import { useCallback, useEffect, useRef, useState } from 'react';
import { t as tr } from '../i18n';

export interface ToastAction { label: string; run(): void }
export interface Toast { id: number; kind: 'info' | 'error'; text: string; detail?: string; action?: ToastAction }

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(1);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback((kind: Toast['kind'], text: string, detail?: string, action?: ToastAction) => {
    const id = next.current++;
    setToasts((t) => [...t.slice(-3), { id, kind, text, detail, action }]);
    return id;
  }, []);
  return { toasts, push, dismiss };
}

function Item({ t, onDismiss }: { t: Toast; onDismiss(id: number): void }) {
  useEffect(() => { const h = setTimeout(() => onDismiss(t.id), t.kind === 'error' ? 9000 : t.action ? 8000 : 4500); return () => clearTimeout(h); }, [t, onDismiss]);
  return (
    <div className={`toast ${t.kind}`} role={t.kind === 'error' ? 'alert' : 'status'}>
      <div className="toast-body"><strong>{tr(t.text)}</strong>{t.detail && <small>{tr(t.detail)}</small>}</div>
      {t.action && <button type="button" className="toast-action" onClick={() => { t.action?.run(); onDismiss(t.id); }}>{tr(t.action.label)}</button>}
      <button type="button" className="toast-x" onClick={() => onDismiss(t.id)} aria-label="Dismiss notification">×</button>
    </div>
  );
}

export function Toasts({ toasts, dismiss }: { toasts: Toast[]; dismiss(id: number): void }) {
  return <div className="toasts" aria-live="polite">{toasts.map((t) => <Item key={t.id} t={t} onDismiss={dismiss} />)}</div>;
}
