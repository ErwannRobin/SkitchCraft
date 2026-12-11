//! Destructive image operations behind the advanced commands (UI v2 top bar).
//!
//! Contract: `docs/phase0/prototype-architecture.md` (section sc-edit) and decision D11.
//! Pure functions over [`RgbaImage`] (8-bit sRGB, straight alpha, orientation applied).
//! Everything runs on-device; nothing is uploaded.

use std::sync::atomic::{AtomicBool, Ordering};

pub use image::RgbaImage;
use serde::{Deserialize, Serialize};

mod adjust;
mod angle;
mod background;
pub mod codes;
mod content;
mod detect;
mod extend;
mod patchmatch;
mod perspective;
mod raster;
mod redeye;
mod region;
mod resize;
mod transform;
mod transparent;
mod upscale;
pub mod vision;

pub use region::{
    RegionShape, apply_region, apply_region_shaped, crop_region, in_region_shape, mask_to_shape,
    snap_region,
};

/// Errors returned by edit operations.
#[derive(Debug, thiserror::Error)]
pub enum EditError {
    /// Bad parameters (degenerate quad, empty crop, margin too large, ...).
    #[error("invalid edit: {0}")]
    Invalid(String),
    /// The result would exceed the pixel limit.
    #[error("result of {width}x{height} exceeds the limit of {max_pixels} pixels")]
    TooLarge {
        /// Result width.
        width: u64,
        /// Result height.
        height: u64,
        /// Limit.
        max_pixels: u64,
    },
    /// The cancel flag was raised.
    #[error("cancelled")]
    Cancelled,
    /// The method is not available on this machine (for example Apple Vision before macOS 14).
    #[error("unavailable: {0}")]
    Unavailable(String),
    /// The operation failed (OS framework error, ...).
    #[error("edit failed: {0}")]
    Failed(String),
}

/// Progress reporting and cancellation for long operations.
pub struct Progress<'a> {
    /// Called with a fraction in 0..=1 and a short stage label. May be called from worker threads.
    pub report: &'a (dyn Fn(f32, &str) + Sync),
    /// Raised by the caller to cancel; operations poll it and return [`EditError::Cancelled`].
    pub cancel: &'a AtomicBool,
}

impl Progress<'_> {
    /// Reports progress.
    pub fn report(&self, fraction: f32, stage: &str) {
        (self.report)(fraction.clamp(0.0, 1.0), stage);
    }
    /// Returns `Err(Cancelled)` when cancellation was requested.
    pub fn check(&self) -> Result<(), EditError> {
        if self.cancel.load(Ordering::Relaxed) {
            Err(EditError::Cancelled)
        } else {
            Ok(())
        }
    }
}

/// A point in document px.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Point {
    /// Horizontal coordinate.
    pub x: f64,
    /// Vertical coordinate.
    pub y: f64,
}

/// Quad corners ordered top-left, top-right, bottom-right, bottom-left.
pub type Quad = [Point; 4];

/// A rectangle in document px.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Rect {
    /// Left.
    pub x: f64,
    /// Top.
    pub y: f64,
    /// Width.
    pub width: f64,
    /// Height.
    pub height: f64,
}

/// One red eye to fix: a circle in document px.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct RedEye {
    /// Centre x.
    pub x: f64,
    /// Centre y.
    pub y: f64,
    /// Radius.
    pub radius: f64,
}

/// Background removal method.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RemoveBackgroundMethod {
    /// Vision when available, else flat.
    Auto,
    /// Apple Vision foreground instance mask (macOS 14+).
    Vision,
    /// Border flood fill (plain backgrounds).
    Flat,
}

/// Where "make a colour transparent" applies.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ColourScope {
    /// Every pixel of that colour in the picture.
    All,
    /// Only the area around the point that the colour fills (flood fill).
    Connected,
}

/// Mirror axis.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FlipAxis {
    /// Left-right mirror.
    Horizontal,
    /// Top-bottom mirror.
    Vertical,
}

/// What `RotateAngle` does with the corners the rotation uncovers.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AngleFill {
    /// Crop to the largest centred rectangle with the original aspect ratio that holds only image pixels.
    Crop,
    /// Grow the canvas to the rotated bounding box; uncovered corners are transparent.
    Expand,
}

