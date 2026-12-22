// The app demo's storyboards and timeline: plain data and arithmetic, shared by the studio's page and the renderer.
// No DOM and no Node APIs here. A scene is a list of steps (scenes.js); each step lasts a fixed time, so the whole
// timeline is known before anything is drawn.
import { graphemes } from '../plan.js';

/**
 * The app's window in each frame, in CSS pixels: the app lays itself out at this size. 16:10 is the app's natural
 * shape; every scene also plays in the tall ones (the app's picture is smaller there).
 */
export const VIEWPORTS = {
  '16:10': { w: 1280, h: 800, use: 'Mac App Store (2880 × 1800), site, README' },
  '16:9': { w: 1280, h: 720, use: 'YouTube, Microsoft Store and Mac App Store (1920 × 1080)' },
  '1:1': { w: 960, h: 960, use: 'Instagram, LinkedIn and X feeds' },
  '4:5': { w: 896, h: 1120, use: 'Instagram and Facebook feeds' },
  '9:16': { w: 720, h: 1280, use: 'TikTok, Reels, Shorts, Stories' },
};
/** The frame's short side in pixels; the app is drawn at the device scale that gives it. */
export const RESOLUTIONS = { '720p': 720, '1080p': 1080, '1440p': 1440, '1800p': 1800, '4K': 2160 };
export const LENGTHS = [15, 30, 45, 60, 90];
export const PLATFORMS = ['mac', 'windows'];

/** The device scale and the frame's pixels of a format at a resolution (even, as H.264 wants). */
export function pixels(format, res = '1080p') {
  const v = VIEWPORTS[format], scale = RESOLUTIONS[res] / Math.min(v.w, v.h);
  return { scale, w: 2 * Math.round((v.w * scale) / 2), h: 2 * Math.round((v.h * scale) / 2) };
}

/** Seconds. A pointer move, the pause on a control before pressing it, a press, a key, the hold after a scene. */
export const T = { move: 0.55, aim: 0.2, press: 0.1, after: 0.2, key: 0.35, hold: 0.7, fade: 0.35, rate: 15 };

/** The shape of a hand's movement, 0 to 1 (minimum jerk): it starts and stops with no jolt. */
export const ease = (p) => p * p * p * (10 + p * (6 * p - 15));
/** How long the pointer takes for a way of `px` pixels when the step gives it `max` s: a short one is quicker, then it rests. */
export const travel = (px, max) => Math.min(max, 0.28 + px / 1100);

/** A number in [0, 1) that is always the same for `k`: the irregular rhythm of the keys (as in the promo). */
export const jitter = (k) => { const x = Math.sin(k * 12.9898 + 4.1414) * 43758.5453; return x - Math.floor(x); };

/**
 * When each letter of a typed text is pressed, from the step's start (s): a human rhythm, `rate` letters per second
 * on average. Returns the times and the step's length.
 */
export function typingTimes(text, rate = T.rate) {
  const letters = graphemes(text), gaps = letters.map((_, k) => 0.55 + 0.9 * jitter(k));
  const scale = letters.length / rate / Math.max(1e-9, gaps.reduce((a, b) => a + b, 0));
  const at = [];
  gaps.reduce((t, g, k) => (at[k] = t, t + g * scale), 0.05);
  return { letters, at, dur: (at.at(-1) ?? 0) + 0.3 };
}

/** The parts of a step (s): `go` the pointer's move to its target, `press` when it presses (from the step's start). */
export function stepParts(s) {
  const go = ('click' in s && !s.click) ? 0 : s.go ?? T.move;
  if ('move' in s) return { go, len: go };
  if ('click' in s) return { go, press: go + T.aim, len: go + T.aim + T.press * (s.double ? 3 : 1) + (s.after ?? T.after) };
  if ('drag' in s) { const span = s.span ?? 0.8; return { go, press: go + T.aim, span, len: go + T.aim + span + (s.after ?? T.after) }; }
  if ('key' in s) return { len: s.len ?? T.key };
  if ('type' in s) return { len: typingTimes(s.type, s.rate).dur + (s.after ?? T.after) };
  if ('wait' in s) return { len: s.wait };
  if ('run' in s) return { len: s.len ?? 0 };
  throw new Error(`Unknown step ${JSON.stringify(s)}`);
}
export const stepLength = (s) => stepParts(s).len;

/**
 * The timeline of a list of scenes `[{ id, steps }]`: each scene's start and length (its steps, then a hold on its
 * result), and its steps' times. Same shape as the promo's (start, dur, enter, speech), so the studio and the music
 * read both. `enter`: 'cut' when the scene starts from another state (a short cross-fade), else 'none'.
 */
export function timeline({ scenes, fps = 30, length }) {
  let at = 0;
  const out = scenes.map((s, i) => {
    let t = 0;
    const steps = s.steps.map((st) => { const step = { ...st, at: t, dur: stepLength(st) }; t += step.dur; return step; });
    const lead = s.enter === 'cut' && i > 0 ? T.fade : 0;
    const scene = { id: s.id, start: at, dur: lead + t + (s.hold ?? T.hold), lead, enter: i === 0 ? 'none' : s.enter ?? 'none', needs: s.needs ?? null, speech: null, steps };
    at += scene.dur;
    return scene;
  });
  return { length: at, nominal: length, fps, frames: Math.round(at * fps), tempo: 1, scenes: out };
}

/**
 * The sound cues of a timeline: [seconds, effect, gain], with the promo's effects (promo/eleven.mjs SFX): a click per
 * press, typing, a tick per key, a soft whoosh at a cut.
 */
export function cues(plan) {
  const out = [];
  for (const s of plan.scenes) {
    const t0 = s.start + s.lead;
    if (s.enter === 'cut') out.push([s.start, 'whoosh', 0.25]);
    for (const st of s.steps) {
      const at = t0 + st.at;
      const p = stepParts(st);
      if ('click' in st) out.push([at + p.press, st.sound ?? 'click', 0.5]);
      else if ('drag' in st) out.push([at + p.press, 'click', 0.4], [at + p.press + p.span, st.sound ?? 'tick', 0.4]);
      else if ('key' in st) out.push([at, 'tick', 0.45]);
      else if ('type' in st) for (let t = 0.05; t < st.dur - 0.3; t += 1.05) out.push([at + t, 'type', 0.5]);
      if (st.cue) out.push([at + (st.cue[1] ?? st.dur), st.cue[0], st.cue[2] ?? 0.5]);
    }
  }
  return out.filter((c) => c[0] >= 0 && c[0] < plan.length).sort((a, b) => a[0] - b[0]);
}

/**
 * The output file's name, e.g. skitchcraft-app-fr-16x10-30s-dark.mp4 (with -4k, -60fps, -windows when they apply; a
 * custom cut has its scenes instead of the length: skitchcraft-app-fr-16x10-open+pdf-dark.mp4).
 */
export const fileName = ({ lang, format, length, theme, container = 'mp4', res = '1080p', fps = 30, platform = 'mac', scenes = '', zoom = true }) =>
  `skitchcraft-app-${lang}-${format.replace(':', 'x')}-${scenes ? scenes.split(',').join('+') : `${length}s`}-${theme}${platform === 'mac' ? '' : `-${platform}`}${res === '1080p' ? '' : `-${res.toLowerCase()}`}${+fps === 30 ? '' : `-${fps}fps`}${zoom ? '' : '-nozoom'}.${container}`;
