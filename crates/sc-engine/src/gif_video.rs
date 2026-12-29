//! A video saved as an animated GIF. Contract: docs/annotate-video.md ("Save as GIF").
//!
//! One frame at a time: the frame waiting for its delay and the picture on screen are all that is kept, so memory does
//! not grow with the length of the video.

use std::borrow::Cow;
use std::collections::HashMap;
use std::io::{BufWriter, Write};
use std::path::Path;

use image::RgbaImage;
use rayon::prelude::*;

use crate::error::EngineError;
use crate::media::FrameFn;
use crate::video::{SPEED_RANGE, SampleTimes, sample_video, tmp_path, video_duration};

/// How a video becomes a GIF.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct GifOptions {
    /// Frames per second, 1 to 50 (browsers slow down anything faster).
    pub fps: u32,
    /// Widest the GIF may be, in pixels (never enlarged); 0: as wide as the frames.
    pub max_width: u32,
    /// Plays again and again; else once.
    pub repeat: bool,
}

/// The part of a video kept, in seconds, and how many times as fast it plays (1: unchanged).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct VideoPart {
    pub start: f64,
    pub end: f64,
    pub speed: f64,
}

/// A change of a color channel up to this is noise of the video compression: the pixel stays as it was drawn.
const SAME: u8 = 5;
/// Colors of one frame; the last entry of the 256 is the transparent one ("as before").
const COLORS: usize = 255;
/// The most common colors of a frame (the paper and the ink of a text) are kept exactly.
const EXACT: usize = 63;
/// Colors kept for what the learned ones miss most.
const MISSED: usize = 32;

/// Saves the part `part` of the video `src` as the GIF `dst` (never half-written). Every frame kept goes through `f`
/// (its number, the upright frame), which returns the frame to write, all of one size. `progress(0..=1)` returns
/// `false` to cancel (`Unsupported("cancelled")`). The sound is lost: a GIF has none.
pub fn video_to_gif(
    src: &Path,
    dst: &Path,
    part: VideoPart,
    options: GifOptions,
    f: &mut FrameFn,
    progress: &mut dyn FnMut(f32) -> bool,
) -> Result<(), EngineError> {
    std::fs::metadata(src)?;
    let plan = Plan::new(src, part, options)?;
    let tmp = tmp_path(dst);
    let mut writer = None;
    let res = sample_video(src, plan.times(0, plan.count), 10.0, &mut |i, frame| {
        if i == 0 {
            // a second backend starts again from the first frame
            let out = BufWriter::new(std::fs::File::create(&tmp)?);
            writer = Some(GifWriter::new(out, options, plan.total_cs));
        }
        if let (Some(w), Some(img)) = (writer.as_mut(), frame) {
            w.frame(f(i, img)?, plan.time_cs(i))?;
        }
        if progress(((i + 1) as f32 / plan.count as f32).min(0.99)) {
            Ok(())
        } else {
            Err(EngineError::Unsupported("cancelled".into()))
        }
    })
    .and_then(|()| {
        let writer = writer.take().ok_or_else(no_frames)?;
        writer.finish()?.0.flush()?;
        Ok(())
    });
    match res {
        Ok(()) => {
            sc_savefile::replace(&tmp, dst)?;
            progress(1.0);
            Ok(())
        }
        Err(e) => {
            drop(writer); // Windows removes no open file
            let _ = std::fs::remove_file(&tmp);
            Err(e)
        }
    }
}

/// Pieces of a long video written to estimate its size, and the frames in each.
const PIECES: usize = 5;
const PIECE_FRAMES: usize = 8;

