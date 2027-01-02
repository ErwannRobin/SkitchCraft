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
    /// Opaque white, the default `outline` (halo) color.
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

fn half() -> f64 {
    0.5
}

fn is_half(v: &f64) -> bool {
    *v == 0.5
}

fn white() -> Color {
    Color::WHITE
}

/// A stamp's `icon` as the interface reads it: a string is a name, anything else (a number, `null`, an object in
/// a file edited by hand) is no icon, rather than an error that would refuse the whole annotation list.
fn icon_name<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<String>, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Icon {
        Name(String),
        Other(serde::de::IgnoredAny),
    }
    Ok(match Icon::deserialize(d)? {
        Icon::Name(name) => Some(name),
        Icon::Other(_) => None,
    })
}

/// The seed of a draft annotation as the interface reads it: a whole number that fits 32 bits, anything else is no seed.
fn draft_seed<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<u32>, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Seed {
        Whole(u32),
        Other(serde::de::IgnoredAny),
    }
    Ok(match Seed::deserialize(d)? {
        Seed::Whole(seed) => Some(seed),
        Seed::Other(_) => None,
    })
}

/// How a redaction hides pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RedactionMethod {
    /// Opaque black fill (secure).
    Solid,
    /// Block averaging (obscure, not secure).
    Pixelate,
    /// The same block averages as `Pixelate`, blended smoothly into each other (obscure, not secure).
    Blur,
    /// Makes the content disappear: a smooth blend of the colors around the area replaces it.
    Erase,
}

