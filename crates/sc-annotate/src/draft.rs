//! The Draft style: arrows, shapes, pen strokes, markers and stamps that look drawn by hand (`draft` on an annotation: a seed).
//!
//! The wobble comes from the seed and from the size of the shape alone, and changes smoothly with that size. The interface
//! draws the same points (`app/src/annotate/draft.ts`); both sides are tested on `tests/fixtures/draft_shapes.json`, so a
//! change here is a change there. Pure.

use crate::arrow::{Frame, quad};
use crate::model::{Point, Rect};
use crate::raster::triangle_points;
use std::f64::consts::{FRAC_PI_2, PI, TAU};

/// Random numbers in `0..1` from a seed (mulberry32). The order of the draws is part of the look: keep it.
struct Random(u32);

impl Random {
    fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6d2b_79f5);
        let s = self.0;
        let mut t = (s ^ (s >> 15)).wrapping_mul(1 | s);
        t = t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t)) ^ t;
        f64::from(t ^ (t >> 14)) / 4_294_967_296.0
    }
}

/// A smooth curve over `0..=1`, within -1..=1: three sines as (amplitude, frequency, phase).
struct Wave([(f64, f64, f64); 3]);

impl Wave {
    /// `closed`: the curve ends as it starts (whole frequencies).
    fn new(rnd: &mut Random, freqs: [f64; 3], closed: bool) -> Wave {
        let amps = [0.6, 0.28, 0.12];
        Wave(std::array::from_fn(|i| {
            let freq = if closed {
                freqs[i]
            } else {
                freqs[i] * (0.85 + 0.3 * rnd.next())
            };
            (amps[i], freq, TAU * rnd.next())
        }))
    }

    fn at(&self, u: f64) -> f64 {
        self.0
            .iter()
            .map(|(amp, freq, phase)| amp * (TAU * freq * u + phase).sin())
            .sum()
    }
}

/// What a draft rectangle, ellipse or triangle is made of.
#[derive(Debug, Clone, PartialEq)]
pub struct DraftShape {
    /// Closed outline of the area: the fill.
    pub area: Vec<Point>,
    /// The lines, each a closed outline to fill: their width is uneven.
    pub strokes: Vec<Vec<Point>>,
}

/// A point of a closed outline, its outward normal, and how far along the outline it is (0..1).
struct Spot {
    x: f64,
    y: f64,
    nx: f64,
    ny: f64,
    u: f64,
}

impl Spot {
    /// The point moved outward by `d`.
    fn push(&self, d: f64) -> Point {
        Point {
            x: self.x + self.nx * d,
            y: self.y + self.ny * d,
        }
    }
}

const LOOP: usize = 128;

fn ellipse_spots(b: &Rect, turn: f64) -> Vec<Spot> {
    let (rx, ry) = (b.width / 2.0, b.height / 2.0);
    let (cx, cy) = (b.x + rx, b.y + ry);
    (0..LOOP)
        .map(|i| {
            let u = i as f64 / LOOP as f64;
            let th = turn + TAU * u;
            let (c, s) = (th.cos(), th.sin());
            let m = (ry * c).hypot(rx * s);
            let (nx, ny) = if m > 0.0 {
                (ry * c / m, rx * s / m)
            } else {
                (c, s)
            };
            Spot {
                x: cx + rx * c,
                y: cy + ry * s,
                nx,
                ny,
                u,
            }
        })
        .collect()
}

