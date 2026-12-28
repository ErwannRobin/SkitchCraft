// The magnifiers whose picture is not on the page yet. No React, no DOM.
//
// - Waiting: the tiles of a patch (annotate/PixelatePreview.tsx, `PicturePatch`) are still being read.
// - Held: the magnifiers are drawn by the live scene (annotate/LiveScene.tsx), so the annotation layer lacks them.
// - Loading: a patch is made, but the page has not loaded the image yet.
//
// The web build exports a copy of the annotation layer as the page shows it (lib/web/canvas.ts), so it waits here for the
// first two: a magnifier is exported with its picture, or the export fails; never an empty one, never none. The live scene
// waits for the first and the last before it gives its place back to the layer.
type Why = 'waiting' | 'held' | 'loading';
const open = new Map<symbol, Why>();
const checks = new Set<() => void>();

function start(why: Why): () => void {
  const k = Symbol(why);
  open.set(k, why);
  return () => { if (open.delete(k)) for (const check of [...checks]) check(); };
}
/** One patch waits for its pixels. Call what is returned once it has them, or is no longer shown. */
export const patchWaiting = () => start('waiting');
/** The annotation layer lacks its magnifiers until what is returned is called. */
export const patchesHeld = () => start('held');
/** The image of a patch is being loaded, until what is returned is called. */
export const patchLoading = () => start('loading');

function none(of: readonly Why[], timeoutMs: number): Promise<boolean> {
  const clear = () => ![...open.values()].some((w) => of.includes(w));
  if (clear()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const end = (ok: boolean) => { clearTimeout(timer); checks.delete(check); resolve(ok); };
    const check = () => { if (clear()) end(true); };
    const timer = setTimeout(() => end(false), timeoutMs);
    checks.add(check);
  });
}
/** True as soon as the annotation layer holds every magnifier with its picture; false when it still does not after `timeoutMs`. */
export const patchesReady = (timeoutMs: number): Promise<boolean> => none(['waiting', 'held'], timeoutMs);
/** True as soon as the page has loaded the picture of every magnifier in the annotation layer; false after `timeoutMs`. */
export const patchesLoaded = (timeoutMs: number): Promise<boolean> => none(['waiting', 'loading'], timeoutMs);
