// How the app draws its annotations (app/src/annotate/geometry.ts and AnnotationItem.tsx), as SVG markup.
// Every item is stored in picture pixels.
import { GLYPHS, glyphMarkup } from './icons.js';
import { key, t } from './i18n.js';

export const FONT = "'Arial Rounded MT Bold', 'Helvetica Neue', 'Segoe UI', Arial, sans-serif";
// The names stay in English (studio.js looks colours up by name): show them through t().
export const PALETTE = [
  [key('Pink'), '#f0326e'], [key('Red'), '#e83030'], [key('Orange'), '#ff9500'], [key('Yellow'), '#ffcc00'], [key('Green'), '#34c759'],
  [key('Blue'), '#0a84ff'], [key('Purple'), '#af52de'], [key('Black'), '#1c1c1e'], [key('White'), '#ffffff'],
];
export const SIZES = { s: 1, m: 1.6, l: 2.4, xl: 3.4, xxl: 4.8 };
export const STAMPS = [
  [t('Approved'), 'check', '#34c759'], [t('Rejected'), 'cross', '#e83030'], [t('Warning'), 'exclamation', '#ff9500'], [t('Info'), 'info', '#0a84ff'],
  [t('Notice'), 'flag', '#af52de'], [t('Love'), 'heart', '#f0326e'], [t('Confidential'), 'lock', '#1c1c1e'], [t('On hold'), 'pause', '#8e8e93'],
];
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const n = (v) => +v.toFixed(1);

const ruler = document.createElement('canvas').getContext('2d');
export function measure(text, size) { ruler.font = `bold ${size}px ${FONT}`; return ruler.measureText(text).width; }

/** The arrow's centreline: straight, or the circular arc through `via`. */
function centre(a, b, via) {
  const straight = () => {
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1, T = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    return { at: (t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }), tan: () => T };
  };
  if (!via) return straight();
  const d = 2 * (a.x * (via.y - b.y) + via.x * (b.y - a.y) + b.x * (a.y - via.y));
  const scale = Math.max(Math.hypot(via.x - a.x, via.y - a.y), Math.hypot(b.x - a.x, b.y - a.y));
  if (Math.abs(d) < 1e-3 * scale * scale) return straight();
  const a2 = a.x * a.x + a.y * a.y, b2 = via.x * via.x + via.y * via.y, c2 = b.x * b.x + b.y * b.y;
  const ux = (a2 * (via.y - b.y) + b2 * (b.y - a.y) + c2 * (a.y - via.y)) / d, uy = (a2 * (b.x - via.x) + b2 * (a.x - b.x) + c2 * (via.x - a.x)) / d;
  const r = Math.hypot(a.x - ux, a.y - uy), TAU = 2 * Math.PI, norm = (v) => ((v % TAU) + TAU) % TAU;
  const a0 = Math.atan2(a.y - uy, a.x - ux), am = Math.atan2(via.y - uy, via.x - ux), a1 = Math.atan2(b.y - uy, b.x - ux);
  const d01 = norm(a1 - a0), sweep = norm(am - a0) < d01 ? d01 : d01 - TAU, sg = Math.sign(sweep) || 1;
  return {
    at: (t) => ({ x: ux + r * Math.cos(a0 + sweep * t), y: uy + r * Math.sin(a0 + sweep * t) }),
    tan: (t) => ({ x: -Math.sin(a0 + sweep * t) * sg, y: Math.cos(a0 + sweep * t) * sg }),
  };
}

