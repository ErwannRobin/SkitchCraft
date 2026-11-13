//! Document detection: edges on a downscaled copy, convex hulls of edge components, best quad.

use image::RgbaImage;
use rayon::prelude::*;

use crate::raster::px;
use crate::{Point, Quad};

/// Detection runs on a copy whose long side is at most this.
const WORK_SIDE: f64 = 1024.0;
/// The quad must cover at least this fraction of the image.
const MIN_AREA: f64 = 0.20;
/// Edge-support fraction below which a candidate is rejected.
const MIN_SUPPORT: f32 = 0.5;
/// Interior angle limits of a plausible (perspective-skewed) sheet, in degrees.
const ANGLE_RANGE: (f64, f64) = (30.0, 150.0);
/// Strongest-edge cut-off percentile, floor of the high threshold, low/high ratio (Sobel units).
const HIGH_PERCENTILE: f64 = 0.92;
const HIGH_FLOOR: f32 = 100.0;
const LOW_RATIO: f32 = 0.4;
/// Distance (px) within which a sampled quad-edge point counts as supported.
const SUPPORT_RADIUS: i32 = 3;

struct Gray {
    data: Vec<u8>,
    w: usize,
    h: usize,
    /// Full-resolution pixels per working pixel on each axis.
    scale: (f64, f64),
}

struct Candidate {
    score: f64,
    quad: [(f64, f64); 4],
    support: f32,
}

/// Best guess of a document quad (TL, TR, BR, BL, full-resolution px) and its confidence.
pub(crate) fn detect(img: &RgbaImage) -> Option<(Quad, f32)> {
    let gray = downscale_gray(img)?;
    let (w, h) = (gray.w, gray.h);
    let edges = Edges::compute(&blur(&gray), w, h);
    let image_area = (w * h) as f64;

    let mut best: Option<Candidate> = None;
    for points in components(&edges) {
        let Some(quad) = best_quad(&convex_hull(&extremes(&points))) else {
            continue;
        };
        let area = polygon_area(&quad);
        if area < MIN_AREA * image_area || !plausible_angles(&quad) {
            continue;
        }
        let support = edge_support(&quad, &edges);
        if support < MIN_SUPPORT {
            continue;
        }
        let score = area * f64::from(support);
        if best.as_ref().is_none_or(|b| score > b.score) {
            best = Some(Candidate {
                score,
                quad,
                support,
            });
        }
    }
    let best = best?;
    Some((
        order_corners(best.quad, &gray, img),
        best.support.clamp(0.0, 1.0),
    ))
}

/// Box-filtered luma copy with a long side of at most [`WORK_SIDE`].
fn downscale_gray(img: &RgbaImage) -> Option<Gray> {
    let (w, h) = (img.width() as usize, img.height() as usize);
    if w < 16 || h < 16 {
        return None;
    }
    let s = (w.max(h) as f64 / WORK_SIDE).max(1.0);
    let (dw, dh) = (
        ((w as f64 / s).ceil() as usize).max(1),
        ((h as f64 / s).ceil() as usize).max(1),
    );
    let (sx, sy) = (w as f64 / dw as f64, h as f64 / dh as f64);
    let src = px(img);
    let mut data = vec![0u8; dw * dh];
    data.par_chunks_mut(dw).enumerate().for_each(|(y, row)| {
        let (y0, ky) = (y as f64 * sy, (sy.ceil() as usize).clamp(1, 4));
        for (x, d) in row.iter_mut().enumerate() {
            let (x0, kx) = (x as f64 * sx, (sx.ceil() as usize).clamp(1, 4));
            let mut sum = 0u32;
            for j in 0..ky {
                let yy = ((y0 + (j as f64 + 0.5) * sy / ky as f64) as usize).min(h - 1);
                for i in 0..kx {
                    let xx = ((x0 + (i as f64 + 0.5) * sx / kx as f64) as usize).min(w - 1);
                    let p = src[yy * w + xx];
                    sum +=
                        (77 * u32::from(p[0]) + 150 * u32::from(p[1]) + 29 * u32::from(p[2])) >> 8;
                }
            }
            *d = (sum / (kx * ky) as u32) as u8;
        }
    });
    Some(Gray {
        data,
        w: dw,
        h: dh,
        scale: (sx, sy),
    })
}

