import { useCallback, useEffect, useRef, useState } from 'react';
import { t as tr } from '../i18n';
import { policiesFor, policyOf, record, setPolicy, useNotifications, type NotifyPolicy, type NotifyType } from './notifications';

export interface ToastAction { label: string; run(): void }
export interface Toast { id: number; type: NotifyType; kind: 'info' | 'error'; text: string; detail?: string; action?: ToastAction; /** Further buttons after `action`. */ more?: ToastAction[] }

/** Most notifications kept at once; older ones are dropped. */
export const TOAST_MAX = 5;
/** Older notifications drawn behind the newest one while the stack is collapsed. */
export const STACK_DEPTH = 2;

/** The list after adding `t`: newest last, at most TOAST_MAX. A toast saying the same thing is replaced, not stacked. */
export const addToast = (list: Toast[], t: Toast): Toast[] =>
  [...list.filter((x) => x.type !== t.type || x.text !== t.text || x.detail !== t.detail), t].slice(-TOAST_MAX);

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(1);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const clear = useCallback(() => setToasts([]), []);
  const push = useCallback((type: NotifyType, text: string, detail?: string, action?: ToastAction, more?: ToastAction[]) => {
    const id = next.current++;
    // every notification goes to the centre; only the types set to "show" pop up
    if (record(type, text, detail) !== 'show') return id;
    setToasts((t) => addToast(t, { id, type, kind: type === 'error' ? 'error' : 'info', text, detail, action, more }));
    return id;
  }, []);
  return { toasts, push, dismiss, clear };
}

const lifetime = (t: Toast) => (t.kind === 'error' ? 9000 : t.action ? 8000 : 4500);

function Item({ t, onDismiss, paused, depth }: { t: Toast; onDismiss(id: number): void; paused: boolean; depth: number }) {
  // its settings are open: it stays until they close, even when the pointer leaves
  const [menu, setMenu] = useState(false);
  const hold = paused || menu;
  // the timer stops while the notification is in use (pointed at, focused, settings open) and starts again after
  useEffect(() => {
    if (hold) return undefined;
    const h = setTimeout(() => onDismiss(t.id), lifetime(t));
    return () => clearTimeout(h);
  }, [t, onDismiss, hold]);
  const hidden = depth > 0; // a card behind the newest one: only its edge shows
  const actions = [...(t.action ? [t.action] : []), ...(t.more ?? [])];
  return (
    <div className={`toast ${t.kind}${actions.length > 1 ? ' multi' : ''}`} role={t.kind === 'error' ? 'alert' : 'status'} style={{ '--depth': depth } as React.CSSProperties}
      aria-hidden={hidden || undefined} inert={hidden || undefined}>
      <div className="toast-body"><strong>{tr(t.text)}</strong>{t.detail && <small>{tr(t.detail)}</small>}</div>
      {actions.length > 0 && (
        // several buttons get their own row under the message: beside it they would squeeze it to one word a line
        <span className="toast-actions">
          {actions.map((a) => <button key={a.label} type="button" className="toast-action" onClick={() => { a.run(); onDismiss(t.id); }}>{tr(a.label)}</button>)}
        </span>
      )}
      <PolicyMenu type={t.type} open={menu} setOpen={setMenu} onChange={(p) => { if (p !== 'show') onDismiss(t.id); }} />
      <button type="button" className="toast-x" onClick={() => onDismiss(t.id)} aria-label={tr('Dismiss notification')}>×</button>
    </div>
  );
}

/**
 * Notifications, bottom right. One shows in full; when several are waiting they form a compact stack (the newest in
 * front, the older ones as edges behind it, with a count). Pointing at the stack opens it into a list with "Clear all".
 * While the pointer or the focus is on them, notifications stay, so they can be read and their settings changed.
 */
export function Toasts({ toasts, dismiss, clear }: { toasts: Toast[]; dismiss(id: number): void; clear?(): void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const many = toasts.length > 1;
  // a card removed under the pointer sends no "leave": check again whenever the list changes
  useEffect(() => {
    const el = box.current;
    setOpen(!!el && toasts.length > 0 && (el.matches(':hover') || el.contains(document.activeElement)));
  }, [toasts]);
  const expanded = open && many;
  // newest first in the DOM so it sits in front of the stack
  const ordered = [...toasts].reverse();
  return (
    <div ref={box} className={`toasts${many ? ' stacked' : ''}${expanded ? ' open' : ''}`} aria-live="polite"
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
          <Item key={x.id} t={x} onDismiss={dismiss} paused={open} depth={expanded ? 0 : i} />
        ))}
      </div>
      {many && !expanded && <span className="toasts-count" aria-label={tr('{n} notifications', { n: toasts.length })}>{toasts.length}</span>}
    </div>
  );
}

export const POLICY_LABEL: Record<NotifyPolicy, string> = { show: 'Show', mute: 'Mute', hide: 'Hide' };
export const POLICY_HINT: Record<NotifyPolicy, string> = {
  show: 'Show these notifications',
  mute: 'Keep these in the notification center without showing them',
  hide: 'Do not show or keep these notifications',
};

/** Show / Mute / Hide for one type of notification (segmented). */
export function PolicyControl({ type, onChange }: { type: NotifyType; onChange?(p: NotifyPolicy): void }) {
  useNotifications();
  const cur = policyOf(type);
  const options = policiesFor(type);
  const choose = (p: NotifyPolicy) => { setPolicy(type, p); onChange?.(p); };
  // a radio group is one Tab stop; the arrow keys move inside it
  const onKeyDown = (e: React.KeyboardEvent<HTMLSpanElement>) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = options[(options.indexOf(cur) + step + options.length) % options.length];
    choose(next);
    requestAnimationFrame(() => e.currentTarget.querySelector<HTMLElement>('[aria-checked="true"]')?.focus());
  };
  return (
    <span className="policy-seg" role="radiogroup" aria-label={tr('How to show this type of notification')} onKeyDown={onKeyDown}>
      {options.map((p) => (
        <button key={p} type="button" role="radio" aria-checked={cur === p} tabIndex={cur === p ? 0 : -1} title={tr(POLICY_HINT[p])}
          onClick={() => choose(p)}>{tr(POLICY_LABEL[p])}</button>
      ))}
    </span>
  );
}

/** A bell on a notification: opens Show / Mute / Hide for its type. */
function PolicyMenu({ type, open, setOpen, onChange }: { type: NotifyType; open: boolean; setOpen(f: (o: boolean) => boolean): void; onChange(p: NotifyPolicy): void }) {
  return (
    <span className="toast-policy">
      <button type="button" className="toast-bell" aria-expanded={open} title={tr('Notifications like this one…')} aria-label={tr('Notifications like this one…')}
        onClick={() => setOpen((o) => !o)}>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" />
        </svg>
      </button>
      {open && <PolicyControl type={type} onChange={(p) => { setOpen(() => false); onChange(p); }} />}
    </span>
  );
}