/// Colour adjustments, each in -100..=100 (0 = unchanged). Formulas: `docs/p0-completion.md`, "Adjustments".
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Adjustments {
    /// ±2 EV in linear light.
    pub exposure: f32,
    /// Warm (+) / cool (-) white balance gain in linear light.
    pub temperature: f32,
    /// Midtone gamma.
    pub brightness: f32,
    /// Slope around mid-grey.
    pub contrast: f32,
    /// Chroma scale around Rec. 709 luma.
    pub saturation: f32,
}

/// One destructive operation; JSON shape matches `EditOp` in `app/src/lib/types.ts`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
pub enum EditOp {
    /// Clockwise rotation by 90·q degrees (q in 1..=3).
    #[serde(rename_all = "camelCase")]
    Rotate {
        /// Quarter turns.
        quarter_turns: u8,
    },
    /// Mirror.
    Flip {
        /// Axis.
        axis: FlipAxis,
    },
    /// Crop (snapped outward to whole pixels, clipped).
    Crop {
        /// Rect in document px.
        rect: Rect,
    },
    /// Grow the canvas; margins are filled content-aware.
    Extend {
        /// Left margin px.
        left: u32,
        /// Top margin px.
        top: u32,
        /// Right margin px.
        right: u32,
        /// Bottom margin px.
        bottom: u32,
    },
    /// 2x or 4x upscale.
    Upscale {
        /// 2 or 4.
        factor: u32,
    },
    /// Perspective correction of a quad to a rectangle.
    Perspective {
        /// TL, TR, BR, BL.
        quad: Quad,
    },
    /// Red-eye correction inside circles.
    RedEye {
        /// Circles.
        eyes: Vec<RedEye>,
    },
    /// Background removal.
    RemoveBackground {
        /// Method.
        method: RemoveBackgroundMethod,
    },
    /// Free-angle rotation ("straighten", PRD §3.1), clockwise, -360..=360 degrees.
    RotateAngle {
        /// Clockwise degrees.
        degrees: f32,
        /// Crop to image pixels, or expand with transparent corners.
        fill: AngleFill,
    },
    /// Resample to exact pixel dimensions (Lanczos3).
    Resize {
        /// Target width px (1..=65_536).
        width: u32,
        /// Target height px (1..=65_536).
        height: u32,
    },
    /// Colour adjustments, each in -100..=100 (see [`Adjustments`]).
    Adjust {
        /// ±2 EV.
        exposure: f32,
        /// Warm (+) / cool (-).
        temperature: f32,
        /// Midtone gamma.
        brightness: f32,
        /// Contrast.
        contrast: f32,
        /// Saturation.
        saturation: f32,
    },
    /// Every pixel becomes transparent (with a region: only those pixels).
    Clear,
    /// The colour under `point` becomes transparent, everywhere or in the area it fills around the point.
    MakeTransparent {
        /// Where the colour is picked, document px.
        point: Point,
        /// 0..=100: how far a colour may be from the picked one and still go.
        tolerance: f32,
        /// Everywhere or only the clicked area.
        scope: ColourScope,
    },
}

/// Result of [`apply`].
#[derive(Debug)]
pub struct EditOutput {
    /// New image.
    pub image: RgbaImage,
    /// Human-readable notes (method used, caveats, "no red-eye found").
    pub notes: Vec<String>,
}

