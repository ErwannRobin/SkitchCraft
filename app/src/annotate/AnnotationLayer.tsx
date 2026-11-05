import { memo, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import type { Annotation, Color, ImageSummary, Point, Rect } from '../lib/types';
import type { CanvasCtx } from '../viewer/ImageCanvas';
import type { Size, View } from '../viewer/viewport';
import {
  annotationBounds, arrowPolygon, clampCornerRadius, DEFAULT_COLOR, FONT_STACK, handlePoint, HANDLES, hasRectBounds, haloArrow, haloStamp, haloStroked,
  haloText, markerLayout, padRect, PILL_FILL, rgba, shadowStamp, shadowStroked, shadowText, stampLabelLayout, stampSymbol, textLayout,
} from './geometry';
import { cssBaseline, measureText } from './measure';
import { PixelatePreview } from './PixelatePreview';
import type { Annotator, TextEditorState } from './useAnnotator';

const col = (c: Color) => rgba(c);
const pts = (p: Point[]) => p.map((q) => `${q.x},${q.y}`).join(' ');
const WHITE = '#fff';
const ACCENT = '#0a84ff';

type FetchRef = MutableRefObject<CanvasCtx['fetchTile'] | undefined>;

/** Shadow (feDropShadow in user units) wrapped around a halo+body group. Skipped while the view moves. */
function Finish({ id, bounds, shadow, pad, filters, alpha, children }: {
  id: string; bounds: Rect; shadow: number; pad: number; filters: boolean; alpha: number; children: React.ReactNode;
}) {
  const region = padRect(bounds, pad + 3 * shadow);
  return (
    <g opacity={alpha < 1 ? alpha : undefined} filter={filters ? `url(#sh-${id})` : undefined}>
      {filters && (
        <filter id={`sh-${id}`} filterUnits="userSpaceOnUse" x={region.x} y={region.y} width={region.width} height={region.height + shadow}>
          <feDropShadow dx={0} dy={shadow} stdDeviation={shadow / 2} floodColor="#000" floodOpacity={0.35} />
        </filter>
      )}
      {children}
    </g>
  );
}

interface ItemProps { a: Annotation; scale: number; filters: boolean; doc: ImageSummary | null; fetchRef: FetchRef }

const Item = memo(function Item({ a, scale, filters, doc, fetchRef }: ItemProps) {
  const alpha = (c: Color) => c.a / 255;
  switch (a.kind) {
    case 'arrow': {
      const poly = arrowPolygon(a.start, a.end, a.stroke.width);
      if (!poly) return null;
      const w = a.stroke.width, o = haloArrow(w), p = pts(poly);
      return (
        <Finish id={a.id} bounds={annotationBounds(a, measureText)} shadow={shadowStroked(w)} pad={o} filters={filters} alpha={alpha(a.stroke.color)}>
          <polygon points={p} fill={WHITE} stroke={WHITE} strokeWidth={2 * o} strokeLinejoin="round" />
          <polygon points={p} fill={rgba({ ...a.stroke.color, a: 255 })} />
        </Finish>
      );
    }
    case 'rect': case 'ellipse': {
      const w = a.stroke?.width ?? 0, o = haloStroked(w), b = a.bounds;
      const shape = (extra: React.SVGProps<SVGRectElement & SVGEllipseElement>) => a.kind === 'rect'
        ? <rect x={b.x} y={b.y} width={b.width} height={b.height} rx={clampCornerRadius(a.cornerRadius, b.width, b.height)} {...(extra as object)} />
        : <ellipse cx={b.x + b.width / 2} cy={b.y + b.height / 2} rx={b.width / 2} ry={b.height / 2} {...(extra as object)} />;
      const al = a.stroke ? alpha(a.stroke.color) : 1;
      return (
        <Finish id={a.id} bounds={annotationBounds(a, measureText)} shadow={shadowStroked(w)} pad={o} filters={filters && !!(a.stroke || a.fill)} alpha={al}>
          {a.fill && !a.stroke && shape({ fill: WHITE, stroke: WHITE, strokeWidth: 2 * o, strokeLinejoin: 'round' })}
          {a.fill && shape({ fill: col(a.fill), stroke: 'none' })}
          {a.stroke && shape({ fill: 'none', stroke: WHITE, strokeWidth: w + 2 * o, strokeLinejoin: 'round' })}
          {a.stroke && shape({ fill: 'none', stroke: rgba({ ...a.stroke.color, a: 255 }), strokeWidth: w, strokeLinejoin: 'round' })}
        </Finish>
      );
    }
    case 'highlight':
      return <rect x={a.bounds.x} y={a.bounds.y} width={a.bounds.width} height={a.bounds.height} fill={col(a.color)} />;
    case 'pen': {
      if (a.points.length < 1) return null;
      const w = a.stroke.width, p = pts(a.points.length === 1 ? [a.points[0], a.points[0]] : a.points);
      if (a.highlighter) return <polyline points={p} fill="none" stroke={col(a.stroke.color)} strokeWidth={w} strokeLinejoin="round" strokeLinecap="round" />;
      const o = haloStroked(w);
      return (
        <Finish id={a.id} bounds={annotationBounds(a, measureText)} shadow={shadowStroked(w)} pad={o} filters={filters} alpha={alpha(a.stroke.color)}>
          <polyline points={p} fill="none" stroke={WHITE} strokeWidth={w + 2 * o} strokeLinejoin="round" strokeLinecap="round" />
          <polyline points={p} fill="none" stroke={rgba({ ...a.stroke.color, a: 255 })} strokeWidth={w} strokeLinejoin="round" strokeLinecap="round" />
        </Finish>
      );
    }
    case 'marker': {
      const m = markerLayout(a.position, a.radius), o = haloStamp(a.radius);
      return (
        <Finish id={a.id} bounds={annotationBounds(a, measureText)} shadow={shadowStamp(a.radius)} pad={o} filters={filters} alpha={alpha(a.color)}>
          <circle cx={a.position.x} cy={a.position.y} r={a.radius} fill={WHITE} stroke={WHITE} strokeWidth={2 * o} />
          <circle cx={a.position.x} cy={a.position.y} r={a.radius} fill={rgba({ ...a.color, a: 255 })} />
          <text x={a.position.x} y={m.baselineY} fontSize={m.fontSize} fontWeight="bold" textAnchor="middle" fill={WHITE} fontFamily={FONT_STACK}>{a.number}</text>
        </Finish>
      );
    }
    case 'stamp': {
      const r = a.radius, o = haloStamp(r), c = a.position;
      const sym = stampSymbol(a.symbol, c, r);
      const lab = a.label ? stampLabelLayout(c, r, measureText(a.label, 0.62 * r)) : null;
      return (
        <Finish id={a.id} bounds={annotationBounds(a, measureText)} shadow={shadowStamp(r)} pad={o} filters={filters} alpha={alpha(a.color)}>
          {lab && a.label && (
            <>
              <rect x={lab.pill.x} y={lab.pill.y} width={lab.pill.width} height={lab.pill.height} rx={lab.rx} fill={WHITE} stroke={WHITE} strokeWidth={2 * o} strokeLinejoin="round" />
              <rect x={lab.pill.x} y={lab.pill.y} width={lab.pill.width} height={lab.pill.height} rx={lab.rx} fill={col(PILL_FILL)} />
              <text x={lab.textX} y={lab.baselineY} fontSize={lab.fontSize} fontWeight="bold" fill={WHITE} fontFamily={FONT_STACK}>{a.label}</text>
            </>
          )}
          <circle cx={c.x} cy={c.y} r={r} fill={WHITE} stroke={WHITE} strokeWidth={2 * o} />
          <circle cx={c.x} cy={c.y} r={r} fill={rgba({ ...a.color, a: 255 })} />
          {sym.type === 'polyline' && <polyline points={pts(sym.points)} fill="none" stroke={WHITE} strokeWidth={sym.width} strokeLinecap="round" strokeLinejoin="round" />}
          {sym.type === 'lines' && sym.segments.map((s, i) => <line key={i} x1={s[0].x} y1={s[0].y} x2={s[1].x} y2={s[1].y} stroke={WHITE} strokeWidth={sym.width} strokeLinecap="round" />)}
          {sym.type === 'path' && <path d={sym.d} fill={WHITE} />}
          {sym.type === 'glyph' && <text x={c.x} y={sym.baselineY} fontSize={sym.fontSize} fontWeight="bold" textAnchor="middle" fill={WHITE} fontFamily={FONT_STACK}>{sym.text}</text>}
        </Finish>
      );
    }
    case 'text': {
      const l = textLayout(a.position, a.content, a.size, !!a.background, (s) => measureText(s, a.size));
      const o = haloText(a.size);
      return (
        <Finish id={a.id} bounds={annotationBounds(a, measureText)} shadow={shadowText(a.size)} pad={o} filters={filters} alpha={alpha(a.color)}>
          {l.background && a.background && <rect x={l.background.x} y={l.background.y} width={l.background.width} height={l.background.height} rx={0.25 * a.size} fill={col(a.background)} />}
          {l.lines.map((s, i) => (
            <text key={i} x={a.position.x} y={l.baselines[i]} fontSize={a.size} fontWeight="bold" fill={rgba({ ...a.color, a: 255 })} stroke={WHITE} strokeWidth={2 * o}
              strokeLinejoin="round" paintOrder="stroke" fontFamily={FONT_STACK} style={{ whiteSpace: 'pre' }}>{s}</text>
          ))}
        </Finish>
      );
    }
    case 'redaction': {
      const b = a.bounds;
      if (a.method === 'solid') {
        const x0 = Math.floor(b.x), y0 = Math.floor(b.y);
        return <rect x={x0} y={y0} width={Math.ceil(b.x + b.width) - x0} height={Math.ceil(b.y + b.height) - y0} fill="#000" />;
      }
      return <PixelatePreview id={a.id} bounds={b} doc={doc} fetchRef={fetchRef as never} scale={scale} />;
    }
  }
});

function Selection({ a, s }: { a: Annotation; s: number }) {
  const b = padRect(annotationBounds(a, measureText), 3 / s);
  const hs = 8 / s;
  return (
    <g pointerEvents="none">
      {a.kind !== 'arrow' && <rect x={b.x} y={b.y} width={b.width} height={b.height} fill="none" stroke={ACCENT} strokeWidth={1.5 / s} strokeDasharray={`${5 / s} ${3 / s}`} />}
      {a.kind === 'arrow' && [a.start, a.end].map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={5 / s} fill={WHITE} stroke={ACCENT} strokeWidth={1.5 / s} />)}
      {hasRectBounds(a) && HANDLES.map((h) => {
        const p = handlePoint(a.bounds, h);
        return <rect key={h} x={p.x - hs / 2} y={p.y - hs / 2} width={hs} height={hs} fill={WHITE} stroke={ACCENT} strokeWidth={1.5 / s} />;
      })}
    </g>
  );
}