/// From the left end of the top side, clockwise: for each quarter, 24 points on the side then 8 on its corner.
fn round_rect_spots(b: &Rect, radius: f64) -> Vec<Spot> {
    let r = radius.min(b.width / 2.0).min(b.height / 2.0).max(0.0);
    let (x0, y0, x1, y1) = (b.x, b.y, b.x + b.width, b.y + b.height);
    // each side from a to b, then the center of the corner that follows it
    let sides = [
        [(x0 + r, y0), (x1 - r, y0), (x1 - r, y0 + r)],
        [(x1, y0 + r), (x1, y1 - r), (x1 - r, y1 - r)],
        [(x1 - r, y1), (x0 + r, y1), (x0 + r, y1 - r)],
        [(x0, y1 - r), (x0, y0 + r), (x0 + r, y0 + r)],
    ];
    // how far along: by length, so a side that has none (a pill's ends) takes no part of the wobble
    let turn = r * FRAC_PI_2;
    let round = 2.0 * (x1 - x0 + y1 - y0 - 4.0 * r) + 4.0 * turn;
    let mut from = 0.0;
    let mut out = Vec::with_capacity(LOOP);
    for (k, [a, b, c]) in sides.into_iter().enumerate() {
        let a0 = (k as f64 - 1.0) * FRAC_PI_2;
        let len = (b.0 - a.0).abs() + (b.1 - a.1).abs();
        for i in 0..24 {
            let t = f64::from(i) / 24.0;
            out.push(Spot {
                x: a.0 + (b.0 - a.0) * t,
                y: a.1 + (b.1 - a.1) * t,
                nx: a0.cos(),
                ny: a0.sin(),
                u: (from + len * t) / round,
            });
        }
        from += len;
        for i in 0..8 {
            let t = f64::from(i) / 8.0;
            let th = a0 + t * FRAC_PI_2;
            out.push(Spot {
                x: c.0 + r * th.cos(),
                y: c.1 + r * th.sin(),
                nx: th.cos(),
                ny: th.sin(),
                u: (from + turn * t) / round,
            });
        }
        from += turn;
    }
    out
}

/// The closed outline of a line through `spots` (a point, with its normal), clockwise around the shape: half as wide as
/// `half` says at each, with flat, slightly rounded ends like a marker's.
fn ribbon(spots: &[(Point, (f64, f64), f64)]) -> Vec<Point> {
    let at = |(p, n, half): &(Point, (f64, f64), f64), side: f64, along: f64| Point {
        x: p.x + half * (n.0 * side - n.1 * along),
        y: p.y + half * (n.1 * side + n.0 * along),
    };
    let cap = |k: usize| (k as f64 * PI / 8.0).sin_cos();
    let (Some(first), Some(last)) = (spots.first(), spots.last()) else {
        return vec![];
    };
    let mut out = Vec::with_capacity(2 * spots.len() + 14);
    out.extend(spots.iter().map(|s| at(s, 1.0, 0.0)));
    out.extend((1..=7).map(cap).map(|(s, c)| at(last, c, 0.4 * s)));
    out.extend(spots.iter().rev().map(|s| at(s, -1.0, 0.0)));
    out.extend((1..=7).map(cap).map(|(s, c)| at(first, -c, -0.4 * s)));
    out
}

/// How far a line `w` wide may stray on a shape of this size. `tight` (a spotlight or a magnifier): the line never leaves
/// the edge of the clean shape, which is where the light or the enlarged picture stops.
fn stray_of(b: &Rect, w: f64, tight: bool) -> f64 {
    let amp = (0.45 * w + 0.004 * (b.width + b.height)).min(0.05 * b.width.min(b.height));
    if tight { amp.min(0.4 * w) } else { amp }
}

