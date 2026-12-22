# SkitchCraft app demo video

The second demo video, next to the promo: **only the app's window**, full frame. No titles, no frame, no call to
action: a pointer uses the real app (its tool strip, context bar, menus, panels, command palette, shortcuts), as in a
screen recording. For the store pages, the site and the README. The plan is in `docs/app-demo-video.md`.

```sh
make promo-studio                          # then "App demo" in the top bar
make app-demo ARGS="--length 30 --lang fr"  # or from the command line
node promo/app-demo/render.mjs --help      # every option
node promo/app-demo/render.mjs --dry-run --length 90   # the timeline only, nothing recorded
make app-demo ARGS="--check --length 90 --lang all"     # after a change of the app's UI: does every scene still play?
```

Needs what the promo needs (Node.js 22+, Chrome, ffmpeg), and the app's packages (`cd app && npm ci`): the first
render builds the app's web version (`vite build`) and the sample pictures (`scripts/screenshots/render-samples.mjs`).

## What it shows

The real app (`app/`), built for the browser, on its mock backend with the showcase samples, like the online demo and
the README screenshots. Every label, picture and text is the app's, in the video's language and theme.

| Scene | What the pointer does |
|---|---|
| `open` | opens `Dashboard.png` from the welcome screen's recent files |
| `annotate` | an arrow to the conversion card, then a text (the sample's question, translated) |
| `steps` | a rectangle round a card, then three step numbers |
| `restyle` | selects the rectangle, makes it blue in the context bar; adds an ellipse and undoes it |
| `stamps` | the stamp and sticker panel: the Approved stamp, then 🎉 found by searching "party" |
| `redact` | pixelates two e-mail addresses |
| `history` | the action history (from the command palette): back to an early step, then to the last |
| `keyboard` | ⌘K "Upscale 2×", then the shortcut sheet (⌘/) |
| `share` | ⌘C (copied), then Share and its places, then Save As (⇧⌘S) with every format |
| `edit` | a landscape from the filmstrip: crop, then Adjust colours (two sliders) |
| `folder` | the grid view (⌘J), a photo and its inspector (⌘I) |
| `pdf` | opens the proposal PDF, finds "bakery", the next hit, the next page |
| `theme` | Settings: the other theme (dark in a light video), the language list shows 日本語 for a moment and comes back |

Lengths: 15 s `open annotate redact`; 30 s adds `steps share`; 45 s `stamps keyboard`; 60 s `restyle folder pdf`;
90 s all 13. A video lasts its length give or take 10 % (the scenes keep their pace; typed texts are longer in some
languages). `--scenes open,pdf,theme` makes a custom cut.

Not shown, because the browser mock cannot show them honestly: screen capture and recording, OCR, background removal,
drag and drop to other apps, and **Compare** (the mock opens the same picture on both sides). The sample photos have no
camera data, so the inspector shows none.

## Options

`--length`, `--lang` (or `all`), `--theme light|dark|both`, `--format 16:10|16:9|1:1|4:5|9:16` (16:10 by default: the
app's own shape; the app lays itself out at each size, so the tall ones show a smaller picture), `--res 720p…4K` (the
frame's short side; `16:10` at `1800p` is the Mac App Store's 2880 × 1800), `--fps` (60 by default; the Mac App Store's previews take 30), `--quality`, `--container`,
`--pointer mac|windows` (the pointer's look, and ⌘ or Ctrl in the shortcuts and the app's labels), `--keys` (a badge
shows the shortcuts pressed: for a version watched without sound), `--zoom` / `--no-zoom` (the camera, below),
`--jobs` (how many Chromes record at once), `--sounds` / `--no-sounds`, `--music`.

Files: `promo/out/skitchcraft-app-<lang>-<format>-<length>s-<theme>.<ext>` (plus `-windows`, `-4k`, `-60fps`, `-nozoom` when
they apply; a custom cut has its scenes in place of the length, e.g. `…-16x10-open+pdf-light.mp4`).

## The camera

With `--zoom` (the default) the picture goes closer to what matters (the text being typed, the addresses being
redacted, a sheet) and comes back, on a soft spring. A step says where with `zoom: [times, target]`; the camera comes
back by itself when a step's target would be out of the picture, and at each new scene. The app's layout does not
change, and a close-up is as sharp as the whole window (Chrome draws it at that scale). `--no-zoom` gives a plain
screen recording.

## When the app's UI changes

A scene looks for real controls, so a change of the app can break it. Then:

- a step waits up to 4 s for its target, so a slow computer breaks nothing;
- steps say what they must have done (`adds: 1`: one more annotation; `check`: a condition), so a scene that still
  clicks but no longer works is found too;
- a scene that cannot play is **left out** and the rest of the video is made. The studio, the export and the command
  line say which scene and why (the command line also ends with an error code);
- `--check` plays every scene without recording and lists what is broken: about 20 s for the 90 s video.

## Sound

No voice-over: the recording explains itself, muted or not. The music is the promo's synthesised score (free, made
here). The UI sounds (clicks, keys, typing, a whoosh at a cut) are the promo's ElevenLabs effects: without
`ELEVENLABS_API_KEY` only those already in `promo/.cache` play, so generate them once (in the studio's promo,
"Generate", or any promo render with the key) and every app demo uses them.

## How it works

- `stage.mjs` builds the app's web version and the samples once, serves them on 127.0.0.1, and opens the app in
  headless Chrome at the format's size, language, theme and platform (a Mac or Windows user agent), on a fresh
  profile (no survey or first-use prompt).
- `scenes.js`: the scenes as data, a list of steps each (move, click, drag, key, type, wait). Targets are the app's
  controls, found by their translated label (the app's own `app/src/i18n/locales/`), or points of the sample picture.
  A scene starts from a known state (an open file); when it needs another one, the app reopens on it off camera and the
  scene fades in from the last frame (a cut).
- `plan.js`: each step lasts a fixed time, so the whole timeline (and its sound) is known before anything is recorded.
- `director.mjs` plays the steps frame by frame: the page's clock is Chrome's virtual time, stopped between frames and
  moved by exactly one frame each time, so animations and transitions are the same in every render; input goes through
  Chrome's real mouse and key events, so the app reacts as to a person. `pointer.js` draws the pointer (its shape
  follows the app's cursor), the press ring, the key badge and the cross-fade over the page.
- Nearly all the time goes to taking the frames, mostly waiting for Chrome's next refresh. So `record.mjs` shares them
  between several Chromes (one per core, at most 6): each plays the timeline off camera up to its part, some 15 times
  faster, then records that part.
- `record.mjs` records a timeline; `pipeline.mjs` adds the soundtrack and encodes, with the promo's `media.mjs`.
- `cache.mjs`: frames and drafts are kept in `promo/.cache/app-demo/` between runs. Each scene's frames are kept under
  a key made of the video's picture options, the code that draws them (the app's sources, the scenes, the director)
  and every scene before it (what they left on the picture). A video that starts with scenes already kept (the 30 s
  starts like the 15 s) takes their frames from there and plays them off camera to reach the
  state the next scene starts from; a video whose scenes are all kept opens no Chrome. The studio's drafts are kept
  too (the newest 40), so a draft made once shows at once after a restart. Frames stay under 4 GB, the least recently
  used going first (`APP_DEMO_CACHE_GB` to change it); delete the folder to empty it. The synthesised music and the
  mixed soundtracks (for the promo too) are kept in `promo/.cache/sound/` (under 1 GB).
- Here (4 cores, Chrome's software renderer) a 15 s draft takes about 20 s, half of what it took with one Chrome.
  Larger frames and 60 fps take longer.