function CropOverlay({ doc, rect, draft, s }: { doc: { width: number; height: number }; rect: Rect; draft: boolean; s: number }) {
  const hs = 9 / s;
  return (
    <g pointerEvents="none">
      <path fillRule="evenodd" fill="rgba(0,0,0,0.55)"
        d={`M0 0H${doc.width}V${doc.height}H0Z M${rect.x} ${rect.y}h${rect.width}v${rect.height}h${-rect.width}Z`} />
      <rect x={rect.x} y={rect.y} width={rect.width} height={rect.height} fill="none" stroke={WHITE} strokeWidth={1.5 / s} strokeDasharray={draft ? `${6 / s} ${4 / s}` : undefined} />
      {draft && HANDLES.map((h) => {
        const p = handlePoint(rect, h);
        return <rect key={h} x={p.x - hs / 2} y={p.y - hs / 2} width={hs} height={hs} fill={WHITE} stroke="#333" strokeWidth={1 / s} />;
      })}
    </g>
  );
}

const focusCanvas = () => requestAnimationFrame(() => document.querySelector<HTMLElement>('.canvas-wrap')?.focus({ preventScroll: true }));

function TextEditor({ ed, view, vp, onCommit, onCancel }: {
  ed: TextEditorState; view: View; vp: Size; onCommit(s: string, key: number): void; onCancel(key: number): void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  const [val, setVal] = useState(ed.content);
  useEffect(() => {
    done.current = false; setVal(ed.content);
    const t = ref.current; if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); }
  }, [ed.key, ed.content]);
  const s = view.scale, size = ed.size;
  const lines = val.split('\n');
  const w = Math.max(size * 2, ...lines.map((l) => measureText(l || ' ', size))) + size * 0.3;
  const o = haloText(size) * s;
  const left = (ed.at.x - view.cx) * s + vp.width / 2;
  const top = (ed.at.y - view.cy) * s + vp.height / 2 - (cssBaseline(size) - 0.8 * size) * s;
  return (
    <textarea
      ref={ref} className="text-input" aria-label="Annotation text" value={val} rows={lines.length} spellCheck={false}
      onChange={(e) => setVal(e.target.value)}
      style={{
        position: 'absolute', left, top, margin: 0, padding: 0, border: 0, resize: 'none', overflow: 'hidden', whiteSpace: 'pre', transform: 'none', minWidth: 0,
        width: w * s, height: lines.length * 1.25 * size * s, background: 'transparent', outline: `1px dashed ${ACCENT}`, outlineOffset: 4,
        font: `bold ${size * s}px/1.25 ${FONT_STACK}`, color: rgba({ ...ed.color, a: 255 }), caretColor: rgba({ ...ed.color, a: 255 }),
        WebkitTextStroke: `${2 * o}px #fff`, paintOrder: 'stroke fill', textShadow: `0 ${shadowText(size) * s}px ${shadowText(size) * s}px rgba(0,0,0,.35)`,
      } as React.CSSProperties}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); done.current = true; onCommit(val, ed.key); focusCanvas(); }
        else if (e.key === 'Escape') { done.current = true; onCancel(ed.key); focusCanvas(); }
      }}
      onBlur={() => { if (!done.current) { done.current = true; onCommit(val, ed.key); } }}
    />
  );
}