/// An outline drawn in one go that does not close: from the spot `from`, the line starts outside and ends past its start,
/// inside, with a gap between both ends; it is thick at the top and at the bottom, thin on the sides. `overlap`: how many
/// spots each end goes past the other at least (at most twice that). `tight`: the ends cross instead and the width is even,
/// so the line covers the edge of the clean shape everywhere.
fn loop_shape(
    spots: &[Spot],
    from: usize,
    overlap: usize,
    b: &Rect,
    w: f64,
    tight: bool,
    rnd: &mut Random,
) -> DraftShape {
    let n = spots.len();
    let amp = stray_of(b, w, tight);
    let off = Wave::new(rnd, [2.0, 3.0, 5.0], true);
    // ends that cross need more room, or they are spikes
    let overlap = if tight { 3 * overlap } else { overlap };
    let mut past = || overlap + (overlap as f64 * rnd.next()).floor() as usize;
    let (lead, tail) = (past(), past());
    let slant = 1.2 * (rnd.next() - 0.5);
    let gap = (1.9 * w).min(0.2 * b.width.min(b.height));
    let u0 = spots[from].u;
    // the line from `lead` spots before `from` to `tail` spots after it, one turn later
    let line: Vec<_> = (0..=lead + n + tail)
        .map(|i| {
            let s = &spots[(from + n + i - lead) % n];
            // turns from the start; below 0 before it, above 1 past the end
            let turn = (s.u - u0).rem_euclid(1.0);
            let v = if i < lead {
                turn - 1.0
            } else if i >= lead + n {
                turn + 1.0
            } else {
                turn
            };
            let near = |v: f64| 0.5 + 0.5 * (PI * (v / 0.22).clamp(0.0, 1.0)).cos();
            let (d, half) = if tight {
                // only the ends leave the outline
                let out = if i < lead {
                    (lead - i) as f64 / lead as f64
                } else {
                    0.0
                };
                let inn = if i > lead + n {
                    (i - lead - n) as f64 / tail as f64
                } else {
                    0.0
                };
                (0.5 * gap * (out * out - inn * inn), 0.5 * w)
            } else {
                let pen = 0.84 + 0.28 * (2.0 * TAU * v + slant).cos();
                (gap * (0.55 * near(v) - 0.45 * near(1.0 - v)), 0.5 * w * pen)
            };
            (s.push(amp * off.at(s.u) + d), (s.nx, s.ny), half)
        })
        .collect();
    // the area stops at the inner end, then goes over to the start of the line
    let first = if tight { lead } else { lead + tail + 1 };
    let area = line[first..first + n].iter().map(|s| s.0).collect();
    DraftShape {
        area,
        strokes: vec![ribbon(&line)],
    }
}

/// Separate lines, one per side of the shape with the corners `clean` (clockwise, `b` around them), that cross at the
/// corners. `amp`: how far they stray.
fn sharp_shape(
    clean: &[Point],
    b: &Rect,
    w: f64,
    amp: f64,
    tight: bool,
    rnd: &mut Random,
) -> DraftShape {
    const SIDE: usize = 24;
    let corners: Vec<_> = clean
        .iter()
        .map(|c| {
            let x = c.x + 0.8 * amp * (2.0 * rnd.next() - 1.0);
            (x, c.y + 0.8 * amp * (2.0 * rnd.next() - 1.0))
        })
        .collect();
    let reach = (1.3 * w + 0.004 * (b.width + b.height)).min(0.08 * b.width.min(b.height));
    let mut area = Vec::with_capacity(corners.len() * SIDE);
    let mut strokes = Vec::with_capacity(corners.len());
    for (k, p) in corners.iter().enumerate() {
        let q = corners[(k + 1) % corners.len()];
        let len = (q.0 - p.0).hypot(q.1 - p.1);
        let (dx, dy) = if len > 0.0 {
            ((q.0 - p.0) / len, (q.1 - p.1) / len)
        } else {
            (0.0, 0.0)
        };
        let off = Wave::new(rnd, [0.8, 1.9, 4.1], false);
        let before = reach * (0.4 + 0.6 * rnd.next());
        let after = reach * (0.4 + 0.6 * rnd.next());
        let pen = Wave::new(rnd, [0.7, 1.6, 3.1], false);
        let half = |t: f64| 0.5 * w * if tight { 1.0 } else { 0.92 + 0.22 * pen.at(t) };
        let mut line = vec![Point {
            x: p.0 - dx * before,
            y: p.1 - dy * before,
        }];
        line.extend((0..=SIDE).map(|i| {
            let t = i as f64 / SIDE as f64;
            let d = amp * off.at(t) * 4.0 * t * (1.0 - t);
            Point {
                x: p.0 + (q.0 - p.0) * t + dy * d,
                y: p.1 + (q.1 - p.1) * t - dx * d,
            }
        }));
        area.extend_from_slice(&line[1..=SIDE]);
        line.push(Point {
            x: q.0 + dx * after,
            y: q.1 + dy * after,
        });
        let last = line.len() - 1;
        let line: Vec<_> = line
            .into_iter()
            .enumerate()
            .map(|(i, p)| (p, (dy, -dx), half(i as f64 / last as f64)))
            .collect();
        strokes.push(ribbon(&line));
    }
    DraftShape { area, strokes }
}

