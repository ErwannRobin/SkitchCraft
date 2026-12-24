//! Serde model shared with the TypeScript side.

use serde::{Deserialize, Serialize};

/// A point in document space (image pixels).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Point {
    /// Horizontal coordinate.
    pub x: f64,
    /// Vertical coordinate.
    pub y: f64,
}

/// An axis-aligned rectangle in document space; `width`, `height` >= 0.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Rect {
    /// Left edge.
    pub x: f64,
    /// Top edge.
    pub y: f64,
    /// Width.
    pub width: f64,
    /// Height.
    pub height: f64,
}

/// RGBA color, each channel 0..=255 (straight alpha).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Color {
    /// Red.
    pub r: u8,
    /// Green.
    pub g: u8,
    /// Blue.
    pub b: u8,
    /// Alpha (opacity).
    pub a: u8,
}

/// Stroke style; width in document pixels.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Stroke {
    /// Stroke color.
    pub color: Color,
    /// Stroke width.
    pub width: f64,
}

impl Color {
    /// Opaque white, the default `outline` (halo) colour.
    pub const WHITE: Color = Color {
        r: 255,
        g: 255,
        b: 255,
        a: 255,
    };
}

fn yes() -> bool {
    true
}

fn is_true(b: &bool) -> bool {
    *b
}

fn white() -> Color {
    Color::WHITE
}

/// How a redaction hides pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RedactionMethod {
    /// Opaque black fill (secure).
    Solid,
    /// Block averaging (obscure, not secure).
    Pixelate,
    /// Makes the content disappear: a smooth blend of the colours around the area replaces it.
    Erase,
}

/// Outline of a pixelated area.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RedactionShape {
    /// The whole rectangle.
    #[default]
    Rect,
    /// The ellipse inscribed in the rectangle (pixelate only; solid redactions stay rectangular).
    Ellipse,
}

/// Outline of a spotlight: the area that stays bright.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SpotlightShape {
    /// The whole rectangle.
    #[default]
    Rect,
    /// The ellipse inscribed in the rectangle.
    Ellipse,
}

/// Dim strength of a spotlight whose JSON has none.
pub const DEFAULT_SPOTLIGHT_DIM: f64 = 0.55;

fn default_dim() -> f64 {
    DEFAULT_SPOTLIGHT_DIM
}

/// Outline of a magnifier's bubble (and of the mark around its source).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MagnifierShape {
    /// A rectangle with rounded corners.
    Rect,
    /// The ellipse inscribed in the rectangle (a circle over a square source).
    #[default]
    Ellipse,
}

/// Zoom of a magnifier whose JSON has none.
pub const DEFAULT_MAGNIFIER_ZOOM: f64 = 2.0;

fn default_zoom() -> f64 {
    DEFAULT_MAGNIFIER_ZOOM
}

/// A value of a magnifier in a file written by hand: anything that cannot be read as a `T` is `Other`, where a strict
/// reading would refuse the whole list of annotations for one bad magnifier. The app reads such a file the same way
/// on screen (`app/src/annotate/magnifier.ts`); both sides are tested on the `handWritten` cases of
/// `tests/fixtures/magnifier_geometry.json`.
#[derive(Deserialize)]
#[serde(untagged)]
enum Lenient<T> {
    Known(T),
    Other(serde::de::IgnoredAny),
}

fn lenient<'de, D, T>(d: D) -> Result<Option<T>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: Deserialize<'de>,
{
    Ok(match Lenient::<T>::deserialize(d)? {
        Lenient::Known(v) => Some(v),
        Lenient::Other(_) => None,
    })
}

/// A zoom that is not a number is not a zoom: the magnifier is skipped when drawn (`invalid zoom`).
fn zoom_or_invalid<'de, D: serde::Deserializer<'de>>(d: D) -> Result<f64, D::Error> {
    Ok(lenient(d)?.unwrap_or(f64::NAN))
}

/// An unknown shape is the default one, as on screen.
fn shape_or_default<'de, D: serde::Deserializer<'de>>(d: D) -> Result<MagnifierShape, D::Error> {
    Ok(lenient(d)?.unwrap_or_default())
}

/// The border of a magnifier that has none (or one that cannot be read): its width is not a number, so the
/// magnifier is skipped when drawn (`invalid stroke`), as on screen.
fn no_stroke() -> Stroke {
    Stroke {
        color: Color {
            r: 0,
            g: 0,
            b: 0,
            a: 0,
        },
        width: f64::NAN,
    }
}

