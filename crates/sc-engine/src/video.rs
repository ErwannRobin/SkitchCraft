//! Annotating videos (MOV / MP4 / M4V): the poster frame and a per-frame rewrite that keeps the audio.
//! Contract: docs/annotate-video.md ("Engine").
//!
//! Backends, in order: AVFoundation on macOS (`video_mac.rs`), then `ffmpeg` on any OS, else `Unsupported`.
//! `SC_VIDEO_BACKEND=ffmpeg` forces the ffmpeg backend.

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};

use image::RgbaImage;
use rayon::prelude::*;

use crate::error::EngineError;
use crate::media::FrameFn;
use sc_ffmpeg::{Encoder, find as find_ffmpeg};

/// mp4, m4v, mov (case-insensitive): the videos the annotation workspace opens.
pub fn is_annotatable_video(path: &Path) -> bool {
    path.extension().and_then(|e| e.to_str()).is_some_and(|e| {
        ["mp4", "m4v", "mov"]
            .iter()
            .any(|x| e.eq_ignore_ascii_case(x))
    })
}

/// A backend failure: `Backend` lets the next backend try, `Final` ends the call (cancel, callback error).
#[derive(Debug)]
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub(crate) enum Fail {
    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    Backend(String),
    Final(EngineError),
}

fn force_ffmpeg() -> bool {
    std::env::var("SC_VIDEO_BACKEND").is_ok_and(|v| v.eq_ignore_ascii_case("ffmpeg"))
}

fn need_ffmpeg() -> EngineError {
    EngineError::Unsupported("annotating this video needs ffmpeg (not found)".into())
}

fn cancelled() -> EngineError {
    EngineError::Unsupported("cancelled".into())
}

/// Joins `parts` (same codec, size and frame rate: segments of one screen recording, paused in between) into `dst`,
/// one after the other, without re-encoding. `dst` must not exist; its extension gives the container (`.mov` / `.mp4`).
pub fn concat_videos(parts: &[PathBuf], dst: &Path) -> Result<(), EngineError> {
    if parts.is_empty() {
        return Err(EngineError::Unsupported("no video to join".into()));
    }
    if dst.exists() {
        return Err(EngineError::Io(std::io::Error::new(
            std::io::ErrorKind::AlreadyExists,
            "the destination already exists",
        )));
    }
    for p in parts {
        std::fs::metadata(p)?;
    }
    let tmp = tmp_path(dst);
    let _ = std::fs::remove_file(&tmp);
    let res = if let [one] = parts {
        std::fs::copy(one, &tmp).map(|_| ()).map_err(Into::into)
    } else {
        concat_inner(parts, dst, &tmp)
    };
    match res {
        Ok(()) => sc_savefile::replace(&tmp, dst).map_err(Into::into),
        Err(e) => {
            let _ = std::fs::remove_file(&tmp);
            Err(e)
        }
    }
}

fn concat_inner(parts: &[PathBuf], dst: &Path, tmp: &Path) -> Result<(), EngineError> {
    #[cfg(target_os = "macos")]
    if !force_ffmpeg() {
        match crate::video_mac::concat(parts, tmp) {
            Ok(()) => return Ok(()),
            Err(Fail::Final(e)) => return Err(e),
            Err(Fail::Backend(msg)) => {
                if find_ffmpeg().is_none() {
                    return Err(EngineError::Encode(format!("video: {msg}")));
                }
                let _ = std::fs::remove_file(tmp);
            }
        }
    }
    let _ = force_ffmpeg;
    concat_ffmpeg(parts, dst, tmp)
}

/// The slowest and the fastest speed `trim_video` takes.
pub const SPEED_RANGE: (f64, f64) = (0.1, 10.0);

/// Keeps only `start .. end` (seconds) of the video `src`, played `speed` times as fast (1: unchanged), written to
/// `dst` (same container as its extension, never half-written). Video and audio stay in sync (the sound keeps its
/// pitch); the range is clamped to the video.
pub fn trim_video(
    src: &Path,
    dst: &Path,
    start: f64,
    end: f64,
    speed: f64,
) -> Result<(), EngineError> {
    std::fs::metadata(src)?;
    if !speed.is_finite() || speed < SPEED_RANGE.0 - 1e-9 || speed > SPEED_RANGE.1 + 1e-9 {
        return Err(EngineError::Unsupported(format!(
            "speed {speed} is outside {}..{}",
            SPEED_RANGE.0, SPEED_RANGE.1
        )));
    }
    let start = if start.is_finite() {
        start.max(0.0)
    } else {
        0.0
    };
    if !end.is_finite() || end - start < 0.05 {
        return Err(EngineError::Unsupported("nothing left to keep".into()));
    }
    let tmp = tmp_path(dst);
    let _ = std::fs::remove_file(&tmp);
    let res = trim_inner(src, &tmp, start, end, speed);
    match res {
        Ok(()) => sc_savefile::replace(&tmp, dst).map_err(Into::into),
        Err(e) => {
            let _ = std::fs::remove_file(&tmp);
            Err(e)
        }
    }
}

/// Keeps the part `(x, y, w, h)` of every frame of `src` (fractions of the upright frame, from its top left: a screen
/// recording cut down to the area picked) in `dst` (same container as its extension, never half-written). The audio is
/// kept. macOS: a GPU export; elsewhere, or when that fails: frame by frame.
pub fn crop_video(src: &Path, dst: &Path, part: (f64, f64, f64, f64)) -> Result<(), EngineError> {
    std::fs::metadata(src)?;
    let (x, y, w, h) = part;
    let ok = |v: f64| v.is_finite() && (0.0..=1.0).contains(&v);
    if !(ok(x) && ok(y) && ok(w) && ok(h))
        || w <= 0.0
        || h <= 0.0
        || x + w > 1.0001
        || y + h > 1.0001
    {
        return Err(EngineError::Unsupported(
            "the part to keep is outside the video".into(),
        ));
    }
    let tmp = tmp_path(dst);
    let _ = std::fs::remove_file(&tmp);
    let res = crop_inner(src, dst, &tmp, part);
    match res {
        Ok(()) => sc_savefile::replace(&tmp, dst).map_err(Into::into),
        Err(e) => {
            let _ = std::fs::remove_file(&tmp);
            Err(e)
        }
    }
}

fn crop_inner(
    src: &Path,
    dst: &Path,
    tmp: &Path,
    part: (f64, f64, f64, f64),
) -> Result<(), EngineError> {
    #[cfg(target_os = "macos")]
    if !force_ffmpeg() {
        match crate::video_mac::crop(src, tmp, part) {
            Ok(()) => return Ok(()),
            Err(Fail::Final(e)) => return Err(e),
            // the frame-by-frame path below
            Err(Fail::Backend(_)) => {
                let _ = std::fs::remove_file(tmp);
            }
        }
    }
    let mut f = |_: usize, img: RgbaImage| -> Result<RgbaImage, EngineError> {
        let (cx, cy, cw, ch) = crop_px(img.dimensions(), part);
        Ok(image::imageops::crop_imm(&img, cx, cy, cw, ch).to_image())
    };
    rewrite_inner(src, dst, tmp, &mut f, &mut |_| true)
}

