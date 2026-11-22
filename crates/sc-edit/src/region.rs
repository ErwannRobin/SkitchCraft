//! Region-limited edits: run an operation on a sub-image and composite the result back.

use serde::{Deserialize, Serialize};

use crate::{EditError, EditOp, EditOutput, Progress, Rect, RgbaImage, apply};

/// Shape of a region: its whole rectangle, or the ellipse inscribed in the snapped, clipped rectangle.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RegionShape {
    /// Every pixel of the rectangle.
    #[default]
    Rect,
    /// The pixels whose centre lies inside the inscribed ellipse.
    Ellipse,
}

/// True when pixel `(i, j)` of a `w`x`h` region belongs to `shape`.
pub fn in_region_shape(shape: RegionShape, w: u32, h: u32, i: u32, j: u32) -> bool {
    match shape {
        RegionShape::Rect => true,
        RegionShape::Ellipse => {
            let (rx, ry) = (f64::from(w) / 2.0, f64::from(h) / 2.0);
            let dx = (f64::from(i) + 0.5 - rx) / rx;
            let dy = (f64::from(j) + 0.5 - ry) / ry;
            dx * dx + dy * dy <= 1.0
        }
    }
}

/// Makes the pixels of a `w`x`h` RGBA buffer that are outside `shape` fully transparent.
pub fn mask_to_shape(pixels: &mut [u8], w: u32, h: u32, shape: RegionShape) {
    if shape == RegionShape::Rect {
        return;
    }
    for j in 0..h {
        for i in 0..w {
            if !in_region_shape(shape, w, h, i, j) {
                let at = (j as usize * w as usize + i as usize) * 4;
                if let Some(px) = pixels.get_mut(at..at + 4) {
                    px.copy_from_slice(&[0, 0, 0, 0]);
                }
            }
        }
    }
}

/// Snaps `rect` (document px, negative extents normalised) outward to whole pixels and clips it
/// to a `width`x`height` image. Returns `(x, y, w, h)`; [`EditError::Invalid`] when empty or not finite.
pub fn snap_region(width: u32, height: u32, rect: Rect) -> Result<(u32, u32, u32, u32), EditError> {
    if ![rect.x, rect.y, rect.width, rect.height]
        .iter()
        .all(|v| v.is_finite())
    {
        return Err(EditError::Invalid("region is not finite".into()));
    }
    let (rx, rw) = if rect.width < 0.0 {
        (rect.x + rect.width, -rect.width)
    } else {
        (rect.x, rect.width)
    };
    let (ry, rh) = if rect.height < 0.0 {
        (rect.y + rect.height, -rect.height)
    } else {
        (rect.y, rect.height)
    };
    let clip = |v: f64, max: u32| v.clamp(0.0, f64::from(max)) as u32;
    let (x0, y0) = (clip(rx.floor(), width), clip(ry.floor(), height));
    let (x1, y1) = (
        clip((rx + rw).ceil(), width),
        clip((ry + rh).ceil(), height),
    );
    if x1 <= x0 || y1 <= y0 {
        return Err(EditError::Invalid("region is empty".into()));
    }
    Ok((x0, y0, x1 - x0, y1 - y0))
}

/// Copies the pixels of the snapped, clipped `region` out of `img`.
pub fn crop_region(img: &RgbaImage, region: Rect) -> Result<RgbaImage, EditError> {
    let (x, y, w, h) = snap_region(img.width(), img.height(), region)?;
    Ok(image::imageops::crop_imm(img, x, y, w, h).to_image())
}

/// Runs `op` on the snapped, clipped `region` of `img` only and returns the whole image with those
/// pixels replaced (alpha included). The operation must keep the size of the sub-image
/// (otherwise [`EditError::Invalid`]); `max_pixels` applies to the full image.
pub fn apply_region(
    img: &RgbaImage,
    op: &EditOp,
    region: Rect,
    max_pixels: u64,
    progress: &Progress,
) -> Result<EditOutput, EditError> {
    apply_region_shaped(img, op, region, RegionShape::Rect, max_pixels, progress)
}

