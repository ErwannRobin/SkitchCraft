// The magnifiers whose picture is not there yet (annotate/PixelatePreview.tsx, `PicturePatch`: its tiles are still being
// read). The web build exports a copy of the annotation layer as the page shows it (lib/web/canvas.ts), so it waits
// for them here: a magnifier is exported with its picture, or the export fails; never an empty one. No React, no DOM.
const waiting = new Set<symbol>();
const whenNone = new Set<() => void>();

/** One patch waits for its pixels. Call what is returned once it has them, or is no longer shown. */
export function patchWaiting(): () => void {
  const k = Symbol('patch');
  waiting.add(k);
  return () => {
    if (!waiting.delete(k) || waiting.size) return;
    for (const done of [...whenNone]) done();
  };
}

/** True as soon as no patch is waiting; false when one still is after `timeoutMs`. */
export function patchesReady(timeoutMs: number): Promise<boolean> {
  if (!waiting.size) return Promise.resolve(true);
  return new Promise((resolve) => {
    const done = () => { clearTimeout(timer); whenNone.delete(done); resolve(true); };
    const timer = setTimeout(() => { whenNone.delete(done); resolve(false); }, timeoutMs);
    whenNone.add(done);
  });
}
