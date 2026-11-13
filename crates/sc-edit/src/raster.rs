//! Shared helpers: pixel views, size limits, premultiplication, progress accounting.

use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};

use image::RgbaImage;
use rayon::prelude::*;

use crate::{EditError, Progress};

/// One RGBA8 pixel.
pub(crate) type Px = [u8; 4];

/// The pixels of `img` as a flat slice.
pub(crate) fn px(img: &RgbaImage) -> &[Px] {
    img.as_raw().as_chunks::<4>().0
}

/// The pixels of `img` as a flat mutable slice.
pub(crate) fn px_mut(img: &mut RgbaImage) -> &mut [Px] {
    let raw: &mut [u8] = img;
    raw.as_chunks_mut::<4>().0
}

/// Fails with `TooLarge` when `width * height` exceeds `max_pixels` (or a dimension exceeds `u32`).
pub(crate) fn ensure_fits(width: u64, height: u64, max_pixels: u64) -> Result<(), EditError> {
    let too_large = width > u64::from(u32::MAX)
        || height > u64::from(u32::MAX)
        || width.saturating_mul(height) > max_pixels;
    if too_large {
        return Err(EditError::TooLarge {
            width,
            height,
            max_pixels,
        });
    }
    Ok(())
}

/// A zeroed (transparent black) image. Call [`ensure_fits`] first.
pub(crate) fn blank(width: u32, height: u32) -> RgbaImage {
    let len = width as usize * height as usize * 4;
    RgbaImage::from_raw(width, height, vec![0; len]).expect("buffer length matches dimensions")
}

/// True when every pixel has alpha 255.
pub(crate) fn is_opaque(img: &RgbaImage) -> bool {
    px(img).par_iter().all(|p| p[3] == 255)
}

/// Premultiplies one pixel.
pub(crate) fn premultiply(p: Px) -> Px {
    let a = u32::from(p[3]);
    let m = |c: u8| ((u32::from(c) * a + 127) / 255) as u8;
    [m(p[0]), m(p[1]), m(p[2]), p[3]]
}

/// Inverse of [`premultiply`] (transparent pixels become 0,0,0,0).
pub(crate) fn unpremultiply(p: Px) -> Px {
    let a = u32::from(p[3]);
    if a == 0 {
        return [0; 4];
    }
    if a == 255 {
        return p;
    }
    let u = |c: u8| ((u32::from(c) * 255 + a / 2) / a).min(255) as u8;
    [u(p[0]), u(p[1]), u(p[2]), p[3]]
}

/// A premultiplied copy of `img`.
pub(crate) fn premultiplied(img: &RgbaImage) -> RgbaImage {
    let mut out = img.clone();
    px_mut(&mut out)
        .par_iter_mut()
        .for_each(|p| *p = premultiply(*p));
    out
}

/// Unit-based progress accounting shared by worker threads. Reports are throttled to whole percents.
pub(crate) struct Work<'a, 'b> {
    progress: &'a Progress<'b>,
    total: u64,
    done: AtomicU64,
    last_percent: AtomicU32,
}

impl<'a, 'b> Work<'a, 'b> {
    pub(crate) fn new(progress: &'a Progress<'b>, total_units: u64) -> Self {
        Self {
            progress,
            total: total_units.max(1),
            done: AtomicU64::new(0),
            last_percent: AtomicU32::new(0),
        }
    }

    /// Records `units` of finished work; fails when cancelled.
    pub(crate) fn advance(&self, units: u64, stage: &str) -> Result<(), EditError> {
        self.progress.check()?;
        let done = self.done.fetch_add(units, Ordering::Relaxed) + units;
        let percent = (done * 100 / self.total).min(100) as u32;
        if percent > self.last_percent.fetch_max(percent, Ordering::Relaxed) {
            self.progress
                .report((done as f64 / self.total as f64) as f32, stage);
        }
        Ok(())
    }

    /// Cancellation check without progress.
    pub(crate) fn check(&self) -> Result<(), EditError> {
        self.progress.check()
    }
}