/** The app's tapered arrow: one closed outline. */
export function arrowOutline(a, b, via, w) {
  const c = centre(a, b, via), N = 64, ell = [0];
  let prev = a;
  for (let k = 1; k <= N; k++) { const q = c.at(k / N); ell.push(ell[k - 1] + Math.hypot(q.x - prev.x, q.y - prev.y)); prev = q; }
  const L = ell[N];
  if (!(L >= 1)) return null;
  const frame = (s) => {
    if (s < 0) { const T = c.tan(0); return { p: { x: a.x + s * T.x, y: a.y + s * T.y }, n: { x: -T.y, y: T.x } }; }
    let k = 0;
    while (k < N - 1 && !(ell[k] <= s && s <= ell[k + 1])) k++;
    const seg = ell[k + 1] - ell[k], t = k / N + (seg > 0 ? (s - ell[k]) / seg / N : 0), T = c.tan(t);
    return { p: c.at(t), n: { x: -T.y, y: T.x } };
  };
  const map = (s, d) => { const f = frame(s); return { x: f.p.x + d * f.n.x, y: f.p.y + d * f.n.y }; };
  const h = Math.min(Math.max(3.6 * w, 12), 0.6 * L), hw = 0.48 * h;
  const t1 = Math.min(0.5 * w, 0.8 * hw), t0 = Math.min(Math.max(0.5, 0.15 * w), t1);
  const sn = L - 0.75 * h, sb = L - h;
  const bez = (p, q, r, t) => { const u = 1 - t; return { x: u * u * p.x + 2 * u * t * q.x + t * t * r.x, y: u * u * p.y + 2 * u * t * q.y + t * t * r.y }; };
  const side = (sg) => {
    const out = [];
    for (let i = 0; i <= 32; i++) { const f = i / 32; out.push(map(f * sn, sg * (t0 + (t1 - t0) * f ** 0.7))); }
    for (let j = 1; j <= 8; j++) { const q = bez({ x: sn, y: sg * t1 }, { x: sn - 0.05 * h, y: (sg * (t1 + hw)) / 2 }, { x: sb, y: sg * hw }, j / 8); out.push(map(q.x, q.y)); }
    for (let j = 1; j <= 7; j++) { const q = bez({ x: sb, y: sg * hw }, { x: L - 0.5 * h, y: sg * 0.56 * hw }, { x: L, y: 0 }, j / 8); out.push(map(q.x, q.y)); }
    return out;
  };
  const out = [...side(1), map(L, 0), ...side(-1).reverse()];
  for (let k = 1; k <= 5; k++) out.push(map(-t0 * Math.sin((k * Math.PI) / 6), -t0 * Math.cos((k * Math.PI) / 6)));
  return out;
}

const points = (list) => list.map((p) => `${n(p.x)},${n(p.y)}`).join(' ');
// Shadows as SVG filters (Safari ignores CSS filters inside an SVG), one per whole-pixel size.
const shadow = (v) => `filter="url(#ink-sh${clamp(Math.round(v), 1, 10)})"`;
export const defs = (W, H) => `<defs>${Array.from({ length: 10 }, (_, i) => `<filter id="ink-sh${i + 1}" filterUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><feDropShadow dx="0" dy="${i + 1}" stdDeviation="${(i + 1) / 2}" flood-color="#000" flood-opacity=".35"/></filter>`).join('')}`
  + `<filter id="ink-halo" filterUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><feMorphology in="SourceAlpha" operator="dilate" radius="${n(W / 600)}" result="m"/><feFlood flood-color="#fff"/><feComposite in2="m" operator="in"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`;

