// ElevenLabs: the voice-over (text to speech), the sound effects and the music. Every result is cached in
// promo/.cache/ under a hash of its request, so a line, an effect or a track is paid for once.
// Needs ELEVENLABS_API_KEY; the voice is ELEVENLABS_VOICE_ID or --voice-id.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { duration, ffmpeg } from './media.mjs';

/** "George", a premade voice every account has. */
export const DEFAULT_VOICE = 'JBFqnCBsd6RMkjVDRZzb';
/** Languages of eleven_multilingual_v2, the steadiest narrator; the others (Bengali, Thai, Vietnamese) need eleven_v3. */
const MULTILINGUAL_V2 = new Set(['en', 'zh', 'es', 'hi', 'ar', 'pt', 'ru', 'ja', 'de', 'fr', 'ko', 'it', 'tr', 'id', 'pl', 'nl', 'uk']);
export const modelFor = (lang) => (MULTILINGUAL_V2.has(lang) ? 'eleven_multilingual_v2' : 'eleven_v3');

/** The effects the scenes cue (main.js cues()), with what to ask for and how long. */
export const SFX = {
  whoosh: ['Soft airy whoosh, quick clean UI transition, no music', 0.8],
  swipe: ['Fast bright swoosh sweeping across the screen, punchy modern motion graphics transition', 0.9],
  pop: ['Soft bubbly pop of a small UI element appearing, friendly', 0.5],
  click: ['Single crisp mouse click, close', 0.5],
  tick: ['Tiny soft UI tick, very short and subtle', 0.5],
  shutter: ['Camera shutter of a screenshot, crisp and short', 0.6],
  type: ['Quick light typing of five keys on a laptop keyboard', 1.2],
  pen: ['Felt-tip marker drawing one quick stroke on paper', 0.7],
  stamp: ['Rubber stamp pressed on paper, short thump', 0.5],
  drop: ['Soft whoosh ending in a gentle thud, a picture dropped into a chat', 0.8],
  chime: ['Bright warm success chime, short logo sting, clean', 2],
};
export const MUSIC_PROMPT = 'Uplifting modern minimal electronic music for a software product video: light plucked synths, soft claps, warm bass, 118 BPM, bright and friendly, clean mix, no vocals, gentle build and a clear short ending.';

export class ElevenLabs {
  constructor({ key = process.env.ELEVENLABS_API_KEY, cache, api = 'https://api.elevenlabs.io/v1' }) {
    this.key = key;
    this.api = api;
    this.cache = cache;
    mkdirSync(cache, { recursive: true });
  }

  /**
   * The cached file for a request, made by `make(path)` when missing (only then is the API called). `offline`:
   * never call the API; null when the file is not cached.
   */
  async cached(kind, request, ext, make, { offline = false } = {}) {
    const hash = createHash('sha256').update(JSON.stringify([kind, request])).digest('hex').slice(0, 24);
    const file = join(this.cache, `${kind}-${hash}.${ext}`);
    if (!existsSync(file)) {
      if (offline) return null;
      if (!this.key) throw new Error(`ELEVENLABS_API_KEY is not set and ${kind} "${String(request.text ?? request.prompt).slice(0, 60)}" is not cached`);
      await make(file);
    }
    return file;
  }