interface Props {
  view: View; vp: Size;
  /** Preferred: the full annotator. Provides selection, crop and the inline editor. */
  annotator?: Annotator; ctx?: CanvasCtx;
  // legacy props (still honoured when `annotator` is absent)
  annotations?: Annotation[]; draft?: Annotation | null;
  textAt?: Point | null; textSize?: number; onTextCommit?: (s: string) => void; onTextCancel?: () => void;
}

export function AnnotationLayer(p: Props) {
  const { view, vp, annotator: an, ctx } = p;
  const annotations = an?.annotations ?? p.annotations ?? [];
  const draft = an?.draft ?? p.draft ?? null;
  const doc = ctx?.doc ?? null;
  const fetchRef = useRef<CanvasCtx['fetchTile'] | undefined>(undefined); fetchRef.current = ctx?.fetchTile;
  const s = view.scale;
  const tx = vp.width / 2 - view.cx * s, ty = vp.height / 2 - view.cy * s;
  const filters = !(ctx?.interacting);
  const hs = 12 / s;
  const editor: TextEditorState | null = an?.editor ?? (p.textAt
    ? { key: 0, id: null, at: p.textAt, content: '', size: p.textSize ?? 24, color: DEFAULT_COLOR } : null);
  const selected = useMemo(() => (an?.selectedId ? annotations.find((a) => a.id === an.selectedId) ?? null : null), [an?.selectedId, annotations]);
  const docSize = an?.docSize ?? doc;
  const cropRect = an?.cropDraft ?? an?.crop ?? null;
  return (
    <>
      <svg className="annot-layer" width={vp.width} height={vp.height} aria-label="Annotations" role="img" style={{ pointerEvents: 'none' }}>
        <defs>
          <pattern id="hatch" width={hs} height={hs} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width={hs} height={hs} fill="#888" />
            <line x1="0" y1="0" x2="0" y2={hs} stroke="#222" strokeWidth={hs / 3} />
          </pattern>
        </defs>
        <g transform={`matrix(${s} 0 0 ${s} ${tx} ${ty})`}>
          {annotations.map((a) => (a.id === editor?.id ? null : <Item key={a.id} a={a} scale={s} filters={filters} doc={doc} fetchRef={fetchRef} />))}
          {draft && <Item a={draft} scale={s} filters={false} doc={null} fetchRef={fetchRef} />}
          {selected && selected.id !== editor?.id && <Selection a={selected} s={s} />}
          {docSize && cropRect && <CropOverlay doc={docSize} rect={cropRect} draft={!!an?.cropDraft} s={s} />}
        </g>
      </svg>
      {editor && (
        <TextEditor ed={editor} view={view} vp={vp}
          onCommit={(t, k) => (an ? an.commitText(t, k) : p.onTextCommit?.(t))}
          onCancel={(k) => (an ? an.cancelText(k) : p.onTextCancel?.())} />
      )}
    </>
  );
}
