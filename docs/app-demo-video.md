# App-only demo video: plan

Status: **built** (`promo/app-demo/`, see its README). This file was the brief; §11 says what was built and where it
differs from the plan.

## 1. Goal

A second demo video, next to the motion-design promo in `promo/`: **only the app's own window, full frame**. No
background, no device frame, no titles, no captions, no logo card, no call to action. The viewer sees what a user would
see on their screen: the pointer moves, controls are pressed, panels open, the picture changes.

It must show the most useful features, and show them **through the app's real controls** (tool strip, context bar,
menus, sheets, the command palette, shortcuts), never through drawings that only look like the app.

Uses: the store pages (Mac App Store and Microsoft Store previews want "app UI only"), the site's hero loop, the
README, social posts where a plain screen recording works better than an ad.

## 2. Key decision: record the real UI, not the hand-ported copy

The current promo draws the window from the site's hand-ported copies (`site/public/window.js`, `app-ui.css`). That is
fine for a small window inside a motion design, but not for this video:

- the copy has the window, tool strip and status bar only: no command palette, stamp and sticker panel, crop bar,
  colour adjustments, grid, compare, inspector, history, PDF find…; porting all of them is big work and drifts from the
  app at each release;
- a store reviewer and a user expect the real app.

So the video **drives the real UI** (`app/`, built with Vite) in headless Chrome, on the **browser mock backend** with
the **showcase** samples, exactly like the README screenshots (`scripts/screenshots/`) and the online demo
(`scripts/demo/`). Every feature shown is then the real one, in every language and theme, and the video stays true when
the UI changes (just render again).

## 3. Rules for the video

