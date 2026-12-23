// The music: synthesised in the page, not sampled or downloaded, and rendered through an OfflineAudioContext, so it
// costs nothing, needs no licence and is the same in every export. It follows the timeline: the tonic under the
// intro, a new chord at each scene, a beat from the first feature on, a lift into the call to action, and the tonic
// again to close. The instruments are those of Voxal's promo score (its docs/promo.html), by the same author.
// No DOM here: Node imports MUSIC_VERSION from this file.

export const SR = 48000;
/** Bump when the score or the instruments change: the pipeline caches the music by its timeline and this. */
export const MUSIC_VERSION = 1;
export const BPM = 112;

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
/** D major, I–V–vi–IV, voiced for a soft pad; `bass` is the root an octave or two down. */
const TONIC = { bass: 38, pad: [50, 57, 61, 64, 66] }; // Dmaj9
const CHORDS = [
  { bass: 45, pad: [52, 57, 61, 64, 69] }, // A
  { bass: 47, pad: [50, 54, 59, 61, 66] }, // Bm(add9)
  { bass: 43, pad: [50, 55, 59, 62, 66] }, // Gmaj7
  TONIC,
];
const FINAL = { bass: 38, pad: [50, 57, 62, 66, 69, 73] }; // D6/9, wide

/** The instruments and the bus. The same nodes in the same order every time: the same sound every render. */
function synthKit(ac) {
  let seed = 0x9e3779b9;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const noise = ac.createBuffer(2, SR * 2, SR);
  for (let c = 0; c < 2; c++) { const d = noise.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = rand() * 2 - 1; }
  // a hall: decaying stereo noise, darker as it fades
  const ir = ac.createBuffer(2, Math.floor(SR * 2.6), SR);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < d.length; i++) {
      const x = i / d.length;
      lp += (rand() * 2 - 1 - lp) * (0.9 - 0.75 * x);
      d[i] = lp * Math.pow(1 - x, 2.4) * (i < 90 ? i / 90 : 1);
    }
  }

  // sources -> (duck) -> master -> glue compressor -> out, with a reverb send
  const out = ac.createGain();
  out.gain.value = 0.7;
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -16; comp.knee.value = 8; comp.ratio.value = 3.2; comp.attack.value = 0.006; comp.release.value = 0.2;
  const master = ac.createGain();
  master.connect(comp); comp.connect(out); out.connect(ac.destination);
  const verb = ac.createConvolver();
  verb.normalize = true;
  verb.buffer = ir;
  const send = ac.createGain();
  send.connect(verb);
  const ret = ac.createGain();
  ret.gain.value = 0.3;
  verb.connect(ret); ret.connect(master);
  const duck = ac.createGain(); // the pad and the bass breathe with the kick
  duck.connect(master);
  const duckSend = ac.createGain(); duckSend.gain.value = 0.5; duck.connect(duckSend); duckSend.connect(send);

  const env = (g, t, peak, a, d) => {
    g.gain.setValueAtTime(0.0001, Math.max(0, t));
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  };
  const panner = (p, dest) => {
    if (!p) return dest;
    const n = ac.createStereoPanner(); n.pan.value = p; n.connect(dest); return n;
  };
  const route = (node, dest, wet) => {
    node.connect(dest);
    if (wet) { const w = ac.createGain(); w.gain.value = wet; node.connect(w); w.connect(send); }
  };

  function tone(t, f, dur, o = {}) {
    const osc = ac.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(f, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + (o.glide || dur));
    const g = ac.createGain();
    env(g, t, o.gain ?? 0.2, o.a ?? 0.004, dur);
    let n = osc;
    if (o.lp) { const f2 = ac.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = o.lp; osc.connect(f2); n = f2; }
    n.connect(g);
    route(g, panner(o.pan, o.dest || master), o.wet);
    osc.start(t); osc.stop(t + (o.a ?? 0.004) + dur + 0.05);
  }
  function hiss(t, dur, o = {}) {
    const src = ac.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    const f = ac.createBiquadFilter();
    f.type = o.type || 'bandpass';
    f.frequency.setValueAtTime(o.f || 2000, t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + dur);
    f.Q.value = o.q ?? 0.8;
    const g = ac.createGain();
    if (o.swell) {
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(o.gain ?? 0.1, t + dur * o.swell);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    } else env(g, t, o.gain ?? 0.1, o.a ?? 0.002, dur);
    src.connect(f); f.connect(g);
    route(g, panner(o.pan, o.dest || master), o.wet);
    src.start(t, (t * 0.37) % 1.5); src.stop(t + dur + 0.05);
  }
  function kick(t, k = 1) {
    tone(t, 150, 0.42, { to: 44, glide: 0.13, gain: 0.62 * k, a: 0.002 });
    hiss(t, 0.012, { type: 'highpass', f: 2500, gain: 0.12 * k });
    duck.gain.setTargetAtTime(0.45, t, 0.004);
    duck.gain.setTargetAtTime(1, t + 0.05, 0.1);
  }
  const boom = (t, k = 1) => { tone(t, 58, 1.8, { to: 36, glide: 1.4, gain: 0.5 * k, a: 0.003 }); hiss(t, 1.6, { type: 'highpass', f: 4000, gain: 0.06 * k, wet: 0.9 }); };
  const hat = (t, k = 1, pan = 0.2) => hiss(t, 0.045, { type: 'highpass', f: 8200, q: 0.5, gain: 0.07 * k, pan });
  function clap(t, k = 1) {
    for (let i = 0; i < 3; i++) hiss(t + i * 0.009, 0.1 + i * 0.03, { f: 1500, q: 0.9, gain: 0.11 * k, wet: 0.35 });
    tone(t, 210, 0.09, { to: 160, gain: 0.06 * k });
  }
  function pluck(t, f, k = 1, pan = 0) {
    tone(t, f, 0.5, { type: 'triangle', gain: 0.09 * k, lp: 3600, pan, wet: 0.45 });
    tone(t, f * 2, 0.22, { gain: 0.03 * k, pan, wet: 0.45 });
  }
  function bell(t, f, k = 1, pan = 0) {
    tone(t, f, 1.9, { gain: 0.08 * k, pan, wet: 0.6 });
    tone(t, f * 2.76, 0.9, { gain: 0.026 * k, pan, wet: 0.6 });
    tone(t, f * 5.4, 0.35, { gain: 0.01 * k, pan, wet: 0.6 });
  }
  const riser = (t0, t1, k = 1) => hiss(t0, t1 - t0, { f: 300, to: 6000, q: 1.4, gain: 0.11 * k, swell: 0.97, wet: 0.5 });
  function pad(t0, t1, freqs, k = 1, cutoff = 1400) {
    for (const f of freqs) {
      for (const det of [-7, 7]) {
        const o = ac.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.detune.value = det;
        const lp = ac.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(cutoff * 0.55, t0);
        lp.frequency.linearRampToValueAtTime(cutoff, t0 + (t1 - t0) * 0.6);
        lp.Q.value = 0.4;
        const g = ac.createGain();
        const peak = (0.017 * k) / Math.sqrt(freqs.length / 5);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(peak, t0 + 0.6);
        g.gain.setValueAtTime(peak, Math.max(t0 + 0.6, t1 - 0.3));
        g.gain.linearRampToValueAtTime(0.0001, t1 + 0.7);
        o.connect(lp); lp.connect(g);
        g.connect(panner(det < 0 ? -0.35 : 0.35, duck));
        o.start(t0); o.stop(t1 + 0.8);
      }
    }
  }
  function bass(t0, t1, f, k = 1) {
    const o = ac.createOscillator();
    o.type = 'triangle';
    o.frequency.value = f;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 320;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.15 * k, t0 + 0.06);
    g.gain.setValueAtTime(0.15 * k, Math.max(t0 + 0.06, t1 - 0.15));
    g.gain.linearRampToValueAtTime(0.0001, t1);
    o.connect(lp); lp.connect(g); g.connect(duck);
    o.start(t0); o.stop(t1 + 0.1);
  }
  return { tone, hiss, kick, boom, hat, clap, pluck, bell, riser, pad, bass };
}

