//! Magnifier geometry: where the bubble is, which point of the picture each of its points shows, and the line that
//! joins it to its source. Pure, and the same rules as the app follows on screen
//! (`app/src/annotate/magnifier.ts`); both sides are tested on `tests/fixtures/magnifier_geometry.json`.

use crate::model::{DEFAULT_MAGNIFIER_ZOOM, MagnifierShape, Point, Rect};

/// Largest enlargement drawn; a larger `zoom` is drawn as this one.
pub const MAX_MAGNIFIER_ZOOM: f64 = 16.0;
/// Corner radius of a rectangular bubble (and of the mark around its source), as a part of its shorter side.
const CORNER: f64 = 0.12;

/// A magnifier ready to draw.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Lens {
    /// The area shown.
    pub source: Rect,
    /// The bubble: `zoom` times the size of `source`, around the magnifier's `center`.
    pub bubble: Rect,
    /// The enlargement, after clamping.
    pub zoom: f64,
    /// Outline of the bubble and of the mark around the source.
    pub shape: MagnifierShape,
}

/// The zoom a magnifier is drawn with: `zoom` clamped to 1..=[`MAX_MAGNIFIER_ZOOM`] (not a number: the default).
pub fn magnifier_zoom(zoom: f64) -> f64 {
    if zoom.is_finite() {
        zoom.clamp(1.0, MAX_MAGNIFIER_ZOOM)
    } else {
        DEFAULT_MAGNIFIER_ZOOM
    }
}

/// Width of the mark around the source and of the line to it, for a bubble border `width` wide.
pub fn magnifier_detail_width(width: f64) -> f64 {
    (width / 2.0).max(1.0)
}

/// The lens of a magnifier. `Ok(None)` when the source is empty (nothing to show, nothing is drawn); an error text
/// when it cannot be drawn at all: a source, a centre or a zoom that is not finite, or a negative size.
pub fn magnifier_lens(
    source: &Rect,
    center: Point,
    zoom: f64,
    shape: MagnifierShape,
) -> Result<Option<Lens>, &'static str> {
    let finite = |v: &[f64]| v.iter().all(|n| n.is_finite());
    if !finite(&[source.x, source.y, source.width, source.height])
        || source.width < 0.0
        || source.height < 0.0
    {
        return Err("invalid source");
    }
    if !finite(&[center.x, center.y]) {
        return Err("invalid centre");
    }
    if !zoom.is_finite() {
        return Err("invalid zoom");
    }
    if source.width == 0.0 || source.height == 0.0 {
        return Ok(None);
    }
    let zoom = magnifier_zoom(zoom);
    let (w, h) = (source.width * zoom, source.height * zoom);
    Ok(Some(Lens {
        source: *source,
        bubble: Rect {
            x: center.x - w / 2.0,
            y: center.y - h / 2.0,
            width: w,
            height: h,
        },
        zoom,
        shape,
    }))
}

fn centre(r: &Rect) -> Point {
    Point {
        x: r.x + r.width / 2.0,
        y: r.y + r.height / 2.0,
    }
}

impl Lens {
    /// The point of the picture shown at the point `p` of the bubble.
    pub fn source_point(&self, p: Point) -> Point {
        let (cs, cb) = (centre(&self.source), centre(&self.bubble));
        Point {
            x: cs.x + (p.x - cb.x) / self.zoom,
            y: cs.y + (p.y - cb.y) / self.zoom,
        }
    }

    /// Corner radius of the outline of `r` (the bubble or the source): 0 for an ellipse.
    pub fn corner_radius(&self, r: &Rect) -> f64 {
        match self.shape {
            MagnifierShape::Rect => CORNER * r.width.min(r.height),
            MagnifierShape::Ellipse => 0.0,
        }
    }

    /// Where the outline of `r` is met when leaving its centre in the direction `(dx, dy)` (a unit vector).
    fn edge(&self, r: &Rect, dx: f64, dy: f64) -> Point {
        let c = centre(r);
        let (hw, hh) = (r.width / 2.0, r.height / 2.0);
        let t = match self.shape {
            MagnifierShape::Ellipse => 1.0 / ((dx / hw).powi(2) + (dy / hh).powi(2)).sqrt(),
            MagnifierShape::Rect => {
                let tx = if dx == 0.0 {
                    f64::INFINITY
                } else {
                    hw / dx.abs()
                };
                let ty = if dy == 0.0 {
                    f64::INFINITY
                } else {
                    hh / dy.abs()
                };
                let t = tx.min(ty);
                let radius = self.corner_radius(r);
                // in a corner: the rounded part is met before the straight sides would be
                let (kx, ky) = (hw - radius, hh - radius);
                if (t * dx).abs() > kx && (t * dy).abs() > ky {
                    let (kx, ky) = (kx.copysign(dx), ky.copysign(dy));
                    let along = dx * kx + dy * ky;
                    let disc = along * along - (kx * kx + ky * ky - radius * radius);
                    if disc >= 0.0 { along + disc.sqrt() } else { t }
                } else {
                    t
                }
            }
        };
        Point {
            x: c.x + dx * t,
            y: c.y + dy * t,
        }
    }

    /// The line from the outline of the bubble to the mark around the source, along the line through their
    /// centres. `None` when they touch or overlap along it (or share a centre): there is nothing to join.
    pub fn connector(&self) -> Option<(Point, Point)> {
        let (cs, cb) = (centre(&self.source), centre(&self.bubble));
        let (vx, vy) = (cs.x - cb.x, cs.y - cb.y);
        let len = vx.hypot(vy);
        if len < 1e-9 {
            return None;
        }
        let (dx, dy) = (vx / len, vy / len);
        let from = self.edge(&self.bubble, dx, dy);
        let to = self.edge(&self.source, -dx, -dy);
        ((to.x - from.x) * dx + (to.y - from.y) * dy > 1e-9).then_some((from, to))
    }
}