/// A draft rectangle with a line `width` wide; `corner_radius` 0 gives sharp corners. `tight`: a spotlight or a
/// magnifier, whose line keeps covering the edge of the clean shape.
pub fn draft_rect(
    bounds: &Rect,
    corner_radius: f64,
    width: f64,
    tight: bool,
    seed: u32,
) -> DraftShape {
    let mut rnd = Random(seed);
    if corner_radius > 0.0 {
        // the ends meet on the top side
        let from = 6 + (8.0 * rnd.next()).floor() as usize;
        let spots = round_rect_spots(bounds, corner_radius);
        loop_shape(&spots, from, 1, bounds, width, tight, &mut rnd)
    } else {
        let (x1, y1) = (bounds.x + bounds.width, bounds.y + bounds.height);
        let corners = [
            (bounds.x, bounds.y),
            (x1, bounds.y),
            (x1, y1),
            (bounds.x, y1),
        ]
        .map(|(x, y)| Point { x, y });
        sharp_shape(
            &corners,
            bounds,
            width,
            stray_of(bounds, width, tight),
            tight,
            &mut rnd,
        )
    }
}

/// A draft ellipse inscribed in `bounds`, as [`draft_rect`].
pub fn draft_ellipse(bounds: &Rect, width: f64, tight: bool, seed: u32) -> DraftShape {
    let mut rnd = Random(seed);
    let turn = -FRAC_PI_2 - 0.5 + 0.8 * rnd.next();
    let spots = ellipse_spots(bounds, turn);
    loop_shape(&spots, 0, 3, bounds, width, tight, &mut rnd)
}

/// A draft triangle with a line `width` wide, its top corner `apex` of the way from left to right.
/// `tight` as for [`draft_rect`].
pub fn draft_triangle(bounds: &Rect, apex: f64, width: f64, tight: bool, seed: u32) -> DraftShape {
    let corners = triangle_points(bounds, apex);
    // a corner that moves takes its slanted sides along: less room for a line that must cover the clean edge
    let mut amp = stray_of(bounds, width, tight);
    if tight {
        amp = amp.min(0.22 * width);
    }
    sharp_shape(&corners, bounds, width, amp, tight, &mut Random(seed))
}

/// The disc of a draft marker or stamp: a closed outline.
pub fn draft_disc(center: Point, radius: f64, seed: u32) -> Vec<Point> {
    let off = Wave::new(&mut Random(seed), [2.0, 3.0, 5.0], true);
    let bounds = Rect {
        x: center.x - radius,
        y: center.y - radius,
        width: 2.0 * radius,
        height: 2.0 * radius,
    };
    ellipse_spots(&bounds, 0.0)
        .iter()
        .map(|s| s.push(0.06 * radius * off.at(s.u)))
        .collect()
}

/// The label pill of a draft stamp of radius `radius`: a closed outline.
pub fn draft_pill(bounds: &Rect, corner_radius: f64, radius: f64, seed: u32) -> Vec<Point> {
    let off = Wave::new(&mut Random(seed ^ 0x5bd1_e995), [2.0, 3.0, 5.0], true);
    round_rect_spots(bounds, corner_radius)
        .iter()
        .map(|s| s.push(0.06 * radius * off.at(s.u)))
        .collect()
}

