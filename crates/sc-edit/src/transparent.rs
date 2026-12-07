//! "Make a colour transparent": the colour under a clicked point becomes transparent, either everywhere in the picture
//! or only in the area around the point that this colour fills (flood fill). Pixels just past the tolerance get a
//! partial alpha so anti-aliased edges do not keep a halo of the removed colour.

use image::RgbaImage;
use rayon::prelude::*;

use crate::background::{distance, flood_fill};
use crate::raster::{Work, ensure_fits, px, px_mut};
use crate::{ColourScope, EditError, EditOutput, Point, Progress};

/// Colour distance (Euclidean RGB) at tolerance 100.
const FULL_TOLERANCE: f32 = 255.0;
/// Width of the partial-alpha ramp past the tolerance, as a share of it, and its cap.
const SOFT_SHARE: f32 = 0.5;
const MAX_SOFT: f32 = 24.0;

pub(crate) fn make_transparent(
    img: &RgbaImage,
    point: Point,
    tolerance: f32,
    scope: ColourScope,
    max_pixels: u64,
    progress: &Progress,
) -> Result<EditOutput, EditError> {
    let (w, h) = (img.width() as usize, img.height() as usize);
    ensure_fits(w as u64, h as u64, max_pixels)?;
    let (x, y) = (point.x.floor(), point.y.floor());
    if !(x >= 0.0 && y >= 0.0 && x < w as f64 && y < h as f64) {
        return Err(EditError::Invalid(
            "the point is outside the picture".into(),
        ));
    }
    let (x, y) = (x as usize, y as usize);
    let src = px(img);
    let seed = src[y * w + x];
    if seed[3] == 0 {
        return Ok(EditOutput {
            image: img.clone(),
            notes: vec!["That spot is already transparent.".into()],
        });
    }
    let colour = [seed[0], seed[1], seed[2]];
    let limit = tolerance.clamp(0.0, 100.0) / 100.0 * FULL_TOLERANCE;
    let soft = (limit * SOFT_SHARE).min(MAX_SOFT);
    let dist = |i: usize| {
        let p = src[i];
        distance([p[0], p[1], p[2]], colour)
    };
    // 1 = keep, 0 = cleared; in between on the ramp just past the tolerance
    let keep = |d: f32| {
        if d <= limit {
            0.0
        } else if soft <= 0.0 || d >= limit + soft {
            1.0
        } else {
            (d - limit) / soft
        }
    };
    let n = w * h;
    let mut out = img.clone();
    match scope {
        ColourScope::All => {
            let work = Work::new(progress, n as u64);
            px_mut(&mut out)
                .par_chunks_mut(w)
                .enumerate()
                .try_for_each(|(row, line)| {
                    for (col, p) in line.iter_mut().enumerate() {
                        let k = keep(dist(row * w + col));
                        if k < 1.0 {
                            p[3] = (f32::from(p[3]) * k).round() as u8;
                        }
                    }
                    work.advance(w as u64, "Making the colour transparent")
                })?;
        }
        ColourScope::Connected => {
            let work = Work::new(progress, 2 * n as u64);
            let matches = |i: usize| src[i][3] > 0 && dist(i) <= limit;
            let mut area = vec![0u8; n];
            flood_fill(
                &mut area,
                w,
                h,
                &[(x, y)],
                &matches,
                &work,
                "Finding the area",
            )?;
            let area = &area;
            px_mut(&mut out)
                .par_chunks_mut(w)
                .enumerate()
                .try_for_each(|(row, line)| {
                    for (col, p) in line.iter_mut().enumerate() {
                        let i = row * w + col;
                        if area[i] != 0 {
                            p[3] = 0;
                        } else if soft > 0.0 && touches(area, w, h, col, row) {
                            p[3] = (f32::from(p[3]) * keep(dist(i))).round() as u8;
                        }
                    }
                    work.advance(w as u64, "Making the colour transparent")
                })?;
        }
    }
    Ok(EditOutput {
        image: out,
        notes: Vec::new(),
    })
}

