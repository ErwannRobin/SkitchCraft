// The director: plays a timeline's steps on the real app in headless Chrome, frame by frame. The page's clock is
// CDP virtual time, paused between frames, so timers, animations and transitions move only by one frame at a time and
// every frame is the same in every render. Input goes through CDP (Input.dispatch*), so the app reacts as to a person;
// the pointer is drawn over the page (pointer.js).
import { T, ease, stepParts, travel, typingTimes } from './plan.js';
import { install } from './pointer.js';

const lerp = (a, b, p) => a + (b - a) * p;

/** Keys the app reads by name; their codes for CDP. */
const KEYS = {
  Escape: [27, 'Escape'], Enter: [13, 'Enter'], Backspace: [8, 'Backspace'], Tab: [9, 'Tab'], Delete: [46, 'Delete'], ' ': [32, 'Space'],
  ArrowDown: [40, 'ArrowDown'], ArrowUp: [38, 'ArrowUp'], ArrowLeft: [37, 'ArrowLeft'], ArrowRight: [39, 'ArrowRight'],
  PageDown: [34, 'PageDown'], PageUp: [33, 'PageUp'], '/': [191, 'Slash'], ',': [188, 'Comma'], '=': [187, 'Equal'], '-': [189, 'Minus'],
};
const MODS = { Alt: 1, Ctrl: 2, Meta: 4, Shift: 8 };

/** How a key looks in the key badge: ⌘⇧K on the Mac, Ctrl+Shift+K on Windows; null for keys not worth showing. */
export function keyLabel(spec, platform = 'mac') {
  const parts = spec.split('+'), name = parts.pop() || '+', mac = platform === 'mac';
  if (!parts.length && ['Enter', 'Escape', 'Backspace', 'Tab', ' '].includes(name)) return null;
  const NAMES = { ArrowDown: '↓', ArrowUp: '↑', ArrowLeft: '←', ArrowRight: '→', Escape: mac ? 'esc' : 'Esc', Enter: mac ? '↩' : 'Enter', Delete: mac ? '⌦' : 'Del', Backspace: mac ? '⌫' : 'Backspace', ' ': mac ? 'Space' : 'Space', PageDown: 'PgDn', PageUp: 'PgUp' };
  const key = NAMES[name] ?? (name.length === 1 ? name.toUpperCase() : name);
  const mods = parts.map((p) => (p === 'Mod' ? (mac ? 'Meta' : 'Ctrl') : p));
  if (mac) return `${['Ctrl', 'Alt', 'Shift', 'Meta'].filter((m) => mods.includes(m)).map((m) => ({ Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Meta: '⌘' })[m]).join('')}${key}`;
  return [...['Ctrl', 'Alt', 'Shift'].filter((m) => mods.includes(m)), key].join('+');
}
/** The key badge's time on screen, and its fade out (s). */
const BADGE = { show: 1, fade: 0.3 };

/** Finds a target in the page: its centre in CSS pixels, or throws with what was looked for. Runs in the page. */
function locate(target) {
  const visible = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth; };
  const label = (e) => `${e.getAttribute('aria-label') ?? ''}\n${e.title || e.dataset?.demoTitle || ''}\n${(e.textContent ?? '').trim()}`;
  let x, y, w = 0, h = 0;
  if (target.pic) {
    // picture coordinates, through the annotation layer's transform (the picture's pixels on screen)
    const svg = document.querySelector('svg.annot-layer'), g = svg?.querySelector(':scope > g');
    if (!g) throw new Error('no picture on screen');
    const m = g.transform.baseVal.consolidate().matrix, r = svg.getBoundingClientRect();
    [x, y] = [r.left + m.e + target.pic[0] * m.a, r.top + m.f + target.pic[1] * m.d];
  } else if (target.at) {
    [x, y] = [target.at[0] * innerWidth, target.at[1] * innerHeight];
  } else {
    const all = [...document.querySelectorAll(target.sel)].filter(visible);
    const found = target.text === undefined ? all : all.filter((e) => (target.exact ? (e.textContent ?? '').trim() === target.text : label(e).includes(target.text)));
    const el = found.at(target.nth ?? 0);
    if (!el) throw new Error(`not on screen: ${target.sel}${target.text !== undefined ? ` "${target.text}"` : ''}`);
    const r = el.getBoundingClientRect();
    [x, y, w, h] = [r.left + r.width / 2, r.top + r.height / 2, r.width, r.height];
    if (target.fx !== undefined) x = r.left + r.width * target.fx;
    if (target.fy !== undefined) y = r.top + r.height * target.fy;
  }
  return { x: x + (target.dx ?? 0), y: y + (target.dy ?? 0), w, h };
}