/// Separable [1 4 6 4 1] / 16 blur with replicated borders.
fn blur(g: &Gray) -> Vec<u8> {
    const K: [u32; 5] = [1, 4, 6, 4, 1];
    let (w, h) = (g.w, g.h);
    let mut tmp = vec![0u8; w * h];
    for y in 0..h {
        for x in 0..w {
            let mut s = 0;
            for (k, wk) in K.iter().enumerate() {
                s += wk * u32::from(g.data[y * w + (x + k).saturating_sub(2).min(w - 1)]);
            }
            tmp[y * w + x] = (s / 16) as u8;
        }
    }
    let mut out = vec![0u8; w * h];
    for y in 0..h {
        for x in 0..w {
            let mut s = 0;
            for (k, wk) in K.iter().enumerate() {
                s += wk * u32::from(tmp[((y + k).saturating_sub(2).min(h - 1)) * w + x]);
            }
            out[y * w + x] = (s / 16) as u8;
        }
    }
    out
}

/// Canny edges: Sobel gradient, non-maximum suppression, hysteresis.
struct Edges {
    mask: Vec<bool>,
    w: usize,
    h: usize,
}

impl Edges {
    fn compute(img: &[u8], w: usize, h: usize) -> Self {
        let mut mag = vec![0f32; w * h];
        let mut gradient = vec![(0i32, 0i32); w * h];
        for y in 1..h - 1 {
            for x in 1..w - 1 {
                let p = |dx: isize, dy: isize| {
                    i32::from(img[(y as isize + dy) as usize * w + (x as isize + dx) as usize])
                };
                let gx = (p(1, -1) + 2 * p(1, 0) + p(1, 1)) - (p(-1, -1) + 2 * p(-1, 0) + p(-1, 1));
                let gy = (p(-1, 1) + 2 * p(0, 1) + p(1, 1)) - (p(-1, -1) + 2 * p(0, -1) + p(1, -1));
                gradient[y * w + x] = (gx, gy);
                mag[y * w + x] = ((gx * gx + gy * gy) as f32).sqrt();
            }
        }
        let high = HIGH_FLOOR.max(percentile(&mag, HIGH_PERCENTILE));
        let low = high * LOW_RATIO;
        let mut thin = vec![0u8; w * h]; // 2 = strong, 1 = weak
        for y in 2..h.saturating_sub(2) {
            for x in 2..w.saturating_sub(2) {
                let i = y * w + x;
                let m = mag[i];
                if m < low {
                    continue;
                }
                let (gx, gy) = gradient[i];
                let (ax, ay) = (f64::from(gx.abs()), f64::from(gy.abs()));
                let (a, b) = if ay <= 0.4142 * ax {
                    (i - 1, i + 1)
                } else if ay >= 2.4142 * ax {
                    (i - w, i + w)
                } else if (gx > 0) == (gy > 0) {
                    (i - w - 1, i + w + 1)
                } else {
                    (i - w + 1, i + w - 1)
                };
                if m >= mag[a] && m > mag[b] {
                    thin[i] = if m >= high { 2 } else { 1 };
                }
            }
        }
        let mut mask = vec![false; w * h];
        let mut stack: Vec<usize> = (0..w * h).filter(|&i| thin[i] == 2).collect();
        for &i in &stack {
            mask[i] = true;
        }
        while let Some(i) = stack.pop() {
            let (x, y) = (i % w, i / w);
            for yy in y.saturating_sub(1)..=(y + 1).min(h - 1) {
                for xx in x.saturating_sub(1)..=(x + 1).min(w - 1) {
                    let j = yy * w + xx;
                    if thin[j] == 1 && !mask[j] {
                        mask[j] = true;
                        stack.push(j);
                    }
                }
            }
        }
        Self { mask, w, h }
    }

    fn at(&self, x: i32, y: i32) -> bool {
        x >= 0
            && y >= 0
            && (x as usize) < self.w
            && (y as usize) < self.h
            && self.mask[y as usize * self.w + x as usize]
    }
}

