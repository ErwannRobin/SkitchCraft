# SkitchCraft promo video

A motion-design promo of SkitchCraft, generated from code: in the usual video formats, six lengths, the app's 20
languages, light and dark, with music made in the page and an ElevenLabs voice-over and sound effects.

```sh
make promo-studio                 # then open http://127.0.0.1:4747/studio/
```

Needs Node.js 22+, Google Chrome (or Chromium; set `CHROME=/path/to/chrome` if it is elsewhere) and ffmpeg. No npm
packages.

The studio also makes the **app demo**: only the app's window, used by a pointer, recorded from the real app ("App
demo" in its top bar; `make app-demo` from the command line). See [`app-demo/README.md`](app-demo/README.md).

## The studio

A page to make one video at a time: watch it, change it, export it.

- **Player**: the video plays with its real soundtrack (voice-over, effects, music). The timeline has a tick per
  scene, and the scene cards below jump to a scene and show its spoken line. Keys: <kbd>Space</kbd> play,
  <kbd>←</kbd> <kbd>→</kbd> one frame, <kbd>⇧</kbd> + arrows one second, <kbd>M</kbd> sound, <kbd>L</kbd> loop,
  <kbd>F</kbd> full screen.
- **Top bar**: the length (15, 20, 30, 45, 60, 90 s) and the theme (light, dark: the app is shown in its dark mode).
  The length is a most: no scene lingers in silence after its line (`HOLD` in `plan.js`), so when a language's
  lines are short the video ends early. The 90 s video (all 13 scenes) is paced briskly (`PACE` in `plan.js`: shorter
  holds and scene minimums) and lasts about 60 s in English; the others, e.g. a "60 s" one, fill their length. The summary shows the real
  length.
- **Export panel**: the frame (16:9, 9:16, 1:1, 4:5), the resolution (720p to 4K), the frame rate, the quality, the
  file format (MP4, WebM, MOV ProRes: hover one for its pros and cons; the estimated file size shows under it), the
  language, the voice-over and its voice, subtitles burned into the picture,
  sound effects, music, the typing demo, the closing call to action, and the cover. The summary shows the exact output.
- **Cover** (on by default): the video opens on a still of one frame for 1 s, in silence, then plays. X shows a
  video's first frame as its preview, and the real first frame is an empty background. The still is the last frame
  (the call to action) by default; **Current frame** picks the frame on screen instead, **Show** jumps to it, and
  the checkbox turns it off. Before the first play, the player shows the cover.
- **Typing demo** (off by default): right after the intro, the app's window alone fills the frame; the pointer picks
  the Text tool, clicks the picture, and your text (one line, at most 140 letters, not translated) is typed letter by
  letter, the caret blinking twice at the end, centered at the bottom of the picture. The text then stays on the dashboard picture in
  every later scene that shows it (capture, annotate, redact, share and its chat picture, record, viewer, keyboard). It has no voice-over line, and its time (about 1.6 s plus 1 s per 22 letters) is added
  to the length, so the other scenes keep theirs. The file name gets `-typing`.
- **Export video** queues the video: it renders on this computer (headless Chrome draws the frames, ffmpeg encodes),
  with its progress, a preview and a download link when it is done. Queue several and walk away. **Save frame**
  downloads the current frame as a PNG; **Soundtrack** the mixed sound as a WAV.
- The options live in the URL: bookmark or share a setup.
- Videos also land in `promo/out/` (git-ignored), named `skitchcraft-<lang>-<format>-<length>s-<theme>.<ext>`
  (plus `-4k`, `-60fps`, `-subs` when they apply), each with its subtitles in an `.srt` of the same name, in step
  with the video and its cover (without voice-over, each line spans its scene); the studio links both. The sound is
  mixed to -14 LUFS, as the social platforms expect.

`node promo/studio.mjs --port 5000 --out <dir> --cache <dir> --software` changes its port, folders, or draws with
Chrome's software renderer (slower) instead of the GPU. It listens on 127.0.0.1 only.

## The voice-over, effects and music (ElevenLabs)

```sh
cp promo/.env.example promo/.env         # git-ignored; then fill in ELEVENLABS_API_KEY
make promo-studio
```

