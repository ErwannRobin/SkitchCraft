import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../i18n';
import type { PdfDoc } from '../lib/pdf';
import type { Annotation } from '../lib/types';
import { effectiveLinks, linkAt, linkText, type PdfLink } from './pdfLinks';
import type { Size, View } from './viewport';

/** What the pointer must not be taken from: the editor, the selection bar and any control floating over the page. */
const CONTROLS = '.text-input, .pdf-sel-bar, .link-editor, .text-copy, button, input, textarea, [role="menu"]';
/** A press that moves farther than this is a drag, not a click on a link. */
const CLICK_SLOP = 4;
/** The wait before a click opens its link: a double-click (which edits the line of text) cancels it. */
const OPEN_DELAY_MS = 250;
const TIP_W = 320;

interface Props {
  doc: PdfDoc; index: number; pageScale: number; view: View; vp: Size;
  /** The annotations of the page: the link notes among them change, add and remove links (see `effectiveLinks`). */
  notes: Annotation[];
  /** The pointer tool is active and nothing is being typed: links react. */
  active: boolean;
  /** An annotation of the user is at this client point: it wins over the link under it. */
  annotationAt?(clientX: number, clientY: number): boolean;
  /** The user clicked a link. */
  onOpen(link: PdfLink): void;
}

/** The links and view of the page on screen, for the context menu (which lives outside the layer). */
let current: { host: HTMLElement | null; links: PdfLink[]; view: View; vp: Size } | null = null;

const toDoc = (c: NonNullable<typeof current>, clientX: number, clientY: number) => {
  const r = c.host!.getBoundingClientRect();
  return { x: (clientX - r.left - c.vp.width / 2) / c.view.scale + c.view.cx, y: (clientY - r.top - c.vp.height / 2) / c.view.scale + c.view.cy };
};

/** The links of the page on screen (picture pixels), as they are now (the PDF's own with the user's changes); empty when no PDF page shows. */
export function currentPdfLinks(): PdfLink[] { return current?.links ?? []; }

/** The link of the page on screen under a client point (for the context menu); null when none. */
export function pdfLinkAtPoint(clientX: number, clientY: number): PdfLink | null {
  if (!current?.host) return null;
  const p = toDoc(current, clientX, clientY);
  return linkAt(current.links, p.x, p.y);
}

/**
 * The links of a PDF page: hovering one shows its box and where it goes, a click follows it. The layer never takes the
 * pointer (the text layer and the annotations keep it): it listens on the canvas it sits in, and yields to the user's
 * own annotations, to a text selection and to the controls over the page.
 */
export function PdfLinkLayer({ doc, index, pageScale, view, vp, notes, active, annotationAt, onOpen }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const [own, setOwn] = useState<PdfLink[]>([]);
  const links = useMemo(() => effectiveLinks(own, notes), [own, notes]);
  const [hover, setHover] = useState<PdfLink | null>(null);
  const live = useRef({ links, view, vp, annotationAt, onOpen });
  live.current = { links, view, vp, annotationAt, onOpen };

  useEffect(() => {
    let alive = true;
    setOwn([]);
    import('../lib/pdf').then(({ loadPdfLinks }) => loadPdfLinks(doc, index, pageScale)).then((l) => { if (alive) setOwn(l); }).catch((e) => { if (alive) console.error('PDF links could not be read', e); });
    return () => { alive = false; setOwn([]); };
  }, [doc, index, pageScale]);

  useEffect(() => {
    current = { host: root.current?.parentElement ?? null, links, view, vp };
    // a link under a hover that has gone (another page) must not linger
    setHover((h) => (h && links.includes(h) ? h : null));
  });
  useEffect(() => () => { current = null; }, []);

  useEffect(() => {
    // `host`: what the layer is laid out in (its pixels are the view's); `top`: the canvas itself, which owns the
    // pointer and its cursor (the layer sits in the wrapper that turns with the picture, inside it)
    const host = root.current?.parentElement, top = (host?.closest('.canvas-wrap') as HTMLElement | null) ?? host;
    if (!active || !host || !top) { setHover(null); return; }
    let timer: ReturnType<typeof setTimeout> | undefined, down: { x: number; y: number } | null = null;
    const overControl = (e: Event) => !!(e.target as Element | null)?.closest?.(CONTROLS);
    const at = (e: MouseEvent): PdfLink | null => {
      const { links: l, view: v, vp: s, annotationAt: ann } = live.current;
      if (!l.length) return null;
      const p = toDoc({ host, links: l, view: v, vp: s }, e.clientX, e.clientY);
      const link = linkAt(l, p.x, p.y);
      return link && !ann?.(e.clientX, e.clientY) ? link : null;
    };
    const move = (e: MouseEvent) => {
      const link = e.buttons !== 0 || overControl(e) ? null : at(e);
      top.classList.toggle('over-link', !!link);
      setHover((h) => (h === link ? h : link));
    };
    const leave = () => { top.classList.remove('over-link'); setHover(null); };
    const press = (e: PointerEvent) => { if (e.button === 0) down = { x: e.clientX, y: e.clientY }; };
    const click = (e: MouseEvent) => {
      if (e.button !== 0 || e.detail !== 1 || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || overControl(e)) return;
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) >= CLICK_SLOP) return;
      // the end of a text selection drag is not a click on a link
      if (window.getSelection()?.isCollapsed === false) return;
      const link = at(e);
      if (!link) return;
      clearTimeout(timer);
      timer = setTimeout(() => live.current.onOpen(link), OPEN_DELAY_MS);
    };
    const dbl = () => clearTimeout(timer);
    top.addEventListener('mousemove', move); top.addEventListener('mouseleave', leave); top.addEventListener('pointerdown', press);
    top.addEventListener('click', click); top.addEventListener('dblclick', dbl);
    return () => {
      clearTimeout(timer);
      top.removeEventListener('mousemove', move); top.removeEventListener('mouseleave', leave); top.removeEventListener('pointerdown', press);
      top.removeEventListener('click', click); top.removeEventListener('dblclick', dbl);
      top.classList.remove('over-link'); setHover(null);
    };
  }, [active]);

  const box = hover && {
    left: (hover.x - view.cx) * view.scale + vp.width / 2, top: (hover.y - view.cy) * view.scale + vp.height / 2,
    width: hover.w * view.scale, height: hover.h * view.scale,
  };
  const hostW = root.current?.parentElement?.clientWidth ?? vp.width;
  return (
    <div ref={root} className="pdf-link-layer" aria-hidden="true">
      {hover && box && (<>
        <div className="pdf-link-hit" style={box} />
        <div className="pdf-link-tip" style={{ left: Math.max(8, Math.min(box.left, hostW - TIP_W)), top: box.top + box.height + 6 }}>
          {linkText(hover) ?? t('Page {n}', { n: (hover.page ?? 0) + 1 })}
        </div>
      </>)}
    </div>
  );
}