/// A pen stroke in the Draft style: closed outlines that overlap, to fill together. The line stays where it was drawn (a
/// hand drew it already): only its width is uneven, along the length from the start. One quad per piece of line, and a disc
/// at both ends and on each sharp turn.
pub fn draft_stroke(points: &[Point], width: f64, seed: u32) -> Vec<Vec<Point>> {
    let w = width.max(0.0);
    // points closer than this would fold the quads over
    let near = 0.35 * w;
    let mut kept: Vec<Point> = vec![];
    let mut last = None;
    for p in points.iter().filter(|p| p.x.is_finite() && p.y.is_finite()) {
        let d = kept
            .last()
            .map_or(f64::INFINITY, |q| (p.x - q.x).hypot(p.y - q.y));
        if d > 0.0 && d >= near {
            kept.push(*p);
        }
        last = Some(*p);
    }
    let (Some(last), Some(tip)) = (last, kept.last().copied()) else {
        return vec![];
    };
    // the stroke ends on its last point
    if last != tip {
        if kept.len() > 1 {
            kept.pop();
        }
        kept.push(last);
    }
    if kept.len() < 2 {
        return vec![draft_disc(kept[0], w / 2.0, seed)];
    }

    // each piece: its ends, its length, its normal
    let pieces: Vec<_> = kept
        .windows(2)
        .map(|e| {
            let (p, q) = (e[0], e[1]);
            let len = (q.x - p.x).hypot(q.y - p.y);
            let n = if len > 0.0 {
                ((q.y - p.y) / len, -(q.x - p.x) / len)
            } else {
                (0.0, -1.0)
            };
            (p, q, len, n)
        })
        .collect();
    let total: f64 = pieces.iter().map(|s| s.2).sum();
    let step = w.max(2.0).max(total / 4000.0);
    let pen = Wave::new(&mut Random(seed), [1.0, 2.3, 5.1], false);
    let half = |s: f64| 0.5 * w * (0.92 + 0.22 * pen.at(s / (40.0 * w.max(1.0))));
    let disc = |c: Point, r: f64| -> Vec<Point> {
        (0..16)
            .map(|i| {
                let (s, k) = (TAU * f64::from(i) / 16.0).sin_cos();
                Point {
                    x: c.x + r * k,
                    y: c.y + r * s,
                }
            })
            .collect()
    };
    // the normal two pieces share where the line turns by less than 30 degrees; `None` on a sharper turn
    let shared: Vec<Option<(f64, f64)>> = pieces
        .windows(2)
        .map(|e| {
            let (a, b) = (e[0].3, e[1].3);
            let (x, y) = (a.0 + b.0, a.1 + b.1);
            let m = x.hypot(y);
            (a.0 * b.0 + a.1 * b.1 >= 0.866).then(|| (x / m, y / m))
        })
        .collect();
    let mut out = vec![disc(kept[0], half(0.0))];
    let mut from = 0.0;
    for (k, (p, q, len, normal)) in pieces.into_iter().enumerate() {
        let before = k.checked_sub(1).and_then(|j| shared[j]);
        let after = shared.get(k).copied().flatten();
        let n = (len / step - 1e-6).ceil().max(1.0) as usize;
        let edge = |i: usize| {
            let t = i as f64 / n as f64;
            let h = half(from + len * t);
            let joint = match i {
                0 => before,
                i if i == n => after,
                _ => None,
            };
            let (nx, ny) = joint.unwrap_or(normal);
            let (x, y) = (p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t);
            let side = |h: f64| Point {
                x: x + nx * h,
                y: y + ny * h,
            };
            (side(h), side(-h))
        };
        for i in 0..n {
            let ((a, d), (b, c)) = (edge(i), edge(i + 1));
            out.push(vec![a, b, c, d]);
        }
        from += len;
        if after.is_none() {
            out.push(disc(q, half(from))); // a sharp turn, or the end
        }
    }
    out
}

/// The chalk of the Draft style: a tile that repeats, of which only the alpha counts (how much of the drawing stays on the
/// picture). The interface shows the same file.
pub(crate) const CHALK: &[u8] = include_bytes!("../../../assets/textures/chalk.png");

/// Where the chalk tile lies on a draft annotation: pixel `(shift.0, shift.1)` of the tile is on `anchor`, and a pixel of
/// it is `scale` wide. It turns with the annotation.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Grain {
    pub anchor: Point,
    pub scale: f64,
    pub shift: (u32, u32),
    /// What stays of the drawing in the gaps of the chalk (0..1).
    pub least: f64,
}

/// The grain of an annotation anchored at `anchor`, with a line `width` wide (for a filled area: [`area_width`]). `text`:
/// a number, a symbol or a label is written on it, so its gaps are only paler and the writing stays readable.
pub fn draft_grain(anchor: Point, width: f64, text: bool, seed: u32) -> Grain {
    Grain {
        anchor,
        scale: (width / 10.0).clamp(1.0, 2.5),
        shift: (seed & 255, (seed >> 8) & 255),
        least: if text { 0.65 } else { 0.0 },
    }
}

