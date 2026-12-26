// The backdrop on screen, under the picture: the background over the whole frame and the shadow of the picture's
// rounded box (the picture's own rectangle, also when annotations grew the canvas around it). The picture itself (the
// WebGL canvas) is cut to the same rounded box by its `clip-path` (viewer/viewport.ts `clipInset`), the annotations by
// theirs (backdrop.ts `cornerClipPath`). Same numbers as the export: backdrop.ts `backdropLayout`.
import type { Backdrop } from '../lib/types';
import type { Size, View } from '../viewer/viewport';
import { fillCss, shadowCss, type BackdropLayout } from './backdrop';
import './backdrop.css';

export function BackdropUnderlay({ layout, backdrop, view, vp }: { layout: BackdropLayout; backdrop: Backdrop; view: View; vp: Size }) {
  const s = view.scale, { frame, picture, geometry: g } = layout;
  return (
    <div className="backdrop-frame" aria-hidden="true" style={{
      left: (frame.x - view.cx) * s + vp.width / 2, top: (frame.y - view.cy) * s + vp.height / 2, width: frame.width * s, height: frame.height * s,
      background: fillCss(backdrop.fill),
    }}>
      <div className="backdrop-shadow" style={{
        left: (picture.x - frame.x) * s, top: (picture.y - frame.y) * s, width: picture.width * s, height: picture.height * s,
        borderRadius: Math.min(g.radius, picture.width / 2, picture.height / 2) * s, boxShadow: shadowCss(g, s),
      }} />
    </div>
  );
}
