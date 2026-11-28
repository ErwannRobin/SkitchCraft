import type { Annotation, Rect, RegionShape } from '../lib/types';
import type { Size } from '../viewer/viewport';
import { bodyBox, handlePoint, HANDLES, padRect, pivotOf, rectCorners, rotatePoint, rotationOf } from './geometry';
import { measureText } from './measure';
import { framePoint, ROUND_HANDLE, selectionFrame, selectionHandles, SQUARE_HANDLE } from './selection';
import type { SnapGuide } from './snap';

const WHITE = '#fff';
const ACCENT = '#0a84ff';
const poly = (pts: { x: number; y: number }[]) => pts.map((p) => `${p.x},${p.y}`).join(' ');

/** Outline of one annotation's body box, with its rotation. */
function itemOutline(a: Annotation, s: number) {
  const corners = rectCorners(padRect(bodyBox(a, measureText), 2 / s)), rot = rotationOf(a), pv = pivotOf(a);
  return rot && pv ? corners.map((p) => rotatePoint(p, pv, rot)) : corners;
}

/** Selection frame and transform handles, all with constant on-screen sizes. */
export function SelectionOverlay({ sel, s }: { sel: Annotation[]; s: number }) {
  if (!sel.length) return null;
  const frame = selectionFrame(sel, measureText);
  const handles = selectionHandles(sel, s, measureText);
  const single = sel.length === 1;
  const sw = 1.5 / s;
  const rotate = handles.find((h) => h.kind.k === 'rotate');
  const top = frame && framePoint(frame, { x: frame.box.x + frame.box.width / 2, y: frame.box.y });
  return (
    <g pointerEvents="none">
      {!single && sel.filter((a) => a.kind !== 'arrow').map((a) => <polygon key={a.id} points={poly(itemOutline(a, s))} fill="none" stroke={ACCENT} strokeOpacity={0.55} strokeWidth={1 / s} />)}
      {frame && <polygon points={poly(rectCorners(frame.box).map((p) => framePoint(frame, p)))} fill="none" stroke={ACCENT} strokeWidth={sw} strokeDasharray={single ? undefined : `${5 / s} ${3 / s}`} />}
      {rotate && top && <line x1={top.x} y1={top.y} x2={rotate.at.x} y2={rotate.at.y} stroke={ACCENT} strokeWidth={1 / s} />}
      {handles.map((h, i) => h.round
        ? <circle key={i} cx={h.at.x} cy={h.at.y} r={ROUND_HANDLE / 2 / s} fill={WHITE} stroke={ACCENT} strokeWidth={sw} />
        : <rect key={i} x={h.at.x - SQUARE_HANDLE / 2 / s} y={h.at.y - SQUARE_HANDLE / 2 / s} width={SQUARE_HANDLE / s} height={SQUARE_HANDLE / s} fill={WHITE} stroke={ACCENT} strokeWidth={sw} />)}
    </g>
  );
}

const GUIDE = '#ff2d78';
/** Guide lines of the edges and centres a dragged element snapped to, with a constant on-screen width. */
export function SnapGuidesOverlay({ guides, s }: { guides: SnapGuide[]; s: number }) {
  if (!guides.length) return null;
  return (
    <g pointerEvents="none" stroke={GUIDE} strokeWidth={1 / s}>
      {guides.map((g, i) => (g.axis === 'x'
        ? <line key={i} x1={g.at} y1={g.from} x2={g.at} y2={g.to} />
        : <line key={i} x1={g.from} y1={g.at} x2={g.to} y2={g.at} />))}
    </g>
  );
}

export function MarqueeOverlay({ rect, s, shape = 'rect' }: { rect: Rect; s: number; shape?: RegionShape }) {
  const p = { fill: 'rgba(10,132,255,0.12)', stroke: ACCENT, strokeWidth: 1 / s, pointerEvents: 'none' as const };
  return shape === 'ellipse'
    ? <ellipse cx={rect.x + rect.width / 2} cy={rect.y + rect.height / 2} rx={rect.width / 2} ry={rect.height / 2} {...p} />
    : <rect x={rect.x} y={rect.y} width={rect.width} height={rect.height} {...p} />;
}

/** Marching ants around the selected pixels: a white line under black dashes that crawl, so it reads on any picture. */
export function PixelSelectionOverlay({ rect, s, shape = 'rect' }: { rect: Rect; s: number; shape?: RegionShape }) {
  void s; // the strokes keep their screen width (vector-effect), so the zoom does not matter
  if (shape === 'ellipse') {
    const e = { cx: rect.x + rect.width / 2, cy: rect.y + rect.height / 2, rx: rect.width / 2, ry: rect.height / 2 };
    return (
      <g pointerEvents="none" className="px-ants">
        <ellipse {...e} fill="rgba(255,255,255,0.06)" className="px-ants-under" />
        <ellipse {...e} fill="none" className="px-ants-dash" />
      </g>
    );
  }
  const r = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  return (
    <g pointerEvents="none" className="px-ants">
      <rect {...r} fill="rgba(255,255,255,0.06)" className="px-ants-under" />
      <rect {...r} fill="none" className="px-ants-dash" />
    </g>
  );
}

export function CropOverlay({ doc, rect, s }: { doc: Size; rect: Rect; s: number }) {
  const hs = 9 / s;
  return (
    <g pointerEvents="none">
      <path fillRule="evenodd" fill="rgba(0,0,0,0.55)"
        d={`M0 0H${doc.width}V${doc.height}H0Z M${rect.x} ${rect.y}h${rect.width}v${rect.height}h${-rect.width}Z`} />
      <rect x={rect.x} y={rect.y} width={rect.width} height={rect.height} fill="none" stroke={WHITE} strokeWidth={1.5 / s} strokeDasharray={`${6 / s} ${4 / s}`} />
      {HANDLES.map((h) => {
        const p = handlePoint(rect, h);
        return <rect key={h} x={p.x - hs / 2} y={p.y - hs / 2} width={hs} height={hs} fill={WHITE} stroke="#333" strokeWidth={1 / s} />;
      })}
    </g>
  );
}
