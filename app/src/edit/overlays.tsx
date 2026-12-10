import { useState, type PointerEvent as RPointerEvent } from 'react';
import type { Point, Quad, RedEye } from '../lib/types';
import { imageToScreen, screenToImage, type Size, type View } from '../viewer/viewport';
import { rotateAngleDims } from './editDims';
import { clampPoint, defaultEyeRadius, eyeFromDrag, extendedRect, hitEye, isConvexQuad, type Dims, type Margins } from './geometry';
import { useSpaceHeld } from './useSpaceHeld';
import './edit.css';

interface Geo { view: View; vp: Size; image: Dims }

function docPoint(e: RPointerEvent<SVGElement>, g: Geo): Point {
  const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
  return screenToImage(g.view, g.vp, { x: e.clientX - r.left, y: e.clientY - r.top });
}

const pointsAttr = (pts: Point[], g: Geo) => pts.map((p) => { const s = imageToScreen(g.view, g.vp, p); return `${s.x},${s.y}`; }).join(' ');

function Layer({ vp, children }: { vp: Size; children: React.ReactNode }) {
  return <svg className="edit-layer" width={vp.width} height={vp.height} style={{ pointerEvents: 'none' }}>{children}</svg>;
}

/** Transparent surface that swallows left-button presses (so tools do not fire) but lets wheel, middle-button and Space panning through. */
function Capture({ vp, cursor, onDown, onMove, onUp }: {
  vp: Size; cursor?: string;
  onDown?(e: RPointerEvent<SVGRectElement>): void; onMove?(e: RPointerEvent<SVGRectElement>): void; onUp?(e: RPointerEvent<SVGRectElement>): void;
}) {
  const space = useSpaceHeld();
  return (
    <rect
      x={0} y={0} width={vp.width} height={vp.height} fill="transparent" style={{ pointerEvents: 'all', cursor }}
      onPointerDown={(e) => {
        if (e.button !== 0 || space.current) return;
        e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); onDown?.(e);
      }}
      onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) { e.stopPropagation(); onMove?.(e); } }}
      onPointerUp={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) { e.stopPropagation(); onUp?.(e); } }}
    />
  );
}

export function ExtendOverlay({ view, vp, image, margins }: Geo & { margins: Margins }) {
  const r = extendedRect(margins, image);
  const a = imageToScreen(view, vp, { x: r.x, y: r.y }), b = imageToScreen(view, vp, { x: r.x + r.width, y: r.y + r.height });
  const i0 = imageToScreen(view, vp, { x: 0, y: 0 }), i1 = imageToScreen(view, vp, { x: image.width, y: image.height });
  return (
    <Layer vp={vp}>
      <rect x={a.x} y={a.y} width={b.x - a.x} height={b.y - a.y} className="edit-canvas-frame" />
      <rect x={i0.x} y={i0.y} width={i1.x - i0.x} height={i1.y - i0.y} className="edit-image-frame" />
    </Layer>
  );
}

const HANDLE_R = 7;

export function StraightenOverlay({ view, vp, image, quad, onMove }: Geo & { quad: Quad; onMove(index: number, p: Point): void }) {
  const g = { view, vp, image };
  const ok = isConvexQuad(quad);
  const s = quad.map((p) => imageToScreen(view, vp, p));
  const i0 = imageToScreen(view, vp, { x: 0, y: 0 }), i1 = imageToScreen(view, vp, { x: image.width, y: image.height });
  const shade = `M${i0.x},${i0.y}H${i1.x}V${i1.y}H${i0.x}Z M${s.map((p) => `${p.x},${p.y}`).join('L')}Z`;
  return (
    <Layer vp={vp}>
      <Capture vp={vp} />
      <path d={shade} fillRule="evenodd" className="edit-shade" />
      <polygon points={pointsAttr(quad, g)} className={ok ? 'edit-quad' : 'edit-quad bad'} />
      {s.map((p, i) => (
        <g key={i} style={{ pointerEvents: 'all', cursor: 'move' }}
          onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); }}
          onPointerMove={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
            e.stopPropagation();
            onMove(i, clampPoint(docPoint(e as unknown as RPointerEvent<SVGElement>, g), image));
          }}
          onPointerUp={(e) => { e.stopPropagation(); e.currentTarget.releasePointerCapture(e.pointerId); }}>
          <circle cx={p.x} cy={p.y} r={HANDLE_R + 6} fill="transparent" />
          <circle cx={p.x} cy={p.y} r={HANDLE_R} className="edit-handle" />
        </g>
      ))}
    </Layer>
  );
}

interface Press { at: Point; screen: Point }
const CLICK_SLOP_PX = 4;

