// ffmpeg: the sound mix and the final encode.
import { spawn } from 'node:child_process';

/** Runs ffmpeg; rejects with the end of its output on failure. */
export function ffmpeg(args, { quiet = true, signal } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', ['-hide_banner', '-y', ...(quiet ? ['-loglevel', 'error'] : []), ...args], { stdio: ['ignore', 'ignore', 'pipe'], signal });
    let err = '';
    p.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    p.on('error', (e) => reject(e.name === 'AbortError' ? e : new Error(`ffmpeg not found (${e.message}): install it, e.g. brew install ffmpeg`)));
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg failed (${code}): ${err}`))));
  });
}

/** Length of a media file, in seconds. */
export function duration(file) {
  return new Promise((resolve, reject) => {
    const p = spawn('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 && +out > 0 ? resolve(+out) : reject(new Error(`ffprobe could not read ${file}`))));
  });
}

/**
 * Mixes the soundtrack of `length` seconds into `out` (WAV): the voice lines at their times (sped up by `tempo`),
 * the sound effects at their cues, and the music under them, ducked while the voice speaks. Loudness is set for
 * social platforms (-14 LUFS).
 */
export async function mix({ length, voices = [], tempo = 1, effects = [], music = null, out }) {
  const inputs = [], chains = [];
  const add = (file) => { inputs.push('-i', file); return inputs.length / 2 - 1; };
  const ms = (s) => Math.max(0, Math.round(s * 1000));
  const voiceLabels = voices.map((v, i) => {
    const k = add(v.file);
    chains.push(`[${k}]${tempo > 1.001 ? `atempo=${tempo.toFixed(4)},` : ''}adelay=${ms(v.start)}:all=1[v${i}]`);
    return `[v${i}]`;
  });
  const fxLabels = effects.map((e, i) => {
    const k = add(e.file);
    chains.push(`[${k}]volume=${(0.55 * e.gain).toFixed(3)},adelay=${ms(e.at)}:all=1[f${i}]`);
    return `[f${i}]`;
  });
  const parts = [];
  // a silent bed sets the length, so the mix exists even with nothing in it
  chains.push(`anullsrc=r=48000:cl=stereo,atrim=0:${length}[bed]`);
  parts.push('[bed]');
  if (voiceLabels.length) {
    chains.push(`${voiceLabels.join('')}amix=inputs=${voiceLabels.length}:normalize=0:duration=longest,volume=1.1[voice]`);
    chains.push(music ? '[voice]asplit=2[vo][key]' : '[voice]anull[vo]');
    parts.push('[vo]');
  }
  if (fxLabels.length) {
    chains.push(`${fxLabels.join('')}amix=inputs=${fxLabels.length}:normalize=0:duration=longest[fx]`);
    parts.push('[fx]');
  }
  if (music) {
    const k = add(music);
    chains.push(`[${k}]atrim=0:${length},afade=t=in:d=0.4,afade=t=out:st=${Math.max(0, length - 2).toFixed(2)}:d=2,volume=${voiceLabels.length ? 0.42 : 0.6}[mus]`);
    if (voiceLabels.length) { chains.push('[mus][key]sidechaincompress=threshold=0.02:ratio=6:attack=30:release=400[bgm]'); parts.push('[bgm]'); } else parts.push('[mus]');
  }
  chains.push(`${parts.join('')}amix=inputs=${parts.length}:normalize=0:duration=first,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000,alimiter=limit=0.95,atrim=0:${length}[out]`);
  await ffmpeg([...inputs, '-filter_complex', chains.join(';'), '-map', '[out]', '-ac', '2', '-ar', '48000', out]);
}

/** Quality presets: JPEG quality of the frames, and the encoder's settings per container. */
export const QUALITY = {
  draft: { jpeg: 80, crf: 28, preset: 'veryfast', vp9: 40, prores: 1 },
  standard: { jpeg: 88, crf: 23, preset: 'medium', vp9: 34, prores: 2 },
  high: { jpeg: 93, crf: 18, preset: 'slow', vp9: 30, prores: 3 },
  master: { jpeg: 98, crf: 12, preset: 'slow', vp9: 22, prores: 3 },
};

/** The video codecs per container: H.264 + AAC (mp4), VP9 + Opus (webm), ProRes 422 + PCM (mov, for editing). */
export const CONTAINERS = {
  mp4: (q) => ['-c:v', 'libx264', '-preset', q.preset, '-crf', String(q.crf), '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-movflags', '+faststart', '-c:a', 'aac', '-b:a', '192k'],
  webm: (q) => ['-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', String(q.vp9), '-row-mt', '1', '-deadline', 'good', '-cpu-used', '2', '-pix_fmt', 'yuv420p', '-c:a', 'libopus', '-b:a', '160k'],
  mov: (q) => ['-c:v', 'prores_ks', '-profile:v', String(q.prores), '-pix_fmt', 'yuv422p10le', '-c:a', 'pcm_s16le'],
};

/** Frames (JPEG sequence) + soundtrack -> the video. `delay`: seconds of silence before the soundtrack (the cover). */
export function encode({ frames, fps, audio, delay = 0, container, quality = 'high', out, signal }) {
  const late = delay > 0 ? ['-af', `adelay=${Math.round(delay * 1000)}:all=1`] : [];
  return ffmpeg(['-framerate', String(fps), '-i', frames, '-i', audio, ...late, ...CONTAINERS[container](QUALITY[quality]), '-r', String(fps), '-shortest', out], { signal });
}