/// Outline of a pixelated, blurred or erased area.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RedactionShape {
    /// The whole rectangle.
    #[default]
    Rect,
    /// The ellipse inscribed in the rectangle (solid redactions stay rectangular).
    Ellipse,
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
/// Model v3: `rotation` (degrees, clockwise), `outline` (halo color, alpha 0 = no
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
        /// A point the centerline passes through (midpoint of the curve); straight when absent.
        #[serde(default)]
        via: Option<Point>,
        /// With `via`, a second bend: the centerline goes through `via`, then `via2`. Ignored without `via`.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        via2: Option<Point>,
        /// `true` (default): tapered arrow with a head; `false`: a plain line of constant width.
        #[serde(default = "yes", skip_serializing_if = "is_true")]
        head: bool,
        /// Halo color.
        #[serde(default = "white")]
        outline: Color,
        /// Draft style: drawn as if by hand, with the wobble of this seed; absent = clean.
        #[serde(
            default,
            deserialize_with = "draft_seed",
            skip_serializing_if = "Option::is_none"
        )]
        draft: Option<u32>,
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
        /// Rotation about the center of `bounds`, degrees clockwise.
        #[serde(default)]
        rotation: f64,
        /// Halo color.
        #[serde(default = "white")]
        outline: Color,
        /// Highlight: only the area of the shape is drawn, in its color, translucent: no line, no halo, no Draft style.
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        highlight: bool,
        /// Spotlight: the dim strength 0..=1 of everything outside the shape; absent = no spotlight.
        ///
        /// All the spotlights of a picture share one dim layer (black at that opacity) with one hole each, so nothing is
        /// darkened twice. The layer is drawn just under the first shape that has one (it darkens the picture and the
        /// annotations before it; that shape and those after it stay bright) and takes its strength.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        spotlight: Option<f64>,
        /// Magnifier: the shape shows what is behind it (the picture with its redactions, and the annotations before
        /// it) enlarged this many times about its own center; drawn between 1 and 16. Absent = no magnifier.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        magnify: Option<f64>,
        /// Magnifier: light on it, as on a magnifying glass (rim, bright crescent, reflection).
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        glass: bool,
        /// Magnifier: it casts a soft shadow on what is around it.
        #[serde(
            default,
            rename = "castShadow",
            skip_serializing_if = "std::ops::Not::not"
        )]
        cast_shadow: bool,
        /// Draft style: drawn as if by hand, with the wobble of this seed; absent = clean.
        #[serde(
            default,
            deserialize_with = "draft_seed",
            skip_serializing_if = "Option::is_none"
        )]
        draft: Option<u32>,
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
        /// Rotation about the center of `bounds`, degrees clockwise.
        #[serde(default)]
        rotation: f64,
        /// Halo color.
        #[serde(default = "white")]
        outline: Color,
        /// Highlight: only the area of the shape is drawn, in its color, translucent: no line, no halo, no Draft style.
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        highlight: bool,
        /// Spotlight, as for a rectangle.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        spotlight: Option<f64>,
        /// Magnifier, as for a rectangle.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        magnify: Option<f64>,
        /// Magnifier: light on it, as on a magnifying glass (rim, bright crescent, reflection).
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        glass: bool,
        /// Magnifier: it casts a soft shadow on what is around it.
        #[serde(
            default,
            rename = "castShadow",
            skip_serializing_if = "std::ops::Not::not"
        )]
        cast_shadow: bool,
        /// Draft style: drawn as if by hand, with the wobble of this seed; absent = clean.
        #[serde(
            default,
            deserialize_with = "draft_seed",
            skip_serializing_if = "Option::is_none"
        )]
        draft: Option<u32>,
    },
    /// Triangle: its base is the bottom side of `bounds`, its top corner is on the top side.
    Triangle {
        /// Identifier.
        id: String,
        /// Bounds.
        bounds: Rect,
        /// Optional outline.
        stroke: Option<Stroke>,
        /// Optional fill.
        fill: Option<Color>,
        /// Where the top corner is, from the left (0) to the right (1) of `bounds`; the middle when absent.
        #[serde(default = "half", skip_serializing_if = "is_half")]
        apex: f64,
        /// Rotation about the center of `bounds`, degrees clockwise.
        #[serde(default)]
        rotation: f64,
        /// Halo color.
        #[serde(default = "white")]
        outline: Color,
        /// Highlight: only the area of the shape is drawn, in its color, translucent: no line, no halo, no Draft style.
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        highlight: bool,
        /// Spotlight, as for a rectangle.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        spotlight: Option<f64>,
        /// Draft style: drawn as if by hand, with the wobble of this seed; absent = clean.
        #[serde(
            default,
            deserialize_with = "draft_seed",
            skip_serializing_if = "Option::is_none"
        )]
        draft: Option<u32>,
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
        /// Halo color.
        #[serde(default = "white")]
        outline: Color,
        /// Draft style: written by hand. The seed changes nothing in the writing; absent = clean.
        #[serde(
            default,
            deserialize_with = "draft_seed",
            skip_serializing_if = "Option::is_none"
        )]
        draft: Option<u32>,
    },
    /// Numbered marker.
    Marker {
        /// Identifier.
        id: String,
        /// Circle center.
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
        /// Halo color.
        #[serde(default = "white")]
        outline: Color,
        /// Draft style: drawn as if by hand, with the wobble of this seed; absent = clean.
        #[serde(
            default,
            deserialize_with = "draft_seed",
            skip_serializing_if = "Option::is_none"
        )]
        draft: Option<u32>,
    },
    /// Stamp: a colored disc with a white symbol and an optional label pill.
    Stamp {
        /// Identifier.
        id: String,
        /// Disc center.
        position: Point,
        /// Built-in symbol; drawn when `icon` is absent or not a bundled icon.
        symbol: StampSymbol,
        /// Name of a bundled icon (Fluent UI System Icons, Filled, 24 px: [`crate::icon_ids`]) drawn instead
        /// of `symbol`. Readers that do not know the field or the name draw `symbol`.
        #[serde(
            default,
            deserialize_with = "icon_name",
            skip_serializing_if = "Option::is_none"
        )]
        icon: Option<String>,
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
        /// Halo color.
        #[serde(default = "white")]
        outline: Color,
        /// Draft style: drawn as if by hand, with the wobble of this seed; absent = clean.
        #[serde(
            default,
            deserialize_with = "draft_seed",
            skip_serializing_if = "Option::is_none"
        )]
        draft: Option<u32>,
    },
    /// Emoji sticker (one of the bundled Fluent Emoji Flat SVGs).
    Emoji {
        /// Identifier.
        id: String,
        /// Center of the `size` x `size` box.
        center: Point,
        /// Box side length in pixels.
        size: f64,
        /// Emoji id (hex code points joined by `-`, without U+FE0F, e.g. `1f600`). Drawn from the platform
        /// rendering set with [`crate::set_native_emoji`], else the bundled artwork ([`crate::emoji_ids`]).
        glyph: String,
        /// Rotation about `center`, degrees clockwise.
        #[serde(default)]
        rotation: f64,
        /// Halo color.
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
        /// Rotation about the center of `bounds`, degrees clockwise.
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
        /// Outline (not for solid).
        #[serde(default)]
        shape: RedactionShape,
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
        /// Rotation about the center of `bounds`, degrees clockwise.
        #[serde(default)]
        rotation: Option<f64>,
        /// Opacity 0..=1; absent = 1.
        #[serde(default)]
        opacity: Option<f64>,
        /// Halo color (ignored when drawing pictures).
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
        /// Halo color.
        #[serde(default = "white")]
        outline: Color,
        /// Draft style: drawn as if by hand, with the wobble of this seed; absent = clean. The highlighter ignores it.
        #[serde(
            default,
            deserialize_with = "draft_seed",
            skip_serializing_if = "Option::is_none"
        )]
        draft: Option<u32>,
    },
}