function stampSymbol(kind, x, y, r) {
  const P = (px, py) => `${n(x + px * r)} ${n(y + py * r)}`;
  const line = (d, w) => `<path d="${d}" fill="none" stroke="#fff" stroke-width="${n(w * r)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const fill = (d) => `<path d="${d}" fill="#fff"/>`;
  switch (kind) {
    case 'check': return line(`M${P(-0.42, 0.02)}L${P(-0.12, 0.32)}L${P(0.44, -0.3)}`, 0.2);
    case 'cross': return line(`M${P(-0.32, -0.32)}L${P(0.32, 0.32)}M${P(-0.32, 0.32)}L${P(0.32, -0.32)}`, 0.2);
    case 'heart': return fill(`M${P(0, 0.42)}C${P(-0.1, 0.34)} ${P(-0.52, 0.08)} ${P(-0.52, -0.14)}C${P(-0.52, -0.38)} ${P(-0.22, -0.48)} ${P(0, -0.24)}C${P(0.22, -0.48)} ${P(0.52, -0.38)} ${P(0.52, -0.14)}C${P(0.52, 0.08)} ${P(0.1, 0.34)} ${P(0, 0.42)}Z`);
    case 'flag': return fill(`M${P(-0.22, -0.4)}L${P(0.42, -0.2)}L${P(-0.22, 0.02)}Z`) + line(`M${P(-0.26, 0.42)}L${P(-0.26, -0.4)}`, 0.14);
    case 'lock': return fill(`M${P(-0.34, -0.06)}L${P(0.34, -0.06)}L${P(0.34, 0.44)}L${P(-0.34, 0.44)}Z`) + line(`M${P(-0.2, -0.06)}C${P(-0.2, -0.46)} ${P(0.2, -0.46)} ${P(0.2, -0.06)}`, 0.13);
    case 'pause': return fill([-0.28, 0.1].map((px) => `M${P(px, -0.32)}L${P(px + 0.18, -0.32)}L${P(px + 0.18, 0.32)}L${P(px, 0.32)}Z`).join(''));
    default: return `<text x="${x}" y="${n(y + 0.43 * 1.25 * r)}" font-family="${FONT}" font-size="${n(1.25 * r)}" font-weight="bold" text-anchor="middle" fill="#fff">${kind === 'info' ? 'i' : '!'}</text>`;
  }
}

/** One item; `step` is its number when it is a step marker. */
export function draw(it, step = 1, cls = '') {
  const halo = it.outline === 'none' ? null : it.outline ?? '#fff';
  const g = (sh, body, extra = '') => `<g${cls ? ` class="${cls}"` : ''} ${shadow(sh)}${extra}>${body}</g>`;
  switch (it.kind) {
    case 'arrow': {
      const poly = arrowOutline(it.a, it.b, it.via, it.w);
      if (!poly) return '';
      const p = points(poly), o = Math.max(1, 0.12 * it.w);
      return g(Math.max(1, 0.12 * it.w), (halo ? `<polygon points="${p}" fill="none" stroke="${halo}" stroke-width="${n(2 * o)}" stroke-linejoin="round"/>` : '') + `<polygon points="${p}" fill="${it.color}"/>`);
    }
    case 'line': case 'pen': {
      const p = it.kind === 'line' ? points([it.a, it.b]) : points(it.pts.length > 1 ? it.pts : [it.pts[0], it.pts[0]]);
      const stroke = (c, w) => `<polyline points="${p}" fill="none" stroke="${c}" stroke-width="${n(w)}" stroke-linecap="round" stroke-linejoin="round"/>`;
      if (it.hl) return `<g${cls ? ` class="${cls}"` : ''} opacity=".45">${stroke(it.color, it.w)}</g>`;
      const o = Math.max(1, 0.18 * it.w);
      return g(Math.max(1, 0.12 * it.w), (halo ? stroke(halo, it.w + 2 * o) : '') + stroke(it.color, it.w));
    }
    case 'rect': case 'ellipse': {
      const o = Math.max(1, 0.18 * it.w);
      const shape = (attrs) => (it.kind === 'rect'
        ? `<rect x="${n(it.x)}" y="${n(it.y)}" width="${n(it.width)}" height="${n(it.height)}" rx="${n(Math.min(it.r ?? 0, it.width / 2, it.height / 2))}" ${attrs}/>`
        : `<ellipse cx="${n(it.x + it.width / 2)}" cy="${n(it.y + it.height / 2)}" rx="${n(it.width / 2)}" ry="${n(it.height / 2)}" ${attrs}/>`);
      return g(Math.max(1, 0.12 * it.w), (halo ? shape(`fill="none" stroke="${halo}" stroke-width="${n(it.w + 2 * o)}" stroke-linejoin="round"`) : '')
        + shape(`fill="${it.fill ? it.color : 'none'}" stroke="${it.color}" stroke-width="${n(it.w)}" stroke-linejoin="round"`));
    }
    case 'highlight':
      return `<rect${cls ? ` class="${cls}"` : ''} x="${n(it.x)}" y="${n(it.y)}" width="${n(it.width)}" height="${n(it.height)}" fill="${it.color}" fill-opacity=".45"/>`;
    case 'text':
      return g(0.06 * it.size, `<text x="${n(it.x)}" y="${n(it.y + 0.8 * it.size)}" font-family="${FONT}" font-size="${n(it.size)}" font-weight="bold" fill="${it.color}"${halo ? ` stroke="${halo}" stroke-width="${n(0.24 * it.size)}" stroke-linejoin="round" paint-order="stroke"` : ''}>${esc(it.text)}</text>`);
    case 'marker':
      return g(0.08 * it.r, (halo ? `<circle cx="${n(it.x)}" cy="${n(it.y)}" r="${it.r}" fill="none" stroke="${halo}" stroke-width="${n(0.2 * it.r)}"/>` : '')
        + `<circle cx="${n(it.x)}" cy="${n(it.y)}" r="${it.r}" fill="${it.color}"/><text x="${n(it.x)}" y="${n(it.y + 0.38 * 1.1 * it.r)}" font-family="${FONT}" font-size="${n(1.1 * it.r)}" font-weight="bold" text-anchor="middle" fill="#fff">${step}</text>`);
    case 'stamp': {
      const { x, y, r } = it, ts = 0.62 * r, pad = 0.45 * r, h = 1.15 * r, left = x - r - 2 * pad - measure(it.label, ts), o = Math.max(1.5, 0.1 * r);
      const pill = (attrs) => `<rect x="${n(left)}" y="${n(y - h / 2)}" width="${n(x - left)}" height="${n(h)}" rx="${n(h / 2)}" ${attrs}/>`;
      return g(0.08 * r, `${halo ? pill(`fill="none" stroke="${halo}" stroke-width="${n(2 * o)}"`) : ''}${pill('fill="#181818"')}`
        + `<text x="${n(left + pad)}" y="${n(y + 0.36 * ts)}" font-family="${FONT}" font-size="${n(ts)}" font-weight="bold" fill="#fff">${esc(it.label)}</text>`
        + `${halo ? `<circle cx="${n(x)}" cy="${n(y)}" r="${r}" fill="none" stroke="${halo}" stroke-width="${n(2 * o)}"/>` : ''}<circle cx="${n(x)}" cy="${n(y)}" r="${r}" fill="${it.color}"/>${stampSymbol(it.symbol, x, y, r)}`,
      it.rotation ? ` transform="rotate(${it.rotation} ${n(x)} ${n(y)})"` : '');
    }
    case 'emoji': {
      const s = it.size;
      return g(0.04 * s, `<text x="${n(it.x)}" y="${n(it.y + 0.36 * s)}" font-size="${n(s)}" text-anchor="middle" font-family="'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif"${halo ? ' filter="url(#ink-halo)"' : ''}>${it.ch}</text>`);
    }
    case 'redact': {
      const clip = it.round ? ` style="clip-path:ellipse(50% 50%);${it.soft ? '' : 'image-rendering:pixelated'}"` : it.soft ? '' : ' style="image-rendering:pixelated"';
      return `<image${cls ? ` class="${cls}"` : ''} href="${it.href ?? ''}" x="${n(it.x)}" y="${n(it.y)}" width="${n(it.width)}" height="${n(it.height)}" preserveAspectRatio="none"${clip}/>`;
    }
    default: return '';
  }
}

/** All items, step markers numbered in order. */
export function drawAll(items, freshIndex = -1) {
  let step = 0;
  return items.map((it, i) => draw(it, it.kind === 'marker' ? ++step : 0, i === freshIndex ? 'ink-pop' : '')).join('');
}

/** The item's box (for picking and the selection frame). */
export function bounds(it) {
  switch (it.kind) {
    case 'arrow': case 'line': case 'pen': {
      const p = it.kind === 'pen' ? it.pts : it.kind === 'arrow' ? arrowOutline(it.a, it.b, it.via, it.w) ?? [it.a, it.b] : [it.a, it.b];
      const xs = p.map((q) => q.x), ys = p.map((q) => q.y), x = Math.min(...xs), y = Math.min(...ys), m = it.kind === 'arrow' ? 0 : it.w / 2;
      return { x: x - m, y: y - m, width: Math.max(...xs) - x + 2 * m, height: Math.max(...ys) - y + 2 * m };
    }
    case 'text': return { x: it.x, y: it.y, width: measure(it.text, it.size), height: 1.1 * it.size };
    case 'marker': return { x: it.x - it.r, y: it.y - it.r, width: 2 * it.r, height: 2 * it.r };
    case 'stamp': { const l = it.x - 1.9 * it.r - measure(it.label, 0.62 * it.r); return { x: l, y: it.y - it.r, width: it.x + it.r - l, height: 2 * it.r }; }
    case 'emoji': return { x: it.x - it.size / 2, y: it.y - it.size / 2, width: it.size, height: it.size };
    default: return { x: it.x, y: it.y, width: it.width, height: it.height };
  }
}
export function moved(it, dx, dy) {
  const p = (q) => q && { x: q.x + dx, y: q.y + dy };
  if (it.kind === 'arrow' || it.kind === 'line') return { ...it, a: p(it.a), b: p(it.b), via: p(it.via) };
  if (it.kind === 'pen') return { ...it, pts: it.pts.map(p) };
  return { ...it, x: it.x + dx, y: it.y + dy };
}
const inBox = (b, p, tol) => p.x >= b.x - tol && p.x <= b.x + b.width + tol && p.y >= b.y - tol && p.y <= b.y + b.height + tol;
const nearLine = (p, a, b) => {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy, t = l2 ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / l2, 0, 1) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
};
export function hit(items, p, tol) {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i], b = bounds(it);
    if (!inBox(b, p, tol)) continue;
    if ((it.kind === 'rect' || it.kind === 'ellipse') && !it.fill) {
      const m = tol + it.w;
      if (p.x > b.x + m && p.x < b.x + b.width - m && p.y > b.y + m && p.y < b.y + b.height - m) continue; // inside an outline
    }
    if (it.kind === 'line' && nearLine(p, it.a, it.b) > tol + it.w) continue;
    if (it.kind === 'pen' && !it.pts.some((q, k) => k && nearLine(p, it.pts[k - 1], q) < tol + it.w)) continue;
    return i;
  }
  return -1;
}

/** Canvas cursor of a drawing tool: a crosshair with the tool's glyph in the ink colour. */
export function toolCursor(id, ink) {
  const g = GLYPHS[id], lines = 'M10 36v6M10 48v6M1 45h6M13 45h6';
  const key = g.map((p) => (p.stroke ? `<path d="${p.d}" fill="none" stroke="#fff" stroke-width="${p.stroke + 3}" stroke-linecap="round" stroke-linejoin="round"/>` : `<path d="${p.d}" fill="#fff" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>`)).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56" viewBox="0 0 56 56"><path d="${lines}" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/><path d="${lines}" stroke="#111" stroke-width="1.4" stroke-linecap="round"/><g transform="translate(26 1) scale(1.1)">${key}${glyphMarkup(g, ink)}</g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 10 45, crosshair`;
}

