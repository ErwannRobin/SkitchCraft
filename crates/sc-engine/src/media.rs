//! Animated images and videos: detection, and saving a rotated / flipped copy.
//!
//! The app plays these in the web view (it has the codecs); the engine only decides what a file is and writes the
//! transformed copy:
//! - GIF, APNG and animated WebP are re-encoded frame by frame;
//! - MP4 / MOV / M4V are rotated and flipped losslessly by rewriting the video track's display matrix;
//! - anything else (WebM, MKV, AVIF...) goes through `ffmpeg` when it is installed.

use std::fs::File;
use std::io::{BufReader, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::process::Command;

use image::codecs::gif::{GifDecoder, GifEncoder, Repeat};
use image::codecs::png::PngDecoder;
use image::{AnimationDecoder, Frame, RgbaImage};
use serde::Serialize;

use crate::EngineError;

/// What the media viewer shows.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum MediaKind {
    /// Several frames (GIF, APNG, animated WebP / AVIF).
    Animated,
    /// A video file.
    Video,
    /// A still image the engine cannot decode itself (AVIF).
    Still,
}

/// A file the media viewer opens instead of the image engine.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaProbe {
    pub kind: MediaKind,
    /// Lower-case container name: "gif", "png", "webp", "avif", "mp4", "mov", "webm"...
    pub format: String,
    /// How a rotated / flipped copy can be saved: "frames", "matrix", "ffmpeg", or null when it cannot.
    pub save: Option<&'static str>,
}

const VIDEO_EXT: [&str; 8] = ["mp4", "m4v", "mov", "webm", "mkv", "ogv", "avi", "3gp"];

fn ext_of(path: &Path) -> String {
    path.extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
}

fn head(path: &Path, n: usize) -> std::io::Result<Vec<u8>> {
    let mut buf = Vec::with_capacity(n);
    File::open(path)?.take(n as u64).read_to_end(&mut buf)?;
    Ok(buf)
}

/// Whether a PNG has an `acTL` chunk before its image data (APNG).
fn png_is_animated(bytes: &[u8]) -> bool {
    let mut i = 8;
    while i + 8 <= bytes.len() {
        let len = u32::from_be_bytes([bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]]) as usize;
        let ty = &bytes[i + 4..i + 8];
        if ty == b"acTL" {
            return true;
        }
        if ty == b"IDAT" {
            return false;
        }
        i = i.saturating_add(12 + len);
    }
    false
}

/// Whether a WebP file is animated (VP8X header with the animation flag).
fn webp_is_animated(bytes: &[u8]) -> bool {
    bytes.len() >= 21
        && &bytes[0..4] == b"RIFF"
        && &bytes[8..12] == b"WEBP"
        && &bytes[12..16] == b"VP8X"
        && bytes[20] & 0x02 != 0
}

/// Whether a GIF has at least two frames.
fn gif_is_animated(path: &Path) -> bool {
    let Ok(f) = File::open(path) else {
        return false;
    };
    let Ok(dec) = GifDecoder::new(BufReader::new(f)) else {
        return false;
    };
    dec.into_frames().take(2).filter(|f| f.is_ok()).count() >= 2
}