/// The pixels `(x, y, w, h)` of a `size` frame that the fractions `part` cover, inside the frame and at least 2 × 2.
fn crop_px(size: (u32, u32), part: (f64, f64, f64, f64)) -> (u32, u32, u32, u32) {
    let (fw, fh) = (f64::from(size.0), f64::from(size.1));
    let x = ((part.0 * fw).round() as u32).min(size.0.saturating_sub(2));
    let y = ((part.1 * fh).round() as u32).min(size.1.saturating_sub(2));
    let w = ((part.2 * fw).round() as u32).clamp(2, size.0 - x);
    let h = ((part.3 * fh).round() as u32).clamp(2, size.1 - y);
    (x, y, w, h)
}

fn trim_inner(src: &Path, tmp: &Path, start: f64, end: f64, speed: f64) -> Result<(), EngineError> {
    #[cfg(target_os = "macos")]
    if !force_ffmpeg() {
        let res = if (speed - 1.0).abs() < 1e-9 {
            crate::video_mac::trim(src, tmp, start, end)
        } else {
            crate::video_mac::trim_at_speed(src, tmp, start, end, speed)
        };
        match res {
            Ok(()) => return Ok(()),
            Err(Fail::Final(e)) => return Err(e),
            Err(Fail::Backend(msg)) => {
                if find_ffmpeg().is_none() {
                    return Err(EngineError::Encode(format!("video: {msg}")));
                }
                let _ = std::fs::remove_file(tmp);
            }
        }
    }
    let _ = force_ffmpeg;
    trim_ffmpeg(src, tmp, start, end, speed)
}

/// ffmpeg's `atempo` filters for `speed`: a chain of factors each in 0.5 ..= 2 (older ffmpeg takes no other).
fn atempo_chain(speed: f64) -> String {
    let mut left = speed;
    let mut parts = Vec::new();
    while left > 2.0 {
        parts.push("atempo=2".to_string());
        left /= 2.0;
    }
    while left < 0.5 {
        parts.push("atempo=0.5".to_string());
        left /= 0.5;
    }
    parts.push(format!("atempo={left:.6}"));
    parts.join(",")
}

/// ffmpeg: seeks to `start` and re-encodes `end - start` seconds (exact to the frame; audio to AAC), `speed` times
/// as fast (the frame rate stays: frames are dropped or repeated).
fn trim_ffmpeg(
    src: &Path,
    tmp: &Path,
    start: f64,
    end: f64,
    speed: f64,
) -> Result<(), EngineError> {
    let bin = find_ffmpeg().ok_or_else(|| {
        EngineError::Unsupported("trimming this video needs ffmpeg (not found)".into())
    })?;
    let mut c = ffmpeg_base(&bin);
    c.arg("-y")
        .arg("-ss")
        .arg(format!("{start:.3}"))
        .arg("-t")
        .arg(format!("{:.3}", end - start))
        .arg("-i")
        .arg(src)
        .args(["-map", "0:v:0", "-map", "0:a?"]);
    if (speed - 1.0).abs() > 1e-9 {
        // timestamps from 0 (the frames decoded before the seek point would stretch the start), and no longer than
        // the range at its new speed
        c.arg("-filter:v")
            .arg(format!("setpts=(PTS-STARTPTS)/{speed:.6}"))
            .arg("-filter:a")
            .arg(format!("asetpts=PTS-STARTPTS,{}", atempo_chain(speed)))
            .arg("-t")
            .arg(format!("{:.3}", (end - start) / speed));
    }
    let size = poster_ffmpeg(src)?.dimensions();
    let fps = probe_ffmpeg(&bin, src).fps;
    c.args(Encoder::pick(&bin, size).args(size, fps, 18));
    let out = c
        .args([
            "-c:a",
            "aac",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            "-f",
            ffmpeg_container(tmp),
        ])
        .arg(tmp)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .output()?;
    if !out.status.success() {
        return Err(EngineError::Encode(format!(
            "ffmpeg: {}",
            last_line(&out.stderr)
        )));
    }
    Ok(())
}

/// ffmpeg's concat demuxer with stream copy. The demuxer takes its streams from the first part: when only some parts
/// have sound (the microphone was turned on or off during a pause), the silent ones get a silent track first, so no
/// sound is lost whatever part has it.
fn concat_ffmpeg(parts: &[PathBuf], dst: &Path, tmp: &Path) -> Result<(), EngineError> {
    let bin = find_ffmpeg().ok_or_else(|| {
        EngineError::Unsupported("joining videos needs ffmpeg (not found)".into())
    })?;
    let sounds: Vec<Option<(u32, String)>> = parts.iter().map(|p| audio_of(&bin, p)).collect();
    let mut filled: Vec<PathBuf> = Vec::new();
    let mut joined: Vec<PathBuf> = parts.to_vec();
    if let Some((rate, layout)) = sounds.iter().flatten().next().cloned()
        && sounds.iter().any(Option::is_none)
    {
        for (i, p) in parts.iter().enumerate() {
            if sounds[i].is_some() {
                continue;
            }
            let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("mp4");
            let quiet = tmp.with_extension(format!("silent{i}.{ext}"));
            let out = ffmpeg_base(&bin)
                .arg("-y")
                .arg("-i")
                .arg(p)
                .args(["-f", "lavfi", "-i"])
                .arg(format!("anullsrc=r={rate}:cl={layout}"))
                .args([
                    "-map",
                    "0:v:0",
                    "-map",
                    "1:a:0",
                    "-c:v",
                    "copy",
                    "-c:a",
                    "aac",
                    "-b:a",
                    "160k",
                    "-shortest",
                ])
                .args(["-f", ffmpeg_container(p)])
                .arg(&quiet)
                .output();
            match out {
                Ok(o) if o.status.success() => {
                    joined[i] = quiet.clone();
                    filled.push(quiet);
                }
                _ => {
                    let _ = std::fs::remove_file(&quiet);
                }
            }
        }
    }
    let res = concat_list(&bin, &joined, dst, tmp);
    for f in filled {
        let _ = std::fs::remove_file(f);
    }
    res
}

/// The sample rate and channel layout of a file's first audio stream (`None`: no sound).
fn audio_of(bin: &Path, src: &Path) -> Option<(u32, String)> {
    let out = sc_ffmpeg::command(bin)
        .args(["-nostdin", "-hide_banner", "-i"])
        .arg(src)
        .stdin(Stdio::null())
        .output()
        .ok()?;
    parse_audio_line(&String::from_utf8_lossy(&out.stderr))
}

/// `Stream #0:1(und): Audio: aac (LC) (mp4a / 0x6134706D), 48000 Hz, stereo, fltp, 160 kb/s` → (48000, "stereo").
fn parse_audio_line(text: &str) -> Option<(u32, String)> {
    let line = text.lines().find(|l| l.contains("Audio:"))?;
    let mut parts = line.split(", ");
    let rate = parts.by_ref().find_map(|p| {
        p.trim()
            .strip_suffix(" Hz")
            .and_then(|n| n.trim().parse().ok())
    })?;
    let layout = parts
        .next()
        .map(|l| l.trim().split(' ').next().unwrap_or("").to_string())
        .filter(|l| {
            !l.is_empty()
                && l.chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '(' || c == ')')
        })
        .unwrap_or_else(|| "stereo".into());
    Some((rate, layout))
}