/** Picture of a hidden area, from the pixels of `source` (a drawable whose own size is `k` times the item units). */
export function redactHref(source, k, box, mode) {
  try { return redactCanvas(source, k, box, mode).toDataURL(); } catch { return ''; }
}

/**
 * The same picture as a small canvas, to be stretched over the area: without smoothing for 'pixelate', with it for
 * 'erase'. Throws when the source cannot be read.
 */
export function redactCanvas(source, k, box, mode) {
  const c = document.createElement('canvas'), g = c.getContext('2d');
  {
    if (mode === 'pixelate') {
      const block = Math.max(12, Math.ceil(Math.max(box.width, box.height) / 24)); // finer blocks on small areas, as in the app
      c.width = Math.max(1, Math.round(box.width / block)); c.height = Math.max(1, Math.round(box.height / block));
      g.imageSmoothingQuality = 'high';
      g.drawImage(source, box.x * k, box.y * k, box.width * k, box.height * k, 0, 0, c.width, c.height);
      return c;
    }
    // erase: a blend of the colours around the area
    const N = 8, m = 10;
    c.width = N; c.height = N;
    const strip = (x, y, w, h, cols, rows) => {
      const s = document.createElement('canvas'); s.width = cols; s.height = rows;
      const sg = s.getContext('2d'); sg.drawImage(source, Math.max(0, x * k), Math.max(0, y * k), Math.max(1, w * k), Math.max(1, h * k), 0, 0, cols, rows);
      return sg.getImageData(0, 0, cols, rows).data;
    };
    const top = strip(box.x, box.y - m, box.width, m, N, 1), bottom = strip(box.x, box.y + box.height, box.width, m, N, 1);
    const left = strip(box.x - m, box.y, m, box.height, 1, N), right = strip(box.x + box.width, box.y, m, box.height, 1, N);
    const out = g.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const wt = 1 / (y + 1), wb = 1 / (N - y), wl = 1 / (x + 1), wr = 1 / (N - x), sum = wt + wb + wl + wr;
      for (let ch = 0; ch < 4; ch++) out.data[(y * N + x) * 4 + ch] = (top[x * 4 + ch] * wt + bottom[x * 4 + ch] * wb + left[y * 4 + ch] * wl + right[y * 4 + ch] * wr) / sum;
    }
    g.putImageData(out, 0, 0);
    return c;
  }
}