/// About how many bytes [`video_to_gif`] would write: exact for a short GIF, else worked out from a few pieces spread
/// over the video.
pub fn estimate_video_gif(
    src: &Path,
    part: VideoPart,
    options: GifOptions,
    f: &mut FrameFn,
) -> Result<u64, EngineError> {
    std::fs::metadata(src)?;
    let plan = Plan::new(src, part, options)?;
    let mut piece = |first: usize, count: usize| -> Result<(u64, u64), EngineError> {
        let mut writer = None;
        sample_video(src, plan.times(first, count), 1.0, &mut |i, frame| {
            if i == 0 {
                let end = plan.time_cs(first + count);
                writer = Some(GifWriter::new(Count(0), options, end));
            }
            if let (Some(w), Some(img)) = (writer.as_mut(), frame) {
                w.frame(f(first + i, img)?, plan.time_cs(first + i))?;
            }
            Ok(())
        })?;
        let (out, first_bytes) = writer.ok_or_else(no_frames)?.finish()?;
        Ok((first_bytes, out.0))
    };
    if plan.count <= PIECES * PIECE_FRAMES {
        return Ok(piece(0, plan.count)?.1);
    }
    let (mut head, mut changes) = (0, 0);
    for i in 0..PIECES {
        let at = i * (plan.count - PIECE_FRAMES) / (PIECES - 1);
        let (first, all) = piece(at, PIECE_FRAMES)?;
        if i == 0 {
            head = first;
        }
        changes += all - first;
    }
    let per_frame = changes as f64 / (PIECES * (PIECE_FRAMES - 1)) as f64;
    Ok(head + (per_frame * (plan.count - 1) as f64) as u64)
}

/// A writer that only counts.
struct Count(u64);