- One window, 16:10 (the app's natural shape) filling the frame. Other formats in §7.
- Only app pixels, plus **one thing on top: the mouse pointer** (a screen recording always shows it). Optional, off by
  default: a small key-press badge in a corner (`⌘K`) for the store version that has no sound (see open questions).
- No text that is not the app's: everything the viewer reads comes from the app UI, the sample pictures or what the
  pointer types. The samples (dashboard, landscapes, proposal PDF) are already translated per language
  (`scripts/screenshots/manifest.mjs`).
- Calm, human pace: the pointer moves on curves with ease-in-out, pauses ~0.3 s on a control before clicking, a press
  shows (the app's own `:active` state), typing is at a human rhythm (reuse `jitter` from `promo/scenes/typing.js`).
- Each feature ends on a "result" frame held ~0.6 s, so a viewer can pause on it.
- Camera: none by default (a true screen recording). Optional gentle zoom (max 1.6×) on small controls such as the
  context bar, done by cropping the high-resolution frame, never by changing the app's layout.

## 4. Storyboard (90 s master, about 70 s real)

Start state: the welcome screen of the online demo (sample folder, `Dashboard.skitchcraft` in recent files), light
theme, 1280 × 800 CSS pixels, deviceScaleFactor 2 (2560 × 1600 frames).

| # | Scene | What the pointer does (real controls only) | Shows | ~s |
|---|---|---|---|---|
| 1 | Open | Clicks the plain `Dashboard.png` in the welcome screen's recent list (or ⌘O → mock picker). The picture opens, zoom-to-fit. | Opens in a blink, status bar (size, zoom) | 3 |
| 2 | Arrow + text | Presses **Arrow** (A) in the tool strip, drags a curved arrow to the conversion card; presses **Text** (T), clicks, types "Why did conversion drop?" — the halo shows. | Skitch-style arrow, text halo | 7 |
| 3 | Steps + shape | **Step** (N): three clicks → 1, 2, 3 on three widgets. **Shape** (R): drags a rounded rectangle round the chart. | Tutorial numbers, shapes | 6 |
| 4 | Style follows selection | **Select** (V), clicks the rectangle, picks another colour in the tool strip and the thick size in the context bar; ⌘D duplicate, then ⌘Z to undo it. | Restyle, duplicate, undo | 5 |
| 5 | Stamps & stickers | Opens the stamp/sticker panel, drops the **Approved** stamp (edits its label), searches "party" in stickers and drops 🎉. | Stamps, emoji stickers | 6 |
| 6 | Redact | **Redact** (B), method **Pixelate**, drags over the e-mail column: live preview, then burned in. | Safe redaction | 5 |
| 7 | Share | ⌘C → the app's toast "Copied"; then **Save as** sheet: format list (PNG, JPEG, WebP, PDF, `.skitchcraft`), picks PNG. | Copy, export formats | 5 |
| 8 | Quick edit | Opens a landscape from the filmstrip; **Crop** (C) with the 16:9 ratio, straightens with the angle slider; **Adjust colours**: drags saturation and temperature. | Crop, straighten, colours | 7 |
| 9 | Folder | ⌘J: the grid view of the sample folder; sorts by date; ⌘I opens the **Inspector** on a photo (camera, lens, GPS). | Real image viewer | 6 |
| 10 | Compare | Selects two landscapes, **Compare**: zooms one, the other follows (synchronized zoom and pan). | Compare side by side | 5 |
| 11 | PDF | Opens `Proposal.pdf`: ⌘F "price", ⌘G to the next hit; double-clicks a line and fixes a typo in place; ⌥↓ next page. | Real PDF text, edit in place | 8 |
| 12 | Keyboard | ⌘K, types "upscale" → runs **Upscale 2×** (progress, then the new size in the status bar); ⌘/ shows the shortcut sheet for 1 s. | Command palette, shortcuts | 5 |
| 13 | History | Opens the **history panel**, clicks an early step: the picture goes back; clicks the last step again. | Unlimited undo, timeline | 4 |
| 14 | Theme & language | Settings (⌘,): theme → Dark, the whole UI turns dark; language list → 日本語 for 1 s, back to the video's language. Ends on the annotated dashboard in dark. | Dark theme, 20 languages | 5 |

Not in the video (cannot be shown honestly in the browser mock): **screen capture and recording** (needs the real
screen; the mock's pickers would look fake), **OCR copy text** (desktop/macOS), **remove background** (macOS),
**drag out to another app**. If a desktop build is recorded later, a "capture a region" opening and a short
recording scene can be added (see §10).

Shorter cuts reuse the same scenes, like `STORYBOARDS` in `promo/plan.js`:

| Length | Scenes |
|---|---|
| 15 s | 1 2 6 7 |
| 30 s | 1 2 3 5 6 7 12 |
| 45 s | 1 2 3 4 5 6 7 9 11 12 |
| 60 s | all but 10 and 13 |
| 90 s | all |

Each scene starts from a known state (§5.3), so any subset plays back cleanly.

## 5. Technical design

### 5.1 Where it lives

```
promo/app-demo/
  README.md          how to run, options, what each scene shows
  plan.js            scenes, storyboards per length, timings (no DOM, no Node: shared with the studio)
  director.mjs       drives the page: pointer path, clicks, keys, typing, from a scene script
  capture.mjs        deterministic frame capture (virtual time) -> frames -> media.mjs
  pointer.js         the injected pointer overlay (macOS / Windows arrow, I-beam, hand; press ring)
  scenes/*.mjs       one script per scene: a list of steps (move, click, drag, key, type, wait, hold)
  test/*.test.mjs    storyboard timing, selectors still exist, one smoke render
```

It reuses from `promo/`: `media.mjs` (ffmpeg encode, loudness), the formats/resolutions/quality/containers of
`plan.js`, the music (`lib/music.js`) and the ElevenLabs sound-effect cache (click, whoosh, type). It reuses from
`scripts/screenshots/`: `cdp.mjs` (no-dependency Chrome driver), `render-samples.mjs` and `manifest.mjs` (the samples).

### 5.2 The page

- Build the UI once: `cd app && npx vite build --base ./`, then `scripts/demo/build.mjs` into a temp folder (the same
  page as the online demo, with its per-language showcase manifests).
- Serve it on 127.0.0.1 (static server inside `capture.mjs`), open
  `index.html?showcase=showcase/<lang>.json&demo-video=1`.
- `demo-video=1` (new, small app change, mock backend only): turns off things that must not appear in a recording —
  the "what's new" and beta-survey prompts, update notices, random IDs in names, the blinking caret timer if it is not
  on the virtual clock. Nothing else changes in the UI.
- Theme and language come from the browser: `Emulation.setEmulatedMedia` (`prefers-color-scheme`) and
  `Emulation.setLocaleOverride` + the showcase manifest of that language, like `shoot.mjs`.

### 5.3 Scene scripts

A scene is data, for example:

```js
export default {
  id: 'arrow-text',
  setup: { open: 'Dashboard.png', tool: 'select', clear: true },   // known start state
  steps: [
    { move: '[data-tool="arrow"]' }, { click: true },
    { drag: { from: [1520, 560], via: [1690, 500], to: [1660, 425] }, unit: 'picture' },
    { key: 't' },
    { click: [1010, 560], unit: 'picture' },
    { type: 'Why did conversion drop?', t: true },                 // t(): translated per language
    { key: 'Escape' }, { hold: 0.6 },
  ],
};
```

- Targets are **selectors** (preferably `data-tool`, `aria-label`, ids already used by `e2e/a11y.mjs`) or picture
  coordinates mapped through the canvas transform the page exposes (`window.__sc?.picToClient(x, y)`, a tiny debug hook
  behind `demo-video=1`).
- `setup` resets state through the mock backend (reopen the file, clear history), so scenes are independent.
- The director computes the pointer path (Bézier with slight overshoot, Fitts-like duration from distance and target
  size) and turns each step into real CDP input events (`Input.dispatchMouseEvent`, `dispatchKeyEvent`), so the app
  reacts exactly as to a user.
- Typed texts in scenes go through `t()` with keys in `promo/locales/` (the promo i18n test covers them).

### 5.4 Deterministic frames

The promo's frames are pure functions of time; the real app is not. Plan:

1. Pause the page's clock with CDP **virtual time** (`Emulation.setVirtualTimePolicy`, `pause` then `advance` by one
   frame, 1000/fps ms) so timers, `requestAnimationFrame`, CSS transitions and animations advance only when we say.
2. Per frame: dispatch the input events due in that frame, advance virtual time by one frame, wait for the GPU tile
   renderer to be idle (the selftest already has an "idle" probe: reuse it via the debug hook), then
   `Page.captureScreenshot` (JPEG at the chosen quality, or PNG for master).
3. Frames go to ffmpeg as in `promo/media.mjs`.

**Not sure, to verify first (spike, §9 step 1):** that virtual time also holds the WebGL tile renderer, the
`pdf.js` worker and image decoding back. Fallback if it does not: real time with `Page.startScreencast` at 60 fps, the
director waiting on "idle" before each step, then retime in ffmpeg. Less exact but fine for a screen recording.

### 5.5 The pointer

Injected by the director, not part of the app: a fixed-position SVG over the page, `pointer-events: none`, drawn from
the director's position each frame. Shapes: arrow, I-beam over text fields, hand over links, crosshair when the active
tool draws (follow the app's own `cursor` CSS by reading `getComputedStyle(el).cursor` under the point). A small press
ring on click. macOS look by default, Windows look with `--pointer windows`.

### 5.6 Sound

- No voice-over by default (the point is a silent, self-explaining recording that works muted).
- Optional soft music (`lib/music.js`, synth) and UI sounds (click, type, whoosh) cued from the steps.
- `--voice` (later, optional): one short line per scene from a new `vo` field, through the same ElevenLabs pipeline.
  Off by default because a voice is "marketing" for the store version.

## 6. Options (command line first, then the studio)

`node promo/app-demo/render.mjs` with the promo's options where they make sense:

`--length 15|30|45|60|90`, `--lang <code>|all`, `--theme light|dark|both`, `--res 720p..4K`, `--fps`,
`--quality`, `--container`, `--music none|synth|<file>`, `--sounds on|off`, `--pointer mac|windows`,
`--keys on|off` (key badge), `--format` (§7), `--scenes 2,6,11` (custom cut), `--dry-run` (timeline only).

Output: `promo/out/skitchcraft-app-<lang>-<format>-<length>s-<theme>.<ext>`.

Studio: a **Video: Promo / App demo** switch in the top bar; the player shows the rendered preview (the app demo cannot
be scrubbed live like the promo, so the studio plays a quick draft render, 720p/24 fps, cached per setup).

## 7. Formats

- **16:10 / 16:9**: the window fills the frame (16:9 = window 1280 × 720 CSS; the app lays itself out).
- **Store sizes**: Mac App Store 1920 × 1080 and 2880 × 1800 previews, Microsoft Store 1920 × 1080: same scenes.
- **1:1, 4:5, 9:16**: the app is resized to that viewport (e.g. 900 × 1125 for 4:5, 720 × 1280 for 9:16). The app is
  responsive, but tall layouts must be checked scene by scene; scenes that do not fit (compare, grid) are left out of
  tall storyboards. Not cropping a 16:10 recording: that would cut controls off.

## 8. Tests

- `plan.test.mjs`: every storyboard fits its length; every scene used exists.
- `selectors.test.mjs`: opens the built page once and checks every selector of every scene resolves (fails early when
  the UI changes, instead of a broken video).
- `smoke.test.mjs`: renders the 15 s cut at 360p, 12 fps, checks frame count, no page errors, the last frame is not
  blank.
- i18n: typed texts in `promo/locales/`, covered by the existing `promo/test/i18n.test.mjs`.
- App side: the `demo-video=1` flag and debug hook get a vitest test; no change to normal behaviour.

## 9. Implementation steps (each a PR or a commit group)

1. **Spike** (½ day): open the demo page, drive one scene (arrow + text) with CDP, check virtual time holds the WebGL
   canvas and transitions. Decide virtual time vs screencast (§5.4). Write the result into this file.
2. App: `demo-video=1` flag (quiet prompts) and the `__sc` debug hook (picture ↔ client coordinates, idle probe).
3. `promo/app-demo/` skeleton: director, pointer overlay, capture loop, ffmpeg via `media.mjs`, `--dry-run`.
4. Scenes 1–7 (the 15 s and 30 s cuts) in English, light; first real video.
5. Scenes 8–14; 45/60/90 s cuts.
6. Dark theme, all languages, typed texts translated (`i18n:` commit).
7. Sound: music and UI sounds; `--keys` badge.
8. Other formats and store sizes; tall layouts checked.
9. Studio integration; README; Makefile target `make app-demo ARGS=…`.

## 10. Risks and open questions

- **Virtual time with WebGL** (§5.4): the main technical risk. I am not sure it works; the spike answers it.
- **Mock vs real look**: the browser mock shows the web build's chrome. The macOS window title bar / traffic lights are
  not in the web build. Question: show the app with no OS title bar (pure UI), or add the app's own title bar
  component if it has one in the desktop build? Proposed: no OS chrome (the brief says no frame).
- **Key badge**: is a small `⌘K` badge "marketing text"? Proposed: off by default, on for the muted store version.
- **Capture and recording** are the app's headline features but cannot be shown in the mock. Option later: record a
  desktop build on macOS with the same director through the Tauri webview's devtools, for a 5 s opening.
- **Features to confirm in the mock before scripting** (I have not checked each one): upscale 2×, straighten,
  compare, inspector EXIF on the samples (the samples may have no EXIF: add some in `render-samples.mjs`), PDF edit in
  place on the sample PDF.

## 11. What was built (December 2026)

- **Spike (§5.4): virtual time works** on the real UI, the WebGL canvas, the PDF viewer and the transitions included.
  One catch, found at frame rates above 10 fps: once the mouse moves, Chrome sometimes stops drawing frames while an
  old timer of the page is still pending. Letting the clock run free for a moment before each scene's first frame (all
  pending timers fire, the page is idle on the welcome screen or a freshly opened file) makes it go away. **Not sure
  why** inside Chrome; a frame that still does not come gets a few 1 ms nudges of the clock, then the render fails
  with a clear error rather than hanging.
- **No app change** (§5.2, §9 step 2 not needed): the prompts are silenced by the fresh profile the recorder seeds
  (survey preference set to "never", shortcut tips off); picture coordinates come from the annotation layer's own
  transform; mac or Windows is a user agent, as the app reads it.
- One app fix found on the way: the command palette showed translated names but matched only the English ones, so
  typing "操作履歴" found nothing. It now matches both (`app/src/ui/commands.ts`).
- Scenes are data in one file (`scenes.js`), each step a fixed time, so the timeline and its sound cues are known before
  recording; targets are found by the app's translated labels (`app/src/i18n/locales/`, read as data).
- Dropped: **Compare** (the mock opens the same picture on both sides, see `CompareView.tsx`), the inspector's camera
  data (the samples have none), PDF edit in place, straighten, ⌘D (kept to colour, ellipse and undo). History opens
  from the command palette (⌘Y is a native menu item, not in the browser).
- Storyboards: 15 s 1 2 6; 30 s adds 3 7; 45 s 5 12; 60 s 4 9 11; 90 s all 13 (about 88 s: the pace is calm).
- Studio: "Promo / App demo" switch; the app demo's player plays a draft (720p, 30 fps) recorded on the server, again
  when a setting that changes the picture or the sound changes. Sound: the promo's synthesised music and its
  ElevenLabs effects (from the cache), no voice-over.
- Since then: the optional camera of §3 (gentle zooms, on by default, `--no-zoom` for a plain recording), 60 fps
  exports, frames shared between several Chromes, and a scene the app no longer matches is left out with a warning
  instead of failing the video (`--check` finds them).
- Tests: `promo/test/app-demo.test.mjs` (storyboards fit in every language, steps, labels exist in every app
  language, options, key badge); a real render with `APP_DEMO_SMOKE=1`.