/// The `p`-quantile (0..1) of the non-zero values of `values`.
fn percentile(values: &[f32], p: f64) -> f32 {
    const BINS: usize = 2048;
    let mut hist = vec![0usize; BINS];
    let mut total = 0usize;
    for &v in values.iter().filter(|&&v| v > 0.0) {
        hist[(v as usize).min(BINS - 1)] += 1;
        total += 1;
    }
    let target = (total as f64 * p) as usize;
    let mut seen = 0;
    for (bin, &n) in hist.iter().enumerate() {
        seen += n;
        if seen > target {
            return bin as f32;
        }
    }
    0.0
}

/// Edge pixels grouped by 8-connected component of the once-dilated edge map.
fn components(edges: &Edges) -> Vec<Vec<(usize, usize)>> {
    let (w, h) = (edges.w, edges.h);
    let mut dilated = vec![false; w * h];
    for y in 0..h {
        for x in 0..w {
            if edges.mask[y * w + x] {
                for yy in y.saturating_sub(1)..=(y + 1).min(h - 1) {
                    for xx in x.saturating_sub(1)..=(x + 1).min(w - 1) {
                        dilated[yy * w + xx] = true;
                    }
                }
            }
        }
    }
    let mut label = vec![u32::MAX; w * h];
    let mut groups: Vec<Vec<(usize, usize)>> = Vec::new();
    let mut stack = Vec::new();
    for start in 0..w * h {
        if !dilated[start] || label[start] != u32::MAX {
            continue;
        }
        let id = groups.len() as u32;
        let mut points = Vec::new();
        label[start] = id;
        stack.push(start);
        while let Some(i) = stack.pop() {
            let (x, y) = (i % w, i / w);
            if edges.mask[i] {
                points.push((x, y));
            }
            for yy in y.saturating_sub(1)..=(y + 1).min(h - 1) {
                for xx in x.saturating_sub(1)..=(x + 1).min(w - 1) {
                    let j = yy * w + xx;
                    if dilated[j] && label[j] == u32::MAX {
                        label[j] = id;
                        stack.push(j);
                    }
                }
            }
        }
        groups.push(points);
    }
    // A quad covering MIN_AREA of the image needs a component spanning a good part of it.
    let min_points = (w.min(h) / 8).max(8);
    groups.retain(|g| g.len() >= min_points);
    groups
}

/// Leftmost and rightmost point of each row: every hull vertex is one of these.
fn extremes(points: &[(usize, usize)]) -> Vec<(f64, f64)> {
    let rows = points.iter().map(|p| p.1).max().map_or(0, |m| m + 1);
    let mut span = vec![(usize::MAX, 0usize); rows];
    for &(x, y) in points {
        span[y].0 = span[y].0.min(x);
        span[y].1 = span[y].1.max(x);
    }
    let mut out = Vec::new();
    for (y, &(a, b)) in span.iter().enumerate() {
        if a != usize::MAX {
            out.push((a as f64, y as f64));
            if b != a {
                out.push((b as f64, y as f64));
            }
        }
    }
    out
}

fn cross(o: (f64, f64), a: (f64, f64), b: (f64, f64)) -> f64 {
    (a.0 - o.0) * (b.1 - o.1) - (a.1 - o.1) * (b.0 - o.0)
}

/// Convex hull (Andrew's monotone chain), counter-clockwise in a y-up frame.
fn convex_hull(points: &[(f64, f64)]) -> Vec<(f64, f64)> {
    let mut pts = points.to_vec();
    pts.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1)));
    pts.dedup();
    if pts.len() < 3 {
        return pts;
    }
    let mut hull: Vec<(f64, f64)> = Vec::with_capacity(pts.len() * 2);
    for pass in 0..2 {
        let start = hull.len();
        let iter: Box<dyn Iterator<Item = &(f64, f64)>> = if pass == 0 {
            Box::new(pts.iter())
        } else {
            Box::new(pts.iter().rev().skip(1))
        };
        for &p in iter {
            while hull.len() >= start + 2
                && cross(hull[hull.len() - 2], hull[hull.len() - 1], p) <= 0.0
            {
                hull.pop();
            }
            hull.push(p);
        }
    }
    hull.pop();
    hull
}

