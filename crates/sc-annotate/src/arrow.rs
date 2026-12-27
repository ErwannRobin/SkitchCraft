//! Curved, tapered arrow outline (contract: "Arrow (v3: curved, tapered)").

use crate::model::Point;

const SAMPLES: usize = 64;

/// The centerline's shape: a quadratic Bézier, the circular arc through `via`, or three cubic
/// Béziers through `via` and `via2`.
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
    Spline {
        /// Length of each piece in the parameter.
        h: [f64; 3],
        /// Control points of each piece.
        seg: [[Point; 4]; 3],
    },
}

/// Arrow centerline (straight, or the circular arc from start through `via` to end; nearly
/// collinear points use the quadratic; with `via2`, the smooth curve of [`spline`]) with an
/// arc-length table and a moving frame. `via2` without `via` is ignored.
/// Mirrors `arrowCenter` in the UI.
struct Curve {
    p0: Point,
    p2: Point,
    shape: Shape,
    len: [f64; SAMPLES + 1],
}

impl Curve {
    fn new(p0: Point, p2: Point, via: Option<Point>, via2: Option<Point>) -> Curve {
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
        let shape = match (via, via2) {
            (None, _) => quad(None),
            (Some(a), Some(b)) => spline([p0, a, b, p2]),
            (Some(b), None) => {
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
            Shape::Spline { h, seg } => {
                let (i, u) = locate(&h, t);
                let ([a, b, c, d], w) = (seg[i], 1.0 - u);
                let (k0, k1, k2, k3) = (w * w * w, 3.0 * w * w * u, 3.0 * w * u * u, u * u * u);
                Point {
                    x: k0 * a.x + k1 * b.x + k2 * c.x + k3 * d.x,
                    y: k0 * a.y + k1 * b.y + k2 * c.y + k3 * d.y,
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
                self.unit(dx, dy)
            }
            Shape::Spline { h, seg } => {
                let (i, u) = locate(&h, t);
                let ([a, b, c, d], w) = (seg[i], 1.0 - u);
                let (k0, k1, k2) = (w * w, 2.0 * w * u, u * u);
                self.unit(
                    k0 * (b.x - a.x) + k1 * (c.x - b.x) + k2 * (d.x - c.x),
                    k0 * (b.y - a.y) + k1 * (c.y - b.y) + k2 * (d.y - c.y),
                )
            }
            Shape::Arc { a0, sweep, .. } => {
                let th = a0 + sweep * t;
                let sg = if sweep < 0.0 { -1.0 } else { 1.0 };
                (-th.sin() * sg, th.cos() * sg)
            }
        }
    }

    /// `(dx, dy)` at length 1; the direction from start to end when it is (nearly) zero.
    fn unit(&self, dx: f64, dy: f64) -> (f64, f64) {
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

/// Two bends: three cubic Béziers from the first point through the two middle ones to the last, the
/// natural cubic spline of the four points (centripetal knots). Direction and curvature are
/// continuous at the joins and the curvature is 0 at both ends, so the head sits on a nearly
/// straight part. Mirrors `twoBendCenter` in the UI.
fn spline(p: [Point; 4]) -> Shape {
    let raw = [0, 1, 2].map(|i| (p[i + 1].x - p[i].x).hypot(p[i + 1].y - p[i].y).sqrt());
    let sum = raw[0] + raw[1] + raw[2];
    // points on top of each other keep a short knot interval: nothing divides by 0
    let h = raw.map(|v| if sum > 0.0 { v.max(1e-3 * sum) } else { 1.0 });
    let slopes = |v: [f64; 4]| -> [f64; 4] {
        let s = [0, 1, 2].map(|i| (v[i + 1] - v[i]) / h[i]);
        // second derivatives at the two inner points (0 at the ends)
        let (a, b, d) = (2.0 * (h[0] + h[1]), h[1], 2.0 * (h[1] + h[2]));
        let (r1, r2) = (6.0 * (s[1] - s[0]), 6.0 * (s[2] - s[1]));
        let q = a * d - b * b;
        let (m1, m2) = ((r1 * d - b * r2) / q, (a * r2 - b * r1) / q);
        [
            s[0] - h[0] * m1 / 6.0,
            s[0] + h[0] * m1 / 3.0,
            s[2] - h[2] * m2 / 3.0,
            s[2] + h[2] * m2 / 6.0,
        ]
    };
    let (mx, my) = (slopes(p.map(|q| q.x)), slopes(p.map(|q| q.y)));
    let seg = [0, 1, 2].map(|i| {
        let (a, b) = (p[i], p[i + 1]);
        [
            a,
            Point {
                x: a.x + mx[i] * h[i] / 3.0,
                y: a.y + my[i] * h[i] / 3.0,
            },
            Point {
                x: b.x - mx[i + 1] * h[i] / 3.0,
                y: b.y - my[i + 1] * h[i] / 3.0,
            },
            b,
        ]
    });
    Shape::Spline { h, seg }
}

/// The piece of a [`Shape::Spline`] at `t` in 0..=1, and the parameter in that piece.
fn locate(h: &[f64; 3], t: f64) -> (usize, f64) {
    if t >= 1.0 {
        return (2, 1.0);
    }
    let v = t * (h[0] + h[1] + h[2]);
    if v < h[0] {
        (0, v / h[0])
    } else if v < h[0] + h[1] {
        (1, (v - h[0]) / h[1])
    } else {
        (2, ((v - h[0] - h[1]) / h[2]).min(1.0))
    }
}

/// The arrow's own axes: its length and the mapping of `(s, d)` to the plane; `None` when the centerline is shorter than
/// 1 or an input is not finite. Mirrors `arrowFrame` in the UI.
pub(crate) struct Frame {
    curve: Curve,
    /// Length of the centerline.
    pub len: f64,
}

impl Frame {
    pub fn new(start: Point, end: Point, via: Option<Point>, via2: Option<Point>) -> Option<Frame> {
        let finite = [start.x, start.y, end.x, end.y]
            .into_iter()
            .chain(via.into_iter().chain(via2).flat_map(|v| [v.x, v.y]))
            .all(f64::is_finite);
        if !finite {
            return None;
        }
        let curve = Curve::new(start, end, via, via2);
        let len = curve.len[SAMPLES];
        (len.is_finite() && len >= 1.0).then_some(Frame { curve, len })
    }

    /// The point at arc length `s` along the centerline and `d` to its side.
    pub fn map(&self, s: f64, d: f64) -> Point {
        self.curve.map(s, d)
    }
}

/// Point at `t` of the quadratic Bézier curve from `a` to `b` with control point `c`.
pub(crate) fn quad(a: (f64, f64), c: (f64, f64), b: (f64, f64), t: f64) -> (f64, f64) {
    let (u, v, w) = ((1.0 - t) * (1.0 - t), 2.0 * (1.0 - t) * t, t * t);
    (u * a.0 + v * c.0 + w * b.0, u * a.1 + v * c.1 + w * b.1)
}

/// Steps along the shaft (and along a plain line): more with two bends, whose turns can be tight.
fn shaft_steps(via: Option<Point>, via2: Option<Point>) -> usize {
    if via.is_some() && via2.is_some() {
        96
    } else {
        32
    }
}

/// The centerline of an arrow as 33 points, 97 with two bends (a plain line, the arc / quadratic through `via`, or the
/// two-bend curve through `via` and `via2`);
/// `None` when it is shorter than 1 or an input is not finite. Mirrors `arrowCurve` in the UI.
pub fn arrow_centerline(
    start: Point,
    end: Point,
    via: Option<Point>,
    via2: Option<Point>,
) -> Option<Vec<Point>> {
    let curve = Frame::new(start, end, via, via2)?.curve;
    let n = shaft_steps(via, via2);
    Some((0..=n).map(|k| curve.at(k as f64 / n as f64)).collect())
}

/// The closed polygon (102 points, 230 with two bends) of a tapered arrow whose centerline runs from `start` to `end`
/// through `via`: a circular arc (straight when `None`); through `via` then `via2`, a
/// smooth curve with two bends.
///
/// `None` when the centerline is shorter than 1 or an input is not finite.
pub fn arrow_outline(
    start: Point,
    end: Point,
    via: Option<Point>,
    via2: Option<Point>,
    width: f64,
) -> Option<Vec<Point>> {
    let frame = Frame::new(start, end, via, via2).filter(|_| width.is_finite())?;
    let l = frame.len;
    let w = width.max(0.0);
    let h = (3.6 * w).max(12.0).min(0.6 * l);
    let hw = 0.48 * h;
    let t1 = (0.5 * w).min(0.8 * hw);
    let t0 = (0.5f64).max(0.15 * w).min(t1);
    let (s_n, s_b) = (l - 0.75 * h, l - h);

    let steps = shaft_steps(via, via2);
    let side = |sigma: f64| -> Vec<(f64, f64)> {
        let mut pts = Vec::with_capacity(steps + 16);
        for i in 0..=steps {
            let u = i as f64 / steps as f64;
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
    Some(uv.into_iter().map(|(s, d)| frame.map(s, d)).collect())
}