/** The score of a timeline (lib/../plan.js timeline()): sections are the scenes, the beat a 112 BPM grid. */
function score(K, plan) {
  const { kick, boom, hat, clap, pluck, bell, riser, pad, bass, hiss } = K;
  const { scenes, length } = plan;
  const beat = 60 / BPM, last = scenes.length - 1;
  const outroAt = scenes[last].start, grooveAt = scenes.length > 2 ? scenes[1].start : length;
  const sections = scenes.map((s, i) => ({
    t0: s.start, t1: i < last ? scenes[i + 1].start : length,
    chord: i === 0 ? TONIC : i === last ? FINAL : CHORDS[(i - 1) % CHORDS.length],
  }));

  // harmony: one chord per scene, the bass from the first feature on
  sections.forEach(({ t0, t1, chord }, i) => {
    pad(Math.max(0, t0 - 0.15), t1, chord.pad.map(hz), i === last ? 1.15 : 1, i === 0 ? 1000 : 1300 + 120 * (i % 4));
    if (i > 0) bass(t0, Math.min(t1, length - 0.2), hz(chord.bass), i === last ? 1.1 : 0.9);
  });

  // an arpeggio of the chord in eighths, all along: it keeps the air moving under the voice
  const PATTERN = [0, 2, 4, 1, 3, 2, 4, 3];
  for (let n = 0, t = 0.35; t < outroAt; n++, t = 0.35 + n * (beat / 2)) {
    const sec = sections.find((s) => t >= s.t0 && t < s.t1);
    const notes = sec.chord.pad.map((m) => hz(m + 12));
    pluck(t, notes[PATTERN[n % PATTERN.length] % notes.length], t < grooveAt ? 0.32 : 0.4, n % 2 ? 0.3 : -0.3);
  }

  // the beat: from the first feature to just before the call to action, lighter in the first scenes, fuller after
  const full = scenes.length > 4 ? scenes[3].start : grooveAt;
  for (let n = 0, t = grooveAt; t < outroAt - beat * 0.6; n++, t = grooveAt + n * beat) {
    const fullOn = t >= full;
    if (fullOn || n % 2 === 0) kick(t, fullOn ? 0.62 : 0.5);
    hat(t + beat / 2, fullOn ? 0.85 : 0.6, n % 2 ? 0.25 : -0.25);
    if (fullOn && n % 2 === 1) clap(t, 0.55);
    if (fullOn && n % 4 === 3) hat(t + beat * 0.75, 0.4, 0.4);
  }

  // the opening: a shimmer and a little run up the chord as the title lands
  hiss(0, 1.0, { f: 900, to: 3200, q: 2, gain: 0.03, swell: 0.95, wet: 0.6 });
  [62, 66, 69, 73, 74].forEach((m, i) => pluck(0.12 + i * 0.09, hz(m + 12), 0.7 - i * 0.06, i % 2 ? 0.3 : -0.3));
  bell(0.12, hz(81), 0.6, -0.2);
  // a bell on each new scene's chord
  sections.slice(1, last).forEach(({ t0, chord }, i) => bell(t0, hz(chord.pad.at(-1) + 12), 0.45, i % 2 ? 0.25 : -0.25));

  // the lift into the call to action, then the landing on the tonic, which rings to the end
  riser(Math.max(0, outroAt - 1.3), outroAt, 0.8);
  kick(outroAt, 1); boom(outroAt, 0.9);
  hiss(outroAt, 2.2, { type: 'highpass', f: 5000, gain: 0.06, wet: 1 });
  FINAL.pad.slice(1).forEach((m, i) => bell(outroAt + 0.05 + i * 0.09, hz(m + 12), 0.8 - i * 0.1, (i - 2) * 0.22));
  for (let n = 0; n < 4; n++) pluck(outroAt + 1.2 + n * beat, hz(FINAL.pad[(n * 2) % FINAL.pad.length] + 12), 0.35 - n * 0.06, n % 2 ? 0.3 : -0.3);
}