/// True when one of the 8 neighbours of (x, y) is in `area`.
fn touches(area: &[u8], w: usize, h: usize, x: usize, y: usize) -> bool {
    let (x0, x1) = (x.saturating_sub(1), (x + 1).min(w - 1));
    let (y0, y1) = (y.saturating_sub(1), (y + 1).min(h - 1));
    (y0..=y1).any(|yy| area[yy * w + x0..=yy * w + x1].iter().any(|&a| a != 0))
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgba;

    const RED: Rgba<u8> = Rgba([255, 0, 0, 255]);
    const WHITE: Rgba<u8> = Rgba([255, 255, 255, 255]);

    /// 9×3: white | red column | white, with the two white areas apart.
    fn split() -> RgbaImage {
        RgbaImage::from_fn(9, 3, |x, _| if x == 4 { RED } else { WHITE })
    }

    fn apply(
        img: &RgbaImage,
        at: Point,
        tolerance: f32,
        scope: ColourScope,
    ) -> Result<EditOutput, EditError> {
        let cancel = std::sync::atomic::AtomicBool::new(false);
        let progress = Progress {
            report: &|_, _| {},
            cancel: &cancel,
        };
        make_transparent(img, at, tolerance, scope, u64::MAX, &progress)
    }

    fn run(img: &RgbaImage, x: f64, tolerance: f32, scope: ColourScope) -> RgbaImage {
        apply(img, Point { x, y: 1.5 }, tolerance, scope)
            .unwrap()
            .image
    }

    fn alpha(img: &RgbaImage, x: u32) -> u8 {
        img.get_pixel(x, 1)[3]
    }

    #[test]
    fn all_clears_the_colour_everywhere() {
        let out = run(&split(), 1.2, 0.0, ColourScope::All);
        for x in [0, 3, 5, 8] {
            assert_eq!(alpha(&out, x), 0);
        }
        assert_eq!(alpha(&out, 4), 255);
    }

    #[test]
    fn connected_stops_at_another_colour() {
        let out = run(&split(), 1.2, 0.0, ColourScope::Connected);
        for x in 0..4 {
            assert_eq!(alpha(&out, x), 0);
        }
        for x in 4..9 {
            assert_eq!(alpha(&out, x), 255);
        }
    }

    #[test]
    fn tolerance_takes_close_colours_and_softens_the_edge() {
        let img = RgbaImage::from_fn(4, 3, |x, _| match x {
            0 => Rgba([200, 200, 200, 255]),
            1 => Rgba([215, 200, 200, 255]), // distance 15
            2 => Rgba([235, 200, 200, 255]), // distance 35, on the ramp
            _ => Rgba([0, 0, 0, 255]),
        });
        // tolerance 10 = distance 25.5, ramp up to 38.25
        let out = run(&img, 0.0, 10.0, ColourScope::Connected);
        assert_eq!(alpha(&out, 0), 0);
        assert_eq!(alpha(&out, 1), 0);
        let a = alpha(&out, 2);
        assert!(a > 0 && a < 255, "partial alpha, got {a}");
        assert_eq!(alpha(&out, 3), 255);
    }

    #[test]
    fn a_transparent_spot_changes_nothing() {
        let img = RgbaImage::from_pixel(2, 2, Rgba([10, 10, 10, 0]));
        let out = apply(&img, Point { x: 0.5, y: 0.5 }, 10.0, ColourScope::All).unwrap();
        assert_eq!(out.image, img);
        assert_eq!(out.notes.len(), 1);
    }

    #[test]
    fn a_point_outside_fails() {
        let r = apply(&split(), Point { x: 9.0, y: 0.0 }, 0.0, ColourScope::All);
        assert!(matches!(r, Err(EditError::Invalid(_))));
    }
}
