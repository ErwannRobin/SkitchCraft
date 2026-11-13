import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { parseLinkTarget, type LinkTarget } from './pdfLinks';
import type { Size } from './viewport';

/** The popover's width; its height is measured. */
const WIDTH = 320;
/** The room kept between the popover and the canvas' edge, and between it and the box it hangs under. */
const GAP = 8;

interface Props {
  /** The box the popover hangs under, in the canvas' CSS pixels. */
  box: { left: number; top: number; width: number; height: number };
  /** The canvas' size: the popover stays inside it. */
  bounds: Size;
  /** What the field starts with (the address or page number of the link being changed; empty for a new link). */
  initial: string;
  /** An existing link is being changed: the popover offers to remove it. */
  existing: boolean;
  /** How many pages the PDF has (a number from 1 to this is a page link). */
  pages: number;
  onSave(target: LinkTarget): void;
  onRemove?(): void;
  onCancel(): void;
}

/**
 * Where a link goes, typed in a small popover under the link (or the text it is made from): an address or the number of
 * a page. It takes the keys and the pointer while it is open, so neither reaches the page or the app's shortcuts.
 */
export function LinkEditor({ box, bounds, initial, existing, pages, onSave, onRemove, onCancel }: Props) {
  const root = useRef<HTMLDivElement>(null), field = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(initial);
  const [bad, setBad] = useState(false);
  const [size, setSize] = useState({ w: WIDTH, h: 0 });
  const cancel = useRef(onCancel); cancel.current = onCancel;

  useEffect(() => { field.current?.focus(); field.current?.select(); }, []);
  // a press anywhere else closes it
  useEffect(() => {
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) cancel.current(); };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, []);
  useLayoutEffect(() => {
    const r = root.current; if (r) setSize((s) => (s.h === r.offsetHeight && s.w === r.offsetWidth ? s : { w: r.offsetWidth, h: r.offsetHeight }));
  });

  const submit = () => {
    const target = parseLinkTarget(value, pages);
    if (target) onSave(target); else setBad(true);
  };
  const below = box.top + box.height + GAP;
  // under the box; above it when there is no room below
  const top = below + size.h > bounds.height - GAP ? Math.max(GAP, box.top - GAP - size.h) : below;
  const left = Math.max(GAP, Math.min(box.left, bounds.width - size.w - GAP));
  return (
    <div
      ref={root} className="link-editor" role="dialog" aria-label={t('Address or page number')} style={{ left, top, width: WIDTH }}
      onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') { e.preventDefault(); onCancel(); }
        else if (e.key === 'Enter' && e.target === field.current) { e.preventDefault(); submit(); }
      }}
    >
      <input
        ref={field} className="link-editor-field" type="text" value={value} placeholder={t('Address or page number')} spellCheck={false} autoComplete="off" autoCapitalize="off"
        aria-invalid={bad || undefined} onChange={(e) => { setValue(e.target.value); setBad(false); }}
      />
      {bad && <p className="link-editor-error" role="alert">{t('Enter a web address, a mail address or a page number')}</p>}
      <div className="link-editor-actions">
        {existing && onRemove && <button type="button" className="text-copy danger" onClick={onRemove}>{t('Remove link')}</button>}
        <span className="link-editor-gap" />
        <button type="button" className="text-copy" onClick={onCancel}>{t('Cancel')}<kbd>esc</kbd></button>
        <button type="button" className="text-copy primary" onClick={submit}>{t('Save')}<kbd>↩</kbd></button>
      </div>
    </div>
  );
}
