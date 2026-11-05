//! Curved, tapered arrow outline (contract: "Arrow (v3: curved, tapered)").

use crate::model::Point;

const SAMPLES: usize = 64;

/// Quadratic Bézier centreline with an arc-length table and a moving frame.
struct Curve {
    p0: Point,
    c: Point,
    p2: Point,
    len: [f64; SAMPLES + 1],
}

impl Curve {
    fn new(p0: Point, p2: Point, via: Option<Point>) -> Curve {
        let mid = Point {
            x: (p0.x + p2.x) / 2.0,
            y: (p0.y + p2.y) / 2.0,
        };
        let c = via.map_or(mid, |v| Point {
            x: 2.0 * v.x - mid.x,
            y: 2.0 * v.y - mid.y,
        });
        let mut curve = Curve {
            p0,
            c,
            p2,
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
        let (a, b, c) = ((1.0 - t) * (1.0 - t), 2.0 * (1.0 - t) * t, t * t);
        Point {
            x: a * self.p0.x + b * self.c.x + c * self.p2.x,
            y: a * self.p0.y + b * self.c.y + c * self.p2.y,
        }
    }

    /// Unit tangent at `t`.
    fn tangent(&self, t: f64) -> (f64, f64) {
        let dx = 2.0 * (1.0 - t) * (self.c.x - self.p0.x) + 2.0 * t * (self.p2.x - self.c.x);
        let dy = 2.0 * (1.0 - t) * (self.c.y - self.p0.y) + 2.0 * t * (self.p2.y - self.c.y);
        let n = dx.hypot(dy);
        if n >= 1e-9 {
            return (dx / n, dy / n);
        }
        let (ex, ey) = (self.p2.x - self.p0.x, self.p2.y - self.p0.y);
        let n = ex.hypot(ey);
        (ex / n, ey / n)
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

/// The closed 102-point polygon of a tapered arrow whose centreline is the quadratic
/// Bézier from `start` to `end` passing through `via` (straight when `None`).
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
