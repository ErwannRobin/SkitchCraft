// The live editor on the landing page: a small, faithful slice of SkitchCraft's annotation workspace.
// Arrows, text with a halo, shapes, pen and highlighter, pixelate (burned into the pixels), step numbers,
// stamps and stickers; move, bend, undo, copy, export and drag-out, all in the browser.
(function () {
  'use strict';
  const root = document.getElementById('editor');
  if (!root || !window.SC) return;
  const { arrowOutline, arrowCentre, toPath, glyphSVG } = window.SC;

  const W = 1200, H = 750, TAU = Math.PI * 2;
  const FILE = 'Team settings.png';
  const UI_FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  const INK_FONT = 'Nunito, "Arial Rounded MT Bold", "Helvetica Neue", Arial, sans-serif';
  const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  const PINK = '#f0326e';

  const COLORS = [
    ['#f0326e', 'Pink'], ['#e83030', 'Red'], ['#ff9500', 'Orange'], ['#ffcc00', 'Yellow'], ['#34c759', 'Green'],
    ['#0a84ff', 'Blue'], ['#af52de', 'Purple'], ['#1d1d1f', 'Black'], ['#ffffff', 'White'],
  ];
  const SIZES = [['s', 2.5, 'Small'], ['m', 3.5, 'Medium'], ['l', 5, 'Large']];
  const STAMPS = {
    approved: { label: 'Approved', color: '#34c759', sym: '✓' },
    rejected: { label: 'Rejected', color: '#e83030', sym: '✕' },
    warning: { label: 'Warning', color: '#ff9500', sym: '!' },
    info: { label: 'Info', color: '#0a84ff', sym: 'i' },
    love: { label: 'Love', color: '#f0326e', sym: '♥' },
    confidential: { label: 'Confidential', color: '#1d1d1f', sym: '🔒' },
  };
  const EMOJI = ['👍', '🎉', '❤️', '🔥', '👀', '✅', '🤔', '🐛'];
  const TOOLS = [
    { id: 'arrow', key: 'A', label: 'Arrow' },
    { id: 'text', key: 'T', label: 'Text' },
    { id: 'shape', key: 'R', label: 'Shape', variants: [['round', 'Rounded rectangle'], ['rect', 'Rectangle'], ['ellipse', 'Ellipse']] },
    { id: 'pen', key: 'P', label: 'Pen', variants: [['pen', 'Pen'], ['highlighter', 'Highlighter']] },
    { id: 'redact', key: 'B', label: 'Pixelate', variants: [['rect', 'Pixelate'], ['round', 'Pixelate, round']] },
    { id: 'step', key: 'N', label: 'Step numbers' },
  ];

  // ---------- the picture: a made-up team settings page with a bug to report ----------
  const PEOPLE = [
    ['Ada Lovelace', 'ada.lovelace@example.com', 'Owner', 'Active', '#f5a35b'],
    ['Grace Hopper', 'grace.hopper@example.com', 'Admin', 'Active', '#4fc184'],
    ['Alan Turing', 'alan.turing@example.org', 'Editor', 'Pending', '#7aa7ff'],
    ['Katherine Johnson', 'k.johnson@example.net', 'Editor', 'Active', '#c98bea'],
    ['Linus Pauling', 'linus.p@example.com', 'Viewer', 'Pending', '#f2828f'],
  ];
  const ROW0 = 275, ROWH = 70;

  function rr(c, x, y, w, h, r) {
    c.beginPath();
    if (c.roundRect) { c.roundRect(x, y, w, h, r); return; }
    c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }

  function drawScene(c) {
    c.fillStyle = '#f5f6fa'; c.fillRect(0, 0, W, H);
    c.textBaseline = 'middle';
    // sidebar
    c.fillStyle = '#141a2e'; c.fillRect(0, 0, 220, H);
    const g = c.createLinearGradient(28, 34, 60, 66); g.addColorStop(0, '#6d7cff'); g.addColorStop(1, '#b06bff');
    c.fillStyle = g; rr(c, 28, 34, 32, 32, 9); c.fill();
    c.fillStyle = '#fff'; c.font = `700 21px ${UI_FONT}`; c.fillText('Lumen', 74, 51);
    ['Overview', 'Customers', 'Team', 'Billing', 'Settings'].forEach((n, i) => {
      const y = 118 + i * 52, on = n === 'Team';
      if (on) { c.fillStyle = '#252d48'; rr(c, 16, y - 20, 188, 40, 10); c.fill(); }
      c.fillStyle = on ? '#6d7cff' : '#3a4262'; rr(c, 32, y - 8, 16, 16, 4); c.fill();
      c.fillStyle = on ? '#fff' : '#b8bfd6'; c.font = `500 16px ${UI_FONT}`; c.fillText(n, 62, y + 1);
    });
    // header
    c.fillStyle = '#111827'; c.font = `700 30px ${UI_FONT}`; c.fillText('Team', 260, 62);
    c.fillStyle = '#6b7280'; c.font = `400 15px ${UI_FONT}`; c.fillText('5 members · 2 pending invites', 260, 94);
    const card = (x, y, w, h) => {
      c.save(); c.shadowColor = 'rgba(17,24,39,.06)'; c.shadowBlur = 8; c.shadowOffsetY = 2;
      c.fillStyle = '#fff'; rr(c, x, y, w, h, 14); c.fill(); c.restore();
      c.strokeStyle = '#e6e8ee'; c.lineWidth = 1; rr(c, x + 0.5, y + 0.5, w - 1, h - 1, 14); c.stroke();
    };
    // invite
    card(260, 116, 900, 96);
    c.fillStyle = '#374151'; c.font = `600 13px ${UI_FONT}`; c.fillText('Invite by e-mail', 284, 138);
    c.fillStyle = '#fff'; rr(c, 284, 154, 520, 40, 9); c.fill(); c.strokeStyle = '#d1d5db'; c.stroke();
    c.fillStyle = '#9ca3af'; c.font = `400 15px ${UI_FONT}`; c.fillText('name@company.com', 300, 175);
    c.fillStyle = '#fff'; rr(c, 820, 154, 140, 40, 9); c.fill(); c.stroke();
    c.fillStyle = '#374151'; c.font = `500 15px ${UI_FONT}`; c.fillText('Editor', 836, 175); chevron(c, 940, 174);
    c.fillStyle = '#3b5bfd'; rr(c, 976, 154, 160, 40, 9); c.fill();
    c.fillStyle = '#fff'; c.font = `600 15px ${UI_FONT}`; c.textAlign = 'center'; c.fillText('Send invite', 1056, 175); c.textAlign = 'left';
    // members
    card(260, 230, 900, 410);
    c.fillStyle = '#9ca3af'; c.font = `600 12px ${UI_FONT}`;
    [['NAME', 290], ['E-MAIL', 540], ['ROLE', 820], ['STATUS', 980]].forEach(([t, x]) => c.fillText(t, x, 254));
    c.fillStyle = '#eef0f4'; c.fillRect(276, 274, 868, 1);
    PEOPLE.forEach(([name, mail, role, status, col], i) => {
      const cy = ROW0 + i * ROWH + 35;
      c.fillStyle = col; c.beginPath(); c.arc(306, cy, 15, 0, TAU); c.fill();
      c.fillStyle = '#fff'; c.font = `700 12px ${UI_FONT}`; c.textAlign = 'center';
      c.fillText(name.split(' ').map((s) => s[0]).join(''), 306, cy + 1); c.textAlign = 'left';
      c.fillStyle = '#111827'; c.font = `600 16px ${UI_FONT}`; c.fillText(name, 334, cy);
      c.fillStyle = '#4b5563'; c.font = `400 15px ${UI_FONT}`; c.fillText(mail, 540, cy);
      c.fillStyle = '#374151'; c.font = `500 15px ${UI_FONT}`; c.fillText(role, 820, cy);
      chevron(c, 820 + c.measureText(role).width + 12, cy);
      const active = status === 'Active';
      c.font = `600 13px ${UI_FONT}`;
      const pw = c.measureText(status).width + 24;
      c.fillStyle = active ? '#e5f7ec' : '#fff3dc'; rr(c, 980, cy - 13, pw, 26, 13); c.fill();
      c.fillStyle = active ? '#1a8a4a' : '#a86400'; c.fillText(status, 992, cy + 1);
      if (i < PEOPLE.length - 1) { c.fillStyle = '#f1f2f6'; c.fillRect(276, ROW0 + (i + 1) * ROWH, 868, 1); }
    });
    // footer
    c.fillStyle = '#4b5563'; c.font = `600 15px ${UI_FONT}`; c.fillText('Cancel', 922, 695);
    c.fillStyle = '#c9cdd8'; rr(c, 1000, 673, 160, 44, 10); c.fill();
    c.fillStyle = '#f8f9fb'; c.textAlign = 'center'; c.fillText('Save changes', 1080, 696); c.textAlign = 'left';
  }
  function chevron(c, x, y) {
    c.save(); c.strokeStyle = '#6b7280'; c.lineWidth = 1.8; c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath(); c.moveTo(x - 4, y - 2); c.lineTo(x, y + 2); c.lineTo(x + 4, y - 2); c.stroke(); c.restore();
  }

  const base = document.createElement('canvas');
  base.width = W; base.height = H;
  const bctx = base.getContext('2d', { willReadFrequently: true });
  drawScene(bctx);

  // ---------- state ----------
  const emailBox = (i) => ({ x: 528, y: ROW0 + i * ROWH + 17, w: 232, h: 36 });
  const example = () => [
    Object.assign({ type: 'redact', round: false }, emailBox(0)),
    Object.assign({ type: 'redact', round: false }, emailBox(1)),
    { type: 'shape', shape: 'round', x: 806, y: ROW0 + 3 * ROWH + 14, w: 98, h: 42, color: PINK, size: 3.5 },
    { type: 'step', x: 806, y: ROW0 + 3 * ROWH + 14, n: 1, color: PINK, size: 3.5 },
    { type: 'text', x: 404, y: 664, text: 'Still grey after step 1', color: PINK, size: 30 },
    { type: 'arrow', start: { x: 806, y: 688 }, end: { x: 990, y: 695 }, via: { x: 900, y: 652 }, color: PINK, size: 3.5 },
    { type: 'step', x: 1160, y: 673, n: 2, color: PINK, size: 3.5 },
  ];
  const state = {
    tool: 'arrow', variant: { shape: 'round', pen: 'pen', redact: 'rect' }, color: PINK, hlColor: '#ffcc00', size: 'm',
    anns: example(), sel: null, undo: [], redo: [],
  };
  const sizeNum = () => SIZES.find((s) => s[0] === state.size)[1];
  // the highlighter keeps its own colour (yellow at first), like a real marker next to the pen
  const isHL = () => state.tool === 'pen' && state.variant.pen === 'highlighter';
  const inkColor = () => (isHL() ? state.hlColor : state.color);

  // ---------- dimensions per kind ----------
  const arrowW = (a) => 2.9 * a.size;
  const lineW = (a) => 1.15 * a.size;
  const stepR = (a) => 5.2 * a.size;
  const stampR = (a) => 7 * a.size;
  const emojiS = (a) => 13 * a.size;
  const textSize = () => sizeNum() * 8.5;
  const isLight = (hex) => {
    const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 200;
  };
  const haloOf = (color) => (isLight(color) ? 'rgba(24,24,26,.92)' : '#ffffff');

  const measureCtx = document.createElement('canvas').getContext('2d');
  function textBox(a) {
    measureCtx.font = `900 ${a.size}px ${INK_FONT}`;
    const lines = a.text.split('\n');
    const w = Math.max(...lines.map((l) => measureCtx.measureText(l).width), a.size * 0.5);
    return { x: a.x, y: a.y, w, h: lines.length * 1.25 * a.size };
  }
  function stampLayout(a) {
    const r = stampR(a), ts = 0.62 * r, pad = 0.45 * r, hh = 1.15 * r;
    measureCtx.font = `800 ${ts}px ${INK_FONT}`;
    const tw = measureCtx.measureText(STAMPS[a.kind].label).width;
    const left = a.x - r - pad - tw - pad;
    return { r, ts, pad, hh, left };
  }
  const norm = (a) => ({ x: Math.min(a.x, a.x + a.w), y: Math.min(a.y, a.y + a.h), w: Math.abs(a.w), h: Math.abs(a.h) });

  function bounds(a) {
    switch (a.type) {
      case 'arrow': {
        const c = arrowCentre(a.start, a.end, a.via), w = arrowW(a);
        const pts = Array.from({ length: 17 }, (_, i) => c.at(i / 16));
        const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
        return { x: Math.min(...xs) - w, y: Math.min(...ys) - w, w: Math.max(...xs) - Math.min(...xs) + 2 * w, h: Math.max(...ys) - Math.min(...ys) + 2 * w };
      }
      case 'shape': case 'redact': return norm(a);
      case 'pen': {
        const xs = a.pts.map((p) => p.x), ys = a.pts.map((p) => p.y), w = a.hl ? lineW(a) * 5 : lineW(a);
        return { x: Math.min(...xs) - w / 2, y: Math.min(...ys) - w / 2, w: Math.max(...xs) - Math.min(...xs) + w, h: Math.max(...ys) - Math.min(...ys) + w };
      }
      case 'text': return textBox(a);
      case 'step': { const r = stepR(a); return { x: a.x - r, y: a.y - r, w: 2 * r, h: 2 * r }; }
      case 'stamp': { const L = stampLayout(a); return { x: L.left, y: a.y - L.r, w: a.x + L.r - L.left, h: 2 * L.r }; }
      case 'emoji': { const s = emojiS(a); return { x: a.x - s / 2, y: a.y - s / 2, w: s, h: s }; }
    }
    return { x: 0, y: 0, w: 0, h: 0 };
  }

  const distSeg = (p, a, b) => {
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
  };
  const distPoly = (p, pts) => { let d = Infinity; for (let i = 1; i < pts.length; i++) d = Math.min(d, distSeg(p, pts[i - 1], pts[i])); return pts.length === 1 ? Math.hypot(p.x - pts[0].x, p.y - pts[0].y) : d; };
  const inBox = (p, b, t) => p.x >= b.x - t && p.x <= b.x + b.w + t && p.y >= b.y - t && p.y <= b.y + b.h + t;

  function hit(a, p, tol) {
    switch (a.type) {
      case 'arrow': {
        const c = arrowCentre(a.start, a.end, a.via);
        return distPoly(p, Array.from({ length: 33 }, (_, i) => c.at(i / 32))) < arrowW(a) * 0.8 + tol;
      }
      case 'shape': {
        const b = norm(a), lw = lineW(a) / 2 + tol;
        if (a.shape === 'ellipse') {
          const rx = b.w / 2, ry = b.h / 2, cx = b.x + rx, cy = b.y + ry;
          if (rx < 1 || ry < 1) return false;
          const q = Math.hypot((p.x - cx) / rx, (p.y - cy) / ry);
          return Math.abs(q - 1) * Math.min(rx, ry) < lw;
        }
        return inBox(p, b, lw) && !(p.x > b.x + lw && p.x < b.x + b.w - lw && p.y > b.y + lw && p.y < b.y + b.h - lw);
      }
      case 'pen': return distPoly(p, a.pts) < (a.hl ? lineW(a) * 2.5 : lineW(a) / 2) + tol;
      case 'step': return Math.hypot(p.x - a.x, p.y - a.y) < stepR(a) + tol;
      default: return inBox(p, bounds(a), tol);
    }
  }

  function translate(a, dx, dy) {
    switch (a.type) {
      case 'arrow':
        a.start = { x: a.start.x + dx, y: a.start.y + dy }; a.end = { x: a.end.x + dx, y: a.end.y + dy };
        if (a.via) a.via = { x: a.via.x + dx, y: a.via.y + dy };
        break;
      case 'pen': a.pts = a.pts.map((p) => ({ x: p.x + dx, y: p.y + dy })); break;
      default: a.x += dx; a.y += dy;
    }
  }

  // ---------- painting ----------
  let curK = 1; // device px per picture px for the canvas being painted (shadows are not scaled by transforms)
  function shadow(c, blur) {
    if (blur) { c.shadowColor = 'rgba(0,0,0,.32)'; c.shadowBlur = blur * curK; c.shadowOffsetY = blur * 0.35 * curK; }
    else { c.shadowColor = 'transparent'; c.shadowBlur = 0; c.shadowOffsetY = 0; }
  }

  const patchCache = new Map();
  function pixelPatch(x, y, w, h) {
    const key = `${x},${y},${w},${h}`;
    let p = patchCache.get(key);
    if (p) return p;
    if (patchCache.size > 60) patchCache.clear();
    const block = Math.max(6, Math.ceil(Math.max(w, h) / 24)); // the app's rule: max(6, ceil(max(w, h) / 24))
    const src = bctx.getImageData(x, y, w, h).data;
    p = document.createElement('canvas'); p.width = w; p.height = h;
    const pc = p.getContext('2d');
    for (let by = 0; by < h; by += block) {
      for (let bx = 0; bx < w; bx += block) {
        let r = 0, g = 0, b = 0, n = 0;
        const ex = Math.min(bx + block, w), ey = Math.min(by + block, h);
        for (let yy = by; yy < ey; yy++) for (let xx = bx; xx < ex; xx++) {
          const i = (yy * w + xx) * 4; r += src[i]; g += src[i + 1]; b += src[i + 2]; n++;
        }
        pc.fillStyle = `rgb(${(r / n) | 0},${(g / n) | 0},${(b / n) | 0})`;
        pc.fillRect(bx, by, ex - bx, ey - by);
      }
    }
    patchCache.set(key, p);
    return p;
  }
  function drawRedact(c, a) {
    const b = norm(a);
    const x0 = Math.max(0, Math.floor(b.x)), y0 = Math.max(0, Math.floor(b.y));
    const x1 = Math.min(W, Math.ceil(b.x + b.w)), y1 = Math.min(H, Math.ceil(b.y + b.h));
    if (x1 - x0 < 2 || y1 - y0 < 2) return;
    c.save();
    if (a.round) { c.beginPath(); c.ellipse((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, 0, 0, TAU); c.clip(); }
    c.imageSmoothingEnabled = false;
    c.drawImage(pixelPatch(x0, y0, x1 - x0, y1 - y0), x0, y0);
    c.restore();
  }

  function shapePath(c, a) {
    const b = norm(a);
    c.beginPath();
    if (a.shape === 'ellipse') { c.ellipse(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, b.h / 2, 0, 0, TAU); return; }
    const lw = lineW(a);
    const r = a.shape === 'round' ? Math.max(0, Math.min(Math.max(lw, 0.14 * Math.min(b.w, b.h)), b.w / 2, b.h / 2)) : 0;
    if (r > 0) { rr(c, b.x, b.y, b.w, b.h, r); } else c.rect(b.x, b.y, b.w, b.h);
  }

  function drawSymbol(c, kind, x, y, r) {
    c.save(); c.fillStyle = '#fff'; c.strokeStyle = '#fff'; c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = 0.17 * r;
    if (kind === 'approved') { c.beginPath(); c.moveTo(x - 0.4 * r, y + 0.02 * r); c.lineTo(x - 0.1 * r, y + 0.32 * r); c.lineTo(x + 0.42 * r, y - 0.3 * r); c.stroke(); }
    else if (kind === 'rejected') { const d = 0.3 * r; c.beginPath(); c.moveTo(x - d, y - d); c.lineTo(x + d, y + d); c.moveTo(x + d, y - d); c.lineTo(x - d, y + d); c.stroke(); }
    else if (kind === 'warning' || kind === 'info') {
      const top = kind === 'warning' ? -0.42 : -0.08, bot = kind === 'warning' ? 0.1 : 0.42, dot = kind === 'warning' ? 0.36 : -0.36;
      c.beginPath(); c.moveTo(x, y + top * r); c.lineTo(x, y + bot * r); c.stroke();
      c.beginPath(); c.arc(x, y + dot * r, 0.11 * r, 0, TAU); c.fill();
    } else if (kind === 'love') {
      const s = r * 0.95, X = (u) => x + u * s, Y = (v) => y + v * s + 0.04 * r;
      c.beginPath(); c.moveTo(X(0), Y(0.42));
      c.bezierCurveTo(X(-0.1), Y(0.34), X(-0.52), Y(0.08), X(-0.52), Y(-0.14));
      c.bezierCurveTo(X(-0.52), Y(-0.38), X(-0.22), Y(-0.48), X(0), Y(-0.24));
      c.bezierCurveTo(X(0.22), Y(-0.48), X(0.52), Y(-0.38), X(0.52), Y(-0.14));
      c.bezierCurveTo(X(0.52), Y(0.08), X(0.1), Y(0.34), X(0), Y(0.42)); c.fill();
    } else if (kind === 'confidential') {
      rr(c, x - 0.32 * r, y - 0.06 * r, 0.64 * r, 0.46 * r, 0.08 * r); c.fill();
      c.lineWidth = 0.12 * r; c.beginPath(); c.arc(x, y - 0.08 * r, 0.2 * r, Math.PI, 0); c.stroke();
    }
    c.restore();
  }

  function drawAnn(c, a) {
    c.save();
    c.lineJoin = 'round'; c.lineCap = 'round';
    switch (a.type) {
      case 'redact': drawRedact(c, a); break;
      case 'arrow': {
        const w = arrowW(a), path = new Path2D(toPath(arrowOutline(a.start, a.end, a.via, w)));
        shadow(c, 3.5); c.lineWidth = 2 * Math.max(1.5, 0.16 * w); c.strokeStyle = haloOf(a.color); c.stroke(path);
        shadow(c, 0); c.fillStyle = a.color; c.fill(path);
        break;
      }
      case 'shape': {
        const lw = lineW(a);
        shapePath(c, a); shadow(c, 3); c.lineWidth = lw + 2 * Math.max(1.4, 0.32 * lw); c.strokeStyle = haloOf(a.color); c.stroke();
        shadow(c, 0); c.lineWidth = lw; c.strokeStyle = a.color; c.stroke();
        break;
      }
      case 'pen': {
        if (a.pts.length < 2) break;
        c.beginPath(); c.moveTo(a.pts[0].x, a.pts[0].y);
        for (let i = 1; i < a.pts.length - 1; i++) {
          const m = { x: (a.pts[i].x + a.pts[i + 1].x) / 2, y: (a.pts[i].y + a.pts[i + 1].y) / 2 };
          c.quadraticCurveTo(a.pts[i].x, a.pts[i].y, m.x, m.y);
        }
        const last = a.pts[a.pts.length - 1]; c.lineTo(last.x, last.y);
        if (a.hl) {
          c.globalCompositeOperation = 'multiply'; c.globalAlpha = 0.5; c.lineCap = 'butt';
          c.lineWidth = lineW(a) * 5; c.strokeStyle = a.color; c.stroke();
        } else {
          const lw = lineW(a);
          shadow(c, 3); c.lineWidth = lw + 2 * Math.max(1.4, 0.32 * lw); c.strokeStyle = haloOf(a.color); c.stroke();
          shadow(c, 0); c.lineWidth = lw; c.strokeStyle = a.color; c.stroke();
        }
        break;
      }
      case 'text': {
        if (a.editing) break;
        c.font = `900 ${a.size}px ${INK_FONT}`; c.textBaseline = 'alphabetic'; c.miterLimit = 2;
        a.text.split('\n').forEach((line, i) => {
          const y = a.y + 0.8 * a.size + i * 1.25 * a.size;
          shadow(c, 0.1 * a.size); c.lineWidth = 0.26 * a.size; c.strokeStyle = haloOf(a.color); c.strokeText(line, a.x, y);
          shadow(c, 0); c.fillStyle = a.color; c.fillText(line, a.x, y);
        });
        break;
      }
      case 'step': {
        const r = stepR(a);
        shadow(c, 3.5); c.fillStyle = haloOf(a.color); c.beginPath(); c.arc(a.x, a.y, r + Math.max(2, 0.13 * r), 0, TAU); c.fill();
        shadow(c, 0); c.fillStyle = a.color; c.beginPath(); c.arc(a.x, a.y, r, 0, TAU); c.fill();
        const fs = 1.1 * r; c.font = `900 ${fs}px ${INK_FONT}`; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
        c.fillStyle = isLight(a.color) ? '#1d1d1f' : '#fff'; c.fillText(String(a.n), a.x, a.y + 0.38 * fs);
        break;
      }
      case 'stamp': {
        const L = stampLayout(a), hs = Math.max(1.5, 0.1 * L.r), st = STAMPS[a.kind];
        shadow(c, 3.5); c.fillStyle = '#fff';
        rr(c, L.left - hs, a.y - L.hh / 2 - hs, a.x - L.left + 2 * hs, L.hh + 2 * hs, L.hh / 2 + hs); c.fill();
        c.beginPath(); c.arc(a.x, a.y, L.r + hs, 0, TAU); c.fill();
        shadow(c, 0); c.fillStyle = '#181818'; rr(c, L.left, a.y - L.hh / 2, a.x - L.left, L.hh, L.hh / 2); c.fill();
        c.fillStyle = '#fff'; c.font = `800 ${L.ts}px ${INK_FONT}`; c.textBaseline = 'alphabetic';
        c.fillText(st.label, L.left + L.pad, a.y + 0.36 * L.ts);
        c.fillStyle = '#fff'; c.beginPath(); c.arc(a.x, a.y, L.r + hs, 0, TAU); c.fill();
        c.fillStyle = st.color; c.beginPath(); c.arc(a.x, a.y, L.r, 0, TAU); c.fill();
        drawSymbol(c, a.kind, a.x, a.y, L.r);
        break;
      }
      case 'emoji': {
        const s = emojiS(a);
        c.font = `${s}px ${EMOJI_FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
        shadow(c, 3); c.fillText(a.ch, a.x, a.y + s * 0.04);
        break;
      }
    }
    c.restore();
  }

  function paint(c, k, withUi) {
    curK = k;
    c.setTransform(k, 0, 0, k, 0, 0);
    c.clearRect(0, 0, W, H);
    c.drawImage(base, 0, 0);
    const list = draft ? state.anns.concat([draft]) : state.anns;
    list.forEach((a) => { if (a.type === 'redact') drawAnn(c, a); });
    list.forEach((a) => { if (a.type !== 'redact') drawAnn(c, a); });
    if (withUi && state.sel && state.anns.includes(state.sel)) drawSelection(c, state.sel);
  }

  const canvas = root.querySelector('.ed-canvas');
  const ctx = canvas.getContext('2d');
  let draft = null;
  let raf = 0;
  const render = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; paint(ctx, canvas.width / W, true); }); };

  const pxPerCss = () => W / (canvas.getBoundingClientRect().width || W);
  function handles(a) {
    if (a.type !== 'arrow') return [];
    const mid = arrowCentre(a.start, a.end, a.via).at(0.5);
    return [['start', a.start], ['end', a.end], ['bend', mid]];
  }
  function drawSelection(c, a) {
    const s = pxPerCss(), b = bounds(a), pad = 5 * s;
    c.save();
    c.setLineDash([5 * s, 4 * s]); c.lineWidth = 1.5 * s; c.strokeStyle = '#2f6fe0';
    c.strokeRect(b.x - pad, b.y - pad, b.w + 2 * pad, b.h + 2 * pad);
    c.setLineDash([]);
    handles(a).forEach(([id, p]) => {
      c.beginPath(); c.arc(p.x, p.y, (id === 'bend' ? 6.5 : 5.5) * s, 0, TAU);
      c.fillStyle = id === 'bend' ? '#2f6fe0' : '#fff'; c.fill();
      c.lineWidth = 2 * s; c.strokeStyle = id === 'bend' ? '#fff' : '#2f6fe0'; c.stroke();
    });
    c.restore();
  }

  function resize() {
    const r = canvas.getBoundingClientRect();
    if (!r.width) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.round(r.width * dpr);
    if (canvas.width !== cw) { canvas.width = cw; canvas.height = Math.round((cw * H) / W); }
    paint(ctx, canvas.width / W, true);
  }
  if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas); else window.addEventListener('resize', resize);
  if (document.fonts && document.fonts.load) {
    Promise.all([document.fonts.load(`900 30px Nunito`), document.fonts.load(`800 20px Nunito`)]).then(() => { patchCache.clear(); render(); }, () => {});
  }

  // ---------- history ----------
  function snapshot() { state.undo.push(JSON.stringify(state.anns)); if (state.undo.length > 200) state.undo.shift(); state.redo.length = 0; syncButtons(); }
  function restore(from, to) {
    if (!from.length) return false;
    to.push(JSON.stringify(state.anns));
    state.anns = JSON.parse(from.pop()); state.sel = null; render(); syncButtons(); return true;
  }
  const undo = () => restore(state.undo, state.redo);
  const redo = () => restore(state.redo, state.undo);
  function clearAll() {
    if (!state.anns.length) return;
    snapshot(); state.anns = []; state.sel = null; render();
    toast(`Annotations cleared. ${isMac ? '⌘Z' : 'Ctrl+Z'} brings them back.`);
  }
  function reset() { snapshot(); state.anns = example(); state.sel = null; render(); }
  function removeSel() {
    if (!state.sel) return;
    snapshot(); state.anns = state.anns.filter((a) => a !== state.sel); state.sel = null; render();
  }
  const nextStep = () => 1 + state.anns.reduce((m, a) => (a.type === 'step' ? Math.max(m, a.n) : m), 0);

  // ---------- pointer ----------
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const toLocal = (e) => { const r = canvas.getBoundingClientRect(); return { x: ((e.clientX - r.left) * W) / r.width, y: ((e.clientY - r.top) * H) / r.height }; };
  const topmost = (p) => {
    const tol = 6 * pxPerCss();
    for (let i = state.anns.length - 1; i >= 0; i--) if (state.anns[i].type !== 'redact' && hit(state.anns[i], p, tol)) return state.anns[i];
    for (let i = state.anns.length - 1; i >= 0; i--) if (state.anns[i].type === 'redact' && hit(state.anns[i], p, tol)) return state.anns[i];
    return null;
  };
  let g = null; // the gesture in progress

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (editing) { commitText(); return; }
    closePop();
    const p = toLocal(e);
    canvas.setPointerCapture(e.pointerId);
    const s = pxPerCss();
    if (state.sel) {
      const h = handles(state.sel).find(([, q]) => Math.hypot(q.x - p.x, q.y - p.y) < 11 * s);
      if (h) { g = { kind: 'handle', id: h[0], last: p, moved: false }; return; }
    }
    const target = topmost(p);
    if (target) { state.sel = target; g = { kind: 'move', last: p, moved: false }; render(); return; }
    state.sel = null;
    const size = sizeNum(), color = inkColor();
    switch (state.tool) {
      case 'arrow': draft = { type: 'arrow', start: p, end: p, via: null, color, size }; break;
      case 'shape': draft = { type: 'shape', shape: state.variant.shape, x: p.x, y: p.y, w: 0, h: 0, color, size }; break;
      case 'redact': draft = { type: 'redact', round: state.variant.redact === 'round', x: p.x, y: p.y, w: 0, h: 0 }; break;
      case 'pen': draft = { type: 'pen', hl: state.variant.pen === 'highlighter', pts: [p], color, size }; break;
      case 'text': g = { kind: 'text', at: p }; return;
      case 'step': {
        snapshot();
        const m = { type: 'step', x: p.x, y: p.y, n: nextStep(), color, size };
        state.anns.push(m); state.sel = m; g = { kind: 'move', last: p, moved: true }; render(); return;
      }
    }
    g = { kind: 'draw', origin: p };
    render();
  });

  canvas.addEventListener('pointermove', (e) => {
    const p = toLocal(e);
    if (!g) {
      const s = pxPerCss();
      const onHandle = state.sel && handles(state.sel).some(([, q]) => Math.hypot(q.x - p.x, q.y - p.y) < 11 * s);
      canvas.style.cursor = onHandle ? 'grab' : topmost(p) ? 'move' : state.tool === 'text' ? 'text' : 'crosshair';
      return;
    }
    if (g.kind === 'move' || g.kind === 'handle') {
      const dx = p.x - g.last.x, dy = p.y - g.last.y;
      if (!dx && !dy) return;
      if (!g.moved) { snapshot(); g.moved = true; }
      const a = state.sel;
      if (g.kind === 'move') translate(a, dx, dy);
      else if (g.id === 'bend') a.via = p;
      else { a[g.id] = p; if (a.via) a.via = { x: a.via.x + dx / 2, y: a.via.y + dy / 2 }; }
      g.last = p; render(); return;
    }
    if (g.kind === 'draw' && draft) {
      const o = g.origin;
      if (draft.type === 'arrow') draft.end = p;
      else if (draft.type === 'pen') { const l = draft.pts[draft.pts.length - 1]; if (Math.hypot(p.x - l.x, p.y - l.y) > 1.5) draft.pts.push(p); }
      else { draft.w = p.x - o.x; draft.h = p.y - o.y; }
      render();
    }
  });

  function endGesture(e) {
    if (!g) return;
    const gg = g; g = null;
    if (gg.kind === 'text') { const p = toLocal(e); if (Math.hypot(p.x - gg.at.x, p.y - gg.at.y) < 8) openText(gg.at, null); return; }
    if (gg.kind === 'draw' && draft) {
      const d = draft; draft = null;
      const ok = d.type === 'arrow' ? Math.hypot(d.end.x - d.start.x, d.end.y - d.start.y) > 12
        : d.type === 'pen' ? d.pts.length > 1
          : Math.abs(d.w) > 6 && Math.abs(d.h) > 6;
      if (ok) {
        snapshot();
        if (d.type === 'shape' || d.type === 'redact') Object.assign(d, norm(d));
        state.anns.push(d); state.sel = d.type === 'arrow' ? d : null;
        if (!hinted.bend && d.type === 'arrow') { hinted.bend = true; toast('Drag the blue dot to bend the arrow.'); }
      }
      render();
    }
  }
  canvas.addEventListener('pointerup', endGesture);
  canvas.addEventListener('pointercancel', () => { g = null; draft = null; render(); });
  canvas.addEventListener('dblclick', (e) => {
    const p = toLocal(e), s = pxPerCss();
    if (state.sel && state.sel.type === 'arrow') {
      const bend = handles(state.sel).find(([id]) => id === 'bend');
      if (bend && Math.hypot(bend[1].x - p.x, bend[1].y - p.y) < 11 * s && state.sel.via) { snapshot(); state.sel.via = null; render(); return; }
    }
    const t = topmost(p);
    if (t && t.type === 'text') openText({ x: t.x, y: t.y }, t);
  });
  const hinted = { bend: false };

  // ---------- text editing ----------
  const stage = root.querySelector('.ed-stage');
  const ta = root.querySelector('.ed-text');
  let editing = null;
  function openText(at, existing) {
    const size = existing ? existing.size : textSize(), color = existing ? existing.color : state.color;
    editing = { at, ann: existing, size, color };
    if (existing) { existing.editing = true; render(); }
    const r = canvas.getBoundingClientRect(), sr = stage.getBoundingClientRect(), s = r.width / W;
    ta.style.left = `${r.left - sr.left + at.x * s}px`;
    ta.style.top = `${r.top - sr.top + at.y * s}px`;
    ta.style.fontSize = `${size * s}px`;
    ta.style.color = color;
    ta.style.setProperty('--halo', haloOf(color));
    ta.style.maxWidth = `${r.right - (r.left + at.x * s) - 4}px`;
    ta.value = existing ? existing.text : '';
    ta.hidden = false; autosize(); ta.focus();
  }
  function autosize() { ta.style.width = '1px'; ta.style.height = 'auto'; ta.style.width = `${ta.scrollWidth + 8}px`; ta.style.height = `${ta.scrollHeight}px`; }
  function closeText() { ta.hidden = true; if (editing && editing.ann) delete editing.ann.editing; editing = null; render(); }
  function commitText() {
    if (!editing) return;
    const v = ta.value.replace(/\s+$/, '');
    const { ann, at, size, color } = editing;
    if (ann) {
      if (v !== ann.text) { delete ann.editing; snapshot(); if (v) ann.text = v; else state.anns = state.anns.filter((a) => a !== ann); }
    } else if (v) { snapshot(); state.anns.push({ type: 'text', x: at.x, y: at.y, text: v, color, size }); }
    closeText();
  }
  ta.addEventListener('input', autosize);
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitText(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeText(); }
  });
  ta.addEventListener('blur', () => setTimeout(commitText, 0));

  // ---------- tool strip, colour and size ----------
  const strip = root.querySelector('.ed-strip');
  const pop = root.querySelector('.ed-pop');
  const glyphFor = (t) => (t.variants ? `${t.id}:${state.variant[t.id]}` : t.id);
  strip.innerHTML = TOOLS.map((t) => `<button type="button" class="ed-tool${t.variants ? ' has-variants' : ''}" data-tool="${t.id}" aria-pressed="false" title="${t.label} (${t.key})">${glyphSVG(glyphFor(t), 22)}<span class="ed-key" aria-hidden="true">${t.key}</span><span class="sr">${t.label}</span></button>`).join('')
    + '<span class="ed-rule" aria-hidden="true"></span>'
    + '<button type="button" class="ed-well ed-well-color" data-pop="color" aria-haspopup="true" aria-expanded="false" title="Colour"><span class="ed-swatch"></span><span class="sr">Colour</span></button>'
    + '<button type="button" class="ed-well ed-well-size" data-pop="size" aria-haspopup="true" aria-expanded="false" title="Size"><span class="ed-dot"></span><span class="sr">Size</span></button>';

  function syncStrip() {
    strip.querySelectorAll('.ed-tool').forEach((b) => {
      const t = TOOLS.find((x) => x.id === b.dataset.tool);
      b.setAttribute('aria-pressed', String(t.id === state.tool));
      b.querySelector('svg').outerHTML = glyphSVG(glyphFor(t), 22);
      const v = t.variants && t.variants.find((x) => x[0] === state.variant[t.id]);
      b.title = `${v ? v[1] : t.label} (${t.key})`;
    });
    strip.querySelector('.ed-swatch').style.background = inkColor();
    const d = strip.querySelector('.ed-dot'); const n = sizeNum(); d.style.width = d.style.height = `${4 + n * 2}px`;
    canvas.style.cursor = state.tool === 'text' ? 'text' : 'crosshair';
  }
  function setTool(id, variant) {
    const t = TOOLS.find((x) => x.id === id);
    if (!t) return;
    if (variant && t.variants && t.variants.some((v) => v[0] === variant)) state.variant[id] = variant;
    state.tool = id; syncStrip();
  }
  function cycleVariant(id) {
    const t = TOOLS.find((x) => x.id === id);
    if (!t || !t.variants) return;
    const i = t.variants.findIndex((v) => v[0] === state.variant[id]);
    state.variant[id] = t.variants[(i + 1) % t.variants.length][0];
    syncStrip(); toast(t.variants.find((v) => v[0] === state.variant[id])[1]);
  }

  let popFor = null;
  function openPop(kind, anchor) {
    if (popFor === anchor) { closePop(); return; }
    closePop();
    let html = '';
    if (kind === 'color') {
      html = COLORS.map(([c, n]) => `<button type="button" class="ed-chip ed-color${c === inkColor() ? ' on' : ''}" data-color="${c}" style="--c:${c}" title="${n}"><span class="sr">${n}</span></button>`).join('');
    } else if (kind === 'size') {
      html = SIZES.map(([id, n, label]) => `<button type="button" class="ed-chip${id === state.size ? ' on' : ''}" data-size="${id}" title="${label}"><span class="ed-dot" style="width:${4 + n * 2}px;height:${4 + n * 2}px"></span><span class="sr">${label}</span></button>`).join('');
    } else {
      const t = TOOLS.find((x) => x.id === kind);
      html = t.variants.map(([v, label]) => `<button type="button" class="ed-chip${state.variant[kind] === v ? ' on' : ''}" data-variant="${kind}:${v}" title="${label}">${glyphSVG(`${kind}:${v}`, 22)}<span class="sr">${label}</span></button>`).join('');
    }
    pop.innerHTML = html; pop.hidden = false; popFor = anchor;
    anchor.setAttribute('aria-expanded', 'true');
    const br = root.querySelector('.ed-body').getBoundingClientRect(), ar = anchor.getBoundingClientRect();
    const vertical = strip.getBoundingClientRect().height > strip.getBoundingClientRect().width;
    if (vertical) { pop.style.left = `${ar.right - br.left + 6}px`; pop.style.top = `${ar.top - br.top}px`; pop.classList.remove('below'); }
    else {
      pop.classList.add('below');
      pop.style.top = `${ar.bottom - br.top + 6}px`;
      pop.style.left = `${Math.max(6, Math.min(ar.left - br.left, br.width - pop.offsetWidth - 6))}px`;
    }
    const first = pop.querySelector('.on') || pop.querySelector('button');
    if (first) first.focus({ preventScroll: true });
  }
  function closePop() {
    if (!popFor) return;
    popFor.setAttribute('aria-expanded', 'false'); pop.hidden = true; popFor = null;
  }
  strip.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.pop) { openPop(b.dataset.pop, b); return; }
    const id = b.dataset.tool, t = TOOLS.find((x) => x.id === id);
    if (state.tool === id && t.variants) { openPop(id, b); return; }
    closePop(); setTool(id);
  });
  strip.addEventListener('contextmenu', (e) => {
    const b = e.target.closest('.has-variants');
    if (b) { e.preventDefault(); setTool(b.dataset.tool); openPop(b.dataset.tool, b); }
  });
  pop.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.color) {
      if (isHL()) state.hlColor = b.dataset.color; else state.color = b.dataset.color;
      if (state.sel && 'color' in state.sel) { snapshot(); state.sel.color = b.dataset.color; render(); }
    } else if (b.dataset.size) {
      state.size = b.dataset.size;
      if (state.sel && 'size' in state.sel) {
        snapshot();
        state.sel.size = state.sel.type === 'text' ? textSize() : sizeNum();
        render();
      }
    } else if (b.dataset.variant) {
      const [id, v] = b.dataset.variant.split(':'); setTool(id, v);
    }
    const anchor = popFor; syncStrip(); closePop(); if (anchor) anchor.focus({ preventScroll: true });
  });
  pop.addEventListener('keydown', (e) => {
    const items = [...pop.querySelectorAll('button')], i = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.stopPropagation(); const a = popFor; closePop(); if (a) a.focus(); }
    else if (['ArrowRight', 'ArrowDown'].includes(e.key)) { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (['ArrowLeft', 'ArrowUp'].includes(e.key)) { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
  });
  document.addEventListener('pointerdown', (e) => { if (popFor && !pop.contains(e.target) && !popFor.contains(e.target)) closePop(); });

  // ---------- stamps and stickers ----------
  const side = root.querySelector('.ed-side');
  side.querySelector('.ed-stamps').innerHTML = Object.entries(STAMPS).map(([id, s]) =>
    `<button type="button" class="ed-stamp" data-stamp="${id}" style="--c:${s.color}"><span class="ed-stamp-dot" aria-hidden="true">${s.sym}</span>${s.label}</button>`).join('');
  side.querySelector('.ed-emoji').innerHTML = EMOJI.map((ch) => `<button type="button" class="ed-emo" data-emoji="${ch}" aria-label="Sticker ${ch}">${ch}</button>`).join('');

  function place(btn, at) {
    const size = sizeNum();
    let a;
    if (btn.dataset.stamp) {
      a = { type: 'stamp', kind: btn.dataset.stamp, x: 0, y: at.y, size };
      const L = stampLayout(a); // with x = 0, the stamp spans L.left .. r
      a.x = at.x - (L.left + L.r) / 2;
    } else a = { type: 'emoji', ch: btn.dataset.emoji, x: at.x, y: at.y, size };
    snapshot(); state.anns.push(a); state.sel = a; render();
  }
  // A click (or Enter) places the item in the middle of the picture; dragging it with a mouse drops it
  // where it is released, as in the app's stickers panel.
  let drag = null, suppressClick = false;
  side.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-stamp],[data-emoji]');
    if (!b || e.button !== 0 || e.pointerType !== 'mouse') return;
    drag = { b, x: e.clientX, y: e.clientY, ghost: null, id: e.pointerId };
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.ghost && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6) {
      drag.ghost = drag.b.cloneNode(true); drag.ghost.classList.add('ed-ghost'); document.body.appendChild(drag.ghost);
    }
    if (drag.ghost) { drag.ghost.style.left = `${e.clientX}px`; drag.ghost.style.top = `${e.clientY}px`; }
  });
  window.addEventListener('pointerup', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null;
    if (!d.ghost) return;
    d.ghost.remove();
    suppressClick = true; setTimeout(() => { suppressClick = false; }, 0);
    const r = canvas.getBoundingClientRect();
    if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) place(d.b, toLocal(e));
  });
  window.addEventListener('pointercancel', () => { if (drag && drag.ghost) drag.ghost.remove(); drag = null; });
  side.addEventListener('click', (e) => {
    const b = e.target.closest('[data-stamp],[data-emoji]');
    if (!b || suppressClick) return;
    const n = state.anns.filter((a) => a.type === 'stamp' || a.type === 'emoji').length % 5;
    place(b, { x: W / 2 + n * 24, y: H / 2 - 40 + n * 24 });
  });

  // ---------- copy, export, drag out ----------
  function exportCanvas(scale) {
    const c = document.createElement('canvas'); c.width = W * scale; c.height = H * scale;
    paint(c.getContext('2d'), scale, false); curK = canvas.width / W;
    return c;
  }
  const blobOf = (c) => new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('No picture'))), 'image/png'));
  function exportPNG() {
    blobOf(exportCanvas(2)).then((b) => {
      const url = URL.createObjectURL(b), a = document.createElement('a');
      a.href = url; a.download = FILE; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast(`Exported ${FILE}, redactions burned in.`);
    }).catch(() => toast('This browser could not make the picture.'));
  }
  function copyPNG() {
    if (!(navigator.clipboard && navigator.clipboard.write && window.ClipboardItem)) { toast('This browser cannot copy pictures. Use Export instead.'); return; }
    const item = new window.ClipboardItem({ 'image/png': blobOf(exportCanvas(2)) });
    navigator.clipboard.write([item]).then(
      () => toast('Copied. Paste it into a chat or an e-mail.'),
      () => toast('This browser blocked copying pictures. Use Export instead.'),
    );
  }
  const tab = root.querySelector('.ed-tab');
  tab.addEventListener('click', exportPNG);
  tab.addEventListener('dragstart', (e) => {
    const c = exportCanvas(1);
    try { e.dataTransfer.setData('DownloadURL', `image/png:${FILE}:${c.toDataURL('image/png')}`); } catch (err) { /* not supported */ }
    const thumb = document.createElement('canvas'); thumb.width = 180; thumb.height = 113;
    thumb.getContext('2d').drawImage(c, 0, 0, 180, 113);
    thumb.style.cssText = 'position:fixed;left:-999px;top:0;border-radius:6px';
    document.body.appendChild(thumb); e.dataTransfer.setDragImage(thumb, 90, 56);
    setTimeout(() => thumb.remove(), 0);
    e.dataTransfer.effectAllowed = 'copy';
  });

  root.querySelector('.ed-actions').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-action]');
    if (!b) return;
    ({ undo, redo, clear: clearAll, copy: copyPNG, export: exportPNG })[b.dataset.action]();
  });
  function syncButtons() {
    const u = root.querySelector('[data-action="undo"]'), r = root.querySelector('[data-action="redo"]');
    if (u) u.disabled = !state.undo.length;
    if (r) r.disabled = !state.redo.length;
  }

  // ---------- toast ----------
  const toastEl = root.querySelector('.ed-toast');
  let toastTimer = 0;
  function toast(msg) {
    toastEl.textContent = msg; toastEl.classList.add('on');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove('on'), 2600);
  }

  // ---------- keyboard: active while the editor is on screen ----------
  let onScreen = false;
  if (window.IntersectionObserver) new IntersectionObserver(([en]) => { onScreen = en.intersectionRatio > 0.45; }, { threshold: [0, 0.45, 1] }).observe(canvas);
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || document.body.classList.contains('palette-open')) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (!onScreen && !root.contains(document.activeElement)) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if (mod || e.altKey) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && state.sel) { e.preventDefault(); removeSel(); return; }
    if (e.key === 'Escape') { if (popFor) closePop(); else if (state.sel) { state.sel = null; render(); } return; }
    const tool = TOOLS.find((x) => x.key === e.key.toUpperCase());
    if (tool) { e.preventDefault(); if (state.tool === tool.id && tool.variants) cycleVariant(tool.id); else setTool(tool.id); }
  });

  // ---------- "show shortcuts on buttons", reset ----------
  const keysBox = document.getElementById('ed-show-keys');
  if (keysBox) {
    const apply = () => root.classList.toggle('show-keys', keysBox.checked);
    keysBox.addEventListener('change', apply); apply();
  }
  const resetBtn = document.getElementById('ed-reset');
  if (resetBtn) resetBtn.addEventListener('click', reset);

  syncStrip(); syncButtons(); resize();

  window.SkitchEditor = {
    setTool: (id, v) => { setTool(id, v); }, undo, redo, clear: clearAll, reset, exportPNG, copy: copyPNG,
    toast, isMac,
  };
})();