  async post(path, body, query = 'output_format=mp3_44100_128') {
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(`${this.api}${path}?${query}`, { method: 'POST', headers: { 'xi-api-key': this.key, 'content-type': 'application/json', accept: 'audio/mpeg' }, body: JSON.stringify(body) });
      if (res.ok) return Buffer.from(await res.arrayBuffer());
      const text = (await res.text()).slice(0, 400);
      if ((res.status === 429 || res.status >= 500) && attempt < 4) { await new Promise((r) => setTimeout(r, 1500 * attempt)); continue; }
      // {"detail": {"message": …}} or {"detail": [{"msg": …}]} or {"detail": "…"}: say why, in a sentence
      let why = text;
      try { const d = JSON.parse(text).detail; why = (typeof d === 'string' ? d : d?.message ?? d?.[0]?.msg) || text; } catch {}
      const err = new Error(`ElevenLabs ${path}: ${why} (HTTP ${res.status})`);
      err.status = res.status;
      throw err;
    }
  }

  /**
   * One spoken line as a WAV, its leading and trailing silence trimmed. Returns { file, dur }.
   * `voice`: a voice id; `model`: defaults to the one for the language.
   */
  async speak(text, { lang, voice = DEFAULT_VOICE, model = modelFor(lang), offline = false }) {
    const v3 = model.startsWith('eleven_v3');
    const settings = v3 ? { stability: 0.5, similarity_boost: 0.75, use_speaker_boost: true } : { stability: 0.5, similarity_boost: 0.75, style: 0.15, use_speaker_boost: true };
    const request = { text, voice, model, lang, settings };
    const file = await this.cached('voice', request, 'wav', async (out) => {
      const mp3 = await this.post(`/text-to-speech/${encodeURIComponent(voice)}`, {
        text, model_id: model, voice_settings: settings, seed: 7,
        ...(model === 'eleven_multilingual_v2' ? {} : { language_code: lang }),
      });
      const raw = `${out}.mp3`;
      writeFileSync(raw, mp3);
      const trim = 'silenceremove=start_periods=1:start_threshold=-48dB:start_silence=0.04';
      await ffmpeg(['-i', raw, '-af', `${trim},areverse,${trim},areverse`, '-ar', '48000', '-ac', '2', out]);
    }, { offline });
    return file && { file, dur: await duration(file) };
  }

  /** One sound effect as a WAV. */
  async effect(name, { offline = false } = {}) {
    const [text, seconds] = SFX[name];
    const request = { text, seconds, model: 'eleven_text_to_sound_v3' };
    return this.cached('sfx', request, 'wav', async (out) => {
      const body = { text, duration_seconds: seconds, prompt_influence: 0.6, model_id: request.model };
      const mp3 = await this.post('/sound-generation', body).catch((e) => {
        if (e.status === 400 || e.status === 422) return this.post('/sound-generation', { ...body, model_id: undefined }); // an account without the newer model
        throw e;
      });
      writeFileSync(`${out}.mp3`, mp3);
      await ffmpeg(['-i', `${out}.mp3`, '-ar', '48000', '-ac', '2', out]);
    }, { offline });
  }

  /** An instrumental track of `seconds`, as a WAV. */
  async music(seconds, { prompt = MUSIC_PROMPT, offline = false } = {}) {
    const request = { prompt, ms: Math.round(seconds * 1000) + 1500, model: 'music_v2_5' };
    return this.cached('music', request, 'wav', async (out) => {
      const body = { prompt, music_length_ms: request.ms, model_id: request.model, force_instrumental: true };
      const mp3 = await this.post('/music', body, 'output_format=mp3_44100_128').catch((e) => {
        if (e.status === 400 || e.status === 422) return this.post('/music', { ...body, model_id: undefined }, 'output_format=mp3_44100_128');
        throw e;
      });
      writeFileSync(`${out}.mp3`, mp3);
      await ffmpeg(['-i', `${out}.mp3`, '-ar', '48000', '-ac', '2', out]);
    }, { offline });
  }

  /** The account's voices: [{ id, name, labels }] (premade, cloned and from the library). */
  async voices() {
    if (!this.key) return [];
    const res = await fetch(`${this.api}/voices`, { headers: { 'xi-api-key': this.key } });
    if (!res.ok) throw new Error(`ElevenLabs /voices: HTTP ${res.status}`);
    const { voices = [] } = await res.json();
    return voices.map((v) => ({ id: v.voice_id, name: v.name, labels: v.labels ?? {}, category: v.category ?? '' }));
  }
}