/** Make a colour transparent: a click (not a drag) inside the picture picks the colour under it. */
/** `anywhere`: clicks past the picture's edges count too (on image layers that stick out). */
export function PickOverlay({ view, vp, image, onPick, anywhere = false }: Geo & { onPick(p: Point): void; anywhere?: boolean }) {
  const g = { view, vp, image };
  const [press, setPress] = useState<Point | null>(null);
  return (
    <Layer vp={vp}>
      <Capture vp={vp} cursor="crosshair"
        onDown={(e) => setPress({ x: e.clientX, y: e.clientY })}
        onUp={(e) => {
          if (!press) return;
          setPress(null);
          if (Math.hypot(e.clientX - press.x, e.clientY - press.y) >= CLICK_SLOP_PX) return;
          const p = docPoint(e, g);
          if (anywhere || (p.x >= 0 && p.y >= 0 && p.x < image.width && p.y < image.height)) onPick(p);
        }} />
    </Layer>
  );
}

export function RedEyeOverlay({ view, vp, image, eyes, selected, onAdd, onSelect }: Geo & {
  eyes: RedEye[]; selected: number | null; onAdd(eye: RedEye): void; onSelect(index: number): void;
}) {
  const g = { view, vp, image };
  const [press, setPress] = useState<Press | null>(null);
  const [draft, setDraft] = useState<RedEye | null>(null);
  const px = (e: RPointerEvent<SVGElement>): Point => ({ x: e.clientX, y: e.clientY });
  const finish = (e: RPointerEvent<SVGRectElement>) => {
    if (!press) return;
    const moved = Math.hypot(e.clientX - press.screen.x, e.clientY - press.screen.y);
    const at = docPoint(e, g);
    if (moved >= CLICK_SLOP_PX) onAdd(eyeFromDrag(press.at, at));
    else {
      const hit = hitEye(eyes, press.at, view.scale);
      if (hit >= 0) onSelect(hit); else onAdd({ x: press.at.x, y: press.at.y, radius: defaultEyeRadius(image) });
    }
    setPress(null); setDraft(null);
  };
  const circle = (eye: RedEye, key: string, cls: string) => {
    const c = imageToScreen(view, vp, eye);
    return <circle key={key} cx={c.x} cy={c.y} r={eye.radius * view.scale} className={cls} />;
  };
  return (
    <Layer vp={vp}>
      <Capture vp={vp} cursor="crosshair"
        onDown={(e) => { setPress({ at: docPoint(e, g), screen: px(e) }); }}
        onMove={(e) => { if (press && Math.hypot(e.clientX - press.screen.x, e.clientY - press.screen.y) >= CLICK_SLOP_PX) setDraft(eyeFromDrag(press.at, docPoint(e, g))); }}
        onUp={finish} />
      {eyes.map((eye, i) => circle(eye, `e${i}`, i === selected ? 'edit-eye selected' : 'edit-eye'))}
      {draft && circle(draft, 'draft', 'edit-eye draft')}
    </Layer>
  );
}

/**
 * Rotate-by-angle guides. The canvas is rotated by `angle` (preview), so this layer counter-rotates around the viewport
 * centre to stay axis-aligned: a rule-of-thirds grid over the output rectangle (centred on the image centre), and with
 * Crop a dimmed outside region.
 */
export function RotateAngleOverlay({ view, vp, image, angle, fill }: Geo & { angle: number; fill: 'crop' | 'expand' }) {
  const out = rotateAngleDims(image.width, image.height, angle, fill);
  // where the image centre lands on screen after the canvas rotation (about the viewport centre)
  const c0 = imageToScreen(view, vp, { x: image.width / 2, y: image.height / 2 });
  const t = (angle * Math.PI) / 180, cos = Math.cos(t), sin = Math.sin(t);
  const vx = vp.width / 2, vy = vp.height / 2, dx = c0.x - vx, dy = c0.y - vy;
  const cx = vx + cos * dx - sin * dy, cy = vy + sin * dx + cos * dy;
  const w = out.width * view.scale, h = out.height * view.scale;
  const x0 = cx - w / 2, y0 = cy - h / 2;
  const grid = [1, 2].flatMap((i) => [
    `M${x0 + (w * i) / 3},${y0}V${y0 + h}`, `M${x0},${y0 + (h * i) / 3}H${x0 + w}`,
  ]).join('');
  return (
    <>
      <Layer vp={vp}><Capture vp={vp} /></Layer>
      <svg className="edit-layer" width={vp.width} height={vp.height}
        style={{ pointerEvents: 'none', transformOrigin: '50% 50%', transform: angle ? `rotate(${-angle}deg)` : undefined }}>
        {fill === 'crop' && <path d={`M0,0H${vp.width}V${vp.height}H0Z M${x0},${y0}h${w}v${h}h${-w}Z`} fillRule="evenodd" className="edit-shade" />}
        <rect x={x0} y={y0} width={w} height={h} className="edit-crop-frame" />
        <path d={grid} className="edit-grid" />
      </svg>
    </>
  );
}