/// [`apply_region`] limited to `shape` inside the region: pixels of the rectangle outside it keep their value.
pub fn apply_region_shaped(
    img: &RgbaImage,
    op: &EditOp,
    region: Rect,
    shape: RegionShape,
    max_pixels: u64,
    progress: &Progress,
) -> Result<EditOutput, EditError> {
    let (x, y, w, h) = snap_region(img.width(), img.height(), region)?;
    let sub = image::imageops::crop_imm(img, x, y, w, h).to_image();
    let mut out = apply(&sub, op, max_pixels, progress)?;
    if out.image.dimensions() != (w, h) {
        return Err(EditError::Invalid(
            "this edit changes the picture size and cannot be limited to a selection".into(),
        ));
    }
    let mut full = img.clone();
    let stride = img.width() as usize * 4;
    let row_len = w as usize * 4;
    let dst: &mut [u8] = &mut full;
    let src: &[u8] = &out.image;
    for row in 0..h as usize {
        let d = (y as usize + row) * stride + x as usize * 4;
        let line = &src[row * row_len..(row + 1) * row_len];
        if shape == RegionShape::Rect {
            dst[d..d + row_len].copy_from_slice(line);
            continue;
        }
        for i in 0..w {
            if in_region_shape(shape, w, h, i, row as u32) {
                let o = i as usize * 4;
                dst[d + o..d + o + 4].copy_from_slice(&line[o..o + 4]);
            }
        }
    }
    out.image = full;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{FlipAxis, Progress};
    use std::sync::atomic::AtomicBool;

    fn run(img: &RgbaImage, op: &EditOp, r: Rect) -> Result<EditOutput, EditError> {
        let cancel = AtomicBool::new(false);
        let report = |_: f32, _: &str| {};
        apply_region(
            img,
            op,
            r,
            1_000_000,
            &Progress {
                report: &report,
                cancel: &cancel,
            },
        )
    }

    fn rect(x: f64, y: f64, width: f64, height: f64) -> Rect {
        Rect {
            x,
            y,
            width,
            height,
        }
    }

    fn gradient() -> RgbaImage {
        RgbaImage::from_fn(10, 8, |x, y| {
            image::Rgba([x as u8 * 20, y as u8 * 30, 7, 255])
        })
    }

    #[test]
    fn clear_makes_only_the_region_transparent() {
        let img = gradient();
        let out = run(&img, &EditOp::Clear, rect(2.4, 1.2, 3.0, 2.0))
            .unwrap()
            .image;
        // snapped outward: x 2..6, y 1..4
        for (x, y, p) in out.enumerate_pixels() {
            let inside = (2..6).contains(&x) && (1..4).contains(&y);
            if inside {
                assert_eq!(p[3], 0, "{x},{y}");
            } else {
                assert_eq!(p, img.get_pixel(x, y), "{x},{y}");
            }
        }
    }

    #[test]
    fn region_is_clipped_to_the_image() {
        let img = gradient();
        let out = run(&img, &EditOp::Clear, rect(-5.0, -5.0, 8.0, 7.0))
            .unwrap()
            .image;
        assert_eq!(out.get_pixel(0, 0)[3], 0);
        assert_eq!(out.get_pixel(2, 1)[3], 0);
        assert_eq!(out.get_pixel(3, 0)[3], 255);
        assert_eq!(out.get_pixel(0, 2)[3], 255);
    }

    #[test]
    fn flip_stays_inside_the_region() {
        let img = gradient();
        let op = EditOp::Flip {
            axis: FlipAxis::Horizontal,
        };
        let out = run(&img, &op, rect(0.0, 0.0, 4.0, 8.0)).unwrap().image;
        assert_eq!(out.get_pixel(0, 3), img.get_pixel(3, 3));
        assert_eq!(out.get_pixel(5, 3), img.get_pixel(5, 3));
    }

    #[test]
    fn size_changing_ops_are_rejected() {
        let img = gradient();
        let err = run(
            &img,
            &EditOp::Rotate { quarter_turns: 1 },
            rect(0.0, 0.0, 4.0, 2.0),
        )
        .unwrap_err();
        assert!(matches!(err, EditError::Invalid(_)));
    }

    #[test]
    fn empty_or_outside_regions_are_invalid() {
        let img = gradient();
        for r in [
            rect(20.0, 20.0, 5.0, 5.0),
            rect(1.0, 1.0, 0.0, 3.0),
            rect(f64::NAN, 0.0, 1.0, 1.0),
        ] {
            assert!(matches!(
                run(&img, &EditOp::Clear, r),
                Err(EditError::Invalid(_))
            ));
        }
    }

    #[test]
    fn ellipse_clear_keeps_the_corners() {
        let img = gradient();
        let cancel = AtomicBool::new(false);
        let report = |_: f32, _: &str| {};
        let progress = Progress {
            report: &report,
            cancel: &cancel,
        };
        let out = apply_region_shaped(
            &img,
            &EditOp::Clear,
            rect(0.0, 0.0, 10.0, 8.0),
            RegionShape::Ellipse,
            1_000_000,
            &progress,
        )
        .unwrap()
        .image;
        assert_eq!(out.get_pixel(5, 4)[3], 0, "centre is cleared");
        assert_eq!(out.get_pixel(0, 0), img.get_pixel(0, 0), "corner is kept");
        assert_eq!(out.get_pixel(9, 7), img.get_pixel(9, 7), "corner is kept");
    }

    #[test]
    fn mask_to_shape_clears_outside_the_ellipse() {
        let mut px = vec![255u8; 6 * 4 * 4];
        mask_to_shape(&mut px, 6, 4, RegionShape::Ellipse);
        assert_eq!(px[3], 0, "corner is transparent");
        let centre = (2 * 6 + 3) * 4;
        assert_eq!(px[centre + 3], 255, "centre is kept");
        let mut all = vec![255u8; 16];
        mask_to_shape(&mut all, 2, 2, RegionShape::Rect);
        assert!(all.iter().all(|&v| v == 255));
    }

    #[test]
    fn crop_region_copies_the_snapped_pixels() {
        let img = gradient();
        let c = crop_region(&img, rect(1.5, 1.5, 2.0, 2.0)).unwrap();
        assert_eq!(c.dimensions(), (3, 3));
        assert_eq!(c.get_pixel(0, 0), img.get_pixel(1, 1));
    }
}
