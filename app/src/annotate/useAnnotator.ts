import { useCallback, useEffect, useRef, useState } from 'react';
import type { Annotation, Color, Point, Rect } from '../lib/types';
import {
  annotationBounds, DEFAULT_COLOR, defaultStrokeWidth, demoAnnotations, GREEN, hasRectBounds, hitHandle, hitTest, newId, normRect,
  RED, resizeRect, snapRect, translateAnnotation, type HandleId,
} from './geometry';
import { DEFAULT_STYLE, SIZE_FACTORS, type AnnotatorApi, type ToolId, type ToolStyle } from './toolState';
import { measureText } from './measure';

export type Tool = ToolId;
export const TOOLS: { id: ToolId; label: string; key: string }[] = [
  { id: 'select', label: 'Select', key: 'V' }, { id: 'arrow', label: 'Arrow', key: 'A' }, { id: 'text', label: 'Text', key: 'T' },
  { id: 'shape', label: 'Shape', key: 'R' }, { id: 'pen', label: 'Pen', key: 'P' }, { id: 'stamp', label: 'Stamp', key: 'S' },
  { id: 'redact', label: 'Redact', key: 'B' }, { id: 'crop', label: 'Crop', key: 'C' },
];

/** Undo state. `pastCrop`/`futureCrop` run parallel to `past`/`future`: the applied crop that went with each list snapshot. */
export interface History { list: Annotation[]; past: Annotation[][]; future: Annotation[][]; crop: Rect | null; pastCrop: (Rect | null)[]; futureCrop: (Rect | null)[] }
export interface TextEditorState { key: number; id: string | null; at: Point; content: string; size: number; color: Color }
export interface ToolCtx { scale?: number; shift?: boolean }

type Drag =
  | { t: 'draw'; start: Point }
  | { t: 'move'; last: Point; base: Annotation[]; moved: boolean }
  | { t: 'end'; which: 'start' | 'end'; base: Annotation[]; moved: boolean }
  | { t: 'resize'; handle: HandleId; base: Annotation[]; baseRect: Rect; moved: boolean }
  | { t: 'cropNew'; start: Point }
  | { t: 'cropMove'; last: Point }
  | { t: 'cropResize'; handle: HandleId; base: Rect };

const EMPTY: History = { list: [], past: [], future: [], crop: null, pastCrop: [], futureCrop: [] };
const isField = (t: EventTarget | null) =>
  t instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);

/** Recolour one annotation. Highlighter keeps its alpha, redaction is untouched, approved/rejected stamps keep their green/red. */
export function recolourAnnotation(a: Annotation, color: Color): Annotation {
  switch (a.kind) {
    case 'arrow': return { ...a, stroke: { ...a.stroke, color } };
    case 'rect': case 'ellipse': return { ...a, stroke: a.stroke && { ...a.stroke, color }, fill: a.fill && color };
    case 'text': case 'marker': return { ...a, color };
    case 'stamp': return a.label === 'Approved' || a.label === 'Rejected' ? a : { ...a, color };
    case 'highlight': return { ...a, color: { ...color, a: a.color.a } };
    case 'pen': return { ...a, stroke: { ...a.stroke, color: a.highlighter ? { ...color, a: a.stroke.color.a } : color } };
    case 'redaction': return a;
  }
}

/** Resize one annotation to the size step whose base stroke width is `w` (same mapping as new annotations). */
export function resizeAnnotation(a: Annotation, w: number): Annotation {
  switch (a.kind) {
    case 'arrow': return { ...a, stroke: { ...a.stroke, width: 2.2 * w } };
    case 'rect': case 'ellipse': return a.stroke ? { ...a, stroke: { ...a.stroke, width: w } } : a;
    case 'pen': return { ...a, stroke: { ...a.stroke, width: a.highlighter ? 6 * w : w } };
    case 'text': return { ...a, size: 8 * w };
    case 'marker': case 'stamp': return { ...a, radius: 5 * w };
    case 'highlight': case 'redaction': return a;
  }
}