/// Decides whether `path` opens in the media viewer, or `None` (the image engine opens it).
pub fn probe_media(path: &Path) -> Option<MediaProbe> {
    let ext = ext_of(path);
    let ffmpeg = find_ffmpeg().is_some();
    if VIDEO_EXT.contains(&ext.as_str()) {
        let save = match ext.as_str() {
            "mp4" | "m4v" | "mov" | "3gp" => Some("matrix"),
            _ if ffmpeg => Some("ffmpeg"),
            _ => None,
        };
        return Some(MediaProbe {
            kind: MediaKind::Video,
            format: ext,
            save,
        });
    }
    let bytes = head(path, 64 * 1024).ok()?;
    let probe = |kind, format: &str, save| {
        Some(MediaProbe {
            kind,
            format: format.to_owned(),
            save,
        })
    };
    match ext.as_str() {
        "gif" if gif_is_animated(path) => probe(MediaKind::Animated, "gif", Some("frames")),
        "png" | "apng" if png_is_animated(&bytes) => {
            probe(MediaKind::Animated, "png", Some("frames"))
        }
        "webp" if webp_is_animated(&bytes) => probe(MediaKind::Animated, "webp", Some("frames")),
        "avif" | "avifs" => {
            // an image sequence declares the "avis" brand in its ftyp box
            let animated = bytes.len() > 16
                && bytes[4..8] == *b"ftyp"
                && bytes[8..bytes.len().min(64)]
                    .windows(4)
                    .any(|w| w == b"avis");
            probe(
                if animated {
                    MediaKind::Animated
                } else {
                    MediaKind::Still
                },
                "avif",
                ffmpeg.then_some("ffmpeg"),
            )
        }
        _ => None,
    }
}

/// A rotation (clockwise, multiple of 90) applied after an optional horizontal mirror.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, serde::Deserialize)]
pub struct MediaTransform {
    pub rotate: u16,
    pub flip: bool,
}

impl MediaTransform {
    fn checked(self) -> Result<Self, EngineError> {
        if !self.rotate.is_multiple_of(90) || self.rotate >= 360 {
            return Err(EngineError::Unsupported(format!(
                "rotation {}",
                self.rotate
            )));
        }
        Ok(self)
    }
    pub fn is_identity(self) -> bool {
        self.rotate == 0 && !self.flip
    }
    fn apply(self, img: &RgbaImage) -> RgbaImage {
        let img = if self.flip {
            image::imageops::flip_horizontal(img)
        } else {
            img.clone()
        };
        match self.rotate {
            90 => image::imageops::rotate90(&img),
            180 => image::imageops::rotate180(&img),
            270 => image::imageops::rotate270(&img),
            _ => img,
        }
    }
    /// The 2x2 linear part (column vectors: x' = m[0][0] x + m[0][1] y).
    fn linear(self) -> [[f64; 2]; 2] {
        let f = if self.flip {
            [[-1.0, 0.0], [0.0, 1.0]]
        } else {
            [[1.0, 0.0], [0.0, 1.0]]
        };
        // clockwise on screen (y down): (x, y) -> (-y, x)
        let r = match self.rotate {
            90 => [[0.0, -1.0], [1.0, 0.0]],
            180 => [[-1.0, 0.0], [0.0, -1.0]],
            270 => [[0.0, 1.0], [-1.0, 0.0]],
            _ => [[1.0, 0.0], [0.0, 1.0]],
        };
        mul(r, f)
    }
}

fn mul(a: [[f64; 2]; 2], b: [[f64; 2]; 2]) -> [[f64; 2]; 2] {
    [
        [
            a[0][0] * b[0][0] + a[0][1] * b[1][0],
            a[0][0] * b[0][1] + a[0][1] * b[1][1],
        ],
        [
            a[1][0] * b[0][0] + a[1][1] * b[1][0],
            a[1][0] * b[0][1] + a[1][1] * b[1][1],
        ],
    ]
}

/// Writes `src` rotated / flipped by `t` to `dst` (same format). The file is written next to `dst` first, then renamed.
pub fn save_media_transformed(
    src: &Path,
    dst: &Path,
    t: MediaTransform,
) -> Result<(), EngineError> {
    let t = t.checked()?;
    let tmp = tmp_path(dst);
    let res = (|| {
        if t.is_identity() {
            std::fs::copy(src, &tmp)?;
            return Ok(());
        }
        let probe = probe_media(src)
            .ok_or_else(|| EngineError::Unsupported("not an animation or a video".into()))?;
        match (probe.format.as_str(), probe.save) {
            ("gif", _) => gif_frames(src, &tmp, &mut |_, img| Ok(t.apply(&img))),
            ("png", _) => apng_frames(src, &tmp, &mut |_, img| Ok(t.apply(&img))),
            ("webp", _) => webp_frames(src, &tmp, &mut |_, img| Ok(t.apply(&img))),
            (_, Some("matrix")) => mp4_matrix(src, &tmp, t),
            (_, Some("ffmpeg")) => ffmpeg(src, &tmp, t),
            _ => Err(EngineError::Unsupported(format!(
                "saving a rotated {} needs ffmpeg (not found)",
                probe.format.to_uppercase()
            ))),
        }
    })();
    match res {
        Ok(()) => std::fs::rename(&tmp, dst).map_err(|e| {
            let _ = std::fs::remove_file(&tmp);
            e.into()
        }),
        Err(e) => {
            let _ = std::fs::remove_file(&tmp);
            Err(e)
        }
    }
}