The key comes from https://elevenlabs.io/app/settings/api-keys (if you restrict it: Text to Speech, Sound Effects,
Music and Voices read). `ELEVENLABS_VOICE_ID` optionally sets the default voice (else "George"); the studio lists
your voices. `make promo-studio`, `make promo` and `npm run studio|render` in `promo/` read `promo/.env` (Node.js
22.9 or later); a variable exported in the shell wins over the file.

- **Voice**: each scene's line is spoken separately, with `eleven_multilingual_v2`; Bengali, Thai and Vietnamese,
  which that model lacks, use `eleven_v3`. The silence around each line is trimmed and its real length sets the
  timeline, so the pictures follow the voice in every language. When a language's lines are too long for the video,
  they are all sped up by the same factor, at most 1.25×; beyond that the export stops and asks for a longer video.
- **Nothing is spent without asking**: the preview uses what is already made, and times the missing lines by
  estimate; the studio says how many lines (and characters) are missing. **Generate with ElevenLabs** makes them
  (and the effects and music, when chosen); an export makes whatever it needs.
- **Sound effects**: a click, a pop, a shutter, a swoosh…, cued by the scenes, made once for all videos.
- **Music** (ducked under the voice): **Synth**, the default, is synthesized in the page by `lib/music.js` through
  an OfflineAudioContext, like Voxal's promo: free, no license to check, the same in every export, and cued to the
  timeline (a chord per scene, a beat from the first feature on, a lift into the call to action). **ElevenLabs**
  makes a track for paid plans only. `make promo ARGS="--music track.mp3"` uses a track of yours.
- **When ElevenLabs refuses** something (a free plan for music, a key without the Music or Sound Effects permission),
  the studio says why, and the video is made without it.
- Everything ElevenLabs returns is cached in `promo/.cache/` (git-ignored) by a hash of the request: another format,
  theme or resolution costs nothing. Without a key, the videos have the synthesized music but no voice or effects.

## Batches from the command line

```sh
make promo ARGS="--lang all --format 9:16 --length 30 --theme both"   # 40 videos
make promo ARGS="--lang fr,de --res 4K --quality master --container mov"
make promo ARGS="--cover 2.5"                                          # cover: the frame at 2.5 s (or end, none)
make promo ARGS='--typing "Hello! This was typed in SkitchCraft."'     # the typing demo after the intro
node promo/render.mjs --help                                           # every option
node promo/render.mjs --dry-run --lang de --length 15                  # the timeline and lines, nothing rendered
```

The same options as the studio; several values (comma-separated, or `all`) make one video per combination.

## How it works

- `index.html` + `main.js` is a page that can draw **any instant** of the video: `window.__promo.seek(t)`. Every
  scene is a pure function of time (no CSS animation), so frames can be drawn in any order and in parallel.
- `pipeline.mjs`: lines → voice-over → timeline → sound cues → soundtrack → frames (several headless Chrome on the
  GPU) → ffmpeg (`media.mjs`). The studio (`studio.mjs`, `studio/`) and the command line (`render.mjs`) both use it.
- `plan.js` holds the formats, resolutions and storyboards (which scenes each length shows, with short or long lines)
  and the timeline arithmetic. It runs both in the page and in Node.
- `scenes/` has one file per scene: `intro`, `typing` (the optional demo), `capture`, `annotate`, `redact`, `share`, `pdf`, `record`, `viewer`,
  `keyboard`, `speed`, `free`, `platforms`, `outro`. `lib/` has the motion kit (easing, the camera, the pointer,
  word-by-word titles), the app's window, the ink and the music.
- The app's window, its icons and its annotations come from the site's hand-ported copies (`site/public/window.js`,
  `icons.js`, `ink.js`, `app-ui.css`), so the video looks like the app in both themes. Run `cd site && npm run
  app-css` when the app's look changes. The sample dashboard's dark version, `assets/dashboard-dark.png`, is made
  from the same page as the light one by `node promo/assets/make.mjs`.

## Texts and translations

- Every text goes through `t('English text')` (or `key('…')` for one translated later). `t()` looks in
  `promo/locales/<code>.js` first, then in the site's `site/public/locales/<code>.js`, which already translate the
  app's window, the sample contract and the chat. (The studio's own page is a tool, in English.)
- The voice-over lines are in `plan.js` (`SCENES`), short (`s`) and long (`l`). Keep a new line about as long as the
  one it replaces: a 15-second video has room for about 25 English words.
- `npm test` (here) or `make promo-test` fails on a text missing in a language, a lost `{count}`, or a promo key no
  longer used.
