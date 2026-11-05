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

/// How a redaction hides pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RedactionMethod {
    /// Opaque black fill (secure).
    Solid,
    /// Block averaging (obscure, not secure).
    Pixelate,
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
}

/// One annotation; JSON is tagged by `kind` in camelCase.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Annotation {
    /// Tapered arrow from `start` to `end` with its head at `end`.
    Arrow {
        /// Identifier.
        id: String,
        /// Tail.
        start: Point,
        /// Tip.
        end: Point,
        /// Stroke style.
        stroke: Stroke,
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
    },
    /// Translucent highlight rectangle (`color.a` = opacity).
    Highlight {
        /// Identifier.
        id: String,
        /// Bounds.
        bounds: Rect,
        /// Color and opacity.
        color: Color,
    },
    /// Redaction.
    Redaction {
        /// Identifier.
        id: String,
        /// Bounds (snapped outward to whole pixels).
        bounds: Rect,
        /// Method.
        method: RedactionMethod,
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
    },
}
