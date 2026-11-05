import { useCallback, useRef, useState } from 'react';
import type { Annotation, Point } from '../lib/types';
import { DEFAULT_COLOR, defaultStrokeWidth, demoAnnotations, newId, normRect } from './geometry';

export type Tool = 'arrow' | 'rect' | 'ellipse' | 'highlight' | 'redact' | 'obscure' | 'pen' | 'marker' | 'text';
export const TOOLS: { id: Tool; label: string; key: string }[] = [
  { id: 'arrow', label: 'Arrow', key: 'A' }, { id: 'rect', label: 'Rectangle', key: 'R' }, { id: 'ellipse', label: 'Ellipse', key: 'E' },
  { id: 'highlight', label: 'Highlight', key: 'H' }, { id: 'redact', label: 'Redact (solid)', key: 'X' }, { id: 'obscure', label: 'Obscure (pixelate)', key: 'O' },
  { id: 'pen', label: 'Pen', key: 'P' }, { id: 'marker', label: 'Marker', key: 'M' }, { id: 'text', label: 'Text', key: 'T' },
];

export interface History { list: Annotation[]; past: Annotation[][]; future: Annotation[][] }

export function useAnnotator(doc: { width: number; height: number } | null) {
  const [h, setH] = useState<History>({ list: [], past: [], future: [] });
  const [tool, setTool] = useState<Tool>('arrow');
  const [draft, setDraft] = useState<Annotation | null>(null);
  const [textAt, setTextAt] = useState<Point | null>(null);
  const start = useRef<Point | null>(null);
  const pen = useRef<Point[]>([]);

  const push = useCallback((fn: (l: Annotation[]) => Annotation[]) =>
    setH((s) => ({ list: fn(s.list), past: [...s.past, s.list], future: [] })), []);

  const sw = doc ? defaultStrokeWidth(doc.width, doc.height) : 2;
  const build = useCallback((a: Point, b: Point): Annotation | null => {
    const stroke = { color: DEFAULT_COLOR, width: sw };
    const id = newId();
    switch (tool) {
      case 'arrow': return { kind: 'arrow', id, start: a, end: b, stroke };
      case 'rect': return { kind: 'rect', id, bounds: normRect(a, b), stroke, fill: null, cornerRadius: 0 };
      case 'ellipse': return { kind: 'ellipse', id, bounds: normRect(a, b), stroke, fill: null };
      case 'highlight': return { kind: 'highlight', id, bounds: normRect(a, b), color: { r: 255, g: 235, b: 59, a: 110 } };
      case 'redact': return { kind: 'redaction', id, bounds: normRect(a, b), method: 'solid' };
      case 'obscure': return { kind: 'redaction', id, bounds: normRect(a, b), method: 'pixelate' };
      case 'pen': return { kind: 'pen', id, points: [...pen.current], stroke, highlighter: false };
      default: return null;
    }
  }, [tool, sw]);

  const down = useCallback((p: Point) => {
    if (!doc) return;
    if (tool === 'text') { setTextAt(p); return; }
    if (tool === 'marker') {
      push((l) => [...l, { kind: 'marker', id: newId(), position: p, number: l.filter((x) => x.kind === 'marker').length + 1, color: DEFAULT_COLOR, radius: Math.max(12, sw * 5) }]);
      return;
    }
    start.current = p; pen.current = [p];
    setDraft(build(p, p));
  }, [doc, tool, push, sw, build]);

  const move = useCallback((p: Point) => {
    if (!start.current) return;
    if (tool === 'pen') pen.current.push(p);
    setDraft(build(start.current, p));
  }, [tool, build]);

  const up = useCallback((p: Point) => {
    const s = start.current; if (!s) return;
    start.current = null;
    if (tool === 'pen') pen.current.push(p);
    const a = build(s, p);
    setDraft(null);
    if (!a) return;
    const tiny = a.kind === 'arrow' ? Math.hypot(p.x - s.x, p.y - s.y) < 1
      : 'bounds' in a ? a.bounds.width < 1 || a.bounds.height < 1
      : a.kind === 'pen' ? a.points.length < 2 : false;
    if (!tiny) push((l) => [...l, a]);
  }, [tool, build, push]);

  const cancel = useCallback(() => { start.current = null; pen.current = []; setDraft(null); }, []);

  const commitText = useCallback((content: string) => {
    const at = textAt; setTextAt(null);
    if (!at || !doc || !content.trim()) return;
    const size = Math.max(16, Math.round(Math.min(doc.width, doc.height) / 40));
    push((l) => [...l, { kind: 'text', id: newId(), position: at, content, color: DEFAULT_COLOR, size, background: null }]);
  }, [textAt, doc, push]);

  return {
    annotations: h.list, draft, tool, setTool, textAt, cancelText: () => setTextAt(null), commitText,
    down, move, up, cancel,
    undo: () => setH((s) => s.past.length ? { list: s.past[s.past.length - 1], past: s.past.slice(0, -1), future: [s.list, ...s.future] } : s),
    redo: () => setH((s) => s.future.length ? { list: s.future[0], past: [...s.past, s.list], future: s.future.slice(1) } : s),
    canUndo: h.past.length > 0, canRedo: h.future.length > 0,
    addDemo: () => doc && push((l) => [...l, ...demoAnnotations(doc.width, doc.height)]),
    /** Swap the whole undo state (used for per-image persistence). */
    snapshot: () => h,
    restore: (n: History | null) => { setH(n ?? { list: [], past: [], future: [] }); setDraft(null); setTextAt(null); start.current = null; pen.current = []; },
    reset: () => { setH({ list: [], past: [], future: [] }); setDraft(null); setTextAt(null); start.current = null; },
  };
}
