// Annotation geometry shared by the live editor and the page decorations.
// The arrow is a port of `arrowCentre` / `arrowOutline` in app/src/annotate/geometry.ts, so the
// arrows on this page have the same curved, tapered shape as the ones the app draws.
(function () {
  'use strict';

  const TAU = 2 * Math.PI;
  const lerp2 = (a, c, b, t) => {
    const u = 1 - t;
    return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y };
  };

  function arrowControl(start, end, via) {
    return via
      ? { x: 2 * via.x - (start.x + end.x) / 2, y: 2 * via.y - (start.y + end.y) / 2 }
      : { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  }

  /** Centreline: straight without `via`, else the circular arc from start through `via` to end. */
  function arrowCentre(start, end, via) {
    const quad = () => {
      const C = arrowControl(start, end, via);
      const chord = Math.hypot(end.x - start.x, end.y - start.y);
      return {
        at: (t) => lerp2(start, C, end, t),
        tan: (t) => {
          const dx = 2 * (1 - t) * (C.x - start.x) + 2 * t * (end.x - C.x);
          const dy = 2 * (1 - t) * (C.y - start.y) + 2 * t * (end.y - C.y);
          const m = Math.hypot(dx, dy);
          if (m < 1e-9) return chord > 0 ? { x: (end.x - start.x) / chord, y: (end.y - start.y) / chord } : { x: 1, y: 0 };
          return { x: dx / m, y: dy / m };
        },
      };
    };
    if (!via) return quad();
    const ax = start.x, ay = start.y, bx = via.x, by = via.y, cx = end.x, cy = end.y;
    const scale = Math.max(Math.hypot(bx - ax, by - ay), Math.hypot(cx - ax, cy - ay), Math.hypot(cx - bx, cy - by));
    const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    if (!(scale > 0) || Math.abs(d) < 1e-3 * scale * scale) return quad();
    const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
    const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
    const uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
    const r = Math.hypot(ax - ux, ay - uy);
    const norm = (v) => ((v % TAU) + TAU) % TAU;
    const a0 = Math.atan2(ay - uy, ax - ux), am = Math.atan2(by - uy, bx - ux), a1 = Math.atan2(cy - uy, cx - ux);
    const d01 = norm(a1 - a0), sweep = norm(am - a0) < d01 ? d01 : d01 - TAU, sg = Math.sign(sweep) || 1;
    return {
      at: (t) => { const th = a0 + sweep * t; return { x: ux + r * Math.cos(th), y: uy + r * Math.sin(th) }; },
      tan: (t) => { const th = a0 + sweep * t; return { x: -Math.sin(th) * sg, y: Math.cos(th) * sg }; },
    };
  }

  /** Curved, tapered arrow outline: one closed polygon, or null when the arrow is shorter than 1 px. */
  function arrowOutline(start, end, via, width) {
    const w = width;
    if (![start.x, start.y, end.x, end.y, w].every(Number.isFinite)) return null;
    const centre = arrowCentre(start, end, via);
    const SAMPLES = 64;
    const ell = [0];
    let prev = start;
    for (let k = 1; k <= SAMPLES; k++) {
      const q = centre.at(k / SAMPLES);
      ell.push(ell[k - 1] + Math.hypot(q.x - prev.x, q.y - prev.y));
      prev = q;
    }
    const L = ell[SAMPLES];
    if (!(L >= 1)) return null;

    const frame = (s) => {
      if (s < 0) { const T = centre.tan(0); return { p: { x: start.x + s * T.x, y: start.y + s * T.y }, n: { x: -T.y, y: T.x } }; }
      let k = 0;
      while (k < SAMPLES - 1 && !(ell[k] <= s && s <= ell[k + 1])) k++;
      const seg = ell[k + 1] - ell[k];
      const t = k / SAMPLES + (seg > 0 ? (s - ell[k]) / seg / SAMPLES : 0);
      const T = centre.tan(t);
      return { p: centre.at(t), n: { x: -T.y, y: T.x } };
    };
    const map = (s, d) => { const f = frame(s); return { x: f.p.x + d * f.n.x, y: f.p.y + d * f.n.y }; };

    const h = Math.min(Math.max(3.6 * w, 12), 0.6 * L);
    const hw = 0.48 * h;
    const t1 = Math.min(0.5 * w, 0.8 * hw);
    const t0 = Math.min(Math.max(0.5, 0.15 * w), t1);
    const sn = L - 0.75 * h, sb = L - h;

    const side = (sg) => {
      const out = [];
      for (let i = 0; i <= 32; i++) { const f = i / 32; out.push(map(f * sn, sg * (t0 + (t1 - t0) * Math.pow(f, 0.7)))); }
      for (let j = 1; j <= 8; j++) {
        const q = lerp2({ x: sn, y: sg * t1 }, { x: sn - 0.05 * h, y: sg * (t1 + hw) / 2 }, { x: sb, y: sg * hw }, j / 8);
        out.push(map(q.x, q.y));
      }
      for (let j = 1; j <= 7; j++) {
        const q = lerp2({ x: sb, y: sg * hw }, { x: L - 0.5 * h, y: sg * 0.56 * hw }, { x: L, y: 0 }, j / 8);
        out.push(map(q.x, q.y));
      }
      return out;
    };
    const out = [...side(1), map(L, 0), ...side(-1).reverse()];
    for (let k = 1; k <= 5; k++) out.push(map(-t0 * Math.sin((k * Math.PI) / 6), -t0 * Math.cos((k * Math.PI) / 6)));
    return out;
  }

  const toPath = (pts) => (pts ? 'M' + pts.map((p) => p.x.toFixed(2) + ' ' + p.y.toFixed(2)).join('L') + 'Z' : '');

  // Tool glyphs on a 24 x 24 grid, from app/src/ui/toolGlyphs.ts.
  const circle = (cx, cy, r) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
  const rrect = (x, y, w, h, r) =>
    `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`;
  const CELL = 4.4, ORIGIN = 3.2;
  const cells = (spec) => spec.map(([c, r, o]) => ({ d: `M${ORIGIN + c * CELL} ${ORIGIN + r * CELL}h${CELL}v${CELL}h${-CELL}z`, opacity: o }));

  const GLYPHS = {
    arrow: [{ d: 'M3.1 20.9c-.2-.2-.3-.5-.2-.8l1.6-8.1c.1-.6.9-.8 1.3-.4l2.4 2.4C11.6 10.9 15.4 6.9 19.7 3.3c.4-.3.9-.3 1.2.1.3.3.3.8 0 1.1-3.6 4.3-7.6 8.1-10.7 11.5l2.4 2.4c.4.4.2 1.2-.4 1.3l-8.1 1.6c-.4.1-.8 0-1-.4z' }],
    text: [
      { d: 'M7.4 8.9c1-.95 2.35-1.45 3.85-1.45 2.75 0 4.45 1.5 4.45 4.15v7.6', stroke: 3 },
      { d: circle(11.2, 15.3, 3.6), stroke: 3 },
    ],
    step: [{ d: circle(12, 12, 8.6), stroke: 2.4 }, { d: 'M10.2 9.6l2.3-1.4v8.1', stroke: 2.6 }],
    crop: [{ d: 'M7 3.2v12.6c0 .6.5 1.1 1.1 1.1h12.7', stroke: 2.7 }, { d: 'M3.2 7h12.7c.6 0 1.1.5 1.1 1.1v12.7', stroke: 2.7 }],
    'shape:round': [{ d: rrect(3.8, 5.8, 16.4, 12.4, 4.4), stroke: 2.6 }],
    'shape:rect': [{ d: rrect(3.8, 5.8, 16.4, 12.4, 0.6), stroke: 2.6 }],
    'shape:ellipse': [{ d: 'M3.6 12a8.4 6.3 0 1 0 16.8 0a8.4 6.3 0 1 0 -16.8 0', stroke: 2.6 }],
    'pen:pen': [
      { d: 'M15.9 3.6c.5-.5 1.3-.5 1.8 0l2.7 2.7c.5.5.5 1.3 0 1.8L10.1 18.4l-4.5-4.5z' },
      { d: 'M4.7 15.1l4.2 4.2-4.9 1.3c-.4.1-.7-.2-.6-.6z', opacity: 0.7 },
    ],
    'pen:highlighter': [
      { d: 'M3 20.2h10.5', stroke: 3.4, opacity: 0.45 },
      { d: 'M14.6 3.3c.4-.4 1-.4 1.4 0l4.7 4.7c.4.4.4 1 0 1.4l-7.4 7.4-6.1-6.1z' },
      { d: 'M6.4 11.5l6.1 6.1-1.7 1.7H6.1l-1.6-1.6v-4.5z', opacity: 0.7 },
    ],
    'redact:rect': cells([[0, 0, 0.85], [2, 0, 0.55], [1, 1, 0.55], [2, 1, 1], [3, 1, 0.4], [1, 2, 1], [2, 2, 0.45], [0, 3, 0.7], [1, 3, 0.4], [3, 3, 0.9]]),
    'redact:round': cells([[1, 0, 0.6], [2, 0, 0.9], [0, 1, 0.5], [1, 1, 1], [2, 1, 0.55], [3, 1, 0.8], [0, 2, 0.85], [1, 2, 0.45], [2, 2, 1], [3, 2, 0.5], [1, 3, 0.75], [2, 3, 0.45]]),
  };

  /** An inline SVG for a glyph, drawn in currentColor. */
  function glyphSVG(name, size) {
    const parts = GLYPHS[name] || [];
    const s = size || 24;
    const body = parts.map((p) => {
      const op = p.opacity != null ? ` opacity="${p.opacity}"` : '';
      return p.stroke
        ? `<path d="${p.d}" fill="none" stroke="currentColor" stroke-width="${p.stroke}" stroke-linecap="round" stroke-linejoin="round"${op}/>`
        : `<path d="${p.d}" fill="currentColor"${op}/>`;
    }).join('');
    return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;
  }

  window.SC = { arrowCentre, arrowOutline, toPath, glyphSVG, GLYPHS };
})();