fn concat_list(bin: &Path, parts: &[PathBuf], dst: &Path, tmp: &Path) -> Result<(), EngineError> {
    let mut list = String::new();
    for p in parts {
        let abs = std::path::absolute(p)?;
        let mut abs = abs.to_string_lossy().into_owned();
        if cfg!(windows) {
            abs = abs.replace('\\', "/");
        }
        list.push_str(&format!("file '{}'\n", abs.replace('\'', "'\\''")));
    }
    let list_path = tmp.with_extension("txt");
    std::fs::write(&list_path, list)?;
    let out = ffmpeg_base(bin)
        .args(["-y", "-f", "concat", "-safe", "0", "-i"])
        .arg(&list_path)
        .args(["-c", "copy", "-f", ffmpeg_container(dst)])
        .arg(tmp)
        .output();
    let _ = std::fs::remove_file(&list_path);
    let out = out?;
    if !out.status.success() {
        return Err(EngineError::Encode(format!(
            "ffmpeg: {}",
            last_line(&out.stderr)
        )));
    }
    Ok(())
}

/// The first frame, upright (track transform / rotation metadata applied), sRGB RGBA8.
pub fn video_poster(path: &Path) -> Result<RgbaImage, EngineError> {
    std::fs::metadata(path)?;
    #[cfg(target_os = "macos")]
    if !force_ffmpeg() {
        match crate::video_mac::poster(path) {
            Ok(img) => return Ok(img),
            Err(Fail::Final(e)) => return Err(e),
            Err(Fail::Backend(msg)) => {
                if find_ffmpeg().is_none() {
                    return Err(EngineError::Decode(format!("video: {msg}")));
                }
            }
        }
    }
    let _ = force_ffmpeg;
    poster_ffmpeg(path)
}

/// The moments of a video to look at: `count` of them, from `start` (seconds), `speed / fps` seconds apart.
#[derive(Debug, Clone, Copy)]
pub(crate) struct SampleTimes {
    pub start: f64,
    pub speed: f64,
    pub fps: f64,
    pub count: usize,
}

/// Gets the number of a moment (0: the start, again when another backend starts over) and the upright frame on screen
/// then; `None`: still the one before.
pub(crate) type SampleFn<'a> = dyn FnMut(usize, Option<RgbaImage>) -> Result<(), EngineError> + 'a;

/// How long the video is, in seconds.
pub(crate) fn video_duration(path: &Path) -> Result<f64, EngineError> {
    #[cfg(target_os = "macos")]
    if !force_ffmpeg()
        && let Ok(d) = crate::video_mac::duration(path)
        && d > 0.0
    {
        return Ok(d);
    }
    let bin = find_ffmpeg().ok_or_else(need_ffmpeg)?;
    let d = probe_ffmpeg(&bin, path).duration;
    if d > 0.0 {
        Ok(d)
    } else {
        Err(EngineError::Decode("the video has no length".into()))
    }
}

/// Goes through the frames of `src` shown at `times`, in order and one at a time, `times.count` calls of `emit` in all
/// (the last frame stays when the video ends before). `lead`: seconds read before the first moment, to find a frame that was already on screen then.
pub(crate) fn sample_video(
    src: &Path,
    times: SampleTimes,
    lead: f64,
    emit: &mut SampleFn,
) -> Result<(), EngineError> {
    #[cfg(target_os = "macos")]
    if !force_ffmpeg() {
        match crate::video_mac::sample(src, times, emit) {
            Ok(()) => return Ok(()),
            Err(Fail::Final(e)) => return Err(e),
            Err(Fail::Backend(msg)) => {
                if find_ffmpeg().is_none() {
                    return Err(EngineError::Decode(format!("video: {msg}")));
                }
            }
        }
    }
    let _ = force_ffmpeg;
    sample_ffmpeg(src, times, lead, emit)
}