fn polygon_area(poly: &[(f64, f64)]) -> f64 {
    let n = poly.len();
    (0..n)
        .map(|i| poly[i].0 * poly[(i + 1) % n].1 - poly[(i + 1) % n].0 * poly[i].1)
        .sum::<f64>()
        .abs()
        / 2.0
}

/// The four hull vertices spanning the largest area (O(n^2) with monotone pointers).
fn best_quad(hull: &[(f64, f64)]) -> Option<[(f64, f64); 4]> {
    let n = hull.len();
    if n < 4 {
        return None;
    }
    let at = |i: usize| hull[i % n];
    let tri = |a: usize, b: usize, c: usize| cross(at(a), at(b), at(c)).abs();
    let mut best = (0.0, [0usize; 4]);
    for i in 0..n {
        let mut j = i + 1;
        let mut l = i + 3;
        for k in i + 2..i + n - 1 {
            j = j.clamp(i + 1, k - 1);
            while j + 1 < k && tri(i, j + 1, k) >= tri(i, j, k) {
                j += 1;
            }
            l = l.max(k + 1);
            while l + 1 < i + n && tri(k, l + 1, i + n) >= tri(k, l, i + n) {
                l += 1;
            }
            let area = tri(i, j, k) + tri(k, l, i + n);
            if area > best.0 {
                best = (area, [i, j, k, l]);
            }
        }
    }
    (best.0 > 0.0).then(|| best.1.map(at))
}

fn plausible_angles(q: &[(f64, f64); 4]) -> bool {
    (0..4).all(|i| {
        let (a, b, c) = (q[(i + 3) % 4], q[i], q[(i + 1) % 4]);
        let (v1, v2) = ((a.0 - b.0, a.1 - b.1), (c.0 - b.0, c.1 - b.1));
        let cos = (v1.0 * v2.0 + v1.1 * v2.1) / (v1.0.hypot(v1.1) * v2.0.hypot(v2.1));
        let deg = cos.clamp(-1.0, 1.0).acos().to_degrees();
        (ANGLE_RANGE.0..=ANGLE_RANGE.1).contains(&deg)
    })
}

/// Fraction of points sampled along the quad's sides that have an edge pixel close by.
fn edge_support(q: &[(f64, f64); 4], edges: &Edges) -> f32 {
    let (mut hits, mut total) = (0u32, 0u32);
    for i in 0..4 {
        let (a, b) = (q[i], q[(i + 1) % 4]);
        let steps = (a.0 - b.0).hypot(a.1 - b.1).ceil().max(1.0) as u32;
        for s in 0..=steps {
            let t = f64::from(s) / f64::from(steps);
            let (x, y) = (
                (a.0 + (b.0 - a.0) * t).round() as i32,
                (a.1 + (b.1 - a.1) * t).round() as i32,
            );
            let near = (-SUPPORT_RADIUS..=SUPPORT_RADIUS)
                .any(|dy| (-SUPPORT_RADIUS..=SUPPORT_RADIUS).any(|dx| edges.at(x + dx, y + dy)));
            hits += u32::from(near);
            total += 1;
        }
    }
    hits as f32 / total as f32
}

/// Orders the corners TL, TR, BR, BL (clockwise on screen) and maps them to full resolution.
fn order_corners(mut q: [(f64, f64); 4], gray: &Gray, img: &RgbaImage) -> Quad {
    let signed: f64 = (0..4)
        .map(|i| q[i].0 * q[(i + 1) % 4].1 - q[(i + 1) % 4].0 * q[i].1)
        .sum();
    if signed < 0.0 {
        q.reverse();
    }
    let first = (0..4)
        .min_by(|&a, &b| (q[a].0 + q[a].1).total_cmp(&(q[b].0 + q[b].1)))
        .unwrap_or(0);
    let (w, h) = (f64::from(img.width()), f64::from(img.height()));
    [0, 1, 2, 3].map(|k| {
        let (x, y) = q[(first + k) % 4];
        Point {
            x: ((x + 0.5) * gray.scale.0).clamp(0.0, w),
            y: ((y + 0.5) * gray.scale.1).clamp(0.0, h),
        }
    })
}
