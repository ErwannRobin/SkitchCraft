//! Annotation model and CPU rasterizer for flattened export.
//!
//! Contract: `docs/phase0/prototype-architecture.md` (section sc-annotate).
//! Model v3 (rotation, outline color, curved arrows, emoji); geometry rules in the
//! section "Geometry rules (v3)". Pixels are RGBA8 with straight alpha. Redactions are
//! applied first (array order), written pixel-exact (no anti-aliasing) and verified;
//! every other annotation is then drawn in array order. A shape with a `magnify` zoom shows the canvas as it is
//! when its turn comes: never what a redaction hides.

mod arrow;
mod backdrop;
mod draft;
mod emoji;
mod glass;
mod icons;
mod magnifier;
mod model;
mod raster;
mod text;

pub use arrow::{arrow_centerline, arrow_outline};
pub use backdrop::{
    Backdrop, BackdropFill, BackdropGeometry, BackdropLayout, MAX_BACKDROP_PERCENT, PictureBox,
    apply_backdrop, apply_backdrop_around, backdrop_layer, backdrop_layer_around, round_corners,
    round_corners_in,
};
pub use draft::{
    DraftShape, Grain, draft_arrow, draft_disc, draft_ellipse, draft_grain, draft_pill, draft_rect,
    draft_stroke, draft_triangle,
};
pub use emoji::{emoji_ids, set_native_emoji};
pub use glass::{CastShadow, GlassLayer, Outline as GlassOutline, cast_shadow, glass_layers};
pub use icons::icon_ids;
pub use magnifier::{Lens, MAX_MAGNIFIER_ZOOM, magnifier_lens};
pub use model::{
    Annotation, Color, Point, Rect, RedactionMethod, RedactionShape, StampSymbol, Stroke,
};
pub use raster::{MAX_ANNOTATIONS, RenderReport, dim_layer_at, render, render_over};
pub use text::FontSet;

/// Errors returned by this crate.
#[derive(Debug, thiserror::Error)]
pub enum AnnotateError {
    /// The pixel buffer length does not match `width * height * 4`.
    #[error("pixel buffer has {actual} bytes, expected {expected} for {width}x{height} RGBA")]
    BadBuffer {
        /// Image width.
        width: u32,
        /// Image height.
        height: u32,
        /// Expected byte length.
        expected: usize,
        /// Actual byte length.
        actual: usize,
    },
    /// Font data could not be parsed.
    #[error("invalid font data: {0}")]
    Font(String),
    /// More annotations than [`MAX_ANNOTATIONS`]; rendering refuses rather than skip any.
    #[error("{count} annotations exceed the limit of {max}")]
    TooManyAnnotations {
        /// Number supplied.
        count: usize,
        /// Maximum accepted.
        max: usize,
    },
    /// The scratch canvas could not be allocated.
    #[error("could not allocate a {0}x{1} canvas")]
    Canvas(u32, u32),
}