fn tmp_path(dst: &Path) -> PathBuf {
    let name = dst.file_name().and_then(|n| n.to_str()).unwrap_or("media");
    dst.with_file_name(format!(".{name}.sc-tmp.{}", ext_of(dst)))
}

/// A per-frame rewrite: gets each composited, full-size frame (and its index), returns the new frame.
pub type FrameFn<'a> = dyn FnMut(usize, RgbaImage) -> Result<RgbaImage, EngineError> + 'a;

fn mapped_frames(frames: Vec<Frame>, f: &mut FrameFn) -> Result<Vec<Frame>, EngineError> {
    frames
        .into_iter()
        .enumerate()
        .map(|(i, fr)| {
            let delay = fr.delay();
            // frames from the decoders are already composited to full size: place them at the origin
            Ok(Frame::from_parts(f(i, fr.into_buffer())?, 0, 0, delay))
        })
        .collect()
}

/// Rewrites every frame of an animated GIF, APNG or WebP with `f` and writes `dst` in the same format (written
/// next to `dst`, then renamed). Used to draw annotations on every frame.
pub fn rewrite_animation(src: &Path, dst: &Path, f: &mut FrameFn) -> Result<(), EngineError> {
    let tmp = tmp_path(dst);
    let res = match probe_media(src).map(|p| p.format) {
        Some(fmt) if fmt == "gif" => gif_frames(src, &tmp, f),
        Some(fmt) if fmt == "png" => apng_frames(src, &tmp, f),
        Some(fmt) if fmt == "webp" => webp_frames(src, &tmp, f),
        _ => Err(EngineError::Unsupported(
            "not an animated GIF, PNG or WebP".into(),
        )),
    };
    match res {
        Ok(()) => std::fs::rename(&tmp, dst).map_err(|e| {
            let _ = std::fs::remove_file(&tmp);
            e.into()
        }),
        Err(e) => {
            let _ = std::fs::remove_file(&tmp);
            Err(e)
        }
    }
}

/// An animation decoded for playback in the app: every frame composited to full size (scaled down evenly when the
/// frames would not fit the limits) and how long each one shows.
pub struct DecodedAnimation {
    /// Size of the animation itself.
    pub width: u32,
    pub height: u32,
    /// Size of the frames kept here (smaller than the animation when it had to be scaled down).
    pub frame_width: u32,
    pub frame_height: u32,
    pub frames: Vec<RgbaImage>,
    pub delays_ms: Vec<u32>,
}

/// Like browsers: a GIF / APNG frame asking for (almost) no delay shows for 100 ms.
fn playback_delay(ms: f64) -> u32 {
    if ms < 11.0 {
        100
    } else {
        ms.round().min(60_000.0) as u32
    }
}

