// Records a timeline: the app opened in the first scene's state, then each scene played by the director, frame by
// frame; a scene that needs another state reloads the app on it off camera and fades in from the last frame.
import { Director } from './director.mjs';
import { STATES } from './scenes.js';
import { goto, openApp } from './stage.mjs';

/**
 * `o`: the video's options; `plan`: its timeline; `base`: the site's URL; `onFrame(index, base64 JPEG)`. Returns the
 * number of frames taken.
 */
export async function record({ o, plan, base, gpu = true, quality = 90, scale, onFrame, onProgress = () => {}, signal }) {
  const first = plan.scenes[0];
  const page = await openApp(o, base, { open: STATES[first.needs].open, gpu, scale });
  await keys(page, o, STATES[first.needs]);
  const errors = [];
  page.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text));
  try {
    const director = new Director(page, { fps: plan.fps, platform: o.platform, keys: !!o.keys, quality, signal, onFrame: async (f, data) => { await onFrame(f, data); onProgress(f + 1, plan.frames); } });
    await director.setup();
    for (const scene of plan.scenes) {
      let fadeFrom = null;
      if (scene.enter === 'cut') {
        fadeFrom = director.last;
        const log = (m) => process.env.VERBOSE && console.warn(`cut to ${scene.id}: ${m}`);
        log('clock on');
        await page.send('Emulation.setVirtualTimePolicy', { policy: 'advance' });
        log('reload');
        await goto(page, base, o.lang, STATES[scene.needs].open);
        log('keys');
        await keys(page, o, STATES[scene.needs]);
        await director.setup();
        log('ready');
      }
      // the frames before this scene's first one (rounding) are taken by the previous scene
      director.frame = Math.round(scene.start * plan.fps);
      await director.scene(scene, { fadeFrom });
    }
    return { frames: director.frame, errors };
  } finally {
    await page.close();
  }
}

/** The keys a state needs once its file is open (the grid view…), pressed in real time before the clock stops. */
async function keys(page, o, state) {
  if (!state.keys?.length) return;
  const d = new Director(page, { platform: o.platform });
  for (const k of state.keys) { await d.key(k); await new Promise((r) => setTimeout(r, 700)); }
}
