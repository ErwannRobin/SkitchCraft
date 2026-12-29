# Annotating videos (MOV / MP4 / M4V)

Videos open in the annotation workspace exactly like animated GIF / APNG / WebP (PR #17): the video plays under the
annotations, the first frame is the canvas picture, and saving burns the annotations into **every frame**, keeping the
audio. Other video formats (WebM, MKV, AVI…) keep opening in the media viewer.

Annotations cover the whole video (no time ranges yet).

## Engine (`crates/sc-engine`)

New module `src/video.rs` (+ `src/video_mac.rs` behind `cfg(target_os = "macos")`), re-exported from `lib.rs`:

```rust
/// mp4, m4v, mov (case-insensitive): the videos the annotation workspace opens.
pub fn is_annotatable_video(path: &Path) -> bool;

/// The first frame, upright (track transform / rotation metadata applied), sRGB RGBA8.
pub fn video_poster(path: &Path) -> Result<RgbaImage, EngineError>;

/// Re-encodes `src` to `dst` (same container as `dst`'s extension): every frame, upright, goes through `f`
/// (frame index, RGBA) and the returned image is encoded. All returned frames must share one size (it may differ from
/// the source, e.g. a crop); odd sizes are trimmed to even by the encoder side. Audio tracks are copied unchanged.
/// `progress(fraction in 0..=1)` is called as frames go out; returning `false` from `progress` cancels (Err Cancelled
/// or Unsupported("cancelled")), and `dst` is not left half-written (write to a temp file next to it, rename at the end).
pub fn rewrite_video(src: &Path, dst: &Path, f: &mut FrameFn, progress: &mut dyn FnMut(f32) -> bool) -> Result<(), EngineError>;
```

Backends, tried in order:
1. **macOS: AVFoundation** (objc2 0.6 + `objc2-av-foundation` / `objc2-core-media` / `objc2-core-video` 0.3, all in the
   local cargo registry). `AVAssetReader` + `AVAssetReaderVideoCompositionOutput` (videoComposition from
   `AVVideoComposition videoCompositionWithPropertiesOfAsset:` so frames come out upright), 32BGRA pixel buffers;
   `AVAssetWriter` + `AVAssetWriterInputPixelBufferAdaptor` (H.264, or HEVC when the source video is HEVC; bitrate
   close to the source's `estimatedDataRate`, never below ~8 Mbit/s for 1080p); audio by passthrough
   (`AVAssetReaderTrackOutput` with nil settings → `AVAssetWriterInput` nil settings + `sourceFormatHint`). One thread,
   interleaved: loop appending a video sample when the video input `isReadyForMoreMediaData`, an audio sample when the
   audio input is, short sleep when neither. Poster = first frame from the same reader.
2. **ffmpeg** (`sc_ffmpeg::find`), any OS: poster via `-frames:v 1 -f image2pipe
   -c:v pam -pix_fmt rgba pipe:1`; rewrite by piping raw RGBA frames out of one ffmpeg and into a second one
   (`-f rawvideo -pix_fmt rgba -s WxH -r <src fps> -i pipe: -i src -map 0:v -map 1:a? -c:a copy`, `libx264 -crf 18
   -pix_fmt yuv420p` or the next encoder of `sc_ffmpeg::Encoder`, `-movflags +faststart`). ffmpeg auto-rotates by default:
   frames come out upright.
3. Neither: `EngineError::Unsupported("…needs ffmpeg…")`.

`decode.rs::decode_file`: for `is_annotatable_video(path)`, decode via `video_poster` (format = the extension, no ICC,
8-bit, no alpha). So `open_image` on a `.mov` gives an `ImageSummary` whose path is the video's path.

Tests: a tiny MP4 generated with ffmpeg in a temp dir (skip the test when ffmpeg is absent): poster size, rewrite round
trip (frame count, size, audio kept when the source has audio), crop to odd size.

## Tauri commands (`app/src-tauri/src/commands.rs`)

No new commands. `export_animated_impl`, `prepare_animated_drag` and `edit_animation_impl` dispatch on
`sc_engine::is_annotatable_video(source)` to `rewrite_video` instead of `rewrite_animation`, with the same per-frame
closure. `export_animated` / `prepare_animated_drag` take the window and emit `edit-progress` (`{ fraction, stage:
"Saving video" }`, throttled like `edit_impl`) and honor `cancel_edit` (use `EditGuard`). Performance: when no
annotation reads the pixels under it (pixelate / blur / any redaction kind that samples), render the annotations
**once** on a transparent RGBA canvas and alpha-blend that overlay on each frame (source-over, straight alpha); only fall
back to `sc_annotate::render` per frame otherwise. Redaction verification rules stay as for animations.
`transform_animation` already handles MOV/MP4 (lossless matrix rewrite) and needs no change; the poster honors the
matrix.

## UI (`app/src`)

- `App.tsx` `annotatable(probe)`: also `kind === 'video' && ['mp4','m4v','mov'].includes(format)`.
- `registerAnimated`: no `createPlayer` for videos (the player decodes animation frames).
- Underlay: new `annotate/VideoUnderlay.tsx` — a `<video>` (sound on, `playsInline`; it plays once unless **Loop** is on) placed
  exactly like `AnimatedUnderlay` (same style math, warp included), plus a small transport bar pinned to the bottom of
  the stage (play/pause, scrubber, current time / length of the saved video, speed 0.1×–10× — a `<select>` —, Loop toggle — off at first —, mute). Paused on the first frame at open. The transport bar is
  above the annotation layer and swallows its pointer events.
  **Trim marks**: a handle at each end of the scrubber; dragging one shows the frame there and shades the part left
  out (the range dragged is kept in a ref: the duration WebKit refines while seeking does not reset the handles).
  Letting go only moves the mark: the file shown is not changed, and playback stays between the marks. The marks and
  the speed (`VideoCut`, per video file in `App.tsx`) apply when the video is saved (`saveAnimated`, drag-out,
  `.skitchcraft` document): `trim_video(path, start, end, speed)` first makes a temporary cut copy (AVFoundation
  passthrough export with a time range on macOS, or a composition scaled to the new length — spectral time stretch for
  the sound — when the speed is not 1; else ffmpeg re-encoding from `-ss`, `setpts` / `atempo`), then the annotations
  are drawn on it.
- `App.tsx` uses `VideoUnderlay` when `anim.kind === 'video'`, `AnimatedUnderlay` otherwise; `hideImage` stays on.
- Saving (`saveAnimated`, ⌘S on an annotated video, the Save As sheet's 'animation' card, drag-out) already goes through
  `exportAnimated` / `prepareAnimatedDrag`. A drag-out without annotations or crop links (or copies) the file itself,
  at once; the file made for a drag is kept (`drag_key`: source path, size and time, annotations, crop, name; last 4,
  15 minutes), so dragging the same picture again is instant. For videos subscribe to `backend.onEditProgress` and show the existing
  `ProgressView` (label "Saving video…", Cancel → `backend.cancelEdit`).
- Copy (⌘C) on a video: the current poster flattened is fine; keep existing behavior.
- Strings: new user-facing strings go through `t()`; add them to every locale file the way existing keys are.
- Mock backend (`lib/backend.ts` mock): `probeMedia` reports `.mov/.mp4` as video; `openImage` on one returns a summary
  sized like the mock video; a sample `app/public/mock/sample.mp4` only if one is already there or tiny (<300 KB).

## Save as GIF

A video open for annotation can also be saved as an animated GIF (Save As / Export, issue #343): 5, 10 or 15 frames per
second, a width, loop or not. The sheet shows the estimated size of the chosen options.

- `crates/sc-engine/src/gif_video.rs`: `video_to_gif` and `estimate_video_gif`. The marks and the speed of the transport
  bar are applied while reading (`sample_video`: the frame on screen at each moment of the GIF), so no cut copy is
  encoded first. Order for each frame: annotations, crop, then the width.
- **Memory** does not grow with the length: only the picture on screen and the one frame waiting for its delay are kept.
- **Time**: a GIF counts in 1/100 s. Each frame's time is rounded from the start of the GIF, so 15 fps gives delays of 7,
  6, 7… and the errors do not add up. A picture that does not change is one frame with a longer delay.
- **Colors**: each frame holds only the pixels that changed, with up to 255 colors of its own. The most common colors are
  kept exactly (paper and ink of a text), the others are learned, and the rare ones farthest from all of these are added.
  No dithering: text stays sharp and the file small, but a smooth gradient can show bands.
- **Estimate**: exact for a short GIF, else worked out from 5 pieces of 8 frames spread over the video.
- Commands: `export_gif` (`edit-progress`, `cancel_edit`, like `export_animated`) and `estimate_gif`.
- Not done yet: **Record as GIF** in the record bar, animated WebP, sharing the GIF without saving it first.