/// Decodes every frame of an animated GIF, APNG or WebP. Frames larger than `max_frame_pixels`, or all frames
/// together larger than `max_total_bytes`, are scaled down evenly.
pub fn decode_animation(
    src: &Path,
    max_frame_pixels: u64,
    max_total_bytes: u64,
) -> Result<DecodedAnimation, EngineError> {
    let timed = |frames: Vec<Frame>| -> Vec<(RgbaImage, u32)> {
        frames
            .into_iter()
            .map(|fr| {
                let (n, d) = fr.delay().numer_denom_ms();
                (
                    fr.into_buffer(),
                    playback_delay(f64::from(n) / f64::from(d.max(1))),
                )
            })
            .collect()
    };
    let frames: Vec<(RgbaImage, u32)> = match probe_media(src).map(|p| p.format) {
        Some(fmt) if fmt == "gif" => timed(
            GifDecoder::new(BufReader::new(File::open(src)?))?
                .into_frames()
                .collect_frames()?,
        ),
        Some(fmt) if fmt == "png" => timed(
            PngDecoder::new(BufReader::new(File::open(src)?))?
                .apng()?
                .into_frames()
                .collect_frames()?,
        ),
        Some(fmt) if fmt == "webp" => {
            let (decoded, _) = webp_decode(&std::fs::read(src)?)?;
            let mut start = 0;
            decoded
                .into_iter()
                .map(|(img, end)| {
                    let ms = f64::from(end - start);
                    start = end;
                    (img, playback_delay(ms))
                })
                .collect()
        }
        _ => {
            return Err(EngineError::Unsupported(
                "not an animated GIF, PNG or WebP".into(),
            ));
        }
    };
    let Some((first, _)) = frames.first() else {
        return Err(EngineError::Decode("no frames".into()));
    };
    let (width, height) = first.dimensions();
    let px = u64::from(width) * u64::from(height);
    let total = px * 4 * frames.len() as u64;
    let scale = 1f64
        .min((max_frame_pixels as f64 / px.max(1) as f64).sqrt())
        .min((max_total_bytes as f64 / total.max(1) as f64).sqrt());
    let (fw, fh) = if scale < 1.0 {
        (
            ((f64::from(width) * scale).round() as u32).max(1),
            ((f64::from(height) * scale).round() as u32).max(1),
        )
    } else {
        (width, height)
    };
    let mut out = Vec::with_capacity(frames.len());
    let mut delays_ms = Vec::with_capacity(frames.len());
    for (img, d) in frames {
        let img = if img.dimensions() == (fw, fh) {
            img
        } else {
            image::imageops::resize(&img, fw, fh, image::imageops::FilterType::Triangle)
        };
        out.push(img);
        delays_ms.push(d);
    }
    Ok(DecodedAnimation {
        width,
        height,
        frame_width: fw,
        frame_height: fh,
        frames: out,
        delays_ms,
    })
}

fn gif_frames(src: &Path, dst: &Path, f: &mut FrameFn) -> Result<(), EngineError> {
    let frames = GifDecoder::new(BufReader::new(File::open(src)?))?
        .into_frames()
        .collect_frames()?;
    let out = File::create(dst)?;
    let mut enc = GifEncoder::new_with_speed(std::io::BufWriter::new(out), 10);
    enc.set_repeat(Repeat::Infinite)?;
    enc.encode_frames(mapped_frames(frames, f)?)?;
    Ok(())
}

fn apng_frames(src: &Path, dst: &Path, f: &mut FrameFn) -> Result<(), EngineError> {
    let dec = PngDecoder::new(BufReader::new(File::open(src)?))?;
    let frames = mapped_frames(dec.apng()?.into_frames().collect_frames()?, f)?;
    let Some(first) = frames.first() else {
        return Err(EngineError::Decode("no frames".into()));
    };
    let (w, h) = first.buffer().dimensions();
    let out = std::io::BufWriter::new(File::create(dst)?);
    let mut enc = png::Encoder::new(out, w, h);
    enc.set_color(png::ColorType::Rgba);
    enc.set_depth(png::BitDepth::Eight);
    enc.set_animated(frames.len() as u32, 0)
        .map_err(|e| EngineError::Encode(e.to_string()))?;
    let mut wr = enc
        .write_header()
        .map_err(|e| EngineError::Encode(e.to_string()))?;
    for f in &frames {
        let (num, den) = f.delay().numer_denom_ms();
        let (num, den) = fit_u16(num, den);
        wr.set_frame_delay(num, den)
            .map_err(|e| EngineError::Encode(e.to_string()))?;
        wr.write_image_data(f.buffer().as_raw())
            .map_err(|e| EngineError::Encode(e.to_string()))?;
    }
    wr.finish()
        .map_err(|e| EngineError::Encode(e.to_string()))?;
    Ok(())
}