const SLICE = 1; // s
/** The music of a timeline as a 16-bit stereo WAV file's bytes. */
export async function renderMusic(plan) {
  const ac = new OfflineAudioContext(2, Math.ceil((plan.length + 0.5) * SR), SR);
  // the notes are made a slice at a time, shortly before they sound: with a whole video's notes connected from the
  // start, the browser walks through all of them for every instant (a 90 s video took over a minute)
  const K = synthKit(ac), notes = [];
  score(Object.fromEntries(Object.entries(K).map(([name, play]) => [name, (...a) => notes.push([a[0], play, a])])), plan);
  const make = (until) => { for (let i = 0; i < notes.length;) { if (notes[i][0] >= until) { i++; continue; } const [[, play, a]] = notes.splice(i, 1); play(...a); } };
  make(2 * SLICE);
  for (let t = SLICE; t < plan.length; t += SLICE) ac.suspend(t).then(() => { make(t + 2 * SLICE); ac.resume(); });
  return wav(await ac.startRendering());
}

function wav(buf) {
  const n = buf.length, ch = [buf.getChannelData(0), buf.getChannelData(1)];
  const bytes = new Uint8Array(44 + n * 4), v = new DataView(bytes.buffer);
  const str = (at, s) => { for (let i = 0; i < s.length; i++) bytes[at + i] = s.charCodeAt(i); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, SR, true);
  v.setUint32(28, SR * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 4, true);
  for (let i = 0, at = 44; i < n; i++) for (let c = 0; c < 2; c++, at += 2) v.setInt16(at, Math.max(-1, Math.min(1, ch[c][i])) * 32767, true);
  return bytes;
}

/** A slice of bytes as base64 (the renderer fetches the WAV in pieces). */
export function base64(bytes, at, size) {
  const part = bytes.subarray(at, at + size);
  let s = '';
  for (let i = 0; i < part.length; i += 0x8000) s += String.fromCharCode.apply(null, part.subarray(i, i + 0x8000));
  return btoa(s);
}
