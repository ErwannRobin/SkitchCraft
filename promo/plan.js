// The promo video's storyboards and timeline: plain data and arithmetic, shared by the page (index.html, main.js) and
// the renderer (render.mjs). No DOM and no Node APIs here.

/** Output frames, in CSS pixels at scale 1. The short side is always 1080, so the scenes are drawn in one unit. */
export const FORMATS = {
  '16:9': { w: 1920, h: 1080, use: 'YouTube, websites, LinkedIn, X' },
  '9:16': { w: 1080, h: 1920, use: 'TikTok, Reels, Shorts, Stories' },
  '1:1': { w: 1080, h: 1080, use: 'Instagram, LinkedIn and X feeds' },
  '4:5': { w: 1080, h: 1350, use: 'Instagram and Facebook feeds' },
};
export const LENGTHS = [15, 20, 30, 45, 60, 90];
/** Pixel density over the formats above: the label names the short side. */
export const RESOLUTIONS = { '720p': 2 / 3, '1080p': 1, '1440p': 4 / 3, '4K': 2 };
export const FPS = [24, 25, 30, 50, 60];
export const QUALITIES = ['draft', 'standard', 'high', 'master'];
export const CONTAINER_NAMES = { mp4: 'MP4 (H.264, AAC)', webm: 'WebM (VP9, Opus)', mov: 'MOV (ProRes 422, for editing)' };
/** What each container is good and bad at, for the studio's hint. */
export const CONTAINER_NOTES = {
  mp4: {
    pros: ['Plays everywhere: every social platform, browser, phone and video editor', 'Small file, quick to upload'],
    cons: ['Lossy: each new edit and export loses a little more detail'],
  },
  webm: {
    pros: ['About half the size of an MP4 of the same quality', 'Open, royalty-free codecs: good for a website’s own player'],
    cons: ['Refused by some platforms (Instagram, LinkedIn…) and older iPhones', 'Slower to encode'],
  },
  mov: {
    pros: ['ProRes, nearly lossless: the best start for editing (Final Cut, Premiere, DaVinci Resolve)', 'Smooth to scrub and cut'],
    cons: ['Huge: about 40 times an MP4', 'Not for uploading, and browsers do not play it'],
  },
};
/**
 * Quality presets: JPEG quality of the frames, and the encoder's settings per container (x264 CRF and preset, VP9
 * CRF, ProRes profile: 1 LT, 2 standard, 3 HQ).
 */
export const QUALITY = {
  draft: { jpeg: 80, crf: 28, preset: 'veryfast', vp9: 40, prores: 1 },
  standard: { jpeg: 88, crf: 23, preset: 'medium', vp9: 34, prores: 2 },
  high: { jpeg: 93, crf: 18, preset: 'slow', vp9: 30, prores: 3 },
  master: { jpeg: 98, crf: 12, preset: 'slow', vp9: 22, prores: 3 },
};
/** A format's pixels at a resolution. */
export const pixels = (format, res = '1080p') => ({ w: Math.round(FORMATS[format].w * RESOLUTIONS[res]), h: Math.round(FORMATS[format].h * RESOLUTIONS[res]) });

/**
 * The size of an export, estimated (bytes): `{ bytes, low, high }`, `low`–`high` being the likely range, as the size
 * of H.264 and VP9 depends on the picture (the dark theme and the busier scenes weigh more). `seconds`: the video's
 * length, cover included. Measured on 1080p exports at the high quality: H.264 4.4 to 8.8 Mb/s at 60 fps, VP9 about
 * half of it, ProRes HQ 2.8 bits per pixel.
 */
export function estimateSize({ format, res = '1080p', fps = 30, quality = 'high', container = 'mp4', seconds }) {
  const { w, h } = pixels(format, res), q = QUALITY[quality];
  const ref = 1920 * 1080;
  // the bigger the frame and the higher the frame rate, the less each pixel costs (the encoder finds more to reuse)
  const scale = (w * h / ref) ** 0.85 * (fps / 30) ** 0.6;
  const video = {
    mp4: () => 4.4e6 * scale * 2 ** ((18 - q.crf) / 6),
    webm: () => 2.4e6 * scale * 2 ** ((30 - q.vp9) / 8),
    mov: () => ({ 1: 1.3, 2: 1.88, 3: 2.81 })[q.prores] * w * h * fps,
  }[container]();
  const audio = { mp4: 192e3, webm: 160e3, mov: 1536e3 }[container];
  const bytes = ((video + audio) * seconds) / 8, spread = container === 'mov' ? 0.15 : 0.35;
  return { bytes, low: bytes * (1 - spread), high: bytes * (1 + spread) };
}

