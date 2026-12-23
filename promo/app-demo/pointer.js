// The mouse pointer of the recording: drawn over the page by the director (it is not part of the app), as a screen
// recording shows it. Its shape follows the app's own `cursor` under it (arrow, hand, I-beam, crosshair, grab); a ring
// shows a press. Injected as the source of a function (no imports): `install(platform)` defines window.__pointer.
export function install(platform) {
  if (window.__pointer) return;
  const mac = platform !== 'windows';
  const stroke = mac ? '#fff' : '#fff', fill = '#000';
  // hot spot at (0, 0) of each shape, in CSS pixels
  const SHAPES = {
    arrow: mac
      ? `<path d="M1 1v17.5l4.3-4.1 2.9 6.6 2.7-1.2-2.8-6.4H14z" fill="${fill}" stroke="${stroke}" stroke-width="1.4" stroke-linejoin="round"/>`
      : `<path d="M1 1v17l4-3.8 2.8 6.4 2.4-1-2.8-6.3h5.6z" fill="${fill}" stroke="${stroke}" stroke-width="1.2" stroke-linejoin="miter"/>`,
    pointer: `<g transform="translate(-6 0)"><path d="M6.5 1.5c1 0 1.7.8 1.7 1.7v6.1l.6-.1c.9 0 1.6.6 1.7 1.4l.5-.1c.9 0 1.6.6 1.7 1.4.3-.1.6-.2.9-.2 1 0 1.7.8 1.7 1.7v3.8c0 2.6-1.8 4.6-4.6 4.6H9.6c-1.5 0-2.6-.6-3.5-1.8L2.6 16c-.6-.8-.4-1.8.3-2.3.7-.5 1.6-.3 2.2.3l.6.7V3.2c0-.9.8-1.7 1.7-1.7z" fill="#fff" stroke="#000" stroke-width="1.2" stroke-linejoin="round"/></g>`,
    text: '<g transform="translate(-4 -9)"><path d="M1 1h2.2c.7 0 1.3.4 1.8 1 .5-.6 1.1-1 1.8-1H9M1 17h2.2c.7 0 1.3-.4 1.8-1 .5.6 1.1 1 1.8 1H9M5 2v14" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/><path d="M1 1h2.2c.7 0 1.3.4 1.8 1 .5-.6 1.1-1 1.8-1H9M1 17h2.2c.7 0 1.3-.4 1.8-1 .5.6 1.1 1 1.8 1H9M5 2v14" fill="none" stroke="#000" stroke-width="1.3" stroke-linecap="round"/></g>',
    crosshair: '<g><path d="M0-10v20M-10 0h20" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/><path d="M0-9v18M-9 0h18" stroke="#000" stroke-width="1.3" stroke-linecap="round"/></g>',
    move: '<g><path d="M0-10l3 3.5H1V-1h5.5v-2l3.5 3-3.5 3V1H1v5.5h2L0 10l-3-3.5h2V1h-5.5v2L-10 0l3.5-3v2H-1v-5.5h-2z" fill="#000" stroke="#fff" stroke-width="1.2" stroke-linejoin="round"/></g>',
    grab: '<g transform="translate(-9 -9)"><path d="M5 8V4.6c0-.9.6-1.5 1.4-1.5S7.8 3.7 7.8 4.6V8V3.3c0-.9.6-1.5 1.4-1.5s1.4.6 1.4 1.5V8V4.1c0-.9.6-1.5 1.4-1.5s1.4.6 1.4 1.5V9V6.6c0-.8.6-1.4 1.3-1.4.8 0 1.3.6 1.3 1.4v5.6c0 3.4-2.3 5.8-5.6 5.8H9.3c-1.6 0-2.8-.7-3.8-2L2.6 11.9c-.6-.7-.5-1.6.2-2.1.6-.4 1.4-.3 1.9.2z" fill="#fff" stroke="#000" stroke-width="1.2" stroke-linejoin="round"/></g>',
  };
  const ALIAS = { default: 'arrow', auto: 'arrow', pointer: 'pointer', text: 'text', 'vertical-text': 'text', crosshair: 'crosshair', cell: 'crosshair', move: 'move', 'all-scroll': 'move', grab: 'grab', grabbing: 'grab' };
  const el = document.createElement('div');
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none;';
  const ring = document.createElement('div');
  ring.style.cssText = 'position:absolute;left:-14px;top:-14px;width:28px;height:28px;border-radius:50%;background:rgba(240,50,110,.28);box-shadow:0 0 0 2px rgba(240,50,110,.55);opacity:0;';
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '48'); svg.setAttribute('height', '48'); svg.setAttribute('viewBox', '-12 -12 48 48');
  svg.style.cssText = 'position:absolute;left:-12px;top:-12px;overflow:visible;filter:drop-shadow(0 1px 1.5px rgba(0,0,0,.35));';
  el.append(ring, svg);
  // the cross-fade at a cut: the last frame before it, fading out over the new scene
  const fade = document.createElement('img');
  fade.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:2147483646;pointer-events:none;display:none;';
  // the key badge (option): the keys just pressed, at the bottom centre
  const badge = document.createElement('div');
  badge.style.cssText = 'position:fixed;left:0;top:0;transform-origin:0 0;z-index:2147483647;pointer-events:none;display:none;padding:.32em .7em;border-radius:.45em;'
    + 'font:600 26px/1.2 -apple-system,"Segoe UI",system-ui,sans-serif;letter-spacing:.04em;color:#fff;background:rgba(20,20,24,.78);box-shadow:0 4px 18px rgba(0,0,0,.3);white-space:nowrap;';
  const attach = () => { if (!el.isConnected) document.documentElement.append(fade, badge, el); };
  // no native tooltips: a `title` under the pointer is kept aside while it is there (headless Chrome can stop
  // drawing frames once a tooltip would show, and a screen recording rarely catches one anyway)
  const kept = new Set();
  document.addEventListener('mouseover', (e) => {
    for (const n of kept) if (!n.contains(e.target)) { n.setAttribute('title', n.dataset.demoTitle); delete n.dataset.demoTitle; kept.delete(n); }
    for (let n = e.target; n && n.nodeType === 1; n = n.parentElement) {
      if (n.hasAttribute('title')) { n.dataset.demoTitle = n.getAttribute('title'); n.removeAttribute('title'); kept.add(n); }
    }
  }, true);
  let shape = '';
  window.__pointer = {
    /** Draws the pointer at (x, y); `press` 0..1 is the ring of a press; returns the shape it took. */
    draw(x, y, { visible = true, press = 0, force = null } = {}) {
      attach();
      el.style.display = visible ? '' : 'none';
      el.style.transform = `translate(${x}px, ${y}px)`;
      let want = force;
      if (!want) {
        const under = document.elementFromPoint(x, y);
        const c = under ? getComputedStyle(under).cursor.split(',').pop().trim() : 'default';
        want = ALIAS[c] ?? 'arrow';
      }
      if (want !== shape) { shape = want; svg.innerHTML = SHAPES[shape]; }
      ring.style.opacity = String(press * 0.9);
      ring.style.transform = `scale(${0.6 + 0.6 * press})`;
      return shape;
    },
    /** The cross-fade: `src` (a frame as a data URL) shown at `opacity`, or hidden with null. */
    fade(src, opacity) {
      attach();
      if (src === null) { fade.style.display = 'none'; fade.removeAttribute('src'); return; }
      if (src && fade.getAttribute('src') !== src) fade.src = src;
      fade.style.display = '';
      fade.style.opacity = String(opacity);
    },
    /** The key badge: `text` at `opacity` (0 hides it), its bottom centre at (x, y), `size` times its size (the camera's close-ups enlarge it). */
    badge(text, opacity, x, y, size = 1) {
      attach();
      badge.style.transform = `translate(${x}px, ${y}px) scale(${size}) translate(-50%, -100%)`;
      badge.style.display = opacity > 0 ? '' : 'none';
      badge.textContent = text;
      badge.style.opacity = String(opacity);
    },
  };
}
