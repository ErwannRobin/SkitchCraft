//! Annotation model and CPU rasterizer for flattened export.
//!
//! Contract: `docs/phase0/prototype-architecture.md` (section sc-annotate).
//! Model v3 (rotation, outline colour, curved arrows, emoji); geometry rules in the
//! section "Geometry rules (v3)". Pixels are RGBA8 with straight alpha. Redactions are
//! applied first (array order), written pixel-exact (no anti-aliasing) and verified;
//! every other annotation is then drawn in array order. The spotlights of a picture share one
//! dim layer, drawn where the first of them is in the array ([`Annotation::Spotlight`]). A magnifier
//! shows the canvas as it is when its turn comes: never what a redaction hides ([`Annotation::Magnifier`]).

mod arrow;
mod emoji;
mod magnifier;
mod model;
mod raster;
mod text;

pub use arrow::{arrow_centreline, arrow_outline};
pub use emoji::{emoji_ids, set_native_emoji};
pub use magnifier::{
    Lens, MAX_MAGNIFIER_ZOOM, magnifier_detail_width, magnifier_lens, magnifier_zoom,
};
pub use model::{
    Annotation, Color, DEFAULT_MAGNIFIER_ZOOM, DEFAULT_SPOTLIGHT_DIM, MagnifierShape, Point, Rect,
    RedactionMethod, RedactionShape, SpotlightShape, StampSymbol, Stroke,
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
