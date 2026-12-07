//! "Crop to content": the box around what differs from the picture's background, which is either transparency or
//! the plain colour its corners share (a screenshot's margin, a scan's white paper).

use image::RgbaImage;
use rayon::prelude::*;

use crate::Rect;
use crate::background::distance;
use crate::raster::{Px, px};

/// Alpha below which a pixel counts as transparent.
const CLEAR_ALPHA: u8 = 16;
/// Colour distance (Euclidean RGB) within which a pixel is still the background: absorbs JPEG noise and dithering.
const TOLERANCE: f32 = 30.0;

#[derive(Clone, Copy)]
enum Background {
    Clear,
    Colour(Px),
}

impl Background {
    fn is(self, p: Px) -> bool {
        match self {
            Background::Clear => p[3] < CLEAR_ALPHA,
            Background::Colour(c) => {
                p[3] >= CLEAR_ALPHA
                    && p[3].abs_diff(c[3]) <= 32
                    && distance([p[0], p[1], p[2]], [c[0], c[1], c[2]]) <= TOLERANCE
            }
        }
    }
}

/// The background: transparency when two corners or more are transparent, else the colour that most corners share
/// (at least two); None when the corners have nothing in common.
fn background(src: &[Px], w: usize, h: usize) -> Option<Background> {
    let corners = [src[0], src[w - 1], src[(h - 1) * w], src[h * w - 1]];
    if corners.iter().filter(|c| c[3] < CLEAR_ALPHA).count() >= 2 {
        return Some(Background::Clear);
    }
    corners
        .iter()
        .map(|&c| {
            let bg = Background::Colour(c);
            (corners.iter().filter(|&&o| bg.is(o)).count(), bg)
        })
        .filter(|(n, _)| *n >= 2)
        // the first corner wins a tie (max_by_key keeps the last of equal keys)
        .rev()
        .max_by_key(|(n, _)| *n)
        .map(|(_, bg)| bg)
}

/// The smallest box holding every pixel that is not the background, in document px; None when the picture has no
/// plain background (its corners differ) or holds nothing but background.
pub fn content_bounds(img: &RgbaImage) -> Option<Rect> {
    let (w, h) = (img.width() as usize, img.height() as usize);
    if w == 0 || h == 0 {
        return None;
    }
    let src = px(img);
    let bg = background(src, w, h)?;
    let row = |y: usize| &src[y * w..(y + 1) * w];
    let filled = |y: usize| row(y).iter().any(|&p| !bg.is(p));
    let top = (0..h).find(|&y| filled(y))?;
    let bottom = (top..h).rev().find(|&y| filled(y))?;
    // each row's first and last content pixels, gathered over the rows in parallel
    let (left, right) = (top..=bottom)
        .into_par_iter()
        .filter_map(|y| {
            let r = row(y);
            let l = r.iter().position(|&p| !bg.is(p))?;
            let rr = r.iter().rposition(|&p| !bg.is(p))?;
            Some((l, rr))
        })
        .reduce(|| (usize::MAX, 0), |a, b| (a.0.min(b.0), a.1.max(b.1)));
    Some(Rect {
        x: left as f64,
        y: top as f64,
        width: (right + 1 - left) as f64,
        height: (bottom + 1 - top) as f64,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgba;

    fn image_of(w: u32, h: u32, f: impl Fn(u32, u32) -> [u8; 4]) -> RgbaImage {
        RgbaImage::from_fn(w, h, |x, y| Rgba(f(x, y)))
    }
    fn rect(x: f64, y: f64, width: f64, height: f64) -> Rect {
        Rect {
            x,
            y,
            width,
            height,
        }
    }
    const WHITE: [u8; 4] = [255, 255, 255, 255];
    const RED: [u8; 4] = [200, 30, 30, 255];
    fn inside(x: u32, y: u32, (x0, y0, x1, y1): (u32, u32, u32, u32)) -> bool {
        x >= x0 && x < x1 && y >= y0 && y < y1
    }

    #[test]
    fn finds_content_on_a_plain_margin() {
        let img = image_of(40, 30, |x, y| {
            if inside(x, y, (5, 7, 20, 25)) {
                RED
            } else {
                WHITE
            }
        });
        assert_eq!(content_bounds(&img), Some(rect(5.0, 7.0, 15.0, 18.0)));
    }

    #[test]
    fn finds_content_on_transparency() {
        let img = image_of(40, 30, |x, y| {
            if inside(x, y, (0, 3, 12, 9)) {
                [10, 10, 10, 200]
            } else {
                [255, 0, 0, 0]
            }
        });
        assert_eq!(content_bounds(&img), Some(rect(0.0, 3.0, 12.0, 6.0)));
    }

    #[test]
    fn ignores_noise_within_the_tolerance() {
        let img = image_of(20, 20, |x, y| match (x, y) {
            (3, 4) => [240, 250, 245, 255],
            (10..=11, 12..=14) => RED,
            _ => WHITE,
        });
        assert_eq!(content_bounds(&img), Some(rect(10.0, 12.0, 2.0, 3.0)));
    }

    #[test]
    fn the_colour_most_corners_share_is_the_background() {
        // a dark mark in the top-left corner is content, not background
        let img = image_of(20, 20, |x, y| {
            if x < 2 && y < 2 {
                RED
            } else if x == 15 && y == 10 {
                [0, 0, 0, 255]
            } else {
                WHITE
            }
        });
        assert_eq!(content_bounds(&img), Some(rect(0.0, 0.0, 16.0, 11.0)));
    }

    #[test]
    fn nothing_without_a_plain_background_or_without_content() {
        let corners = image_of(10, 10, |x, y| [(x * 25) as u8, (y * 25) as u8, 0, 255]);
        assert_eq!(content_bounds(&corners), None);
        assert_eq!(content_bounds(&image_of(10, 10, |_, _| WHITE)), None);
        assert_eq!(content_bounds(&image_of(10, 10, |_, _| [0, 0, 0, 0])), None);
    }

    #[test]
    fn a_full_picture_is_its_own_content() {
        let img = image_of(10, 10, |x, y| {
            if matches!((x, y), (0, 5) | (9, 2) | (4, 0) | (5, 9)) {
                RED
            } else {
                WHITE
            }
        });
        assert_eq!(content_bounds(&img), Some(rect(0.0, 0.0, 10.0, 10.0)));
    }
}
