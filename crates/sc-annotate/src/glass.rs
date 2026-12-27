//! The look of a magnifying glass, for a shape with a `magnify` zoom: the light on the glass (`glass`) and the shadow it
//! casts (`castShadow`). Pure, and the same rules as the app follows on screen (`app/src/annotate/glass.ts`); both sides
//! are tested on `tests/fixtures/magnifier_glass.json`.
//!
//! The light comes from the top left, however the shape is turned. Everything is given in the axes of the unturned
//! shape, in document px, and drawn with its rotation.

use crate::model::{Point, Rect};
use serde::Serialize;

/// Direction of the light, on screen (y points down).
const LIGHT: (f64, f64) = (-0.6, -0.8);
/// Shadow: how far it falls and its blur (sigma), as parts of the shorter side, and its opacity.
const SHADOW_FALL: f64 = 0.13;
const SHADOW_BLUR: f64 = 0.03;
pub const SHADOW_ALPHA: f64 = 0.4;

/// One closed outline.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Outline {
    /// Rectangle with rounded corners.
    Rect {
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        radius: f64,
    },
    /// Ellipse inscribed in a box.
    Ellipse {
        x: f64,
        y: f64,
        width: f64,
        height: f64,
    },
    /// Polygon.
    Poly { points: Vec<Point> },
}

/// One layer of light or shade: `paths` filled together with the even-odd rule, cut to `clip`, in one color whose
/// opacity goes along a line.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct GlassLayer {
    pub paths: Vec<Outline>,
    pub clip: Option<Outline>,
    /// White, else black.
    pub white: bool,
    pub from: Point,
    pub to: Point,
    /// Offset along the line (0..1) and opacity there.
    pub stops: Vec<(f64, f64)>,
}

/// The shadow a glass casts: how far it is moved and the sigma of its blur.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct CastShadow {
    pub dx: f64,
    pub dy: f64,
    pub blur: f64,
}

/// The shadow of a glass of this size, in the axes of the picture.
pub fn cast_shadow(bounds: &Rect) -> CastShadow {
    let m = bounds.width.min(bounds.height);
    CastShadow {
        dx: -LIGHT.0 * SHADOW_FALL * m,
        dy: -LIGHT.1 * SHADOW_FALL * m,
        blur: SHADOW_BLUR * m,
    }
}

/// The layers of the glass, from the bottom up. `radius`: the corner radius of a rectangle, `None` for an ellipse.
/// `stroke`: the width of the shape's own line, whose inner half hides the edge of the glass.
pub fn glass_layers(
    bounds: &Rect,
    radius: Option<f64>,
    rotation: f64,
    stroke: f64,
) -> Vec<GlassLayer> {
    let b = bounds;
    let m = b.width.min(b.height);
    let edge = (stroke / 2.0).clamp(0.0, 0.2 * m);
    let (hw, hh) = (b.width / 2.0, b.height / 2.0);
    let (cx, cy) = (b.x + hw, b.y + hh);
    // the light in the axes of the unturned shape
    let (sin, cos) = rotation.to_radians().sin_cos();
    let (lx, ly) = (LIGHT.0 * cos + LIGHT.1 * sin, LIGHT.1 * cos - LIGHT.0 * sin);
    let reach = lx.abs() * hw + ly.abs() * hh;
    let at = |k: f64| Point {
        x: cx + lx * reach * k,
        y: cy + ly * reach * k,
    };
    // the shape made smaller by `inset` on every side, moved away from the light by `away`
    let inner = |inset: f64, away: f64| {
        let i = edge + inset * m;
        let (x, y) = (b.x + i - lx * away * m, b.y + i - ly * away * m);
        let (width, height) = ((b.width - 2.0 * i).max(0.0), (b.height - 2.0 * i).max(0.0));
        match radius {
            Some(r) => Outline::Rect {
                x,
                y,
                width,
                height,
                radius: (r.max(0.0).min(hw).min(hh) - i).max(0.0),
            },
            None => Outline::Ellipse {
                x,
                y,
                width,
                height,
            },
        }
    };
    let layer = |paths, clip, white, stops: &[(f64, f64)]| GlassLayer {
        paths,
        clip,
        white,
        from: at(1.0),
        to: at(-1.0),
        stops: stops.to_vec(),
    };
    let mut out = Vec::new();
    // the glass gets thicker towards its edge: darker, in steps too small to see
    for k in 1..=16 {
        let ring = vec![inner(0.0, 0.0), inner(0.006 * f64::from(k), 0.0)];
        out.push(layer(ring, None, false, &[(0.0, 0.015), (1.0, 0.025)]));
    }
    // light caught by the rim, on the side of the light and, weaker, on the other
    out.push(layer(
        vec![inner(0.0, 0.0), inner(0.014, 0.0)],
        None,
        true,
        &[(0.0, 0.75), (0.45, 0.05), (0.6, 0.05), (1.0, 0.45)],
    ));
    // the bright crescent inside the rim: a few, each wider, so its inner edge is soft
    let around = Outline::Rect {
        x: b.x - b.width,
        y: b.y - b.height,
        width: 3.0 * b.width,
        height: 3.0 * b.height,
        radius: 0.0,
    };
    for (away, alpha) in [
        (0.024, 0.3),
        (0.031, 0.25),
        (0.038, 0.25),
        (0.045, 0.2),
        (0.052, 0.15),
        (0.059, 0.1),
    ] {
        out.push(layer(
            vec![around.clone(), inner(0.045, away)],
            Some(inner(0.045, 0.0)),
            true,
            &[(0.0, alpha), (0.2, alpha), (0.5, 0.0), (1.0, 0.0)],
        ));
    }
    // a reflection: a small window with four panes, bent along the edge of a round glass; two bands across a flat one
    let paths = if radius.is_none() {
        let (rx, ry) = ((hw - edge).max(0.0), (hh - edge).max(0.0));
        let light = (ly * ry).atan2(lx * rx);
        let point = |r: f64, degrees: f64| {
            let (s, c) = (light + degrees.to_radians()).sin_cos();
            Point {
                x: cx + c * r * rx,
                y: cy + s * r * ry,
            }
        };
        let mut panes = Vec::new();
        for (r0, r1) in [(0.60, 0.69), (0.71, 0.80)] {
            for (a0, a1) in [(24.0, 38.0), (40.0, 54.0)] {
                let step = |k: i32| a0 + (a1 - a0) * f64::from(k) / 6.0;
                let outer = (0..=6).map(|k| point(r1, step(k)));
                let back = (0..=6).rev().map(|k| point(r0, step(k)));
                panes.push(Outline::Poly {
                    points: outer.chain(back).collect(),
                });
            }
        }
        panes
    } else {
        let far = b.width + b.height;
        let band = |k0: f64, k1: f64| {
            let side = |k: f64, s: f64| {
                let p = at(k);
                Point {
                    x: p.x - ly * far * s,
                    y: p.y + lx * far * s,
                }
            };
            Outline::Poly {
                points: vec![side(k0, -1.0), side(k0, 1.0), side(k1, 1.0), side(k1, -1.0)],
            }
        };
        vec![band(0.62, 0.36), band(0.30, 0.22)]
    };
    let alpha = if radius.is_none() { 0.5 } else { 0.16 };
    out.push(layer(
        paths,
        Some(inner(0.045, 0.0)),
        true,
        &[(0.0, alpha), (1.0, alpha)],
    ));
    out
}