/** Apply a colour and/or size step to one annotation (undefined = leave that property alone). */
export function restyleAnnotation(a: Annotation, color: Color | undefined, w: number | undefined): Annotation {
  const c = color ? recolourAnnotation(a, color) : a;
  return w === undefined ? c : resizeAnnotation(c, w);
}

/** Undo-history steps, shared by the hook and its tests. A crop change is an undo step like any other. */
export function historyPush(s: History, list: Annotation[], crop: Rect | null = s.crop): History {
  return { ...s, list, crop, past: [...s.past, s.list], pastCrop: [...s.pastCrop, s.crop], future: [], futureCrop: [] };
}
/** Record `base` (the list before a drag) as one undo step; the live list is already updated. */
export function historyCommit(s: History, base: Annotation[]): History {
  return { ...s, past: [...s.past, base], pastCrop: [...s.pastCrop, s.crop], future: [], futureCrop: [] };
}
export function historySetCrop(s: History, crop: Rect | null): History {
  return JSON.stringify(s.crop) === JSON.stringify(crop) ? s : historyPush(s, s.list, crop);
}
export function historyUndo(s: History): History {
  if (!s.past.length) return s;
  return {
    ...s, list: s.past[s.past.length - 1], crop: s.pastCrop[s.pastCrop.length - 1] ?? null,
    past: s.past.slice(0, -1), pastCrop: s.pastCrop.slice(0, -1),
    future: [s.list, ...s.future], futureCrop: [s.crop, ...s.futureCrop],
  };
}
export function historyRedo(s: History): History {
  if (!s.future.length) return s;
  return {
    ...s, list: s.future[0], crop: s.futureCrop[0] ?? null,
    past: [...s.past, s.list], pastCrop: [...s.pastCrop, s.crop],
    future: s.future.slice(1), futureCrop: s.futureCrop.slice(1),
  };
}

