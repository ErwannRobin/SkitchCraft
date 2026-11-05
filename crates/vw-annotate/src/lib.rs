//! Annotation model and CPU rasterizer for flattened export.
//!
//! Contract: `docs/phase0/prototype-architecture.md` (section vw-annotate).
//! Pixels are RGBA8 with straight alpha, drawn in array order. Redactions are
//! written pixel-exact (no anti-aliasing) and verified right after filling.

mod model;
mod raster;
mod text;

pub use model::{Annotation, Color, Point, Rect, RedactionMethod, StampSymbol, Stroke};
pub use raster::{MAX_ANNOTATIONS, RenderReport, arrow_polygon, render};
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