impl Annotation {
    /// This annotation `k` times as big (strokes too), its origin at `(dx, dy)`: drawn on a picture of another scale.
    pub fn placed(&self, k: f64, (dx, dy): (f64, f64)) -> Annotation {
        let at = |p: &mut Point| {
            p.x = p.x * k + dx;
            p.y = p.y * k + dy;
        };
        let within = |r: &mut Rect| {
            r.x = r.x * k + dx;
            r.y = r.y * k + dy;
            r.width *= k;
            r.height *= k;
        };
        let mut a = self.clone();
        match &mut a {
            Annotation::Arrow {
                start,
                end,
                via,
                via2,
                stroke,
                ..
            } => {
                at(start);
                at(end);
                for via in [via, via2].into_iter().flatten() {
                    at(via);
                }
                stroke.width *= k;
            }
            Annotation::Rect {
                bounds,
                stroke,
                corner_radius,
                ..
            } => {
                within(bounds);
                *corner_radius *= k;
                if let Some(s) = stroke {
                    s.width *= k;
                }
            }
            Annotation::Ellipse { bounds, stroke, .. }
            | Annotation::Triangle { bounds, stroke, .. } => {
                within(bounds);
                if let Some(s) = stroke {
                    s.width *= k;
                }
            }
            Annotation::Text { position, size, .. } => {
                at(position);
                *size *= k;
            }
            Annotation::Marker {
                position, radius, ..
            }
            | Annotation::Stamp {
                position, radius, ..
            } => {
                at(position);
                *radius *= k;
            }
            Annotation::Emoji { center, size, .. } => {
                at(center);
                *size *= k;
            }
            Annotation::Highlight { bounds, .. }
            | Annotation::Redaction { bounds, .. }
            | Annotation::Image { bounds, .. } => within(bounds),
            Annotation::Pen { points, stroke, .. } => {
                points.iter_mut().for_each(at);
                stroke.width *= k;
            }
        }
        a
    }

    /// Its identifier.
    pub fn id(&self) -> &str {
        match self {
            Annotation::Arrow { id, .. }
            | Annotation::Rect { id, .. }
            | Annotation::Ellipse { id, .. }
            | Annotation::Triangle { id, .. }
            | Annotation::Text { id, .. }
            | Annotation::Marker { id, .. }
            | Annotation::Stamp { id, .. }
            | Annotation::Emoji { id, .. }
            | Annotation::Highlight { id, .. }
            | Annotation::Redaction { id, .. }
            | Annotation::Image { id, .. }
            | Annotation::Pen { id, .. } => id,
        }
    }
}

#[cfg(test)]
mod placed_tests {
    use super::*;

    #[test]
    fn an_annotation_is_placed_on_a_bigger_picture() {
        let of = |json: &str| serde_json::from_str::<Annotation>(json).unwrap();
        let pen = |x, y, w| {
            of(&format!(
                r#"{{"kind":"pen","id":"a","points":[{{"x":{x},"y":{y}}}],
                    "stroke":{{"color":{{"r":1,"g":2,"b":3,"a":255}},"width":{w}}}}}"#
            ))
        };
        assert_eq!(pen(10, 20, 4).placed(2.0, (5.0, -1.0)), pen(25, 39, 8));
        let cover = |x, y, w, h| {
            of(&format!(
                r#"{{"kind":"redaction","id":"r","method":"solid","bounds":{{"x":{x},"y":{y},"width":{w},"height":{h}}}}}"#
            ))
        };
        assert_eq!(
            cover(2, 4, 10, 20).placed(0.5, (0.0, 3.0)),
            cover(1, 5, 5, 10)
        );
    }
}
