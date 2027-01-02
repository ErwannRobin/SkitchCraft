// A recording that follows a window sees that window alone: what the drawing overlay and the camera
// bubble show is told to the app, which draws it on the video at the end (docs/window-follow-recording.md).
import type { Backend, CameraLook } from '../lib/backend';
import type { Annotation, RecordPhase } from '../lib/types';
import type { TextEditorState } from '../annotate/useAnnotator';

/** The drawings are told at most this often. */
export const DRAWINGS_EVERY_MS = 50;
/** The camera's pictures: how often, their longest side, their quality. */
const PICTURE_EVERY_MS = 33, PICTURE_MAX = 1280, PICTURE_QUALITY = 0.85;
/** Pictures on their way to the app at the same time; the next ones are left out when it is slow. */
const PICTURES_AT_ONCE = 2;

/** What the overlay shows: the drawings, the one being drawn, and the text being typed (`typed`: what its box holds now). */
export function shownDrawings(list: Annotation[], draft: Annotation | null, editor: TextEditorState | null, typed: string | null): Annotation[] {
  const out = editor?.id ? list.filter((a) => a.id !== editor.id) : [...list];
  if (draft) out.push(draft);
  const content = typed ?? editor?.content ?? '';
  if (editor && content.trim()) {
    out.push({ kind: 'text', id: editor.id ?? 'typing', position: editor.at, content, color: editor.color, size: editor.size, background: editor.background ?? null,
      rotation: editor.rotation, outline: editor.outline, ...(editor.draft ? { draft: 0 } : {}) });
  }
  return out;
}

/** The part of a picture of `vw` x `vh` that fills a box of `w` x `h` (CSS `object-fit: cover`). */
export function coverPart(vw: number, vh: number, w: number, h: number): { x: number; y: number; w: number; h: number } {
  const k = Math.max(w / vw, h / vh);
  const pw = w / k, ph = h / k;
  return { x: (vw - pw) / 2, y: (vh - ph) / 2, w: pw, h: ph };
}

/** The size of the camera's picture for a box of `w` x `h` pixels: at most `PICTURE_MAX` on its longest side. */
export function pictureSize(w: number, h: number): { w: number; h: number } {
  const k = Math.min(1, PICTURE_MAX / Math.max(w, h, 1));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** Whether the camera's pictures are wanted: while recording, and as it starts. */
export const wantsPictures = (phase: RecordPhase) => phase === 'recording' || phase === 'resuming';

/**
 * Sends the camera's pictures to the app, mirrored and cut as the bubble shows them, until the returned function is called.
 * `look` says how the bubble shows now; null: nothing to send.
 */
export function sendCamera(backend: Backend, video: () => HTMLVideoElement | null, look: () => Omit<CameraLook, 'age'> | null): () => void {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  let onTheWay = 0;
  const take = () => {
    const v = video(), l = look();
    if (!ctx || !v || !l || v.readyState < 2 || !v.videoWidth || onTheWay >= PICTURES_AT_ONCE) return;
    const { width, height } = v.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    if (width < 1 || height < 1) return;
    const size = pictureSize(width * dpr, height * dpr);
    if (canvas.width !== size.w || canvas.height !== size.h) { canvas.width = size.w; canvas.height = size.h; }
    const p = coverPart(v.videoWidth, v.videoHeight, size.w, size.h);
    ctx.setTransform(-1, 0, 0, 1, size.w, 0);
    ctx.drawImage(v, p.x, p.y, p.w, p.h, 0, 0, size.w, size.h);
    const taken = performance.now();
    onTheWay++;
    const done = () => { onTheWay--; };
    canvas.toBlob((blob) => {
      if (!blob) { done(); return; }
      void blob.arrayBuffer().then((b) => backend.studioCameraPicture(new Uint8Array(b), { ...l, age: performance.now() - taken })).catch(() => {}).finally(done);
    }, 'image/jpeg', PICTURE_QUALITY);
  };
  const timer = window.setInterval(take, PICTURE_EVERY_MS);
  return () => window.clearInterval(timer);
}
