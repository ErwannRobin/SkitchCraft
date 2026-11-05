import { useEffect, useRef } from 'react';
import type { Annotation, Color, Point } from '../lib/types';
import type { Size, View } from '../viewer/viewport';
import { arrowGeometry, FONT_STACK, markerLayout, rgba, textLayout } from './geometry';

let measureCtx: CanvasRenderingContext2D | null = null;
function measure(line: string, size: number): number {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return line.length * size * 0.55;
  measureCtx.font = `${size}px ${FONT_STACK}`;
  return measureCtx.measureText(line).width;
}

const col = (c: Color) => rgba(c);
const pts = (p: Point[]) => p.map((q) => `${q.x},${q.y}`).join(' ');

function Item({ a, scale }: { a: Annotation; scale: number }) {
  switch (a.kind) {
    case 'arrow': {
      const g = arrowGeometry(a.start, a.end, a.stroke.width);
      if (!g) return null;
      return (
        <g>
          <line x1={g.shaftStart.x} y1={g.shaftStart.y} x2={g.shaftEnd.x} y2={g.shaftEnd.y} stroke={col(a.stroke.color)} strokeWidth={a.stroke.width} strokeLinecap="round" />
          <polygon points={pts(g.head)} fill={col(a.stroke.color)} />
        </g>
      );
    }
    case 'rect':
      return <rect x={a.bounds.x} y={a.bounds.y} width={a.bounds.width} height={a.bounds.height} fill={a.fill ? col(a.fill) : 'none'} stroke={a.stroke ? col(a.stroke.color) : 'none'} strokeWidth={a.stroke?.width} />;
    case 'ellipse':
      return <ellipse cx={a.bounds.x + a.bounds.width / 2} cy={a.bounds.y + a.bounds.height / 2} rx={a.bounds.width / 2} ry={a.bounds.height / 2} fill={a.fill ? col(a.fill) : 'none'} stroke={a.stroke ? col(a.stroke.color) : 'none'} strokeWidth={a.stroke?.width} />;
    case 'highlight':
      return <rect x={a.bounds.x} y={a.bounds.y} width={a.bounds.width} height={a.bounds.height} fill={col(a.color)} />;
    case 'pen':
      return <polyline points={pts(a.points)} fill="none" stroke={col(a.stroke.color)} strokeWidth={a.stroke.width} strokeLinejoin="round" strokeLinecap="round" />;
    case 'marker': {
      const m = markerLayout(a.position, a.radius);
      return (
        <g>
          <circle cx={a.position.x} cy={a.position.y} r={a.radius} fill={col(a.color)} />
          <text x={a.position.x} y={m.baselineY} fontSize={m.fontSize} fontWeight="bold" textAnchor="middle" fill="#fff" fontFamily={FONT_STACK}>{a.number}</text>
        </g>
      );
    }
    case 'text': {
      const l = textLayout(a.position, a.content, a.size, !!a.background, (s) => measure(s, a.size));
      return (
        <g>
          {l.background && a.background && <rect x={l.background.x} y={l.background.y} width={l.background.width} height={l.background.height} fill={col(a.background)} />}
          {l.lines.map((s, i) => (
            <text key={i} x={a.position.x} y={l.baselines[i]} fontSize={a.size} fill={col(a.color)} fontFamily={FONT_STACK} style={{ whiteSpace: 'pre' }}>{s}</text>
          ))}
        </g>
      );
    }
    case 'redaction': {
      const b = a.bounds;
      if (a.method === 'solid') return <rect x={Math.floor(b.x)} y={Math.floor(b.y)} width={Math.ceil(b.x + b.width) - Math.floor(b.x)} height={Math.ceil(b.y + b.height) - Math.floor(b.y)} fill="#000" />;
      const fs = 14 / scale;
      return (
        <g>
          <rect x={b.x} y={b.y} width={b.width} height={b.height} fill="url(#hatch)" stroke="#555" strokeWidth={1 / scale} />
          {b.height > fs * 1.4 && b.width > fs * 3.5 && (
            <text x={b.x + b.width / 2} y={b.y + b.height / 2 + fs * 0.35} fontSize={fs} textAnchor="middle" fill="#fff" stroke="#000" strokeWidth={fs * 0.12} paintOrder="stroke" fontFamily={FONT_STACK}>obscure</text>
          )}
        </g>
      );
    }
  }
}

interface Props {
  annotations: Annotation[]; draft: Annotation | null; view: View; vp: Size;
  textAt: Point | null; textSize: number; onTextCommit: (s: string) => void; onTextCancel: () => void;
}

export function AnnotationLayer({ annotations, draft, view, vp, textAt, textSize, onTextCommit, onTextCancel }: Props) {
  const s = view.scale;
  const tx = vp.width / 2 - view.cx * s, ty = vp.height / 2 - view.cy * s;
  const inputRef = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => { done.current = false; if (textAt) inputRef.current?.focus(); }, [textAt]);
  const hs = 12 / s;
  return (
    <>
      <svg className="annot-layer" width={vp.width} height={vp.height} aria-label="Annotations" role="img">
        <defs>
          <pattern id="hatch" width={hs} height={hs} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width={hs} height={hs} fill="#888" />
            <line x1="0" y1="0" x2="0" y2={hs} stroke="#222" strokeWidth={hs / 3} />
          </pattern>
        </defs>
        <g transform={`matrix(${s} 0 0 ${s} ${tx} ${ty})`}>
          {annotations.map((a) => <Item key={a.id} a={a} scale={s} />)}
          {draft && <Item a={draft} scale={s} />}
        </g>
      </svg>
      {textAt && (
        <input
          ref={inputRef} className="text-input" aria-label="Annotation text"
          style={{ left: (textAt.x - view.cx) * s + vp.width / 2, top: (textAt.y - view.cy) * s + vp.height / 2, fontSize: Math.max(12, textSize * s) }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') { done.current = true; onTextCommit(e.currentTarget.value); }
            else if (e.key === 'Escape') { done.current = true; onTextCancel(); }
          }}
          onBlur={(e) => { if (!done.current) { done.current = true; onTextCommit(e.currentTarget.value); } }}
        />
      )}
    </>
  );
}