/// A delay of num/den milliseconds as an APNG fraction of seconds with 16-bit terms.
fn fit_u16(num_ms: u32, den: u32) -> (u16, u16) {
    let (mut n, mut d) = (num_ms as u64, den as u64 * 1000);
    while n > u16::MAX as u64 || d > u16::MAX as u64 {
        n = n.div_ceil(2);
        d = d.div_ceil(2);
    }
    (n as u16, d.max(1) as u16)
}

/// Every frame of an animated WebP, composited to full size, with the time its display ENDS (ms), and the loop count.
fn webp_decode(data: &[u8]) -> Result<(Vec<(RgbaImage, i32)>, u32), EngineError> {
    let anim = webp::AnimDecoder::new(data)
        .decode()
        .map_err(EngineError::Decode)?;
    let mut frames: Vec<(RgbaImage, i32)> = Vec::with_capacity(anim.len());
    for i in 0..anim.len() {
        let fr = anim
            .get_frame(i)
            .ok_or_else(|| EngineError::Decode("missing frame".into()))?;
        let (w, h) = (fr.width(), fr.height());
        let raw = fr.get_image();
        let rgba = match fr.get_layout() {
            webp::PixelLayout::Rgba => RgbaImage::from_raw(w, h, raw.to_vec()),
            webp::PixelLayout::Rgb => {
                let mut v = Vec::with_capacity((w * h * 4) as usize);
                for p in raw.as_chunks::<3>().0 {
                    v.extend_from_slice(&[p[0], p[1], p[2], 255]);
                }
                RgbaImage::from_raw(w, h, v)
            }
        }
        .ok_or_else(|| EngineError::Decode("bad frame".into()))?;
        frames.push((rgba, fr.get_time_ms()));
    }
    Ok((frames, anim.loop_count))
}

fn webp_frames(src: &Path, dst: &Path, f: &mut FrameFn) -> Result<(), EngineError> {
    let data = std::fs::read(src)?;
    let (decoded, loop_count) = webp_decode(&data)?;
    let frames = decoded
        .into_iter()
        .enumerate()
        .map(|(i, (img, end))| Ok((f(i, img)?, end)))
        .collect::<Result<Vec<_>, EngineError>>()?;
    let Some((first, _)) = frames.first() else {
        return Err(EngineError::Decode("no frames".into()));
    };
    let (w, h) = first.dimensions();
    let mut config =
        webp::WebPConfig::new().map_err(|()| EngineError::Encode("webp config".into()))?;
    config.quality = 92.0;
    let mut enc = webp::AnimEncoder::new(w, h, &config);
    enc.set_loop_count(loop_count as i32);
    // the decoder gives each frame's END time; the encoder wants its START time
    let mut start = 0;
    for (img, end) in &frames {
        enc.add_frame(webp::AnimFrame::from_rgba(img.as_raw(), w, h, start));
        start = *end;
    }
    let bytes = enc
        .try_encode()
        .map_err(|e| EngineError::Encode(format!("{e:?}")))?;
    File::create(dst)?.write_all(&bytes)?;
    Ok(())
}

// ---------------------------------------------------------------- MP4 / MOV display matrix

/// (offset of the box payload, payload length, type) for each box in `data[from..to]`.
fn boxes(data: &[u8], from: usize, to: usize) -> Vec<(usize, usize, [u8; 4])> {
    let mut out = Vec::new();
    let mut i = from;
    while i + 8 <= to {
        let size = u32::from_be_bytes([data[i], data[i + 1], data[i + 2], data[i + 3]]) as u64;
        let ty = [data[i + 4], data[i + 5], data[i + 6], data[i + 7]];
        let (hdr, size) = if size == 1 && i + 16 <= to {
            (
                16,
                u64::from_be_bytes(data[i + 8..i + 16].try_into().unwrap_or([0; 8])),
            )
        } else if size == 0 {
            (8, (to - i) as u64)
        } else {
            (8, size)
        };
        if size < hdr as u64 || i as u64 + size > to as u64 {
            break;
        }
        out.push((i + hdr, size as usize - hdr, ty));
        i += size as usize;
    }
    out
}