fn sample_ffmpeg(
    src: &Path,
    times: SampleTimes,
    lead: f64,
    emit: &mut SampleFn,
) -> Result<(), EngineError> {
    let bin = find_ffmpeg().ok_or_else(need_ffmpeg)?;
    let (w, h) = poster_ffmpeg(src)?.dimensions();
    let SampleTimes {
        start,
        speed,
        fps,
        count,
    } = times;
    let lead = lead.min(start);
    let mut reader = ffmpeg_base(&bin)
        .arg("-ss")
        .arg(format!("{:.3}", start - lead))
        .arg("-i")
        .arg(src)
        // the first moment is time 0; frames before it only say what is on screen then
        .args(["-map", "0:v:0", "-an", "-vf"])
        .arg(format!(
            "setpts=(PTS-{lead:.6}/TB)/{speed:.6},fps=fps={fps}:start_time=0:round=up"
        ))
        .args(["-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;
    let mut rd = reader.stdout.take().expect("piped stdout");
    let mut buf = vec![0u8; w as usize * h as usize * 4];
    let mut last: Vec<u8> = Vec::new();
    let result = (|| {
        let mut ended = false;
        for i in 0..count {
            ended = ended || !read_full(&mut rd, &mut buf)?;
            if ended && last.is_empty() {
                return Err(EngineError::Decode("the video has no frames".into()));
            }
            if ended || buf == last {
                emit(i, None)?;
                continue;
            }
            last.clone_from(&buf);
            let img = RgbaImage::from_raw(w, h, buf.clone())
                .ok_or_else(|| EngineError::Decode("frame size mismatch".into()))?;
            emit(i, Some(img))?;
        }
        Ok(())
    })();
    let _ = reader.kill();
    let _ = reader.wait();
    result
}

/// Re-encodes `src` to `dst` (same container as `dst`'s extension): every frame, upright, goes through `f`
/// (frame index, RGBA) and the returned image is encoded. All returned frames must share one size (it may differ from
/// the source, e.g. a crop); odd sizes are trimmed to even. Audio tracks are copied unchanged.
/// `progress(fraction in 0..=1)` is called as frames go out; returning `false` cancels (`Unsupported("cancelled")`),
/// and `dst` is never left half-written (written to a temp file next to it, renamed at the end).
pub fn rewrite_video(
    src: &Path,
    dst: &Path,
    f: &mut FrameFn,
    progress: &mut dyn FnMut(f32) -> bool,
) -> Result<(), EngineError> {
    std::fs::metadata(src)?;
    let tmp = tmp_path(dst);
    let _ = std::fs::remove_file(&tmp);
    let res = rewrite_inner(src, dst, &tmp, f, progress);
    match res {
        Ok(()) => sc_savefile::replace(&tmp, dst).map_err(Into::into),
        Err(e) => {
            let _ = std::fs::remove_file(&tmp);
            Err(e)
        }
    }
}

fn rewrite_inner(
    src: &Path,
    dst: &Path,
    tmp: &Path,
    f: &mut FrameFn,
    progress: &mut dyn FnMut(f32) -> bool,
) -> Result<(), EngineError> {
    #[cfg(target_os = "macos")]
    if !force_ffmpeg() {
        match crate::video_mac::rewrite(src, dst, tmp, f, progress) {
            Ok(()) => return Ok(()),
            Err(Fail::Final(e)) => return Err(e),
            Err(Fail::Backend(msg)) => {
                if find_ffmpeg().is_none() {
                    return Err(EngineError::Encode(format!("video: {msg}")));
                }
                let _ = std::fs::remove_file(tmp);
            }
        }
    }
    let _ = force_ffmpeg;
    rewrite_ffmpeg(src, dst, tmp, f, progress)
}

pub(crate) fn tmp_path(dst: &Path) -> PathBuf {
    let name = dst.file_name().and_then(|n| n.to_str()).unwrap_or("video");
    let ext = dst.extension().and_then(|e| e.to_str()).unwrap_or("mp4");
    sc_savefile::temp_path(dst, &format!(".{name}.sc-tmp.{ext}"))
}

/// Container name ffmpeg's `-f` wants for `dst` (".m4v" would otherwise pick the raw MPEG-4 video muxer).
fn ffmpeg_container(dst: &Path) -> &'static str {
    match dst
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .as_deref()
    {
        Some("mov") => "mov",
        _ => "mp4",
    }
}

/// Trims the right / bottom pixel of an odd-sized frame (H.264 needs even dimensions).
pub(crate) fn trim_even(img: RgbaImage) -> RgbaImage {
    let (w, h) = img.dimensions();
    let (nw, nh) = (w & !1, h & !1);
    if (nw, nh) == (w, h) || nw == 0 || nh == 0 {
        return img;
    }
    let mut out = Vec::with_capacity(nw as usize * nh as usize * 4);
    let stride = w as usize * 4;
    let raw = img.as_raw();
    for y in 0..nh as usize {
        out.extend_from_slice(&raw[y * stride..y * stride + nw as usize * 4]);
    }
    RgbaImage::from_raw(nw, nh, out).expect("trimmed buffer matches its size")
}

/// Source-over blend of `overlay` (straight alpha) onto `dst`, over their common top-left area. Rows run in parallel.
pub fn blend_over(dst: &mut RgbaImage, overlay: &RgbaImage) {
    let w = dst.width().min(overlay.width()) as usize;
    let rows = dst.height().min(overlay.height()) as usize;
    if w == 0 || rows == 0 {
        return;
    }
    let dstride = dst.width() as usize * 4;
    let ostride = overlay.width() as usize * 4;
    let o = overlay.as_raw();
    dst.as_mut()
        .par_chunks_mut(dstride)
        .take(rows)
        .enumerate()
        .for_each(|(y, drow)| {
            let orow = &o[y * ostride..y * ostride + w * 4];
            for (d, s) in drow[..w * 4]
                .as_chunks_mut::<4>()
                .0
                .iter_mut()
                .zip(orow.as_chunks::<4>().0)
            {
                blend_px(d, s);
            }
        });
}

#[inline]
fn div255(v: u32) -> u32 {
    (v + 128 + ((v + 128) >> 8)) >> 8
}

#[inline]
fn blend_px(d: &mut [u8], s: &[u8]) {
    let sa = u32::from(s[3]);
    if sa == 0 {
        return;
    }
    if sa == 255 {
        d.copy_from_slice(s);
        return;
    }
    let da = u32::from(d[3]);
    if da == 255 {
        for i in 0..3 {
            d[i] = div255(u32::from(s[i]) * sa + u32::from(d[i]) * (255 - sa)) as u8;
        }
        return;
    }
    // general case: out_a = sa + da (1 - sa); c = (s sa + d da (1 - sa)) / out_a
    let dw = div255(da * (255 - sa));
    let oa = sa + dw;
    if oa == 0 {
        return;
    }
    for i in 0..3 {
        let num = u32::from(s[i]) * sa + u32::from(d[i]) * dw;
        d[i] = ((num + oa / 2) / oa).min(255) as u8;
    }
    d[3] = oa.min(255) as u8;
}

// ---------------------------------------------------------------- ffmpeg backend

fn ffmpeg_base(bin: &Path) -> Command {
    let mut c = sc_ffmpeg::command(bin);
    c.args(["-nostdin", "-hide_banner", "-loglevel", "error"]);
    c
}

fn last_line(stderr: &[u8]) -> String {
    String::from_utf8_lossy(stderr)
        .lines()
        .rev()
        .find(|l| !l.trim().is_empty())
        .unwrap_or("failed")
        .trim()
        .to_owned()
}

/// First frame through ffmpeg (which applies the rotation metadata).
pub(crate) fn poster_ffmpeg(path: &Path) -> Result<RgbaImage, EngineError> {
    let bin = find_ffmpeg().ok_or_else(need_ffmpeg)?;
    let out = ffmpeg_base(&bin)
        .arg("-i")
        .arg(path)
        .args([
            "-frames:v",
            "1",
            "-an",
            "-f",
            "image2pipe",
            "-c:v",
            "pam",
            "-pix_fmt",
            "rgba",
            "pipe:1",
        ])
        .stdin(Stdio::null())
        .output()?;
    if !out.status.success() || out.stdout.is_empty() {
        return Err(EngineError::Decode(format!(
            "ffmpeg: {}",
            last_line(&out.stderr)
        )));
    }
    let img = image::load_from_memory_with_format(&out.stdout, image::ImageFormat::Pnm)?;
    Ok(img.to_rgba8())
}

struct StreamInfo {
    fps: f64,
    duration: f64,
}

/// Frame rate and duration, from what `ffmpeg -i` prints (works without ffprobe).
fn probe_ffmpeg(bin: &Path, src: &Path) -> StreamInfo {
    let out = sc_ffmpeg::command(bin)
        .args(["-nostdin", "-hide_banner", "-i"])
        .arg(src)
        .stdin(Stdio::null())
        .output();
    let text = out
        .map(|o| String::from_utf8_lossy(&o.stderr).into_owned())
        .unwrap_or_default();
    let mut fps = 0.0;
    let mut duration = 0.0;
    for line in text.lines() {
        let line = line.trim();
        if let Some(rest) = line.strip_prefix("Duration:") {
            let t = rest.split(',').next().unwrap_or("").trim();
            let mut it = t.split(':').filter_map(|p| p.parse::<f64>().ok());
            if let (Some(h), Some(m), Some(s)) = (it.next(), it.next(), it.next()) {
                duration = h * 3600.0 + m * 60.0 + s;
            }
        } else if fps == 0.0 && line.contains("Video:") {
            // "..., 320x240 [SAR 1:1 DAR 4:3], 10 fps, 10 tbr, ..."
            for part in line.split(", ") {
                if let Some(n) = part.trim().strip_suffix(" fps")
                    && let Ok(v) = n.trim().parse::<f64>()
                {
                    fps = v;
                }
            }
        }
    }
    StreamInfo {
        fps: if fps.is_finite() && fps >= 1.0 {
            fps
        } else {
            30.0
        },
        duration,
    }
}

struct Writer {
    child: Child,
}

fn spawn_writer(
    bin: &Path,
    src: &Path,
    tmp: &Path,
    dst: &Path,
    (w, h): (u32, u32),
    fps: f64,
) -> Result<Writer, EngineError> {
    let mut c = ffmpeg_base(bin);
    c.arg("-y")
        .args(["-f", "rawvideo", "-pix_fmt", "rgba", "-s"])
        .arg(format!("{w}x{h}"))
        .arg("-r")
        .arg(format!("{fps}"))
        .args(["-i", "pipe:0", "-i"])
        .arg(src)
        .args(["-map", "0:v", "-map", "1:a?", "-c:a", "copy"]);
    c.args(Encoder::pick(bin, (w, h)).args((w, h), fps, 18));
    c.args([
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        "-f",
        ffmpeg_container(dst),
    ])
    .arg(tmp)
    .stdin(Stdio::piped())
    .stdout(Stdio::null())
    .stderr(Stdio::piped());
    Ok(Writer { child: c.spawn()? })
}

pub(crate) fn rewrite_ffmpeg(
    src: &Path,
    dst: &Path,
    tmp: &Path,
    f: &mut FrameFn,
    progress: &mut dyn FnMut(f32) -> bool,
) -> Result<(), EngineError> {
    let bin = find_ffmpeg().ok_or_else(need_ffmpeg)?;
    let info = probe_ffmpeg(&bin, src);
    // the upright size (rotation metadata applied), as ffmpeg's decoder delivers it
    let (w, h) = poster_ffmpeg(src)?.dimensions();
    let frame_bytes = w as usize * h as usize * 4;
    let total = (info.duration * info.fps).round().max(1.0);

    let mut reader = ffmpeg_base(&bin)
        .arg("-i")
        .arg(src)
        .args(["-an", "-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;
    let mut rd = reader.stdout.take().expect("piped stdout");
    let mut writer: Option<(Writer, (u32, u32))> = None;
    let mut buf = vec![0u8; frame_bytes];
    let mut index = 0usize;

    let result = (|| -> Result<(), EngineError> {
        loop {
            if !read_full(&mut rd, &mut buf)? {
                break;
            }
            let frame = RgbaImage::from_raw(w, h, buf.clone())
                .ok_or_else(|| EngineError::Decode("frame size mismatch".into()))?;
            let out = trim_even(f(index, frame)?);
            let size = out.dimensions();
            if size.0 == 0 || size.1 == 0 {
                return Err(EngineError::Encode("empty frame".into()));
            }
            if writer.is_none() {
                writer = Some((spawn_writer(&bin, src, tmp, dst, size, info.fps)?, size));
            }
            let (wr, wsize) = writer.as_mut().expect("writer started");
            if *wsize != size {
                return Err(EngineError::Encode("frames changed size".into()));
            }
            let stdin = wr.child.stdin.as_mut().expect("piped stdin");
            if stdin.write_all(out.as_raw()).is_err() {
                return Err(writer_error(writer.take().map(|(w, _)| w)));
            }
            index += 1;
            if !progress((index as f64 / total).min(0.99) as f32) {
                return Err(cancelled());
            }
        }
        Ok(())
    })();

    let _ = reader.kill();
    let _ = reader.wait();
    if let Err(e) = result {
        if let Some((mut w, _)) = writer {
            let _ = w.child.kill();
            let _ = w.child.wait();
        }
        return Err(e);
    }
    let Some((mut wr, _)) = writer else {
        return Err(EngineError::Decode("the video has no frames".into()));
    };
    drop(wr.child.stdin.take());
    let mut err = Vec::new();
    if let Some(mut s) = wr.child.stderr.take() {
        let _ = s.read_to_end(&mut err);
    }
    let status = wr.child.wait()?;
    if !status.success() {
        return Err(EngineError::Encode(format!("ffmpeg: {}", last_line(&err))));
    }
    progress(1.0);
    Ok(())
}

fn writer_error(w: Option<Writer>) -> EngineError {
    let Some(mut w) = w else {
        return EngineError::Encode("ffmpeg stopped".into());
    };
    drop(w.child.stdin.take());
    let mut err = Vec::new();
    if let Some(mut s) = w.child.stderr.take() {
        let _ = s.read_to_end(&mut err);
    }
    let _ = w.child.wait();
    EngineError::Encode(format!("ffmpeg: {}", last_line(&err)))
}

/// Fills `buf` from `r`; `false` at a clean end of stream (a trailing partial frame is dropped).
fn read_full(r: &mut impl Read, buf: &mut [u8]) -> Result<bool, EngineError> {
    let mut got = 0;
    while got < buf.len() {
        let n = r.read(&mut buf[got..])?;
        if n == 0 {
            return Ok(false);
        }
        got += n;
    }
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    fn ffmpeg_bin() -> Option<PathBuf> {
        find_ffmpeg()
    }

    fn ffprobe_bin() -> Option<PathBuf> {
        let ff = find_ffmpeg()?;
        let p = ff.with_file_name(if cfg!(windows) {
            "ffprobe.exe"
        } else {
            "ffprobe"
        });
        p.is_file().then_some(p)
    }

    fn run(bin: &Path, args: &[&str]) -> bool {
        Command::new(bin)
            .args(["-nostdin", "-loglevel", "error", "-y"])
            .args(args)
            .stdin(Stdio::null())
            .status()
            .is_ok_and(|s| s.success())
    }

    /// 320x240, 10 fps, 1 s clip (optionally with audio) in `dir`.
    fn make_video(dir: &Path, name: &str, audio: bool) -> Option<PathBuf> {
        let bin = ffmpeg_bin()?;
        let out = dir.join(name);
        let mut args = vec!["-f", "lavfi", "-i", "testsrc=size=320x240:rate=10"];
        if audio {
            args.extend(["-f", "lavfi", "-i", "sine=frequency=440"]);
        }
        args.extend(["-t", "1", "-c:v", "libx264", "-pix_fmt", "yuv420p"]);
        if audio {
            args.extend(["-c:a", "aac"]);
        }
        args.push(out.to_str().unwrap());
        run(&bin, &args).then_some(out)
    }

    fn probe(file: &Path, entries: &str) -> Option<String> {
        let p = ffprobe_bin()?;
        let o = Command::new(p)
            .args([
                "-v",
                "error",
                "-count_frames",
                "-show_entries",
                entries,
                "-of",
                "csv=p=0",
            ])
            .arg(file)
            .output()
            .ok()?;
        Some(String::from_utf8_lossy(&o.stdout).into_owned())
    }

    type PosterFn = fn(&Path) -> Result<RgbaImage, EngineError>;
    type RewriteFn = fn(
        &Path,
        &Path,
        &Path,
        &mut FrameFn,
        &mut dyn FnMut(f32) -> bool,
    ) -> Result<(), EngineError>;

    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    fn flat(f: Fail) -> EngineError {
        match f {
            Fail::Final(e) => e,
            Fail::Backend(m) => EngineError::Decode(m),
        }
    }

    /// The primary backend called directly (AVFoundation on macOS: no silent fallback to ffmpeg, so a pass proves
    /// it works), and the ffmpeg backend.
    fn backends() -> Vec<(&'static str, PosterFn, RewriteFn)> {
        let mut v: Vec<(&'static str, PosterFn, RewriteFn)> = Vec::new();
        #[cfg(target_os = "macos")]
        v.push((
            "avfoundation",
            |p| crate::video_mac::poster(p).map_err(flat),
            |s, d, t, f, p| {
                let r = crate::video_mac::rewrite(s, d, t, f, p).map_err(flat);
                if r.is_ok() {
                    sc_savefile::replace(t, d)?;
                } else {
                    let _ = std::fs::remove_file(t);
                }
                r
            },
        ));
        #[cfg(not(target_os = "macos"))]
        v.push(("default", video_poster, |s, d, _t, f, p| {
            rewrite_video(s, d, f, p)
        }));
        v.push(("ffmpeg", poster_ffmpeg, |s, d, t, f, p| {
            let r = rewrite_ffmpeg(s, d, t, f, p);
            if r.is_ok() {
                sc_savefile::replace(t, d)?;
            } else {
                let _ = std::fs::remove_file(t);
            }
            r
        }));
        v
    }

    #[test]
    fn extension_check() {
        for ok in ["a.mp4", "a.MOV", "x/y.m4v"] {
            assert!(is_annotatable_video(Path::new(ok)), "{ok}");
        }
        for no in ["a.webm", "a.mkv", "a.gif", "a"] {
            assert!(!is_annotatable_video(Path::new(no)), "{no}");
        }
    }

    #[test]
    fn blend_matches_source_over() {
        let mut dst = RgbaImage::from_pixel(2, 1, image::Rgba([200, 100, 0, 255]));
        let mut ov = RgbaImage::new(2, 1);
        ov.put_pixel(0, 0, image::Rgba([0, 0, 255, 128]));
        ov.put_pixel(1, 0, image::Rgba([9, 9, 9, 255]));
        blend_over(&mut dst, &ov);
        let p = dst.get_pixel(0, 0).0;
        assert!((i32::from(p[0]) - 100).abs() <= 1 && (i32::from(p[1]) - 50).abs() <= 1);
        assert!((i32::from(p[2]) - 128).abs() <= 1 && p[3] == 255);
        assert_eq!(dst.get_pixel(1, 0).0, [9, 9, 9, 255]);
        // transparent destination keeps the overlay color
        let mut clear = RgbaImage::new(1, 1);
        blend_over(
            &mut clear,
            &RgbaImage::from_pixel(1, 1, image::Rgba([10, 20, 30, 100])),
        );
        assert_eq!(clear.get_pixel(0, 0).0, [10, 20, 30, 100]);
    }

    #[test]
    fn poster_size_and_content() {
        let dir = tempfile::tempdir().unwrap();
        let Some(v) = make_video(dir.path(), "a.mov", false) else {
            eprintln!("skipped: no ffmpeg");
            return;
        };
        for (name, poster, _) in backends() {
            let img = poster(&v).unwrap_or_else(|e| panic!("{name}: {e}"));
            assert_eq!(img.dimensions(), (320, 240), "{name}");
            assert!(
                img.pixels().any(|p| p.0[0] != p.0[1]),
                "{name}: poster is not a color picture"
            );
        }
        assert!(video_poster(&dir.path().join("missing.mov")).is_err());
    }

    #[test]
    fn decode_file_opens_a_video_as_its_poster() {
        let dir = tempfile::tempdir().unwrap();
        let Some(v) = make_video(dir.path(), "a.MOV", false) else {
            eprintln!("skipped: no ffmpeg");
            return;
        };
        let (raster, info, _) = crate::decode_file(&v, &crate::DecodeOptions::default()).unwrap();
        assert_eq!((raster.width, raster.height), (320, 240));
        assert_eq!(raster.pixels.len(), 320 * 240 * 4);
        assert_eq!(info.format, "mov");
    }

    #[test]
    fn rewrite_round_trip_keeps_frames_size_audio_and_color() {
        let dir = tempfile::tempdir().unwrap();
        let Some(v) = make_video(dir.path(), "a.mp4", true) else {
            eprintln!("skipped: no ffmpeg");
            return;
        };
        let reference = video_poster(&v).unwrap();
        for (name, _poster, rewrite) in backends() {
            for ext in ["mp4", "mov", "m4v"] {
                let out = dir.path().join(format!("out-{name}.{ext}"));
                let n = AtomicUsize::new(0);
                let mut last = 0.0f32;
                rewrite(
                    &v,
                    &out,
                    &tmp_path(&out),
                    &mut |i, img| {
                        assert_eq!(i, n.fetch_add(1, Ordering::SeqCst));
                        Ok(img)
                    },
                    &mut |p| {
                        assert!((0.0..=1.0).contains(&p));
                        last = p;
                        true
                    },
                )
                .unwrap_or_else(|e| panic!("{name}/{ext}: {e}"));
                assert_eq!(n.load(Ordering::SeqCst), 10, "{name}/{ext}: frames seen");
                assert!(last > 0.9, "{name}/{ext}: progress reached {last}");
                assert!(!tmp_path(&out).exists());
                let poster = video_poster(&out).unwrap_or_else(|e| panic!("{name}/{ext}: {e}"));
                assert_eq!(poster.dimensions(), (320, 240));
                // a color-matrix mistake would shift the mean by tens of levels
                let diff: u64 = poster
                    .pixels()
                    .zip(reference.pixels())
                    .map(|(a, b)| {
                        (0..3)
                            .map(|c| u64::from(a.0[c].abs_diff(b.0[c])))
                            .sum::<u64>()
                    })
                    .sum();
                let mean = diff as f64 / (320.0 * 240.0 * 3.0);
                assert!(mean < 6.0, "{name}/{ext}: mean color drift {mean}");
                if let Some(count) = probe(&out, "stream=nb_read_frames") {
                    assert_eq!(
                        count.trim().lines().next(),
                        Some("10"),
                        "{name}/{ext}: output frames {count:?}"
                    );
                }
                if let Some(kinds) = probe(&out, "stream=codec_type") {
                    assert!(
                        kinds.contains("audio"),
                        "{name}/{ext}: audio dropped ({kinds:?})"
                    );
                    assert!(kinds.contains("video"), "{name}/{ext}: {kinds:?}");
                }
            }
        }
    }

    #[test]
    fn rewrite_draws_on_frames_and_crops_to_even() {
        let dir = tempfile::tempdir().unwrap();
        let Some(v) = make_video(dir.path(), "a.mov", false) else {
            eprintln!("skipped: no ffmpeg");
            return;
        };
        for (name, _poster, rewrite) in backends() {
            let out = dir.path().join(format!("crop-{name}.mov"));
            rewrite(
                &v,
                &out,
                &tmp_path(&out),
                &mut |_, img| {
                    // crop to 101x75 (odd) after painting a pure green block in the corner
                    let mut img = img;
                    for y in 0..40 {
                        for x in 0..40 {
                            img.put_pixel(x, y, image::Rgba([0, 255, 0, 255]));
                        }
                    }
                    Ok(image::imageops::crop_imm(&img, 0, 0, 101, 75).to_image())
                },
                &mut |_| true,
            )
            .unwrap_or_else(|e| panic!("{name}: {e}"));
            let poster = video_poster(&out).unwrap();
            assert_eq!(poster.dimensions(), (100, 74), "{name}");
            let p = poster.get_pixel(10, 10).0;
            assert!(
                p[1] > 200 && p[0] < 60 && p[2] < 60,
                "{name}: green block lost: {p:?}"
            );
        }
    }

    #[test]
    fn rotated_source_comes_out_upright() {
        let dir = tempfile::tempdir().unwrap();
        let Some(bin) = ffmpeg_bin() else {
            eprintln!("skipped: no ffmpeg");
            return;
        };
        let Some(plain) = make_video(dir.path(), "plain.mp4", true) else {
            return;
        };
        let rotated = dir.path().join("rot.mp4");
        // a 90 degree display matrix on the track: stored 320x240, shown 240x320
        if !run(
            &bin,
            &[
                "-display_rotation",
                "90",
                "-i",
                plain.to_str().unwrap(),
                "-c",
                "copy",
                rotated.to_str().unwrap(),
            ],
        ) {
            eprintln!("skipped: ffmpeg cannot write a display matrix");
            return;
        }
        for (name, poster, rewrite) in backends() {
            let img = poster(&rotated).unwrap_or_else(|e| panic!("{name}: {e}"));
            assert_eq!(img.dimensions(), (240, 320), "{name}: poster not upright");
            let out = dir.path().join(format!("rot-out-{name}.mp4"));
            let size = std::cell::Cell::new((0, 0));
            rewrite(
                &rotated,
                &out,
                &tmp_path(&out),
                &mut |_, img| {
                    size.set(img.dimensions());
                    Ok(img)
                },
                &mut |_| true,
            )
            .unwrap_or_else(|e| panic!("{name}: {e}"));
            assert_eq!(
                size.get(),
                (240, 320),
                "{name}: callback frames not upright"
            );
            let again = video_poster(&out).unwrap();
            assert_eq!(again.dimensions(), (240, 320), "{name}: output not upright");
        }
    }

    /// Duration of `file` in seconds: AVFoundation on macOS, `ffmpeg -i` elsewhere.
    fn duration_of(file: &Path) -> Option<f64> {
        #[cfg(target_os = "macos")]
        {
            crate::video_mac::duration_of(file).ok()
        }
        #[cfg(not(target_os = "macos"))]
        {
            Some(probe_ffmpeg(&find_ffmpeg()?, file).duration)
        }
    }

    #[test]
    fn trim_keeps_the_range() {
        let dir = tempfile::tempdir().unwrap();
        for ext in ["mov", "mp4"] {
            let Some(v) = make_video(dir.path(), &format!("long.{ext}"), true) else {
                eprintln!("skipped: no ffmpeg to make test videos");
                return;
            };
            let out = dir.path().join(format!("short.{ext}"));
            trim_video(&v, &out, 0.3, 0.8, 1.0).unwrap_or_else(|e| panic!("{ext}: {e}"));
            assert!(!tmp_path(&out).exists(), "{ext}: temp file left");
            let d = duration_of(&out).expect("trimmed duration");
            assert!((d - 0.5).abs() < 0.15, "{ext}: {d}s is not about 0.5 s");
            assert_eq!(video_poster(&out).unwrap().dimensions(), (320, 240));
            // nothing left: refused
            assert!(trim_video(&v, &out, 0.5, 0.5, 1.0).is_err());
        }
    }

    #[test]
    fn trim_at_speed_changes_the_length() {
        let dir = tempfile::tempdir().unwrap();
        for ext in ["mov", "mp4"] {
            let Some(v) = make_video(dir.path(), &format!("long.{ext}"), true) else {
                eprintln!("skipped: no ffmpeg to make test videos");
                return;
            };
            let fast = dir.path().join(format!("fast.{ext}"));
            trim_video(&v, &fast, 0.2, 1.0, 2.0).unwrap_or_else(|e| panic!("{ext}: {e}"));
            assert!(!tmp_path(&fast).exists(), "{ext}: temp file left");
            let d = duration_of(&fast).expect("fast duration");
            assert!((d - 0.4).abs() < 0.15, "{ext}: {d}s is not about 0.4 s");
            let slow = dir.path().join(format!("slow.{ext}"));
            trim_video(&v, &slow, 0.2, 0.6, 0.5).unwrap_or_else(|e| panic!("{ext}: {e}"));
            let d = duration_of(&slow).expect("slow duration");
            assert!((d - 0.8).abs() < 0.2, "{ext}: {d}s is not about 0.8 s");
            assert_eq!(video_poster(&slow).unwrap().dimensions(), (320, 240));
            // a speed out of range: refused
            assert!(trim_video(&v, &slow, 0.2, 0.6, 0.0).is_err());
            assert!(trim_video(&v, &slow, 0.2, 0.6, 50.0).is_err());
        }
    }

    #[test]
    fn atempo_chain_stays_in_range() {
        assert_eq!(atempo_chain(1.5), "atempo=1.500000");
        assert_eq!(
            atempo_chain(10.0),
            "atempo=2,atempo=2,atempo=2,atempo=1.250000"
        );
        assert_eq!(
            atempo_chain(0.1),
            "atempo=0.5,atempo=0.5,atempo=0.5,atempo=0.800000"
        );
    }

    #[test]
    fn crop_keeps_the_part() {
        let dir = tempfile::tempdir().unwrap();
        for ext in ["mov", "mp4"] {
            let Some(v) = make_video(dir.path(), &format!("screen.{ext}"), true) else {
                eprintln!("skipped: no ffmpeg to make test videos");
                return;
            };
            let out = dir.path().join(format!("area.{ext}"));
            crop_video(&v, &out, (0.25, 0.5, 0.5, 0.5)).unwrap_or_else(|e| panic!("{ext}: {e}"));
            assert!(!tmp_path(&out).exists(), "{ext}: temp file left");
            assert_eq!(
                video_poster(&out).unwrap().dimensions(),
                (160, 120),
                "{ext}"
            );
            let (a, b) = (duration_of(&v).unwrap(), duration_of(&out).unwrap());
            assert!((a - b).abs() < 0.15, "{ext}: {b}s is not {a}s");
            // a part outside the video: refused
            assert!(crop_video(&v, &out, (0.8, 0.0, 0.5, 1.0)).is_err());
        }
    }

    #[test]
    fn crop_pixels_stay_inside_the_frame() {
        assert_eq!(
            crop_px((320, 240), (0.25, 0.5, 0.5, 0.5)),
            (80, 120, 160, 120)
        );
        assert_eq!(crop_px((320, 240), (0.0, 0.0, 1.0, 1.0)), (0, 0, 320, 240));
        // rounding past the edge, and a sliver: clamped, at least 2 pixels
        assert_eq!(
            crop_px((100, 100), (0.999, 0.999, 0.001, 0.001)),
            (98, 98, 2, 2)
        );
    }

    #[test]
    fn concat_joins_parts_without_reencoding() {
        let dir = tempfile::tempdir().unwrap();
        for ext in ["mov", "mp4"] {
            let mut parts = Vec::new();
            for i in 0..3 {
                match make_video(dir.path(), &format!("part{i}.{ext}"), false) {
                    Some(p) => parts.push(p),
                    None => {
                        eprintln!("skipped: no ffmpeg to make test videos");
                        return;
                    }
                }
            }
            let one = duration_of(&parts[0]).expect("part duration");
            let out = dir.path().join(format!("joined.{ext}"));
            concat_videos(&parts, &out).unwrap_or_else(|e| panic!("{ext}: {e}"));
            assert!(!tmp_path(&out).exists(), "{ext}: temp file left");
            let total = duration_of(&out).expect("joined duration");
            assert!(
                (total - 3.0 * one).abs() < 0.2,
                "{ext}: {total}s is not 3 x {one}s"
            );
            let img = video_poster(&out).unwrap();
            assert_eq!(img.dimensions(), (320, 240), "{ext}: frame size");
            // existing destination: refused, untouched
            assert!(concat_videos(&parts, &out).is_err());
            // a single part is a plain copy
            let copy = dir.path().join(format!("copy.{ext}"));
            concat_videos(&parts[..1], &copy).unwrap();
            assert_eq!(
                std::fs::read(&copy).unwrap(),
                std::fs::read(&parts[0]).unwrap()
            );
        }
    }

    #[test]
    fn concat_keeps_the_audio_of_the_parts() {
        let dir = tempfile::tempdir().unwrap();
        for ext in ["mov", "mp4"] {
            // the middle part has no audio: a gap, not a failure
            let mut parts = Vec::new();
            for (i, audio) in [true, false, true].into_iter().enumerate() {
                match make_video(dir.path(), &format!("a{i}.{ext}"), audio) {
                    Some(p) => parts.push(p),
                    None => {
                        eprintln!("skipped: no ffmpeg to make test videos");
                        return;
                    }
                }
            }
            let out = dir.path().join(format!("audio-joined.{ext}"));
            concat_videos(&parts, &out).unwrap_or_else(|e| panic!("{ext}: {e}"));
            let total = duration_of(&out).expect("joined duration");
            assert!(
                (total - 3.0).abs() < 0.3,
                "{ext}: {total}s is not about 3 s"
            );
            if let Some(kinds) = probe(&out, "stream=codec_type") {
                assert!(kinds.contains("audio"), "{ext}: audio dropped ({kinds:?})");
                assert!(kinds.contains("video"), "{ext}: {kinds:?}");
            }
        }
    }

    #[test]
    fn concat_keeps_the_audio_when_the_first_part_is_silent() {
        let Some(bin) = ffmpeg_bin() else { return };
        let dir = tempfile::tempdir().unwrap();
        let mut parts = Vec::new();
        for (i, audio) in [false, true].into_iter().enumerate() {
            match make_video(dir.path(), &format!("s{i}.mp4"), audio) {
                Some(p) => parts.push(p),
                None => return,
            }
        }
        let out = dir.path().join("silent-first.mp4");
        concat_ffmpeg(&parts, &out, &dir.path().join("tmp.mp4")).unwrap();
        let info = Command::new(&bin)
            .arg("-hide_banner")
            .arg("-i")
            .arg(dir.path().join("tmp.mp4"))
            .output()
            .unwrap();
        let text = String::from_utf8_lossy(&info.stderr);
        assert!(text.contains("Audio:"), "audio dropped: {text}");
        // no temporary file left next to the output
        let left: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().contains("silent0"))
            .collect();
        assert!(left.is_empty());
    }

    #[test]
    fn audio_line_is_parsed() {
        assert_eq!(
            parse_audio_line(
                "  Stream #0:1[0x2](und): Audio: aac (LC) (mp4a / 0x6134706D), 48000 Hz, stereo, fltp, 160 kb/s"
            ),
            Some((48000, "stereo".into()))
        );
        assert_eq!(
            parse_audio_line("Stream #0:1: Audio: aac, 44100 Hz, mono, fltp"),
            Some((44100, "mono".into()))
        );
        assert_eq!(parse_audio_line("Stream #0:0: Video: h264"), None);
    }

    #[test]
    fn concat_rejects_bad_input_and_leaves_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let out = dir.path().join("none.mov");
        assert!(concat_videos(&[], &out).is_err());
        let junk = dir.path().join("junk.mov");
        std::fs::write(&junk, b"not a video").unwrap();
        let missing = dir.path().join("missing.mov");
        assert!(concat_videos(&[junk.clone(), missing], &out).is_err());
        assert!(concat_videos(&[junk.clone(), junk], &out).is_err());
        assert!(!out.exists());
        assert!(!tmp_path(&out).exists());
    }

    #[test]
    fn cancel_leaves_no_file() {
        let dir = tempfile::tempdir().unwrap();
        let Some(v) = make_video(dir.path(), "a.mov", true) else {
            eprintln!("skipped: no ffmpeg");
            return;
        };
        for (name, _poster, rewrite) in backends() {
            let out = dir.path().join(format!("cancel-{name}.mov"));
            let mut calls = 0;
            let r = rewrite(
                &v,
                &out,
                &tmp_path(&out),
                &mut |_, img| Ok(img),
                &mut |_| {
                    calls += 1;
                    calls < 3
                },
            );
            assert!(r.is_err(), "{name}: cancel should fail the call");
            assert!(!out.exists(), "{name}: destination written");
            assert!(!tmp_path(&out).exists(), "{name}: temp file left");
        }
    }

    #[test]
    fn callback_errors_abort() {
        let dir = tempfile::tempdir().unwrap();
        let Some(v) = make_video(dir.path(), "a.mp4", false) else {
            eprintln!("skipped: no ffmpeg");
            return;
        };
        for (name, _poster, rewrite) in backends() {
            let out = dir.path().join(format!("err-{name}.mp4"));
            let r = rewrite(
                &v,
                &out,
                &tmp_path(&out),
                &mut |i, img| {
                    if i == 3 {
                        Err(EngineError::Encode("boom".into()))
                    } else {
                        Ok(img)
                    }
                },
                &mut |_| true,
            );
            assert!(
                matches!(r, Err(EngineError::Encode(m)) if m == "boom"),
                "{name}"
            );
            assert!(!out.exists());
        }
    }

    /// Manual timing: `SC_VIDEO_PERF_FILE=clip.mp4 cargo test -p sc-engine perf -- --ignored --nocapture`
    /// (set `SC_VIDEO_BACKEND=ffmpeg` to time the ffmpeg path).
    #[test]
    #[ignore]
    fn perf_overlay_blend() {
        let Some(file) = std::env::var_os("SC_VIDEO_PERF_FILE") else {
            return;
        };
        let dir = tempfile::tempdir().unwrap();
        let out = dir.path().join("perf.mp4");
        let first = video_poster(Path::new(&file)).unwrap();
        let mut overlay = RgbaImage::new(first.width(), first.height());
        for y in 100..300 {
            for x in 100..600 {
                overlay.put_pixel(x, y, image::Rgba([255, 0, 0, 128]));
            }
        }
        let t = std::time::Instant::now();
        let mut n = 0;
        rewrite_video(
            Path::new(&file),
            &out,
            &mut |_, mut img| {
                n += 1;
                blend_over(&mut img, &overlay);
                Ok(img)
            },
            &mut |_| true,
        )
        .unwrap();
        eprintln!(
            "{n} frames in {:.1}s ({:.1} fps)",
            t.elapsed().as_secs_f64(),
            f64::from(n) / t.elapsed().as_secs_f64()
        );
    }
}