export function useAnnotator(doc: { width: number; height: number } | null) {
  const [h, setH] = useState<History>(EMPTY);
  const [tool, setToolState] = useState<ToolId>('arrow');
  const [style, setStyleState] = useState<ToolStyle>(DEFAULT_STYLE);
  const [draft, setDraft] = useState<Annotation | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cropDraft, setCropDraft] = useState<Rect | null>(null);
  const [editor, setEditor] = useState<TextEditorState | null>(null);

  const hR = useRef(h); hR.current = h;
  const crop = h.crop;
  const toolR = useRef(tool); toolR.current = tool;
  const styleR = useRef(style); styleR.current = style;
  const docR = useRef(doc); docR.current = doc;
  const selR = useRef(selectedId); selR.current = selectedId;
  const cropDraftR = useRef(cropDraft); cropDraftR.current = cropDraft;
  const editorR = useRef(editor); editorR.current = editor;
  const drag = useRef<Drag | null>(null);
  const pen = useRef<Point[]>([]);
  const pending = useRef<TextEditorState | null>(null);
  const editorKey = useRef(0);

  const push = useCallback((fn: (l: Annotation[]) => Annotation[]) =>
    setH((s) => historyPush(s, fn(s.list))), []);
  const setList = (fn: (l: Annotation[]) => Annotation[]) => setH((s) => ({ ...s, list: fn(s.list) }));

  const wOf = (s: ToolStyle) => {
    const d = docR.current;
    return (d ? defaultStrokeWidth(d.width, d.height) : 2) * SIZE_FACTORS[s.size];
  };

  const build = (a: Point, b: Point): Annotation | null => {
    const s = styleR.current, w = wOf(s), id = newId();
    switch (toolR.current) {
      case 'arrow': return { kind: 'arrow', id, start: a, end: b, stroke: { color: s.color, width: 2.2 * w } };
      case 'shape': {
        const bounds = normRect(a, b), stroke = { color: s.color, width: w };
        if (s.shape === 'ellipse') return { kind: 'ellipse', id, bounds, stroke, fill: null };
        if (s.shape === 'highlightBox') return { kind: 'highlight', id, bounds, color: { ...s.color, a: 115 } };
        return { kind: 'rect', id, bounds, stroke, fill: null, cornerRadius: s.shape === 'roundRect' ? 2.5 * w : 0 };
      }
      case 'pen':
        return s.pen === 'highlighter'
          ? { kind: 'pen', id, points: [...pen.current], stroke: { color: { ...s.color, a: 115 }, width: 6 * w }, highlighter: true }
          : { kind: 'pen', id, points: [...pen.current], stroke: { color: s.color, width: w }, highlighter: false };
      case 'redact': return { kind: 'redaction', id, bounds: normRect(a, b), method: s.redact };
      default: return null;
    }
  };

  const place = (p: Point) => {
    const s = styleR.current, w = wOf(s), radius = 5 * w, id = newId();
    push((l) => {
      switch (s.stamp) {
        case 'marker': return [...l, { kind: 'marker', id, position: p, number: l.filter((x) => x.kind === 'marker').length + 1, color: s.color, radius }];
        case 'approved': return [...l, { kind: 'stamp', id, position: p, symbol: 'check', color: GREEN, radius, label: 'Approved' }];
        case 'rejected': return [...l, { kind: 'stamp', id, position: p, symbol: 'cross', color: RED, radius, label: 'Rejected' }];
        default: return [...l, { kind: 'stamp', id, position: p, symbol: s.stamp, color: s.color, radius, label: null }];
      }
    });
  };

  const openEditor = (ed: Omit<TextEditorState, 'key'>) => {
    const next = { ...ed, key: ++editorKey.current };
    if (editorR.current) { pending.current = next; return; }
    setEditor(next);
  };
  const closeEditor = () => { const n = pending.current; pending.current = null; setEditor(n); };

  const clampToDoc = (p: Point): Point => {
    const d = docR.current; if (!d) return p;
    return { x: Math.min(Math.max(p.x, 0), d.width), y: Math.min(Math.max(p.y, 0), d.height) };
  };

  /** Returns false when the press was not consumed (select tool on empty canvas): the canvas then pans. */
  const down = useCallback((p0: Point, ctx?: ToolCtx): boolean => {
    const d = docR.current; if (!d) return true;
    const scale = ctx?.scale ?? 1, tol = 6 / scale, htol = 8 / scale;
    const t = toolR.current;
    if (t !== 'text' && editorR.current) return true; // blur is committing it
    if (t === 'select') {
      const list = hR.current.list;
      const sel = list.find((a) => a.id === selR.current);
      if (sel?.kind === 'arrow') {
        const which = Math.hypot(p0.x - sel.start.x, p0.y - sel.start.y) <= htol ? 'start' : Math.hypot(p0.x - sel.end.x, p0.y - sel.end.y) <= htol ? 'end' : null;
        if (which) { drag.current = { t: 'end', which, base: list, moved: false }; return true; }
      } else if (sel && hasRectBounds(sel)) {
        const hd = hitHandle(sel.bounds, p0, htol);
        if (hd) { drag.current = { t: 'resize', handle: hd, base: list, baseRect: sel.bounds, moved: false }; return true; }
      }
      for (let i = list.length - 1; i >= 0; i--) {
        if (hitTest(list[i], p0, tol, measureText)) {
          setSelectedId(list[i].id);
          drag.current = { t: 'move', last: p0, base: list, moved: false };
          return true;
        }
      }
      setSelectedId(null);
      return false;
    }
    setSelectedId(null);
    switch (t) {
      case 'stamp': place(p0); return true;
      case 'text': {
        const list = hR.current.list;
        for (let i = list.length - 1; i >= 0; i--) {
          const a = list[i];
          if (a.kind === 'text' && hitTest(a, p0, tol, measureText)) { openEditor({ id: a.id, at: a.position, content: a.content, size: a.size, color: a.color }); return true; }
        }
        const s = styleR.current, size = 8 * wOf(s);
        openEditor({ id: null, at: { x: p0.x, y: p0.y - 0.5 * size }, content: '', size, color: s.color });
        return true;
      }
      case 'crop': {
        const p = clampToDoc(p0), cd = cropDraftR.current;
        if (cd) {
          const hd = hitHandle(cd, p, htol);
          if (hd) { drag.current = { t: 'cropResize', handle: hd, base: cd }; return true; }
          if (p.x >= cd.x && p.x <= cd.x + cd.width && p.y >= cd.y && p.y <= cd.y + cd.height) { drag.current = { t: 'cropMove', last: p }; return true; }
        }
        drag.current = { t: 'cropNew', start: p };
        setCropDraft({ x: p.x, y: p.y, width: 0, height: 0 });
        return true;
      }
      default:
        drag.current = { t: 'draw', start: p0 }; pen.current = [p0];
        setDraft(build(p0, p0));
        return true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const move = useCallback((p0: Point) => {
    const dg = drag.current; if (!dg) return;
    switch (dg.t) {
      case 'draw':
        if (toolR.current === 'pen') pen.current.push(p0);
        setDraft(build(dg.start, p0)); break;
      case 'move': {
        const dx = p0.x - dg.last.x, dy = p0.y - dg.last.y; dg.last = p0; dg.moved = true;
        const id = selR.current;
        setList((l) => l.map((a) => (a.id === id ? translateAnnotation(a, dx, dy) : a)));
        break;
      }
      case 'end': {
        dg.moved = true; const id = selR.current;
        setList((l) => l.map((a) => (a.id === id && a.kind === 'arrow' ? { ...a, [dg.which]: p0 } : a)));
        break;
      }
      case 'resize': {
        dg.moved = true; const id = selR.current, nb = resizeRect(dg.baseRect, dg.handle, p0);
        setList((l) => l.map((a) => (a.id === id && hasRectBounds(a) ? { ...a, bounds: nb } : a)));
        break;
      }
      case 'cropNew': setCropDraft(normRect(dg.start, clampToDoc(p0))); break;
      case 'cropMove': {
        const p = clampToDoc(p0), d = docR.current, cd = cropDraftR.current; if (!cd || !d) break;
        const dx = Math.min(Math.max(p.x - dg.last.x, -cd.x), d.width - cd.x - cd.width);
        const dy = Math.min(Math.max(p.y - dg.last.y, -cd.y), d.height - cd.y - cd.height);
        dg.last = { x: dg.last.x + dx, y: dg.last.y + dy };
        setCropDraft({ ...cd, x: cd.x + dx, y: cd.y + dy });
        break;
      }
      case 'cropResize': setCropDraft(resizeRect(dg.base, dg.handle, clampToDoc(p0))); break;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const up = useCallback((p0: Point) => {
    const dg = drag.current; if (!dg) return;
    drag.current = null;
    switch (dg.t) {
      case 'draw': {
        if (toolR.current === 'pen') pen.current.push(p0);
        const a = build(dg.start, p0);
        setDraft(null);
        if (!a) return;
        const tiny = a.kind === 'arrow' ? Math.hypot(p0.x - dg.start.x, p0.y - dg.start.y) < 1
          : 'bounds' in a ? a.bounds.width < 1 || a.bounds.height < 1
          : a.kind === 'pen' ? a.points.length < 2 : false;
        if (!tiny) push((l) => [...l, a]);
        break;
      }
      case 'move': case 'end': case 'resize':
        if (dg.moved) setH((s) => historyCommit(s, dg.base));
        break;
      case 'cropNew': {
        const cd = cropDraftR.current;
        if (!cd || cd.width < 2 || cd.height < 2) setCropDraft(null);
        break;
      }
      default: break;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cancel = useCallback(() => {
    const dg = drag.current; drag.current = null; pen.current = [];
    setDraft(null);
    if (dg && (dg.t === 'move' || dg.t === 'end' || dg.t === 'resize')) setH((s) => ({ ...s, list: dg.base }));
    if (dg?.t === 'cropNew') setCropDraft(null);
  }, []);

  const commitText = useCallback((content: string, key?: number) => {
    const ed = editorR.current;
    if (!ed || (key !== undefined && key !== ed.key)) return;
    editorR.current = null;
    if (ed.id) {
      if (content.trim() === '') push((l) => l.filter((a) => a.id !== ed.id));
      else if (content !== ed.content) push((l) => l.map((a) => (a.id === ed.id && a.kind === 'text' ? { ...a, content } : a)));
    } else if (content.trim() !== '') {
      push((l) => [...l, { kind: 'text', id: newId(), position: ed.at, content, color: ed.color, size: ed.size, background: null }]);
    }
    closeEditor();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [push]);
  const cancelText = useCallback((key?: number) => {
    const ed = editorR.current;
    if (!ed || (key !== undefined && key !== ed.key)) return;
    editorR.current = null; closeEditor();
  }, []);

  const applyCrop = useCallback(() => {
    const cd = cropDraftR.current, d = docR.current; if (!cd || !d) return;
    const r = snapRect(cd, d.width, d.height);
    if (r.width >= 1 && r.height >= 1) setH((s) => historySetCrop(s, r));
    setCropDraft(null);
  }, []);

  const clearCrop = useCallback(() => setH((s) => historySetCrop(s, null)), []);

  const deleteSelected = useCallback(() => {
    const id = selR.current;
    if (!id || !hR.current.list.some((a) => a.id === id)) return;
    selR.current = null;
    setSelectedId(null);
    push((l) => l.filter((a) => a.id !== id));
  }, [push]);

  const setTool = useCallback((t: ToolId) => {
    setToolState(t);
    if (t !== 'select') setSelectedId(null);
    if (t !== 'crop') setCropDraft(null);
  }, []);
  const setStyle = useCallback((patch: Partial<ToolStyle>) => {
    setStyleState((s) => ({ ...s, ...patch }));
    // With a selection, colour/size also restyle it: one undo step, and only when something actually changes.
    const id = selR.current;
    if (!id || (patch.color === undefined && patch.size === undefined)) return;
    const d = docR.current;
    const w = patch.size === undefined ? undefined : (d ? defaultStrokeWidth(d.width, d.height) : 2) * SIZE_FACTORS[patch.size];
    const list = hR.current.list;
    const next = list.map((a) => (a.id === id ? restyleAnnotation(a, patch.color, w) : a));
    if (JSON.stringify(next) !== JSON.stringify(list)) push((l) => l.map((a) => (a.id === id ? restyleAnnotation(a, patch.color, w) : a)));
  }, [push]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isField(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && selR.current) { e.preventDefault(); deleteSelected(); }
      else if (e.key === 'Enter' && cropDraftR.current) { e.preventDefault(); applyCrop(); }
      else if (e.key === 'Escape') {
        if (cropDraftR.current) setCropDraft(null);
        else if (toolR.current === 'crop' && hR.current.crop) clearCrop();
        else if (selR.current) setSelectedId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deleteSelected, applyCrop, clearCrop]);

  const resetTransient = () => { setDraft(null); setEditor(null); setSelectedId(null); setCropDraft(null); drag.current = null; pen.current = []; pending.current = null; };

  const api = {
    // AnnotatorApi
    tool, setTool, style, setStyle,
    annotations: h.list, canUndo: h.past.length > 0, canRedo: h.future.length > 0,
    undo: () => { setSelectedId(null); setH(historyUndo); },
    redo: () => { setSelectedId(null); setH(historyRedo); },
    clear: () => { setSelectedId(null); if (hR.current.list.length) push(() => []); },
    selectedId, deleteSelected,
    crop, clearCrop,
    isEditing: editor !== null || cropDraft !== null,
    // layer / canvas wiring
    draft, textAt: editor?.at ?? null, editor, cropDraft, docSize: doc,
    cancelText, commitText, applyCrop, down, move, up, cancel,
    addDemo: () => doc && push((l) => [...l, ...demoAnnotations(doc.width, doc.height)]),
    /** Swap the whole undo state (used for per-image persistence). */
    snapshot: (): History => h,
    restore: (n: History | null) => { setH(n ?? EMPTY); resetTransient(); },
    reset: () => { setH(EMPTY); resetTransient(); },
  };
  const check: AnnotatorApi = api; void check;
  return api;
}

export type Annotator = ReturnType<typeof useAnnotator>;
export { annotationBounds, DEFAULT_COLOR };