/// Finds the top-level `moov` box: (file offset, bytes).
fn read_moov(f: &mut File) -> Result<(u64, Vec<u8>), EngineError> {
    let len = f.metadata()?.len();
    let mut pos = 0u64;
    while pos + 8 <= len {
        f.seek(SeekFrom::Start(pos))?;
        let mut h = [0u8; 16];
        f.read_exact(&mut h[..8])?;
        let mut size = u32::from_be_bytes([h[0], h[1], h[2], h[3]]) as u64;
        let mut hdr = 8u64;
        if size == 1 {
            f.read_exact(&mut h[8..16])?;
            size = u64::from_be_bytes(h[8..16].try_into().unwrap_or([0; 8]));
            hdr = 16;
        } else if size == 0 {
            size = len - pos;
        }
        if size < hdr {
            break;
        }
        if &h[4..8] == b"moov" {
            if size > 256 << 20 {
                return Err(EngineError::Unsupported("movie header too large".into()));
            }
            let mut buf = vec![0u8; size as usize];
            f.seek(SeekFrom::Start(pos))?;
            f.read_exact(&mut buf)?;
            return Ok((pos, buf));
        }
        pos += size;
    }
    Err(EngineError::Decode("no movie header (moov) found".into()))
}

/// Byte offsets (inside `moov`) of each video track's tkhd matrix, with the track size.
fn video_matrices(moov: &[u8]) -> Vec<(usize, f64, f64)> {
    let mut out = Vec::new();
    for (tp, tl, ty) in boxes(moov, 8, moov.len()) {
        if &ty != b"trak" {
            continue;
        }
        let kids = boxes(moov, tp, tp + tl);
        let is_video = kids.iter().filter(|k| &k.2 == b"mdia").any(|&(mp, ml, _)| {
            boxes(moov, mp, mp + ml).iter().any(|&(hp, hl, hty)| {
                &hty == b"hdlr" && hl >= 12 && &moov[hp + 8..hp + 12] == b"vide"
            })
        });
        if !is_video {
            continue;
        }
        if let Some(&(kp, kl, _)) = kids.iter().find(|k| &k.2 == b"tkhd") {
            let version = moov[kp];
            let matrix = kp + if version == 1 { 52 } else { 40 };
            if matrix + 36 + 8 <= kp + kl {
                let fixed = |o: usize| {
                    u32::from_be_bytes(moov[o..o + 4].try_into().unwrap_or([0; 4])) as f64 / 65536.0
                };
                out.push((matrix, fixed(matrix + 36), fixed(matrix + 40)));
            }
        }
    }
    out
}

fn fx16(v: f64) -> [u8; 4] {
    ((v * 65536.0).round() as i32).to_be_bytes()
}