/// The width of line whose grain suits an area without a line, `side` across.
pub fn area_width(side: f64) -> f64 {
    0.12 * side
}

/// The outline (closed, filled) of a draft arrow, or of a draft line when `head` is false; `None` when its centerline is
/// shorter than 1 or an input is not finite.
pub fn draft_arrow(
    start: Point,
    end: Point,
    via: Option<Point>,
    via2: Option<Point>,
    width: f64,
    head: bool,
    seed: u32,
) -> Option<Vec<Point>> {
    let frame = Frame::new(start, end, via, via2).filter(|_| width.is_finite())?;
    let (l, w) = (frame.len, width.max(0.0));
    let mut rnd = Random(seed);
    let sway = Wave::new(&mut rnd, [0.9, 1.9, 3.6], false);
    let sides = [(); 2].map(|()| Wave::new(&mut rnd, [2.0, 3.7, 6.1], false));
    // 0 at both ends, so the line starts and stops where its handles are
    let ends = |u: f64| 1.0 - (2.0 * u - 1.0).powi(4);
    let amp = ((if head { 0.25 } else { 0.5 }) * w + 0.01 * l).min(0.04 * l);
    let at = |s: f64, d: f64| {
        let u = (s / l).clamp(0.0, 1.0);
        frame.map(s, d + amp * sway.at(u) * ends(u))
    };
    let uneven = |k: usize, u: f64| 1.0 + 0.2 * sides[k].at(u) * ends(u);
    // more points with two bends, whose turns can be tight
    let steps = match (via, via2) {
        (Some(_), Some(_)) => 96,
        _ if head => 32,
        _ => 48,
    };
    let mut out = Vec::with_capacity(2 * steps + 48);
    if !head {
        let half = w / 2.0;
        let edge = |sg: f64, k: usize, i: usize| {
            let u = i as f64 / steps as f64;
            at(u * l, sg * half * uneven(k, u))
        };
        let cap = |k: usize| (k as f64 * PI / 8.0).sin_cos();
        out.extend((0..=steps).map(|i| edge(1.0, 0, i)));
        out.extend((1..=7).map(cap).map(|(s, c)| at(l + half * s, half * c)));
        out.extend((0..=steps).rev().map(|i| edge(-1.0, 1, i)));
        out.extend((1..=7).map(cap).map(|(s, c)| at(-half * s, -half * c)));
        return Some(out);
    }
    // the clean arrow's proportions (`arrow_outline`), each barb with a length and a width of its own
    let h = (3.6 * w).max(12.0).min(0.6 * l);
    let hw = 0.48 * h;
    let t1 = (0.5 * w).min(0.8 * hw);
    let t0 = (0.5f64).max(0.15 * w).min(t1);
    let s_n = l - 0.75 * h;
    let mut side = |sg: f64, k: usize| -> Vec<Point> {
        let s_b = l - h * (0.94 + 0.28 * rnd.next());
        let bw = hw * (0.95 + 0.3 * rnd.next());
        let mut pts = Vec::with_capacity(steps + 16);
        for i in 0..=steps {
            let u = i as f64 / steps as f64;
            let d = (t0 + (t1 - t0) * u.powf(0.7)) * uneven(k, u);
            pts.push(at(u * s_n, sg * d));
        }
        for j in 1..=8 {
            let back = (s_n - 0.05 * h, sg * (t1 + bw) / 2.0);
            let q = quad((s_n, sg * t1), back, (s_b, sg * bw), f64::from(j) / 8.0);
            pts.push(at(q.0, q.1));
        }
        for j in 1..=7 {
            let ctrl = (l - 0.5 * h, sg * 0.6 * bw);
            let q = quad((s_b, sg * bw), ctrl, (l, 0.0), f64::from(j) / 8.0);
            pts.push(at(q.0, q.1));
        }
        pts
    };
    out.extend(side(1.0, 0));
    out.push(at(l, 0.0));
    out.extend(side(-1.0, 1).into_iter().rev());
    for k in 1..=5 {
        let (s, c) = (f64::from(k) * PI / 6.0).sin_cos();
        out.push(at(-t0 * s, -t0 * c));
    }
    Some(out)
}