/// Runs `op` on `img`. Results larger than `max_pixels` fail with [`EditError::TooLarge`].
pub fn apply(
    img: &RgbaImage,
    op: &EditOp,
    max_pixels: u64,
    progress: &Progress,
) -> Result<EditOutput, EditError> {
    progress.check()?;
    match op {
        EditOp::Rotate { quarter_turns } => transform::rotate(img, *quarter_turns, max_pixels),
        EditOp::Flip { axis } => transform::flip(img, *axis, max_pixels),
        EditOp::Crop { rect } => transform::crop(img, *rect, max_pixels),
        EditOp::Extend {
            left,
            top,
            right,
            bottom,
        } => extend::extend(
            img,
            extend::Margins {
                left: *left,
                top: *top,
                right: *right,
                bottom: *bottom,
            },
            max_pixels,
            progress,
        ),
        EditOp::Upscale { factor } => upscale::upscale(img, *factor, max_pixels, progress),
        EditOp::Perspective { quad } => perspective::perspective(img, quad, max_pixels, progress),
        EditOp::RedEye { eyes } => redeye::red_eye(img, eyes, max_pixels, progress),
        EditOp::RemoveBackground { method } => {
            background::remove_background(img, *method, max_pixels, progress)
        }
        EditOp::RotateAngle { degrees, fill } => {
            angle::rotate_angle(img, *degrees, *fill, max_pixels, progress)
        }
        EditOp::Resize { width, height } => {
            resize::resize(img, *width, *height, max_pixels, progress)
        }
        EditOp::Adjust {
            exposure,
            temperature,
            brightness,
            contrast,
            saturation,
        } => adjust::adjust(
            img,
            [*exposure, *temperature, *brightness, *contrast, *saturation],
            max_pixels,
            progress,
        ),
        EditOp::MakeTransparent {
            point,
            tolerance,
            scope,
        } => transparent::make_transparent(img, *point, *tolerance, *scope, max_pixels, progress),
        EditOp::Clear => {
            let mut out = img.clone();
            out.as_mut().fill(0);
            Ok(EditOutput {
                image: out,
                notes: Vec::new(),
            })
        }
    }
}

/// The box around what differs from the picture's plain background (transparency, or the colour its corners share),
/// in document px; None when there is no such background or nothing else.
pub fn content_bounds(img: &RgbaImage) -> Option<Rect> {
    content::content_bounds(img)
}

/// Best guess of a document/paper quad (TL, TR, BR, BL in full-resolution px) and a confidence in 0..=1.
pub fn detect_document(img: &RgbaImage) -> Option<(Quad, f32)> {
    detect::detect(img)
}

/// Background-removal methods usable on this machine, best first (never contains `Auto`).
pub fn background_methods() -> Vec<RemoveBackgroundMethod> {
    let mut v = Vec::new();
    if vision::available() {
        v.push(RemoveBackgroundMethod::Vision);
    }
    v.push(RemoveBackgroundMethod::Flat);
    v
}

#[cfg(test)]
mod tests {
    use super::*;

    fn round_trip(json: &str, op: &EditOp) {
        let parsed: EditOp = serde_json::from_str(json).unwrap();
        assert_eq!(&parsed, op);
        let back: serde_json::Value = serde_json::to_value(op).unwrap();
        assert_eq!(
            back,
            serde_json::from_str::<serde_json::Value>(json).unwrap()
        );
    }

    #[test]
    fn new_ops_use_the_typescript_json_shapes() {
        round_trip(
            r#"{"op":"rotateAngle","degrees":3.5,"fill":"crop"}"#,
            &EditOp::RotateAngle {
                degrees: 3.5,
                fill: AngleFill::Crop,
            },
        );
        round_trip(
            r#"{"op":"rotateAngle","degrees":-12.0,"fill":"expand"}"#,
            &EditOp::RotateAngle {
                degrees: -12.0,
                fill: AngleFill::Expand,
            },
        );
        round_trip(
            r#"{"op":"resize","width":640,"height":480}"#,
            &EditOp::Resize {
                width: 640,
                height: 480,
            },
        );
        round_trip(
            r#"{"op":"adjust","exposure":0.0,"temperature":10.0,"brightness":-5.0,"contrast":20.0,"saturation":100.0}"#,
            &EditOp::Adjust {
                exposure: 0.0,
                temperature: 10.0,
                brightness: -5.0,
                contrast: 20.0,
                saturation: 100.0,
            },
        );
        // JSON numbers without a fraction (as JS serialises 0) parse too.
        let op: EditOp = serde_json::from_str(
            r#"{"op":"adjust","exposure":0,"temperature":0,"brightness":0,"contrast":0,"saturation":0}"#,
        )
        .unwrap();
        assert!(matches!(op, EditOp::Adjust { exposure, .. } if exposure == 0.0));
        round_trip(r#"{"op":"clear"}"#, &EditOp::Clear);
        round_trip(
            r#"{"op":"makeTransparent","point":{"x":3.5,"y":4.0},"tolerance":12.0,"scope":"connected"}"#,
            &EditOp::MakeTransparent {
                point: Point { x: 3.5, y: 4.0 },
                tolerance: 12.0,
                scope: ColourScope::Connected,
            },
        );
    }
}