fn mp4_matrix(src: &Path, dst: &Path, t: MediaTransform) -> Result<(), EngineError> {
    let (moov_pos, moov) = read_moov(&mut File::open(src)?)?;
    let tracks = video_matrices(&moov);
    if tracks.is_empty() {
        return Err(EngineError::Decode("no video track found".into()));
    }
    std::fs::copy(src, dst)?;
    let mut out = std::fs::OpenOptions::new().write(true).open(dst)?;
    for (off, w, h) in tracks {
        let m = |i: usize| {
            i32::from_be_bytes(
                moov[off + i * 4..off + i * 4 + 4]
                    .try_into()
                    .unwrap_or([0; 4]),
            ) as f64
                / 65536.0
        };
        // stored row-vector matrix [a b u; c d v; x y w]: x' = a x + c y + tx, y' = b x + d y + ty
        let existing = [[m(0), m(3)], [m(1), m(4)]];
        let l = mul(t.linear(), existing);
        // keep the picture at the origin: translate by the smallest transformed corner
        let corners = [(0.0, 0.0), (w, 0.0), (0.0, h), (w, h)]
            .map(|(x, y)| (l[0][0] * x + l[0][1] * y, l[1][0] * x + l[1][1] * y));
        let tx = -corners.iter().map(|c| c.0).fold(f64::INFINITY, f64::min);
        let ty = -corners.iter().map(|c| c.1).fold(f64::INFINITY, f64::min);
        let mut bytes = Vec::with_capacity(36);
        for v in [l[0][0], l[1][0]] {
            bytes.extend_from_slice(&fx16(v));
        }
        bytes.extend_from_slice(&moov[off + 8..off + 12]); // u (2.30)
        for v in [l[0][1], l[1][1]] {
            bytes.extend_from_slice(&fx16(v));
        }
        bytes.extend_from_slice(&moov[off + 20..off + 24]); // v
        bytes.extend_from_slice(&fx16(tx));
        bytes.extend_from_slice(&fx16(ty));
        bytes.extend_from_slice(&moov[off + 32..off + 36]); // w
        out.seek(SeekFrom::Start(moov_pos + off as u64))?;
        out.write_all(&bytes)?;
    }
    out.sync_all()?;
    Ok(())
}

// ---------------------------------------------------------------- ffmpeg

/// The `ffmpeg` program, from PATH or the usual install folders.
pub fn find_ffmpeg() -> Option<PathBuf> {
    let exe = if cfg!(windows) {
        "ffmpeg.exe"
    } else {
        "ffmpeg"
    };
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    dirs.extend(
        [
            "/opt/homebrew/bin",
            "/usr/local/bin",
            "/usr/bin",
            "/opt/local/bin",
        ]
        .map(PathBuf::from),
    );
    // where `winget install Gyan.FFmpeg` puts it (its PATH change only reaches processes started after it);
    // keep in sync with `sc_capture::record::find_ffmpeg`
    if let Some(local) = std::env::var_os("LOCALAPPDATA").map(PathBuf::from) {
        let winget = local.join("Microsoft").join("WinGet");
        dirs.push(winget.join("Links"));
        if let Ok(pkgs) = std::fs::read_dir(winget.join("Packages")) {
            for pkg in pkgs.flatten() {
                if !pkg.file_name().to_string_lossy().starts_with("Gyan.FFmpeg") {
                    continue;
                }
                if let Ok(builds) = std::fs::read_dir(pkg.path()) {
                    dirs.extend(builds.flatten().map(|b| b.path().join("bin")));
                }
            }
        }
    }
    dirs.into_iter().map(|d| d.join(exe)).find(|p| p.is_file())
}

fn ffmpeg(src: &Path, dst: &Path, t: MediaTransform) -> Result<(), EngineError> {
    let bin = find_ffmpeg().ok_or_else(|| EngineError::Unsupported("ffmpeg not found".into()))?;
    let mut filters: Vec<&str> = Vec::new();
    if t.flip {
        filters.push("hflip");
    }
    match t.rotate {
        90 => filters.push("transpose=1"),
        180 => filters.extend(["hflip", "vflip"]),
        270 => filters.push("transpose=2"),
        _ => {}
    }
    let out = Command::new(bin)
        .args(["-nostdin", "-loglevel", "error", "-y", "-i"])
        .arg(src)
        .args([
            "-vf",
            &filters.join(","),
            "-map_metadata",
            "0",
            "-c:a",
            "copy",
        ])
        .arg(dst)
        .output()?;
    if !out.status.success() {
        let msg = String::from_utf8_lossy(&out.stderr);
        return Err(EngineError::Encode(format!(
            "ffmpeg: {}",
            msg.lines().last().unwrap_or("failed")
        )));
    }
    Ok(())
}
