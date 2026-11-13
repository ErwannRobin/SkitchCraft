// The state of finding text in the open PDF: the query, every match on every page, the current one. Page text comes
// from the open document per page (see pdfFindText.ts), so no page has to have been shown.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PdfDoc } from '../lib/pdf';
import { firstFrom, pageLines, searchLines, stepIndex, type FindEdit, type FindMatch } from './pdfFind';

interface Options {
  /** The open document (null: not a PDF, nothing to find). */
  doc: PdfDoc | null;
  /** The page shown (0-based), where a new search starts. */
  page: number;
  /** The lines of page `index` the user edited (their new text is what is searched). */
  editsOf(index: number): FindEdit[];
  /** Changes whenever the edits of any page change, so the search is made again. */
  editsKey: unknown;
  /** Shows page `index` (0-based). */
  goTo(index: number): void;
}

export interface PdfFind {
  open: boolean;
  query: string;
  matches: FindMatch[];
  /** Index of the current match in `matches` (-1 when none). */
  cursor: number;
  /** Counts up whenever the current match should be brought into view (a new search, a step). */
  token: number;
  /** Pages are still being read. */
  busy: boolean;
  show(): void;
  close(): void;
  setQuery(q: string): void;
  step(dir: 1 | -1): void;
}

export function usePdfFind({ doc, page, editsOf, editsKey, goTo }: Options): PdfFind {
  const [open, setOpen] = useState(false);
  const [query, setQueryState] = useState('');
  const [matches, setMatches] = useState<FindMatch[]>([]);
  const [cursor, setCursor] = useState(-1);
  const [token, setToken] = useState(0);
  const [busy, setBusy] = useState(false);
  const live = useRef({ page, editsOf, goTo, matches, cursor });
  live.current = { page, editsOf, goTo, matches, cursor };
  /** The next result set starts at the page shown and is brought into view (a new query), else keeps the cursor. */
  const fresh = useRef(true);

  useEffect(() => {
    if (!doc || !open || !query.trim()) { setMatches([]); setCursor(-1); setBusy(false); return; }
    let stale = false;
    setBusy(true);
    const timer = setTimeout(() => {
      void (async () => {
        const { pageFindItems } = await import('./pdfFindText');
        const all: FindMatch[] = [];
        for (let i = 0; i < doc.numPages; i++) {
          const items = await pageFindItems(doc, i).catch(() => []);
          if (stale) return;
          all.push(...searchLines(pageLines(items, live.current.editsOf(i)), query, i));
        }
        if (stale) return;
        setBusy(false);
        setMatches(all);
        if (fresh.current) {
          fresh.current = false;
          const c = all.length ? firstFrom(all, live.current.page) : -1;
          setCursor(c);
          if (c >= 0) { setToken((n) => n + 1); if (all[c].page !== live.current.page) live.current.goTo(all[c].page); }
        } else setCursor((c) => (all.length ? Math.min(Math.max(c, 0), all.length - 1) : -1));
      })();
    }, 120);
    return () => { stale = true; clearTimeout(timer); };
  }, [doc, open, query, editsKey]);

  const setQuery = useCallback((q: string) => { fresh.current = true; setQueryState(q); }, []);
  const step = useCallback((dir: 1 | -1) => {
    const { matches: ms, cursor: c, page: p, goTo: go } = live.current;
    if (!ms.length) return;
    const next = stepIndex(c, ms.length, dir);
    setCursor(next); setToken((n) => n + 1);
    if (ms[next].page !== p) go(ms[next].page);
  }, []);
  const show = useCallback(() => { setOpen(true); }, []);
  const close = useCallback(() => { setOpen(false); }, []);
  // a new document: nothing found yet
  useEffect(() => { setMatches([]); setCursor(-1); fresh.current = true; }, [doc]);
  // opening again searches the kept query from the page shown
  useEffect(() => { if (open) fresh.current = true; }, [open]);

  return useMemo(() => ({ open, query, matches, cursor, token, busy, show, close, setQuery, step }), [open, query, matches, cursor, token, busy, show, close, setQuery, step]);
}