fn stroke_or_invalid<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Stroke, D::Error> {
    Ok(lenient(d)?.unwrap_or_else(no_stroke))
}

/// Symbol drawn inside a stamp.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StampSymbol {
    /// Check mark.
    Check,
    /// Cross.
    Cross,
    /// Heart.
    Heart,
    /// Five-point star.
    Star,
    /// Question mark.
    Question,
    /// Exclamation mark.
    Exclamation,
    /// Lower-case "i" (information).
    Info,
    /// Pennant flag (notice).
    Flag,
    /// Padlock (confidential).
    Lock,
    /// Two bars (on hold).
    Pause,
}

/// One annotation; JSON is tagged by `kind` in camelCase.
///
/// Model v3: `rotation` (degrees, clockwise), `outline` (halo colour, alpha 0 = no
/// halo), arrow `via` and [`Annotation::Emoji`]. All are optional in JSON.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Annotation {
    /// Curved, tapered arrow from `start` to `end` with its head at `end`.
    Arrow {
        /// Identifier.
        id: String,
        /// Tail.
        start: Point,
        /// Tip.
        end: Point,
        /// Stroke style.
        stroke: Stroke,
        /// A point the centreline passes through (midpoint of the curve); straight when absent.
        #[serde(default)]
        via: Option<Point>,
        /// `true` (default): tapered arrow with a head; `false`: a plain line of constant width.
        #[serde(default = "yes", skip_serializing_if = "is_true")]
        head: bool,
        /// Halo colour.
        #[serde(default = "white")]
        outline: Color,
    },
    /// Rectangle.
    Rect {
        /// Identifier.
        id: String,
        /// Bounds.
        bounds: Rect,
        /// Optional outline.
        stroke: Option<Stroke>,
        /// Optional fill.
        fill: Option<Color>,
        /// Corner radius (v2); 0 when absent.
        #[serde(default, rename = "cornerRadius")]
        corner_radius: f64,
        /// Rotation about the centre of `bounds`, degrees clockwise.
        #[serde(default)]
        rotation: f64,
        /// Halo colour.
        #[serde(default = "white")]
        outline: Color,
    },
    /// Ellipse inscribed in `bounds`.
    Ellipse {
        /// Identifier.
        id: String,
        /// Bounds.
        bounds: Rect,
        /// Optional outline.
        stroke: Option<Stroke>,
        /// Optional fill.
        fill: Option<Color>,
        /// Rotation about the centre of `bounds`, degrees clockwise.
        #[serde(default)]
        rotation: f64,
        /// Halo colour.
        #[serde(default = "white")]
        outline: Color,
    },
    /// Text block.
    Text {
        /// Identifier.
        id: String,
        /// Top-left of the first line box.
        position: Point,
        /// Text; `\n` splits lines.
        content: String,
        /// Text color.
        color: Color,
        /// Font size in pixels.
        size: f64,
        /// Optional background box color.
        background: Option<Color>,
        /// Rotation about `position`, degrees clockwise.
        #[serde(default)]
        rotation: f64,
        /// Halo colour.
        #[serde(default = "white")]
        outline: Color,
    },
    /// Numbered marker.
    Marker {
        /// Identifier.
        id: String,
        /// Circle centre.
        position: Point,
        /// Number shown.
        number: u32,
        /// Circle color.
        color: Color,
        /// Circle radius.
        radius: f64,
        /// Rotation about `position`, degrees clockwise.
        #[serde(default)]
        rotation: f64,
        /// Halo colour.
        #[serde(default = "white")]
        outline: Color,
    },
    /// Stamp: a coloured disc with a white symbol and an optional label pill.
    Stamp {
        /// Identifier.
        id: String,
        /// Disc centre.
        position: Point,
        /// Symbol.
        symbol: StampSymbol,
        /// Disc color.
        color: Color,
        /// Disc radius.
        radius: f64,
        /// Optional label shown in a pill left of the disc.
        #[serde(default)]
        label: Option<String>,
        /// Rotation about `position`, degrees clockwise.
        #[serde(default)]
        rotation: f64,
        /// Halo colour.
        #[serde(default = "white")]
        outline: Color,
    },
    /// Emoji sticker (one of the bundled Fluent Emoji Flat SVGs).
    Emoji {
        /// Identifier.
        id: String,
        /// Centre of the `size` x `size` box.
        center: Point,
        /// Box side length in pixels.
        size: f64,
        /// Emoji id (hex code points joined by `-`, without U+FE0F, e.g. `1f600`). Drawn from the platform
        /// rendering set with [`crate::set_native_emoji`], else the bundled artwork ([`crate::emoji_ids`]).
        glyph: String,
        /// Rotation about `center`, degrees clockwise.
        #[serde(default)]
        rotation: f64,
        /// Halo colour.
        #[serde(default = "white")]
        outline: Color,
    },
    /// Translucent highlight rectangle (`color.a` = opacity).
    Highlight {
        /// Identifier.
        id: String,
        /// Bounds.
        bounds: Rect,
        /// Color and opacity.
        color: Color,
        /// Rotation about the centre of `bounds`, degrees clockwise.
        #[serde(default)]
        rotation: f64,
    },
    /// Redaction (never rotated).
    Redaction {
        /// Identifier.
        id: String,
        /// Bounds (snapped outward to whole pixels).
        bounds: Rect,
        /// Method.
        method: RedactionMethod,
        /// Outline (pixelate only).
        #[serde(default)]
        shape: RedactionShape,
    },
    /// Spotlight: everything outside `bounds` (or the ellipse inscribed in it) is darkened.
    ///
    /// All the spotlights of a picture share one dim layer with one hole each, so two spotlights never darken each
    /// other's area and nothing is darkened twice. The layer sits where the first spotlight is in the array (it
    /// darkens the picture and the annotations before it, those after it stay bright) and takes its `dim`.
    Spotlight {
        /// Identifier.
        id: String,
        /// Bounds of the bright area.
        bounds: Rect,
        /// Outline of the bright area.
        #[serde(default)]
        shape: SpotlightShape,
        /// Dim strength 0..=1: the opacity of the black layer over the rest of the picture.
        #[serde(default = "default_dim")]
        dim: f64,
        /// Rotation about the centre of `bounds`, degrees clockwise.
        #[serde(default)]
        rotation: f64,
    },
    /// Magnifier: a bubble that shows the `source` area `zoom` times larger.
    ///
    /// The bubble is centred on `center` and is `zoom` times the size of `source`. It shows the canvas as it is
    /// when the magnifier is drawn: the picture after the redactions, and every annotation before it in the array
    /// (never those after it). Geometry and limits: [`crate::magnifier_lens`].
    Magnifier {
        /// Identifier.
        id: String,
        /// The area shown in the bubble.
        source: Rect,
        /// Centre of the bubble.
        center: Point,
        /// Enlargement, clamped to 1..=[`crate::MAX_MAGNIFIER_ZOOM`]. Absent: the default; not a number: the
        /// magnifier is not drawn.
        #[serde(default = "default_zoom", deserialize_with = "zoom_or_invalid")]
        zoom: f64,
        /// Outline of the bubble. Absent or unknown: the default.
        #[serde(default, deserialize_with = "shape_or_default")]
        shape: MagnifierShape,
        /// Border of the bubble; the mark around the source and the line to it are half as wide. Absent or not
        /// a border: the magnifier is not drawn.
        #[serde(default = "no_stroke", deserialize_with = "stroke_or_invalid")]
        stroke: Stroke,
        /// `true` (default): a line joins the bubble and the source.
        #[serde(default = "yes", skip_serializing_if = "is_true")]
        connector: bool,
        /// `false` (default): the enlarged pixels are smoothed; `true`: each pixel becomes a sharp block.
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        pixelated: bool,
        /// Halo colour.
        #[serde(default = "white")]
        outline: Color,
    },
    /// Picture (pasted or lifted pixels) stretched to `bounds`; `src` is a
    /// `data:image/png;base64,` URL.
    Image {
        /// Identifier.
        id: String,
        /// Bounds the picture is stretched to.
        bounds: Rect,
        /// PNG data URL.
        src: String,
        /// Rotation about the centre of `bounds`, degrees clockwise.
        #[serde(default)]
        rotation: Option<f64>,
        /// Opacity 0..=1; absent = 1.
        #[serde(default)]
        opacity: Option<f64>,
        /// Halo colour (ignored when drawing pictures).
        #[serde(default)]
        outline: Option<Color>,
    },
    /// Freehand polyline.
    Pen {
        /// Identifier.
        id: String,
        /// Vertices.
        points: Vec<Point>,
        /// Stroke style.
        stroke: Stroke,
        /// Highlighter mode: keeps color alpha, no halo or shadow (v2).
        #[serde(default)]
        highlighter: bool,
        /// Halo colour.
        #[serde(default = "white")]
        outline: Color,
    },
}