/** Builds what a tool draws between two points. `w` is the stroke width of the current size. */
export function build(tool, st, a, b, pts, w) {
  const color = st.color, outline = st.outline;
  const box = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
  switch (tool) {
    case 'arrow': return { kind: 'arrow', a, b, w: 3 * w, color, outline };
    case 'shape':
      if (st.shape === 'line') return { kind: 'line', a, b, w, color, outline };
      if (st.shape === 'highlightBox') return { kind: 'highlight', ...box, color };
      if (st.shape === 'ellipse') return { kind: 'ellipse', ...box, w, color, outline, fill: st.fill };
      return { kind: 'rect', ...box, w, color, outline, fill: st.fill, r: st.shape === 'roundRect' ? Math.max(w, 0.14 * Math.min(box.width, box.height)) : 0 };
    case 'pen': return { kind: 'pen', pts, w: st.pen === 'highlighter' ? 6 * w : w, color, outline, hl: st.pen === 'highlighter' };
    case 'redact': return { kind: 'redact', ...box, round: /round/i.test(st.redact), soft: st.redact.startsWith('erase') };
    default: return null;
  }
}
/** Large enough to keep. */
export function worthKeeping(it, unit) {
  if (it.kind === 'arrow' || it.kind === 'line') return Math.hypot(it.b.x - it.a.x, it.b.y - it.a.y) > 12 * unit;
  if (it.kind === 'pen') return it.pts.length > 2;
  return it.width > 6 * unit && it.height > 5 * unit;
}
export const NAMES = {
  arrow: t('Arrow'), line: t('Line'), pen: t('Pen'), rect: t('Rectangle'), ellipse: t('Ellipse'), highlight: t('Highlight box'), text: t('Text'),
  marker: t('Step number'), stamp: t('Stamp'), emoji: t('Sticker'), redact: t('Redact'),
};
