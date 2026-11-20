//! Curved, tapered arrow outline (contract: "Arrow (v3: curved, tapered)").

use crate::model::Point;

const SAMPLES: usize = 64;

/// The centreline's shape: a quadratic Bézier, or the circular arc through `via`.
enum Shape {
    Quad {
        c: Point,
    },
    Arc {
        ux: f64,
        uy: f64,
        r: f64,
        a0: f64,
        sweep: f64,
    },
}

/// Arrow centreline (straight, or the circular arc from start through `via` to end; nearly
/// collinear points use the quadratic) with an arc-length table and a moving frame.
/// Mirrors `arrowCentre` in the UI.
struct Curve {
    p0: Point,
    p2: Point,
    shape: Shape,
    len: [f64; SAMPLES + 1],
}

impl Curve {
    fn new(p0: Point, p2: Point, via: Option<Point>) -> Curve {
        let mid = Point {
            x: (p0.x + p2.x) / 2.0,
            y: (p0.y + p2.y) / 2.0,
        };
        let quad = |v: Option<Point>| Shape::Quad {
            c: v.map_or(mid, |v| Point {
                x: 2.0 * v.x - mid.x,
                y: 2.0 * v.y - mid.y,
            }),
        };
        let shape = match via {
            None => quad(None),
            Some(b) => {
                let (ax, ay, bx, by, cx, cy) = (p0.x, p0.y, b.x, b.y, p2.x, p2.y);
                let scale = (bx - ax)
                    .hypot(by - ay)
                    .max((cx - ax).hypot(cy - ay))
                    .max((cx - bx).hypot(cy - by));
                let d = 2.0 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
                if scale.is_nan() || scale <= 0.0 || d.abs() < 1e-3 * scale * scale {
                    quad(via)
                } else {
                    let (a2, b2, c2) = (ax * ax + ay * ay, bx * bx + by * by, cx * cx + cy * cy);
                    let ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
                    let uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
                    let r = (ax - ux).hypot(ay - uy);
                    let tau = std::f64::consts::TAU;
                    let norm = |v: f64| v.rem_euclid(tau);
                    let a0 = (ay - uy).atan2(ax - ux);
                    let am = (by - uy).atan2(bx - ux);
                    let a1 = (cy - uy).atan2(cx - ux);
                    let d01 = norm(a1 - a0);
                    let sweep = if norm(am - a0) < d01 { d01 } else { d01 - tau };
                    Shape::Arc {
                        ux,
                        uy,
                        r,
                        a0,
                        sweep,
                    }
                }
            }
        };
        let mut curve = Curve {
            p0,
            p2,
            shape,
            len: [0.0; SAMPLES + 1],
        };
        let mut prev = curve.at(0.0);
        for k in 1..=SAMPLES {
            let p = curve.at(k as f64 / SAMPLES as f64);
            curve.len[k] = curve.len[k - 1] + (p.x - prev.x).hypot(p.y - prev.y);
            prev = p;
        }
        curve
    }

    fn at(&self, t: f64) -> Point {
        match self.shape {
            Shape::Quad { c } => {
                let (a, b, w) = ((1.0 - t) * (1.0 - t), 2.0 * (1.0 - t) * t, t * t);
                Point {
                    x: a * self.p0.x + b * c.x + w * self.p2.x,
                    y: a * self.p0.y + b * c.y + w * self.p2.y,
                }
            }
            Shape::Arc {
                ux,
                uy,
                r,
                a0,
                sweep,
            } => {
                let th = a0 + sweep * t;
                Point {
                    x: ux + r * th.cos(),
                    y: uy + r * th.sin(),
                }
            }
        }
    }

    /// Unit tangent at `t`.
    fn tangent(&self, t: f64) -> (f64, f64) {
        match self.shape {
            Shape::Quad { c } => {
                let dx = 2.0 * (1.0 - t) * (c.x - self.p0.x) + 2.0 * t * (self.p2.x - c.x);
                let dy = 2.0 * (1.0 - t) * (c.y - self.p0.y) + 2.0 * t * (self.p2.y - c.y);
                let n = dx.hypot(dy);
                if n >= 1e-9 {
                    return (dx / n, dy / n);
                }
                let (ex, ey) = (self.p2.x - self.p0.x, self.p2.y - self.p0.y);
                let n = ex.hypot(ey);
                if n > 0.0 {
                    (ex / n, ey / n)
                } else {
                    (1.0, 0.0)
                }
            }
            Shape::Arc { a0, sweep, .. } => {
                let th = a0 + sweep * t;
                let sg = if sweep < 0.0 { -1.0 } else { 1.0 };
                (-th.sin() * sg, th.cos() * sg)
            }
        }
    }

