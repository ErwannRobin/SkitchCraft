//! Magnifier geometry: a rectangle or an ellipse with a `magnify` zoom shows what is behind it enlarged about its own
//! center. Pure, and the same rules as the app follows on screen (`app/src/annotate/magnifier.ts`); both sides are
//! tested on `tests/fixtures/magnifier_geometry.json`.

use crate::model::{Point, Rect};

/// Largest enlargement drawn; a larger zoom is drawn as this one.
pub const MAX_MAGNIFIER_ZOOM: f64 = 16.0;

/// A magnifier ready to draw.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Lens {
    /// Center of the shape: the point that stays in place.
    pub center: Point,
    /// The enlargement, after clamping.
    pub zoom: f64,
    /// The box around the shape as it is turned: where it draws.
    pub area: Rect,
    /// The part of the picture it shows: `area` made `zoom` times smaller about the center.
    pub source: Rect,
}

/// The lens of a shape with these bounds and rotation (degrees). `None` when there is nothing to enlarge or it cannot
/// be drawn: an empty or negative size, or a number that is not finite.
pub fn magnifier_lens(bounds: &Rect, rotation: f64, magnify: f64) -> Option<Lens> {
    let b = bounds;
    if ![b.x, b.y, b.width, b.height, rotation, magnify]
        .iter()
        .all(|v| v.is_finite())
        || b.width <= 0.0
        || b.height <= 0.0
    {
        return None;
    }
    let zoom = magnify.clamp(1.0, MAX_MAGNIFIER_ZOOM);
    let center = Point {
        x: b.x + b.width / 2.0,
        y: b.y + b.height / 2.0,
    };
    let (sin, cos) = rotation.to_radians().sin_cos();
    let (w, h) = (
        b.width * cos.abs() + b.height * sin.abs(),
        b.width * sin.abs() + b.height * cos.abs(),
    );
    let around = |w: f64, h: f64| Rect {
        x: center.x - w / 2.0,
        y: center.y - h / 2.0,
        width: w,
        height: h,
    };
    Some(Lens {
        center,
        zoom,
        area: around(w, h),
        source: around(w / zoom, h / zoom),
    })
}

impl Lens {
    /// The point of the picture shown at the point `p` of the shape. The picture stays upright in a turned shape.
    pub fn source_point(&self, p: Point) -> Point {
        Point {
            x: self.center.x + (p.x - self.center.x) / self.zoom,
            y: self.center.y + (p.y - self.center.y) / self.zoom,
        }
    }
}