/** A scene that cannot play on the app as it is (a control it looks for is not there): the video can go on without it. */
export class SceneError extends Error {
  constructor(scene, message) { super(message); this.scene = scene; }
}
/** The page's own errors (a target not found), as opposed to a Chrome that stopped answering. */
const missing = (message) => Object.assign(new Error(message), { missing: true });
/** How many annotations the picture has, in the page. */
const ITEMS = `(document.querySelector('svg.annot-layer > g > g')?.children.length ?? 0)`;
/** How long a step waits for its target to appear (ms, real time), and how fast the camera follows (1/s). */
const FIND = 4000, CAMERA = 5.5;

export class Director {
  /**
   * `page`: a cdp.mjs page already on the app; `fps`; `platform`: mac or windows (⌘ or Ctrl); `capture(frame)`:
   * returns the frame (base64 JPEG) or null, called once per frame on camera.
   */
  constructor(page, { fps = 30, platform = 'mac', quality = 90, keys = false, zoom = false, onFrame = () => {}, signal } = {}) {
    // every call to the page has a time limit: a page that stops answering fails the render instead of hanging it
    const send = page.send;
    const timed = (method, params) => Promise.race([send(method, params), new Promise((_, rej) => setTimeout(() => rej(new Error(`The page did not answer ${method} in 20 s`)), 20000))]);
    page = { ...page, send: timed, eval: async (expression) => {
      const r = await timed('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw missing(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result?.value;
    } };
    Object.assign(this, { page, fps, platform, quality, keys, zoom, onFrame, signal });
    this.badge = null; // the key badge: { text, from (frame) }
    this.frame = 0;
    this.ptr = { x: 0, y: 0, visible: false, press: 0 };
    this.buttons = 0;
    this.last = null; // the last frame taken (base64), for the cross-fade
    // the camera: the part of the window it shows (CSS pixels; the height follows), where it goes, and its speed
    this.win = { w: 0, h: 0 };
    this.view = this.aim = null;
    this.speed = { x: 0, y: 0, w: 0 };
    this.pending = []; // mouse moves sent, not yet taken by the page (see input)
  }

  async setup() {
    await this.page.eval(`(${install})(${JSON.stringify(this.platform)})`);
    [this.win.w, this.win.h] = await this.page.eval('[innerWidth, innerHeight]');
    this.wide();
    if (!this.budgetDone) this.page.on('Emulation.virtualTimeBudgetExpired', () => { this.budgetDone(); this.budgetDone = () => {}; });
    this.budgetDone = () => {};
    // the clock runs free for a moment first, so every timer already set fires now (the app's far-off ones too):
    // with one of them still pending, Chrome can stop drawing frames once the mouse moves (seen in headless Chrome
    // at frames shorter than 100 ms; the cause inside Chrome is not known)
    await this.page.send('Emulation.setVirtualTimePolicy', { policy: 'advance' });
    await new Promise((r) => setTimeout(r, 300));
    await this.page.send('Emulation.setVirtualTimePolicy', { policy: 'pause' });
  }

  /** Moves the page's clock by `ms` virtual milliseconds, and waits until it has. */
  async advance(ms, wait = 15000) {
    const done = new Promise((r) => { this.budgetDone = r; });
    await this.page.send('Emulation.setVirtualTimePolicy', { policy: 'advance', budget: ms });
    const ok = await Promise.race([done.then(() => true), new Promise((r) => setTimeout(() => r(false), wait))]);
    if (!ok && process.env.VERBOSE) console.warn(`frame ${this.frame}: the clock did not move ${ms} ms`);
  }

  /**
   * Sends an input event and waits until the page has taken it. Chrome can hold a mouse move until it draws its next
   * frame, and with the clock stopped that frame may never come (seen on the Mac, from some point of a video on, for
   * nearly every move). So a mouse move is not waited for here: the frame's screenshot (tick) makes Chrome draw, which
   * hands it over, and tick waits for it then (`flush`). Other events (presses, keys) are waited for at once.
   */
  async input(method, params, { defer = false } = {}) {
    const sent = this.page.send(method, params);
    sent.catch(() => {});
    if (defer) this.pending.push({ sent, method, params });
    else await this.settle({ sent, method, params });
  }

  /** Waits until a sent event is taken; when Chrome holds it, moves the clock a little and makes it draw a frame. */
  async settle({ sent, method, params }) {
    const wait = (ms) => Promise.race([sent.then(() => true), new Promise((r) => setTimeout(() => r(false), ms))]);
    for (let attempt = 0; ; attempt++) {
      if (await wait(attempt ? 300 : 100)) return;
      if (attempt >= 20) {
        console.warn(`frame ${this.frame}: ${method} ${JSON.stringify(params)} still not taken; the page: ${await this.state()}`);
        return sent; // fails with the page's time limit
      }
      if (process.env.VERBOSE) console.warn(`frame ${this.frame}: ${method} not taken yet, nudging the clock and drawing a frame`);
      await this.advance(attempt < 4 ? 1 : 16, 2000);
      // a screenshot makes Chrome draw a frame, which moving the clock alone may not do
      const shot = this.page.send('Page.captureScreenshot', { format: 'jpeg', quality: 10, optimizeForSpeed: true, clip: { x: 0, y: 0, width: 8, height: 8, scale: 1 } });
      shot.catch(() => {});
      await Promise.race([shot, new Promise((r) => setTimeout(r, 1000))]);
    }
  }

  /** Waits for the mouse moves sent and not yet taken (after the frame that hands them over). */
  async flush() {
    while (this.pending.length) await this.settle(this.pending.shift());
  }

  /** What the page shows at the pointer, for an error message. */
  async state() {
    const { x, y } = this.ptr;
    return this.page.eval(`(() => { const e = document.elementFromPoint(${x}, ${y}); const d = (n) => n ? n.tagName.toLowerCase() + (n.id ? '#' + n.id : '') + (n.className && typeof n.className === 'string' ? '.' + n.className.trim().split(/\\s+/).join('.') : '') : 'none';
      return JSON.stringify({ at: [${x}, ${y}], under: d(e), parent: d(e?.parentElement), focus: d(document.activeElement), hasFocus: document.hasFocus(), cursor: e ? getComputedStyle(e).cursor.slice(0, 60) : null, dialog: !!document.querySelector('[role=dialog]') }); })()`).catch((e) => `unknown (${e.message})`);
  }

  async mouse(type, extra = {}) {
    await this.input('Input.dispatchMouseEvent', { type, x: this.ptr.x, y: this.ptr.y, button: type === 'mouseMoved' && !this.buttons ? 'none' : 'left', buttons: this.buttons, modifiers: this.mods ?? 0, ...extra }, { defer: type === 'mouseMoved' });
  }

  /** A key like 'Escape', 'k', 'Mod+K', 'Shift+Mod+G', 'Alt+ArrowDown'; Mod is ⌘ on the Mac, Ctrl elsewhere. */
  async key(spec) {
    const parts = spec.split('+'), name = parts.pop() || '+';
    let modifiers = 0;
    for (const p of parts) modifiers |= MODS[p === 'Mod' ? (this.platform === 'mac' ? 'Meta' : 'Ctrl') : p] ?? 0;
    const [vk, code] = KEYS[name] ?? [name.toUpperCase().charCodeAt(0), /^[a-z]$/i.test(name) ? `Key${name.toUpperCase()}` : /^\d$/.test(name) ? `Digit${name}` : name];
    const printable = name.length === 1 && !(modifiers & (MODS.Meta | MODS.Ctrl | MODS.Alt));
    const key = name.length === 1 && modifiers & MODS.Shift ? name.toUpperCase() : name;
    const base = { key, code, modifiers, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
    await this.input('Input.dispatchKeyEvent', { type: printable ? 'keyDown' : 'rawKeyDown', ...base, ...(printable ? { text: key, unmodifiedText: key } : {}) });
    await this.input('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  }

  async letter(ch) {
    if ([...ch].length === 1 && ch.length === 1 && ch !== '\n') {
      const vk = ch.toUpperCase().charCodeAt(0);
      await this.input('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, text: ch, unmodifiedText: ch, windowsVirtualKeyCode: vk });
      await this.input('Input.dispatchKeyEvent', { type: 'keyUp', key: ch, windowsVirtualKeyCode: vk });
    } else await this.input('Input.insertText', { text: ch });
  }

  /** Where a target is; `wait`: how long (ms) it may take to appear. The page's clock moves off camera meanwhile. */
  async locate(target, wait = FIND) {
    const t = typeof target === 'string' ? { sel: target } : target;
    for (const t0 = performance.now(); ;) {
      try { return await this.page.eval(`(${locate})(${JSON.stringify(t)})`); } catch (e) {
        if (!e.missing || performance.now() - t0 > wait) throw e;
      }
      this.signal?.throwIfAborted();
      await this.advance(16);
      await new Promise((r) => setTimeout(r, 40));
    }
  }

  /** The camera shows the whole window, at once (a cut). */
  wide() {
    this.view = { x: 0, y: 0, w: this.win.w };
    this.aim = { ...this.view };
    this.speed = { x: 0, y: 0, w: 0 };
  }

  /** The camera goes `z` times closer to `at` (CSS pixels), never past the window's edges. */
  lookAt(z, at) {
    const w = this.win.w / z, h = this.win.h / z, within = (v, max) => Math.max(0, Math.min(max, v));
    this.aim = { x: within(at.x - w / 2, this.win.w - w), y: within(at.y - h / 2, this.win.h - h), w };
  }

  /** Whether the camera will show a point, with some room round it. */
  sees({ x, y }) {
    const { w } = this.aim, h = (w * this.win.h) / this.win.w, room = 0.06;
    return w >= this.win.w - 0.5 || (x > this.aim.x + room * w && x < this.aim.x + (1 - room) * w && y > this.aim.y + room * h && y < this.aim.y + (1 - room) * h);
  }

  /** One frame of the camera's way: a critically damped spring, so it starts and stops softly even when redirected. */
  follow(dt = 1 / this.fps) {
    const e = Math.exp(-CAMERA * dt);
    for (const k of ['x', 'y', 'w']) {
      const off = this.view[k] - this.aim[k], c = this.speed[k] + CAMERA * off;
      this.view[k] = this.aim[k] + (off + c * dt) * e;
      this.speed[k] = (this.speed[k] - CAMERA * c * dt) * e;
    }
    const v = this.view, ratio = this.win.h / this.win.w;
    v.w = Math.min(v.w, this.win.w);
    v.x = Math.max(0, Math.min(this.win.w - v.w, v.x));
    v.y = Math.max(0, Math.min(this.win.h - v.w * ratio, v.y));
  }

  /** How close the camera is now (1: the whole window). */
  get closeness() { const z = this.win.w / this.view.w; return z < 1.0005 ? 1 : z; }

  /**
   * Draws the pointer, moves the clock one frame, and takes the frame. `camera`: true, false (nothing drawn: much
   * faster) or 'peek' (taken for the director only: the frame a cut fades from, or the first ones after a fast start).
   */
  async tick({ camera = true, fade, frames = 1 } = {}) {
    this.signal?.throwIfAborted();
    await this.advance((frames * 1000) / this.fps);
    this.follow(frames / this.fps);
    if (!camera) { await this.flush(); this.frame += frames; return; } // counted all the same: a key badge's age is in frames
    const { x, y, visible, press, force } = this.ptr;
    let badge = '';
    if (this.badge) {
      const age = (this.frame - this.badge.from) / this.fps, opacity = +Math.max(0, Math.min(1, 1 - (age - BADGE.show) / BADGE.fade)).toFixed(3);
      const v = this.view, z = this.closeness, where = [v.x + v.w / 2, v.y + 0.93 * (this.win.h / z), 1 / z].map((n) => +n.toFixed(3));
      badge = `window.__pointer.badge(${JSON.stringify(this.badge.text)}, ${opacity}, ${where}), `;
      if (!opacity) this.badge = null;
    }
    await this.page.eval(`(window.__pointer || (${install})(${JSON.stringify(this.platform)}), ${badge}${fade === undefined ? '' : `window.__pointer.fade(${fade ? (fade.src ? JSON.stringify(fade.src) : 'undefined') : 'null'}, ${fade?.opacity ?? 0}), `}window.__pointer.draw(${x}, ${y}, ${JSON.stringify({ visible, press, force })}))`);
    // a close-up moves the page under Chrome's own mouse while the frame is taken: the moves are handed over before
    if (this.closeness > 1) await this.flush();
    const r = await this.capture();
    await this.flush();
    this.last = r.data;
    const f = this.frame++;
    if (camera !== 'peek') await this.onFrame(f, r.data);
  }

  /**
   * Takes the frame. Chrome sometimes waits for a frame that never comes while the clock is stopped (pictures still
   * decoding): then the clock moves a millisecond and it tries again.
   */
  async capture() {
    // one request: Chrome answers screenshots in turn, so a second one would only queue behind the first
    // (a close-up is a clip of the page, drawn again at its scale: as sharp as the whole window)
    const { x, y, w } = this.view, z = this.closeness;
    const clip = z > 1 ? { clip: { x, y, width: w, height: this.win.h / z, scale: z } } : {};
    const shot = this.page.send('Page.captureScreenshot', { format: 'jpeg', quality: this.quality, optimizeForSpeed: true, ...clip });
    shot.catch(() => {});
    for (let attempt = 0; ; attempt++) {
      const r = await Promise.race([shot, new Promise((r) => setTimeout(() => r(null), attempt ? 1000 : 3000))]);
      if (r) return r;
      if (attempt >= 12) throw new Error('Chrome did not draw a frame');
      if (process.env.VERBOSE) console.warn(`frame ${this.frame}: no picture yet, nudging the clock`);
      await this.advance(attempt < 4 ? 1 : 50);
    }
  }

  /**
   * Plays one scene of a timeline (plan.js), from its start to its end, a frame each 1/fps s. `shoot(frame)`: what to
   * do with each (tick's `camera`); `stop`: the last frame to play; `stride`: only
   * every nth frame is played (a scene that is only passed through off camera). `fadeFrom`: a frame to fade out over the scene's
   * lead (a cut). A step whose target never comes throws a SceneError.
   */
  async scene(scene, { shoot = () => true, stop = Infinity, stride = 1, fadeFrom = null } = {}) {
    const steps = scene.steps;
    const first = Math.round(scene.start * this.fps), end = Math.round((scene.start + scene.dur) * this.fps);
    let i = -1, run = null, fading = false;
    if (this.zoom) this.lookAt(1, { x: 0, y: 0 }); // each scene starts from the whole window
    for (let f = first; f < end && f <= stop; f += stride) {
      const camera = shoot(f);
      const t = f / this.fps - scene.start - scene.lead; // time in the scene's steps (< 0 during the cross-fade)
      // the steps that start by this frame (each one's targets are looked for when it starts)
      while (i + 1 < steps.length && t >= steps[i + 1].at) {
        if (run) await this.end(scene, i, run, camera);
        run = await this.part(scene, ++i, () => this.start(steps[i]));
      }
      if (run) await this.part(scene, i, () => this.play(run, t - run.step.at));
      let fade;
      if (camera && fadeFrom && t < 0) {
        fade = { src: fading ? undefined : `data:image/jpeg;base64,${fadeFrom}`, opacity: ease(Math.min(1, -t / scene.lead)) };
        fading = true;
      } else if (fading) { fade = null; fading = false; }
      await this.tick({ camera, fade, frames: stride });
    }
    if (stop < end - 1) return;
    if (run) await this.end(scene, i, run, shoot(end - 1));
    if (fading) await this.page.eval('window.__pointer?.fade(null, 0)');
  }

  /** Runs a part of a step; what the page lacks becomes a SceneError that says where. */
  async part(scene, i, fn) {
    try { return await fn(); } catch (e) {
      if (!e.missing) throw e;
      throw new SceneError(scene.id, `Scene "${scene.id}", step ${i + 1} (${JSON.stringify(scene.steps[i]).slice(0, 120)}): ${e.message.split('\n')[0].replace(/^Error: /, '')}`);
    }
  }

  /** Ends a step. Off camera the steps go by much faster than the app's workers: they get a moment of real time. */
  async end(scene, i, run, camera) {
    await this.part(scene, i, () => this.finish(run));
    if (!camera) await new Promise((r) => setTimeout(r, 20));
  }

  /** A step about to play: its targets found, its times known. */
  async start(step) {
    const p = stepParts(step), run = { step, p, fired: new Set(), from: { x: this.ptr.x, y: this.ptr.y } };
    if (step.adds) run.items = await this.page.eval(ITEMS);
    if (step.run) await this.page.eval(step.run);
    // a click that is not needed (the panel is already open…): the pointer goes there, nothing is pressed
    if (step.unless && await this.page.eval(`[...document.querySelectorAll(${JSON.stringify(step.unless)})].some((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.left < innerWidth && r.right > 0 && r.top < innerHeight && r.bottom > 0 && getComputedStyle(e).visibility !== 'hidden'; })`)) run.skip = true;
    const target = step.move ?? step.click ?? (step.drag ? step.drag[0] : null);
    if (target) { run.to = await this.locate(target); this.ptr.visible = true; }
    if (this.zoom) {
      // `zoom`: the camera goes there with the step; a target it would not show brings it back to the whole window
      if (step.zoom) this.lookAt(step.zoom[0], step.zoom[1] ? await this.locate(step.zoom[1]) : run.to ?? this.ptr);
      if (run.to && !this.sees(run.to)) this.lookAt(1, run.to);
    }
    if (step.drag) run.path = step.drag;
    if (step.type !== undefined) {
      run.typing = typingTimes(step.type, step.rate);
      // the letters go into this field, never onto the app's one-key shortcuts (a field that did not open fails)
      if (step.into && !await this.page.eval(`(() => { const e = document.querySelector(${JSON.stringify(step.into)}); if (!e) return false; if (document.activeElement !== e) e.focus(); return true; })()`)) throw missing(`not on screen: ${step.into}`);
    }
    if (step.show !== undefined) this.ptr.visible = step.show;
    if (step.cursor !== undefined) this.ptr.force = step.cursor;
    return run;
  }

  /** The pointer's way from `a` to `b`: a slight arc, eased. */
  static along(a, b, p) {
    const e = ease(p), dx = b.x - a.x, dy = b.y - a.y, arc = Math.sin(Math.PI * e) * 0.06;
    return { x: lerp(a.x, b.x, e) - dy * arc, y: lerp(a.y, b.y, e) + dx * arc };
  }

  /** One frame of a step, `t` s after it started. */
  async play(run, t) {
    const { step, p } = run;
    const once = async (k, fn) => { if (!run.fired.has(k)) { run.fired.add(k); await fn(); } };
    const goTo = async (to, from, dur, local) => {
      dur = travel(Math.hypot(to.x - from.x, to.y - from.y), dur);
      const at = dur > 0 ? Director.along(from, to, Math.min(1, Math.max(0, local / dur))) : to;
      if (at.x !== this.ptr.x || at.y !== this.ptr.y) { Object.assign(this.ptr, at); await this.mouse('mouseMoved'); }
    };
    if (run.to && step.drag === undefined) await goTo(run.to, run.from, p.go, t);
    if ('click' in step && t >= p.press && !run.skip) {
      const n = step.double ? 2 : 1;
      for (let k = 0; k < n; k++) {
        if (t >= p.press + 2 * k * T.press) await once(`down${k}`, async () => { this.buttons = 1; this.ptr.press = 1; this.mods = this.modMask(step.mods); await this.mouse('mousePressed', { clickCount: k + 1 }); });
        if (t >= p.press + (2 * k + 1) * T.press) await once(`up${k}`, async () => { this.buttons = 0; await this.mouse('mouseReleased', { clickCount: k + 1 }); this.mods = 0; });
      }
    }
    if (step.drag) {
      // reach the first point, press, follow the others, release (once pressed, never back to the first point: the
      // app would see the drag jump to its start on every frame)
      if (!run.fired.has('down')) await goTo(run.to, run.from, p.go, t);
      if (t >= p.press && !run.fired.has('up')) {
        await once('down', async () => { this.buttons = 1; this.ptr.press = 1; this.mods = this.modMask(step.mods); await this.mouse('mousePressed', { clickCount: 1 }); });
        if (!run.points) {
          run.points = [run.to];
          for (const tg of run.path.slice(1)) run.points.push(await this.locate(tg));
        }
        const q = Math.min(1, (t - p.press) / p.span), seg = run.points.length - 1;
        // through the points with a smooth (Catmull-Rom) curve, eased over the whole drag
        const e = ease(q) * seg, k = Math.min(seg - 1, Math.floor(e)), u = e - k;
        const P = (j) => run.points[Math.max(0, Math.min(seg, j))];
        const cr = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u * u * u);
        const at = { x: cr(P(k - 1).x, P(k).x, P(k + 1).x, P(k + 2).x), y: cr(P(k - 1).y, P(k).y, P(k + 1).y, P(k + 2).y) };
        Object.assign(this.ptr, at);
        await this.mouse('mouseMoved');
        if (q >= 1) await once('up', async () => { this.buttons = 0; await this.mouse('mouseReleased', { clickCount: 1 }); this.mods = 0; });
      }
    }
    if (step.key && t >= 0 && !run.skip) await once('key', async () => {
      await this.key(step.key);
      const text = this.keys ? keyLabel(step.key, this.platform) : null;
      if (text) this.badge = { text, from: this.frame };
    });
    if (run.typing) for (const [k, at] of run.typing.at.entries()) if (t >= at) await once(`l${k}`, () => this.letter(run.typing.letters[k]));
    // the press ring fades after a release
    if (!this.buttons && this.ptr.press > 0) this.ptr.press = Math.max(0, this.ptr.press - 1 / (0.25 * this.fps));
  }

  /** Ends a step: whatever it did not do yet (a release, a letter) is done now. */
  async finish(run) {
    await this.play(run, run.p.len + 1e-6);
    // a step that waits for the app (a PDF still loading in its worker, on the real clock): the page's clock moves off
    // camera until it is there, so the video shows no loading
    if (run.step.until) {
      for (let i = 0; !await this.page.eval(`!!document.querySelector(${JSON.stringify(run.step.until)})`); i++) {
        if (i >= 200) throw missing(`not on screen after 10 s: ${run.step.until}`);
        await this.advance(50);
        await new Promise((r) => setTimeout(r, 50));
      }
    }
    // what the step must have done: an app that changed can take the input and do something else
    const did = run.step.adds ? `${ITEMS} === ${run.items + run.step.adds}` : run.step.check;
    if (did) for (const t0 = performance.now(); !await this.page.eval(did);) {
      if (performance.now() - t0 > FIND) throw missing(run.step.adds ? `it added ${await this.page.eval(ITEMS) - run.items} annotations to the picture, not ${run.step.adds}` : `it did not do its work: ${did}`);
      await this.advance(16);
      await new Promise((r) => setTimeout(r, 40));
    }
    if (run.to && !run.step.drag) Object.assign(this.ptr, { x: run.to.x, y: run.to.y });
  }

  modMask(mods = '') {
    let m = 0;
    for (const p of mods ? mods.split('+') : []) m |= MODS[p === 'Mod' ? (this.platform === 'mac' ? 'Meta' : 'Ctrl') : p] ?? 0;
    return m;
  }
}