impl Write for Count {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        self.0 += buf.len() as u64;
        Ok(buf.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// Which moments of the video the GIF shows, and when.
struct Plan {
    start: f64,
    speed: f64,
    fps: f64,
    count: usize,
    /// Length of the GIF in 1/100 s.
    total_cs: u64,
}

impl Plan {
    fn new(src: &Path, part: VideoPart, options: GifOptions) -> Result<Self, EngineError> {
        let VideoPart { start, end, speed } = part;
        if !speed.is_finite() || speed < SPEED_RANGE.0 - 1e-9 || speed > SPEED_RANGE.1 + 1e-9 {
            return Err(EngineError::Unsupported(format!(
                "speed {speed} is outside {}..{}",
                SPEED_RANGE.0, SPEED_RANGE.1
            )));
        }
        if !(1..=50).contains(&options.fps) {
            return Err(EngineError::Unsupported(
                "a GIF has 1 to 50 frames per second".into(),
            ));
        }
        let start = if start.is_finite() {
            start.max(0.0)
        } else {
            0.0
        };
        let end = end.min(video_duration(src)?);
        if !end.is_finite() || end - start < 0.01 {
            return Err(EngineError::Unsupported("nothing left to keep".into()));
        }
        let (length, fps) = ((end - start) / speed, f64::from(options.fps));
        Ok(Self {
            start,
            speed,
            fps,
            count: ((length * fps).round() as usize).max(1),
            total_cs: (length * 100.0).round() as u64,
        })
    }

    /// When frame `index` shows. Rounded from the start each time, so the delays (7, 6, 7... at 15 per second) never
    /// drift away from the video.
    fn time_cs(&self, index: usize) -> u64 {
        (index as f64 * 100.0 / self.fps).round() as u64
    }

    fn times(&self, first: usize, count: usize) -> SampleTimes {
        let step = self.speed / self.fps;
        SampleTimes {
            start: self.start + first as f64 * step,
            speed: self.speed,
            fps: self.fps,
            count,
        }
    }
}

/// Writes a GIF frame by frame: only the pixels that changed, with a palette of their own.
struct GifWriter<W: Write> {
    out: Option<W>,
    enc: Option<gif::Encoder<W>>,
    options: GifOptions,
    /// When the last frame ends.
    end_cs: u64,
    /// The picture on screen: for each pixel, the color it was last drawn from.
    shown: RgbaImage,
    /// The frame to write once it is known how long it shows, and its start.
    pending: Option<(gif::Frame<'static>, u64)>,
    frames: usize,
    first_bytes: u64,
}

/// Bytes written so far (0 where nobody asks).
trait Counted {
    fn counted(&self) -> u64;
}
impl Counted for Count {
    fn counted(&self) -> u64 {
        self.0
    }
}
impl Counted for BufWriter<std::fs::File> {
    fn counted(&self) -> u64 {
        0
    }
}

fn no_frames() -> EngineError {
    EngineError::Decode("the video has no frames".into())
}

fn encode_error(e: gif::EncodingError) -> EngineError {
    match e {
        gif::EncodingError::Io(e) => EngineError::Io(e),
        e => EngineError::Encode(format!("GIF: {e}")),
    }
}

impl<W: Write + Counted> GifWriter<W> {
    fn new(out: W, options: GifOptions, end_cs: u64) -> Self {
        Self {
            out: Some(out),
            enc: None,
            options,
            end_cs,
            shown: RgbaImage::new(0, 0),
            pending: None,
            frames: 0,
            first_bytes: 0,
        }
    }

    /// Shows `img` from `at_cs` on.
    fn frame(&mut self, img: RgbaImage, at_cs: u64) -> Result<(), EngineError> {
        let img = shrink_to_width(img, self.options.max_width);
        let (w, h) = img.dimensions();
        if self.enc.is_none() {
            let size = |v: u32| u16::try_from(v).ok().filter(|v| *v > 0);
            let (Some(gw), Some(gh)) = (size(w), size(h)) else {
                return Err(EngineError::Unsupported(
                    "a GIF is 1 to 65535 pixels wide and high".into(),
                ));
            };
            let out = self.out.take().expect("not started yet");
            let mut enc = gif::Encoder::new(out, gw, gh, &[]).map_err(encode_error)?;
            if self.options.repeat {
                enc.set_repeat(gif::Repeat::Infinite)
                    .map_err(encode_error)?;
            }
            self.enc = Some(enc);
            let all = vec![true; w as usize * h as usize];
            self.pending = Some((indexed(&img, &all, (0, 0, w, h)), at_cs));
            self.shown = img;
            return Ok(());
        }
        if self.shown.dimensions() != (w, h) {
            return Err(EngineError::Encode("frames changed size".into()));
        }
        let changed = mark_changes(&mut self.shown, &img);
        // nothing moved: the frame before shows longer
        let Some(area) = bounds(&changed, w as usize) else {
            return Ok(());
        };
        let next = indexed(&img, &changed, area);
        self.write_pending(at_cs)?;
        self.pending = Some((next, at_cs));
        Ok(())
    }

    fn write_pending(&mut self, until_cs: u64) -> Result<(), EngineError> {
        let (Some((mut frame, from)), Some(enc)) = (self.pending.take(), self.enc.as_mut()) else {
            return Ok(());
        };
        // browsers show a delay under 2 as 10
        let mut left = until_cs.saturating_sub(from).max(2);
        loop {
            // a delay has 16 bits; what is left over never gets a delay under 2
            let now = if left > 65_535 {
                left.min(65_000)
            } else {
                left
            };
            frame.delay = now as u16;
            enc.write_frame(&frame).map_err(encode_error)?;
            self.frames += 1;
            if self.frames == 1 {
                self.first_bytes = enc.get_ref().counted();
            }
            left -= now;
            if left == 0 {
                return Ok(());
            }
            // the same picture for longer: one transparent pixel
            frame = gif::Frame {
                width: 1,
                height: 1,
                buffer: Cow::Borrowed(&[0]),
                palette: Some(vec![0; 6]),
                transparent: Some(0),
                dispose: gif::DisposalMethod::Keep,
                ..Default::default()
            };
        }
    }

    /// The writer, and how many bytes the first frame took with what comes before it.
    fn finish(mut self) -> Result<(W, u64), EngineError> {
        self.write_pending(self.end_cs)?;
        let Some(enc) = self.enc.take() else {
            return Err(no_frames());
        };
        Ok((enc.into_inner().map_err(encode_error)?, self.first_bytes))
    }
}

/// Which pixels of `img` differ from `shown`, which then takes them.
fn mark_changes(shown: &mut RgbaImage, img: &RgbaImage) -> Vec<bool> {
    let w = img.width() as usize;
    let mut changed = vec![false; w * img.height() as usize];
    changed
        .par_chunks_mut(w)
        .zip(shown.as_mut().par_chunks_mut(w * 4))
        .zip(img.as_raw().par_chunks(w * 4))
        .for_each(|((marks, old), new)| {
            if old == new {
                return;
            }
            let pixels = old.as_chunks_mut::<4>().0.iter_mut();
            for ((m, o), n) in marks.iter_mut().zip(pixels).zip(new.as_chunks::<4>().0) {
                if (0..3).any(|c| o[c].abs_diff(n[c]) > SAME) {
                    *m = true;
                    *o = *n;
                }
            }
        });
    changed
}

/// The smallest `(x, y, width, height)` that holds every mark.
fn bounds(marks: &[bool], w: usize) -> Option<(u32, u32, u32, u32)> {
    let (mut x0, mut x1, mut y0, mut y1) = (w, 0, None, 0);
    for (y, row) in marks.chunks(w).enumerate() {
        if let Some(first) = row.iter().position(|m| *m) {
            let last = row.iter().rposition(|m| *m).unwrap_or(first);
            x0 = x0.min(first);
            x1 = x1.max(last);
            y0.get_or_insert(y);
            y1 = y;
        }
    }
    let y0 = y0?;
    Some((
        x0 as u32,
        y0 as u32,
        (x1 - x0 + 1) as u32,
        (y1 - y0 + 1) as u32,
    ))
}

type Rgb = [u8; 3];

/// The marked pixels of `img` inside `area` as a GIF frame, the others transparent.
fn indexed(
    img: &RgbaImage,
    marks: &[bool],
    (x, y, w, h): (u32, u32, u32, u32),
) -> gif::Frame<'static> {
    let iw = img.width() as usize;
    let raw = img.as_raw();
    let (x, y, w, h) = (x as usize, y as usize, w as usize, h as usize);
    let each = || {
        (y..y + h).flat_map(move |r| {
            (r * iw + x..r * iw + x + w).map(move |i| {
                marks[i].then(|| -> Rgb { [raw[i * 4], raw[i * 4 + 1], raw[i * 4 + 2]] })
            })
        })
    };
    let mut counts: HashMap<Rgb, u32> = HashMap::new();
    // screens have long runs of one color: count a run at once
    let mut run: Option<(Rgb, u32)> = None;
    for c in each().flatten() {
        match &mut run {
            Some((color, n)) if *color == c => *n += 1,
            _ => {
                if let Some((color, n)) = run.replace((c, 1)) {
                    *counts.entry(color).or_default() += n;
                }
            }
        }
    }
    if let Some((color, n)) = run {
        *counts.entry(color).or_default() += n;
    }
    let (palette, index) = palette_of(counts);
    let clear = palette.len() as u8;
    let mut transparent = false;
    let mut last: Option<(Rgb, u8)> = None;
    let buffer: Vec<u8> = each()
        .map(|c| match (c, last) {
            (None, _) => {
                transparent = true;
                clear
            }
            (Some(c), Some((l, i))) if c == l => i,
            (Some(c), _) => {
                let i = index[&c];
                last = Some((c, i));
                i
            }
        })
        .collect();
    let mut colors = palette.into_flattened();
    if transparent {
        colors.extend([0, 0, 0]);
    }
    gif::Frame {
        left: x as u16,
        top: y as u16,
        width: w as u16,
        height: h as u16,
        buffer: Cow::Owned(buffer),
        palette: Some(colors),
        transparent: transparent.then_some(clear),
        dispose: gif::DisposalMethod::Keep,
        ..Default::default()
    }
}

fn distance(a: Rgb, b: Rgb) -> u32 {
    let d = |i: usize| u32::from(a[i].abs_diff(b[i])).pow(2);
    2 * d(0) + 4 * d(1) + 3 * d(2)
}

/// At most [`COLORS`] colors for the ones counted, and which of them stands for each. No dithering: the dots would blur
/// small text and make the file much bigger.
fn palette_of(counts: HashMap<Rgb, u32>) -> (Vec<Rgb>, HashMap<Rgb, u8>) {
    let mut colors: Vec<(Rgb, u32)> = counts.into_iter().collect();
    if colors.len() <= COLORS {
        colors.sort_unstable();
        let palette: Vec<Rgb> = colors.iter().map(|c| c.0).collect();
        let index = palette
            .iter()
            .enumerate()
            .map(|(i, c)| (*c, i as u8))
            .collect();
        return (palette, index);
    }
    colors.sort_unstable_by_key(|(c, n)| (std::cmp::Reverse(*n), *c));
    let total: u64 = colors.iter().map(|c| u64::from(c.1)).sum();
    let mut palette: Vec<Rgb> = Vec::with_capacity(COLORS);
    for (c, n) in &colors {
        if palette.len() == EXACT || u64::from(*n) * 500 < total {
            break;
        }
        // the noise around a color that is already there does not need its own
        let near = |p: &Rgb| (0..3).all(|i| p[i].abs_diff(c[i]) <= SAME);
        if !palette.iter().any(near) {
            palette.push(*c);
        }
    }
    // The others are learned from the colors, not the pixels: a small red mark on a large page counts too. In the order
    // of the color itself, so the same picture always gives the same palette.
    colors.sort_unstable();
    let mut learn = Vec::with_capacity(colors.len() * 8);
    for (c, n) in &colors {
        for _ in 0..=n.ilog2() {
            learn.extend([c[0], c[1], c[2], 255]);
        }
    }
    let factor = (learn.len() / 4 / 200_000).clamp(1, 30) as i32;
    let learned = color_quant::NeuQuant::new(factor, COLORS - MISSED - palette.len(), &learn);
    palette.extend(
        learned
            .color_map_rgba()
            .as_chunks::<4>()
            .0
            .iter()
            .map(|c| [c[0], c[1], c[2]]),
    );
    palette.truncate(COLORS - MISSED);
    // for each color: how far its nearest one of the palette is, and which one that is
    let mut nearest: Vec<(u32, u8)> = colors
        .par_iter()
        .map(|(c, _)| {
            let all = palette.iter().zip(0u8..);
            all.map(|(p, i)| (distance(*p, *c), i))
                .min()
                .unwrap_or((0, 0))
        })
        .collect();
    // a rare color (a small red mark on a page) can be far from everything learned: the worst off get their own
    while palette.len() < COLORS {
        let Some(worst) = (0..nearest.len()).max_by_key(|i| nearest[*i].0) else {
            break;
        };
        if nearest[worst].0 <= distance([0; 3], [SAME; 3]) {
            break;
        }
        let (own, at) = (colors[worst].0, palette.len() as u8);
        palette.push(own);
        nearest
            .par_iter_mut()
            .zip(&colors)
            .for_each(|(n, (c, _))| *n = (*n).min((distance(own, *c), at)));
    }
    let index = colors
        .iter()
        .zip(nearest)
        .map(|(c, n)| (c.0, n.1))
        .collect();
    (palette, index)
}

/// `img` no wider than `max` (0: as it is), its proportions kept: every pixel is the mean of the area it covers.
fn shrink_to_width(img: RgbaImage, max: u32) -> RgbaImage {
    let (sw, sh) = img.dimensions();
    if max == 0 || sw <= max {
        return img;
    }
    let (w, h) = (
        max,
        ((f64::from(sh) * f64::from(max) / f64::from(sw)).round() as u32).max(1),
    );
    let (columns, rows) = (spans(sw, w), spans(sh, h));
    let raw = img.as_raw();
    let stride = sw as usize * 4;
    let mut out = RgbaImage::new(w, h);
    out.as_mut()
        .par_chunks_mut(w as usize * 4)
        .zip(rows.par_iter())
        .for_each(|(line, (top, weights))| {
            let mut sum = vec![0f32; sw as usize * 3];
            for (i, k) in weights.iter().enumerate() {
                let row = &raw[(top + i) * stride..(top + i + 1) * stride];
                for (s, p) in sum
                    .as_chunks_mut::<3>()
                    .0
                    .iter_mut()
                    .zip(row.as_chunks::<4>().0)
                {
                    for c in 0..3 {
                        s[c] += f32::from(p[c]) * k;
                    }
                }
            }
            let sum = sum.as_chunks::<3>().0;
            for (d, (left, weights)) in line.as_chunks_mut::<4>().0.iter_mut().zip(&columns) {
                let mut v = [0f32; 3];
                for (s, k) in sum[*left..].iter().zip(weights) {
                    for c in 0..3 {
                        v[c] += s[c] * k;
                    }
                }
                *d = [
                    v[0].round() as u8,
                    v[1].round() as u8,
                    v[2].round() as u8,
                    255,
                ];
            }
        });
    out
}

/// For each of `to` pixels made from `from`: the first pixel it covers, and the share of each one (they add up to 1).
fn spans(from: u32, to: u32) -> Vec<(usize, Vec<f32>)> {
    let ratio = f64::from(from) / f64::from(to);
    (0..to)
        .map(|i| {
            let (a, b) = (
                f64::from(i) * ratio,
                (f64::from(i + 1) * ratio).min(f64::from(from)),
            );
            let first = a.floor() as usize;
            let last = (b.ceil() as usize).clamp(first + 1, from as usize);
            let weights = (first..last)
                .map(|p| (((p as f64 + 1.0).min(b) - (p as f64).max(a)).max(0.0) / (b - a)) as f32)
                .collect();
            (first, weights)
        })
        .collect()
}