/** A size for people: 850 KB, 12 MB, 1.4 GB. */
export function formatSize(bytes) {
  const units = ['KB', 'MB', 'GB'];
  let v = bytes / 1000, i = 0;
  while (v >= 1000 && i < units.length - 1) { v /= 1000; i++; }
  return `${v < 10 ? +v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

export const THEMES = ['light', 'dark'];
/** The closing call to action: a free download (the public beta), or the old "join the beta" of the private beta. */
export const CTAS = ['beta', 'download'];

/** Marks an English text that is translated later (promo/locales). */
const key = (s) => s;

/**
 * The scenes. `min`: the shortest time the scene needs on screen (s); `weight`: its share of the spare time;
 * `vo`: its voice-over lines, short and long (the outro's depend on the call to action).
 */
export const SCENES = {
  intro: { min: 2.4, weight: 0.5, vo: { s: key('Explain anything with a picture.'), l: key('Need to show someone something? Show them.') } },
  capture: { min: 3.2, weight: 1.2, vo: { s: key('Capture your screen.'), l: key('Capture a region, a window or the whole screen.') } },
  annotate: { min: 4.2, weight: 1.6, vo: { s: key('Drop an arrow, add a note.'), l: key('Drop an arrow, add a note, number the steps.') } },
  redact: { min: 3.0, weight: 1.0, vo: { s: key('Hide what’s private.'), l: key('Hide names and keys in one drag.') } },
  share: { min: 3.2, weight: 1.1, vo: { s: key('Drag it into any app.'), l: key('Then drag it into your chat, e-mail or ticket.') } },
  pdf: { min: 3.4, weight: 1.1, vo: { s: key('Mark up PDFs.'), l: key('Mark up PDFs, and even fix a typo in the text.') } },
  record: { min: 3.4, weight: 1.1, vo: { s: key('Record your screen, too.'), l: key('Record your screen, your voice and your face.') } },
  viewer: { min: 3.0, weight: 1.0, vo: { l: key('Browse whole folders and compare pictures side by side.') } },
  keyboard: { min: 3.0, weight: 0.9, vo: { l: key('Every action is one shortcut away.') } },
  speed: { min: 3.0, weight: 0.9, vo: { l: key('It opens in a blink, even on huge pictures.') } },
  free: { min: 3.0, weight: 0.9, vo: { l: key('No account, no upload. Free and open source.') } },
  platforms: { min: 3.0, weight: 0.9, vo: { s: key('On macOS, Windows and Linux.'), l: key('On macOS, Windows and Linux, in {count} languages.') } },
  // the optional typing demo (storyboard's `typing`): no line, and its time is added to the video's length
  typing: { min: 1.8, weight: 0, vo: {} },
  outro: { min: 3.6, weight: 1.0, vo: { beta: key('SkitchCraft. Join the beta at skitchcraft.com.'), download: key('SkitchCraft. Free, at skitchcraft.com.') } },
};

/** The scenes of each length, with their voice-over line (s: short, l: long). */
export const STORYBOARDS = {
  15: 'intro:s annotate:s share:s outro',
  20: 'intro:s capture:s annotate:s share:s outro',
  30: 'intro:s capture:l annotate:l redact:s share:s platforms:s outro',
  45: 'intro:l capture:l annotate:l redact:l share:l pdf:s record:s platforms:l outro',
  60: 'intro:l capture:l annotate:l redact:l share:l pdf:l record:l viewer:l free:l platforms:l outro',
  90: 'intro:l capture:l annotate:l redact:l share:l pdf:l record:l viewer:l keyboard:l speed:l free:l platforms:l outro',
};

/** Seconds: the overlap of two scenes at a cut; the silence before and after a line; the most a line is sped up. */
export const TRANSITION = 0.4;
export const LEAD = 0.4;
export const TAIL = 0.45;
export const OUTRO_TAIL = 1.2;
export const MAX_TEMPO = 1.25;
/** The least the pauses around the lines may shrink to, when the lines are too long even sped up. */
export const MIN_PAUSE = 0.35;
/**
 * The most a scene lingers after its line, per unit of its weight (s): past that, silence drags. When the lines leave
 * more room than that, the video ends before its nominal length (a "90 s" video may last 75 s).
 */
export const HOLD = 1.4;
/**
 * Lengths with a brisker pace: `hold` replaces HOLD, and `min` scales each scene's shortest time (the scenes stretch
 * their animations to the time they get, so they only play faster). The 90 s video has all 13 scenes, so it is kept
 * tight: about a minute instead of 73 s.
 */
export const PACE = { 90: { hold: 0.35, min: 0.8 } };

/**
 * The typing demo: the app's window alone, where a text of yours is typed letter by letter. Seconds: when the first
 * letter is typed, and how long the text stays after the last one; `rate`: letters per second; `max`: the longest text.
 */
export const TYPING = { start: 0.8, hold: 0.8, rate: 22, max: 140 };
/** A text's letters (graphemes: an emoji or an accented letter is one). */
export const graphemes = (s, lang = 'en') => [...new Intl.Segmenter(lang, { granularity: 'grapheme' }).segment(s)].map((g) => g.segment);
/** The typing demo's text, cleaned: one line, no control characters, at most TYPING.max letters. */
export const typingText = (s) => graphemes(String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, TYPING.max).join('');
/** How long the typing demo lasts (s). */
export const typingLength = (text) => Math.max(SCENES.typing.min, TYPING.start + graphemes(text).length / TYPING.rate + TYPING.hold);

/**
 * The scenes of a storyboard, with the English text of their line (`{count}` filled in). `typing`: a text to type in
 * the app first (the typing demo, right after the intro); none without one.
 */
export function storyboard(length, { cta = 'download', languages = 20, typing = '' } = {}) {
  const board = STORYBOARDS[length];
  if (!board) throw new Error(`No storyboard for ${length}s: use one of ${LENGTHS.join(', ')}`);
  const scenes = board.split(' ').map((entry) => {
    const [id, variant = cta] = entry.split(':');
    const scene = SCENES[id];
    const line = id === 'outro' ? scene.vo[cta] : scene.vo[variant];
    if (!line) throw new Error(`Scene ${id} has no "${variant}" line`);
    return { id, variant, line };
  });
  const text = typingText(typing);
  if (text) {
    const at = scenes.findIndex((s) => s.id === 'intro') + 1;
    scenes.splice(at, 0, { id: 'typing', variant: '', line: '', text, min: typingLength(text), extra: true });
  }
  return scenes;
}

/** Numbers as the language writes them: Bengali digits in Bengali, Western digits elsewhere (as on the site). */
export const num = (n, lang) => new Intl.NumberFormat(lang === 'bn' ? 'bn' : 'en').format(n);

/** Fills `{name}` placeholders. */
export const fill = (s, vars = {}) => Object.entries(vars).reduce((out, [k, v]) => out.split(`{${k}}`).join(String(v)), s);

/** A rough length of a spoken line (s), for the preview when the real voice-over is not there. */
export function estimateSpeech(text, lang = 'en') {
  const perSecond = { zh: 4.4, ja: 6, ko: 6.5, th: 10 }[lang] ?? 14;
  return 0.2 + [...text].length / perSecond;
}

/**
 * Places the scenes on at most `length` seconds, plus the time of the `extra` scenes (the typing demo), which have no
 * line and last their `min`. `speech[i]` is the length of scene i's spoken line (s), or 0 without
 * voice. Every scene gets at least its `min` and room for its line; the spare time is shared by weight, up to HOLD per
 * unit of weight, so the video may end early. When the lines do not fit, they are all sped up by the same tempo (at
 * most MAX_TEMPO), then the pauses around them shrink (down to MIN_PAUSE of their length); beyond that this throws.
 * The plan's `length` is the video's real length.
 */
export function timeline({ length, scenes, speech = [], fps = 30 }) {
  const pace = PACE[length] ?? { hold: HOLD, min: 1 };
  const minOf = (s) => s.min ?? SCENES[s.id].min * (s.extra ? 1 : pace.min);
  length += scenes.reduce((n, s) => n + (s.extra ? minOf(s) : 0), 0);
  const tails = scenes.map((s) => (s.id === 'outro' ? OUTRO_TAIL : TAIL));
  const need = (tempo, pause = 1) => scenes.map((s, i) => Math.max(minOf(s), speech[i] ? speech[i] / tempo + (LEAD + tails[i]) * pause : 0));
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const solve = (lo, hi, fits) => { for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; } return hi; };

  let tempo = 1, pause = 1;
  if (sum(need(1)) > length) {
    if (sum(need(MAX_TEMPO)) <= length) tempo = solve(1, MAX_TEMPO, (x) => sum(need(x)) <= length);
    else {
      tempo = MAX_TEMPO;
      if (sum(need(MAX_TEMPO, MIN_PAUSE)) > length) {
        const over = sum(need(MAX_TEMPO, MIN_PAUSE)) - length;
        throw new Error(`The voice-over does not fit in ${length}s (${Math.max(0.1, over).toFixed(1)}s too long even at ${MAX_TEMPO}× speed): use a longer video or shorter lines.`);
      }
      // the pauses shrink: the less, the better
      pause = 1 - solve(0, 1 - MIN_PAUSE, (x) => sum(need(MAX_TEMPO, 1 - x)) <= length);
    }
  }
  const base = need(tempo, pause), spare = Math.max(0, length - sum(base));
  const weights = scenes.map((s) => SCENES[s.id].weight), wsum = sum(weights);
  // the spare time by weight, each scene's share capped at HOLD per unit of weight
  const share = Math.min(spare / wsum, pace.hold);
  const total = Math.min(length, sum(base) + share * wsum);
  let at = 0;
  const out = scenes.map((s, i) => {
    const dur = base[i] + share * weights[i];
    const scene = { ...s, start: at, dur, enter: transitionInto(scenes, i), speech: speech[i] ? { start: at + LEAD * pause, dur: speech[i] / tempo } : null };
    at += dur;
    return scene;
  });
  out[out.length - 1].dur += total - at; // rounding
  return { length: total, fps, frames: Math.round(total * fps), tempo, scenes: out };
}

/** How a scene comes in: a pink swipe after the intro and before the outro, a soft push elsewhere. */
function transitionInto(scenes, i) {
  if (i === 0) return 'none';
  return scenes[i - 1].id === 'intro' || scenes[i].id === 'outro' ? 'swipe' : 'push';
}

/** The output file's name, e.g. skitchcraft-fr-9x16-30s-dark.mp4 (with -4k, -60fps, -subs when they apply). */
export const fileName = ({ lang, format, length, theme, container = 'mp4', res = '1080p', fps = 30, subs = false, typing = '' }) =>
  `skitchcraft-${lang}-${format.replace(':', 'x')}-${length}s-${theme}${typing ? '-typing' : ''}${res === '1080p' ? '' : `-${res.toLowerCase()}`}${+fps === 30 ? '' : `-${fps}fps`}${subs ? '-subs' : ''}.${container}`;

/**
 * The cover: a still shown for COVER seconds before the video starts, so the platforms that preview a video with its
 * first frame (X) show a telling one. `cover` is 'end' (the last frame, the call to action: the default), 'none', or
 * a time on the timeline (s).
 */
export const COVER = 1;
export const COVERS = ['end', 'none'];

/** The frame the cover shows (its index on the timeline), or null without a cover. */
export function coverFrame(plan, cover = 'end') {
  if (cover === 'none' || cover === null || cover === undefined) return null;
  const last = Math.max(0, plan.frames - 1);
  return cover === 'end' ? last : Math.max(0, Math.min(last, Math.round(+cover * plan.fps)));
}

/** How many frames the cover lasts. */
export const coverFrames = (fps) => Math.round(COVER * fps);

/** An SRT time stamp, e.g. 00:01:02,345. */
const stamp = (s) => {
  const ms = Math.round(Math.max(0, s) * 1000), h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, sec = Math.floor(ms / 1000) % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`;
};

/**
 * The subtitles of a timeline (SRT): each line while it is spoken, or, without voice-over, while its scene is on.
 * `offset`: seconds before the timeline starts in the video (the cover).
 */
export function subtitles(plan, lines, offset = 0) {
  // scenes without a line (the typing demo) have no subtitle
  return plan.scenes.flatMap((s, i) => (lines[i] ? [[s, lines[i]]] : [])).map(([s, line], k) => {
    const [from, to] = s.speech ? [s.speech.start, s.speech.start + s.speech.dur] : [s.start + LEAD, s.start + s.dur - (s.id === 'outro' ? OUTRO_TAIL : TAIL)];
    return `${k + 1}\n${stamp(offset + from)} --> ${stamp(offset + Math.max(from + 0.5, to))}\n${line}\n`;
  }).join('\n');
}