    /// Maps `(s, d)` (arc length along the curve, signed offset along the normal) to the plane.
    fn map(&self, s: f64, d: f64) -> Point {
        let (origin, tx, ty) = if s < 0.0 {
            let (tx, ty) = self.tangent(0.0);
            (
                Point {
                    x: self.p0.x + s * tx,
                    y: self.p0.y + s * ty,
                },
                tx,
                ty,
            )
        } else {
            let k = (0..SAMPLES)
                .find(|&k| self.len[k] <= s && s <= self.len[k + 1])
                .unwrap_or(SAMPLES - 1);
            let seg = self.len[k + 1] - self.len[k];
            let tk = k as f64 / SAMPLES as f64;
            let t = if seg > 0.0 {
                tk + (s - self.len[k]) / seg / SAMPLES as f64
            } else {
                tk
            };
            let (tx, ty) = self.tangent(t);
            (self.at(t), tx, ty)
        };
        Point {
            x: origin.x - d * ty,
            y: origin.y + d * tx,
        }
    }
}

fn quad(a: (f64, f64), c: (f64, f64), b: (f64, f64), t: f64) -> (f64, f64) {
    let (u, v, w) = ((1.0 - t) * (1.0 - t), 2.0 * (1.0 - t) * t, t * t);
    (u * a.0 + v * c.0 + w * b.0, u * a.1 + v * c.1 + w * b.1)
}

/// The centreline of an arrow as 33 points (a plain line, or the arc / quadratic through `via`);
/// `None` when it is shorter than 1 or an input is not finite. Mirrors `arrowCurve` in the UI.
pub fn arrow_centreline(start: Point, end: Point, via: Option<Point>) -> Option<Vec<Point>> {
    let finite = [start.x, start.y, end.x, end.y]
        .into_iter()
        .chain(via.into_iter().flat_map(|v| [v.x, v.y]))
        .all(f64::is_finite);
    if !finite {
        return None;
    }
    let curve = Curve::new(start, end, via);
    if !curve.len[SAMPLES].is_finite() || curve.len[SAMPLES] < 1.0 {
        return None;
    }
    const N: usize = 32;
    Some((0..=N).map(|k| curve.at(k as f64 / N as f64)).collect())
}

/// The closed 102-point polygon of a tapered arrow whose centreline runs from `start` to `end`
/// through `via`: a circular arc (straight when `None`).
///
/// `None` when the centreline is shorter than 1 or an input is not finite.
pub fn arrow_outline(
    start: Point,
    end: Point,
    via: Option<Point>,
    width: f64,
) -> Option<Vec<Point>> {
    let finite = [start.x, start.y, end.x, end.y, width]
        .into_iter()
        .chain(via.into_iter().flat_map(|v| [v.x, v.y]))
        .all(f64::is_finite);
    if !finite {
        return None;
    }
    let curve = Curve::new(start, end, via);
    let l = curve.len[SAMPLES];
    if !l.is_finite() || l < 1.0 {
        return None;
    }
    let w = width.max(0.0);
    let h = (3.6 * w).max(12.0).min(0.6 * l);
    let hw = 0.48 * h;
    let t1 = (0.5 * w).min(0.8 * hw);
    let t0 = (0.5f64).max(0.15 * w).min(t1);
    let (s_n, s_b) = (l - 0.75 * h, l - h);

    let side = |sigma: f64| -> Vec<(f64, f64)> {
        let mut pts = Vec::with_capacity(48);
        for i in 0..=32 {
            let u = i as f64 / 32.0;
            pts.push((u * s_n, sigma * (t0 + (t1 - t0) * u.powf(0.7))));
        }
        let back = ((s_n, sigma * t1), (s_n - 0.05 * h, sigma * (t1 + hw) / 2.0));
        for j in 1..=8 {
            pts.push(quad(back.0, back.1, (s_b, sigma * hw), j as f64 / 8.0));
        }
        for j in 1..=7 {
            let ctrl = (l - 0.5 * h, sigma * 0.56 * hw);
            pts.push(quad((s_b, sigma * hw), ctrl, (l, 0.0), j as f64 / 8.0));
        }
        pts
    };
    let mut uv = side(1.0);
    uv.push((l, 0.0));
    uv.extend(side(-1.0).into_iter().rev());
    for k in 1..=5 {
        let a = k as f64 * std::f64::consts::PI / 6.0;
        uv.push((-t0 * a.sin(), -t0 * a.cos()));
    }
    Some(uv.into_iter().map(|(s, d)| curve.map(s, d)).collect())
}
