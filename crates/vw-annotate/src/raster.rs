//! CPU rasterizer built on tiny-skia.

use crate::AnnotateError;
use crate::model::{Annotation, Color, Point, Rect, RedactionMethod, Stroke};
use crate::text::{self, FontSet};
use tiny_skia as sk;

/// Outcome of a [`render`] call.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RenderReport {
    /// Number of annotations actually drawn.
    pub drawn: usize,
    /// Non-fatal problems (skipped annotations, missing fonts, ...).
    pub warnings: Vec<String>,
    /// True when every solid redaction was verified to be exactly (0,0,0,255).
    pub redactions_verified: bool,
}

const COORD_LIMIT: f64 = 1.0e7;
const MAX_FONT_SIZE: f64 = 2000.0;

fn f(v: f64) -> Option<f32> {
    v.is_finite()
        .then(|| v.clamp(-COORD_LIMIT, COORD_LIMIT) as f32)
}

fn pt(p: Point) -> Option<(f32, f32)> {
    Some((f(p.x)?, f(p.y)?))
}

fn sk_rect(r: &Rect) -> Option<sk::Rect> {
    let (x, y, w, h) = (f(r.x)?, f(r.y)?, f(r.width)?, f(r.height)?);
    if w < 0.0 || h < 0.0 {
        return None;
    }
    sk::Rect::from_xywh(x, y, w, h)
}

fn paint(c: Color) -> sk::Paint<'static> {
    let mut p = sk::Paint::default();
    p.set_color_rgba8(c.r, c.g, c.b, c.a);
    p.anti_alias = true;
    p
}

fn sk_stroke(width: f32, round: bool) -> sk::Stroke {
    let mut s = sk::Stroke {
        width,
        ..Default::default()
    };
    if round {
        s.line_cap = sk::LineCap::Round;
        s.line_join = sk::LineJoin::Round;
    }
    s
}

/// Arrowhead triangle `[tip, left, right]` for an arrow from `start` to `end`
/// with stroke width `width`, per the contract: head length
/// `h = min(max(4w, 12), L)`, base `B = end - u*h`, triangle
/// `(end, B + n*h/2, B - n*h/2)`. `None` when `L < 1` or inputs are not finite.
pub fn arrow_head(start: Point, end: Point, width: f64) -> Option<[Point; 3]> {
    arrow_geometry(start, end, width).map(|(_, tri)| tri)
}

/// Returns `(B, head triangle)`.
fn arrow_geometry(start: Point, end: Point, width: f64) -> Option<(Point, [Point; 3])> {
    if ![start.x, start.y, end.x, end.y, width]
        .iter()
        .all(|v| v.is_finite())
    {
        return None;
    }
    let (dx, dy) = (end.x - start.x, end.y - start.y);
    let l = dx.hypot(dy);
    if !l.is_finite() || l < 1.0 {
        return None;
    }
    let (ux, uy) = (dx / l, dy / l);
    let (nx, ny) = (-uy, ux);
    let h = (4.0 * width.max(0.0)).max(12.0).min(l);
    let b = Point {
        x: end.x - ux * h,
        y: end.y - uy * h,
    };
    let p = |s: f64| Point {
        x: b.x + nx * h / 2.0 * s,
        y: b.y + ny * h / 2.0 * s,
    };
    Some((b, [end, p(1.0), p(-1.0)]))
}

struct Canvas {
    pm: sk::Pixmap,
    w: u32,
    h: u32,
}

impl Canvas {
    fn fill_path(&mut self, path: &sk::Path, c: Color) {
        self.pm.fill_path(
            path,
            &paint(c),
            sk::FillRule::Winding,
            sk::Transform::identity(),
            None,
        );
    }

    fn stroke_path(&mut self, path: &sk::Path, s: &Stroke, round: bool) {
        let Some(w) = f(s.width).filter(|w| *w > 0.0) else {
            return;
        };
        let w = w.min(1.0e5);
        self.pm.stroke_path(
            path,
            &paint(s.color),
            &sk_stroke(w, round),
            sk::Transform::identity(),
            None,
        );
    }

    /// Source-over blend of `c` with extra coverage onto one pixel.
    fn blend(&mut self, x: i32, y: i32, c: Color, cov: f32) {
        if x < 0 || y < 0 || x >= self.w as i32 || y >= self.h as i32 {
            return;
        }
        let a = (c.a as f32 / 255.0) * cov.clamp(0.0, 1.0);
        if a <= 0.0 {
            return;
        }
        let i = (y as usize * self.w as usize + x as usize) * 4;
        let d = &mut self.pm.data_mut()[i..i + 4];
        let src = [c.r, c.g, c.b].map(|v| v as f32 * a);
        for k in 0..3 {
            d[k] = (src[k] + d[k] as f32 * (1.0 - a)).round().clamp(0.0, 255.0) as u8;
        }
        d[3] = (a * 255.0 + d[3] as f32 * (1.0 - a))
            .round()
            .clamp(0.0, 255.0) as u8;
        // Keep premultiplied invariant (color <= alpha).
        for k in 0..3 {
            d[k] = d[k].min(d[3]);
        }
    }
}

/// Renders `annotations` onto `pixels` (RGBA8, straight alpha, tightly packed,
/// modified in place), in array order.
///
/// Solid redactions are verified right after filling. With an empty
/// [`FontSet`], text and marker numbers are skipped with a warning. Invalid
/// geometry (NaN, negative sizes, ...) is skipped with a warning, never a panic.
/// Note: converting through premultiplied alpha may change RGB of pixels whose
/// alpha is below 255.
pub fn render(
    width: u32,
    height: u32,
    pixels: &mut [u8],
    annotations: &[Annotation],
    fonts: &FontSet,
) -> Result<RenderReport, AnnotateError> {
    let expected = (width as usize)
        .checked_mul(height as usize)
        .and_then(|n| n.checked_mul(4));
    if expected != Some(pixels.len()) {
        return Err(AnnotateError::BadBuffer {
            width,
            height,
            expected: expected.unwrap_or(usize::MAX),
            actual: pixels.len(),
        });
    }
    let mut report = RenderReport {
        drawn: 0,
        warnings: Vec::new(),
        redactions_verified: true,
    };
    if width == 0 || height == 0 {
        if !annotations.is_empty() {
            report.warnings.push("empty image: nothing drawn".into());
        }
        return Ok(report);
    }
    let mut pm = sk::Pixmap::new(width, height).ok_or(AnnotateError::Canvas(width, height))?;
    for (src, dst) in pixels.as_chunks::<4>().0.iter().zip(pm.pixels_mut()) {
        *dst = sk::ColorU8::from_rgba(src[0], src[1], src[2], src[3]).premultiply();
    }
    let mut cv = Canvas {
        pm,
        w: width,
        h: height,
    };
    let mut warned_font = false;
    for a in annotations {
        let id = annotation_id(a);
        match draw(&mut cv, a, fonts, &mut report, &mut warned_font) {
            Draw::Done => report.drawn += 1,
            Draw::Skipped(why) => report.warnings.push(format!("{id}: skipped ({why})")),
            Draw::Silent => {}
        }
    }
    for (dst, src) in pixels.as_chunks_mut::<4>().0.iter_mut().zip(cv.pm.pixels()) {
        let c = src.demultiply();
        dst.copy_from_slice(&[c.red(), c.green(), c.blue(), c.alpha()]);
    }
    Ok(report)
}

fn annotation_id(a: &Annotation) -> &str {
    match a {
        Annotation::Arrow { id, .. }
        | Annotation::Rect { id, .. }
        | Annotation::Ellipse { id, .. }
        | Annotation::Text { id, .. }
        | Annotation::Marker { id, .. }
        | Annotation::Highlight { id, .. }
        | Annotation::Redaction { id, .. }
        | Annotation::Pen { id, .. } => id,
    }
}

enum Draw {
    Done,
    Skipped(&'static str),
    /// Nothing to draw, not worth a warning (already reported or no-op).
    Silent,
}

fn draw(
    cv: &mut Canvas,
    a: &Annotation,
    fonts: &FontSet,
    report: &mut RenderReport,
    warned_font: &mut bool,
) -> Draw {
    match a {
        Annotation::Arrow {
            start, end, stroke, ..
        } => {
            let Some((b, tri)) = arrow_geometry(*start, *end, stroke.width) else {
                return Draw::Silent;
            };
            let (Some((sx, sy)), Some((bx, by))) = (pt(*start), pt(b)) else {
                return Draw::Skipped("invalid coordinates");
            };
            let mut pb = sk::PathBuilder::new();
            pb.move_to(sx, sy);
            pb.line_to(bx, by);
            if let Some(path) = pb.finish() {
                // Round cap at the start only: draw a circle there.
                cv.stroke_path(&path, stroke, false);
                if let Some(w) = f(stroke.width).filter(|w| *w > 0.0)
                    && let Some(c) = sk::PathBuilder::from_circle(sx, sy, w.min(1.0e5) / 2.0)
                {
                    cv.fill_path(&c, stroke.color);
                }
            }
            let mut pb = sk::PathBuilder::new();
            let pts: Vec<_> = tri.iter().filter_map(|p| pt(*p)).collect();
            if pts.len() == 3 {
                pb.move_to(pts[0].0, pts[0].1);
                pb.line_to(pts[1].0, pts[1].1);
                pb.line_to(pts[2].0, pts[2].1);
                pb.close();
                if let Some(path) = pb.finish() {
                    cv.fill_path(&path, stroke.color);
                }
            }
            Draw::Done
        }
        Annotation::Rect {
            bounds,
            stroke,
            fill,
            ..
        } => {
            let Some(r) = sk_rect(bounds) else {
                return Draw::Skipped("invalid bounds");
            };
            let path = sk::PathBuilder::from_rect(r);
            if let Some(c) = fill {
                cv.fill_path(&path, *c);
            }
            if let Some(s) = stroke {
                cv.stroke_path(&path, s, false);
            }
            Draw::Done
        }
        Annotation::Ellipse {
            bounds,
            stroke,
            fill,
            ..
        } => {
            let Some(path) = sk_rect(bounds).and_then(sk::PathBuilder::from_oval) else {
                return Draw::Skipped("invalid bounds");
            };
            if let Some(c) = fill {
                cv.fill_path(&path, *c);
            }
            if let Some(s) = stroke {
                cv.stroke_path(&path, s, false);
            }
            Draw::Done
        }
        Annotation::Highlight { bounds, color, .. } => {
            let Some(r) = sk_rect(bounds) else {
                return Draw::Skipped("invalid bounds");
            };
            cv.pm
                .fill_rect(r, &paint(*color), sk::Transform::identity(), None);
            Draw::Done
        }
        Annotation::Pen { points, stroke, .. } => {
            let pts: Vec<_> = points.iter().filter_map(|p| pt(*p)).collect();
            let Some(&(x0, y0)) = pts.first() else {
                return Draw::Skipped("no points");
            };
            if pts.len() == 1 {
                if let Some(w) = f(stroke.width).filter(|w| *w > 0.0)
                    && let Some(c) = sk::PathBuilder::from_circle(x0, y0, w.min(1.0e5) / 2.0)
                {
                    cv.fill_path(&c, stroke.color);
                }
                return Draw::Done;
            }
            let mut pb = sk::PathBuilder::new();
            pb.move_to(x0, y0);
            for &(x, y) in &pts[1..] {
                pb.line_to(x, y);
            }
            if let Some(path) = pb.finish() {
                cv.stroke_path(&path, stroke, true);
            }
            Draw::Done
        }
        Annotation::Redaction { bounds, method, .. } => redact(cv, bounds, *method, report),
        Annotation::Text {
            position,
            content,
            color,
            size,
            background,
            ..
        } => {
            let Some(font) = fonts.regular() else {
                if !*warned_font {
                    report
                        .warnings
                        .push("no font available: text and marker numbers skipped".into());
                    *warned_font = true;
                }
                return Draw::Silent;
            };
            let (Some((px, py)), true) = (pt(*position), size.is_finite() && *size > 0.0) else {
                return Draw::Skipped("invalid position or size");
            };
            let size = size.min(MAX_FONT_SIZE) as f32;
            let lines: Vec<&str> = content.split('\n').collect();
            let widths: Vec<f32> = lines
                .iter()
                .map(|l| text::line_width(font, size, l))
                .collect();
            if let Some(bg) = background {
                let maxw = widths.iter().cloned().fold(0.0f32, f32::max);
                let r = sk::Rect::from_xywh(
                    px - 0.2 * size,
                    py - 0.2 * size,
                    maxw + 0.4 * size,
                    lines.len() as f32 * 1.25 * size + 0.4 * size,
                );
                if let Some(r) = r {
                    cv.fill_path(&sk::PathBuilder::from_rect(r), *bg);
                }
            }
            for (i, line) in lines.iter().enumerate() {
                let baseline = py + 0.8 * size + i as f32 * 1.25 * size;
                text::draw_line(font, size, px, baseline, line, &mut |x, y, c| {
                    cv.blend(x, y, *color, c)
                });
            }
            Draw::Done
        }
        Annotation::Marker {
            position,
            number,
            color,
            radius,
            ..
        } => {
            let (Some((px, py)), Some(r)) = (pt(*position), f(*radius).filter(|r| *r > 0.0)) else {
                return Draw::Skipped("invalid position or radius");
            };
            if let Some(c) = sk::PathBuilder::from_circle(px, py, r.min(1.0e5)) {
                cv.fill_path(&c, *color);
            }
            let Some(font) = fonts.bold_or_regular() else {
                if !*warned_font {
                    report
                        .warnings
                        .push("no font available: text and marker numbers skipped".into());
                    *warned_font = true;
                }
                return Draw::Done;
            };
            let fs = (1.1 * r).min(MAX_FONT_SIZE as f32);
            let s = number.to_string();
            let w = text::line_width(font, fs, &s);
            let white = Color {
                r: 255,
                g: 255,
                b: 255,
                a: 255,
            };
            text::draw_line(
                font,
                fs,
                px - w / 2.0,
                py + 0.38 * fs,
                &s,
                &mut |x, y, c| cv.blend(x, y, white, c),
            );
            Draw::Done
        }
    }
}

/// Normalizes negative width/height so that the rectangle has positive extent.
fn normalize(bounds: &Rect) -> (f64, f64, f64, f64) {
    let (mut x, mut y, mut w, mut h) = (bounds.x, bounds.y, bounds.width, bounds.height);
    if w < 0.0 {
        x += w;
        w = -w;
    }
    if h < 0.0 {
        y += h;
        h = -h;
    }
    (x, y, w, h)
}

/// Snaps normalized bounds outward to whole pixels and clips to the image.
fn snap(
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    w: u32,
    h: u32,
) -> Option<(usize, usize, usize, usize)> {
    let x0 = x.floor().clamp(0.0, w as f64);
    let y0 = y.floor().clamp(0.0, h as f64);
    let x1 = (x + width).ceil().clamp(0.0, w as f64);
    let y1 = (y + height).ceil().clamp(0.0, h as f64);
    if x1 <= x0 || y1 <= y0 {
        return None;
    }
    Some((x0 as usize, y0 as usize, x1 as usize, y1 as usize))
}

fn redact(
    cv: &mut Canvas,
    bounds: &Rect,
    method: RedactionMethod,
    report: &mut RenderReport,
) -> Draw {
    let solid = matches!(method, RedactionMethod::Solid);
    let (x, y, bw, bh) = normalize(bounds);
    let finite = [x, y, bw, bh].iter().all(|v| v.is_finite());
    if !finite || bw <= 0.0 || bh <= 0.0 {
        if solid {
            report.redactions_verified = false;
            report
                .warnings
                .push("solid redaction has invalid or empty bounds and was not applied".into());
        }
        return Draw::Skipped("invalid bounds");
    }
    let Some((x0, y0, x1, y1)) = snap(x, y, bw, bh, cv.w, cv.h) else {
        if solid {
            report
                .warnings
                .push("redaction lies entirely outside the image".into());
        }
        return Draw::Silent;
    };
    let stride = cv.w as usize * 4;
    let data = cv.pm.data_mut();
    match method {
        RedactionMethod::Solid => {
            for y in y0..y1 {
                for px in data[y * stride + x0 * 4..y * stride + x1 * 4]
                    .as_chunks_mut::<4>()
                    .0
                {
                    px.copy_from_slice(&[0, 0, 0, 255]);
                }
            }
            let ok = (y0..y1).all(|y| {
                data[y * stride + x0 * 4..y * stride + x1 * 4]
                    .as_chunks::<4>()
                    .0
                    .iter()
                    .all(|px| *px == [0, 0, 0, 255])
            });
            if !ok {
                report.redactions_verified = false;
                report
                    .warnings
                    .push("solid redaction verification failed".into());
            }
        }
        RedactionMethod::Pixelate => {
            let side = (bounds.width.max(bounds.height) / 8.0).ceil();
            let block = (side.max(16.0) as usize).max(16);
            let mut by = y0;
            while by < y1 {
                let ey = (by + block).min(y1);
                let mut bx = x0;
                while bx < x1 {
                    let ex = (bx + block).min(x1);
                    let n = ((ex - bx) * (ey - by)) as u64;
                    let mut sum = [0u64; 4];
                    for y in by..ey {
                        for px in data[y * stride + bx * 4..y * stride + ex * 4]
                            .as_chunks::<4>()
                            .0
                        {
                            for k in 0..4 {
                                sum[k] += px[k] as u64;
                            }
                        }
                    }
                    let avg = sum.map(|s| ((s + n / 2) / n) as u8);
                    for y in by..ey {
                        for px in data[y * stride + bx * 4..y * stride + ex * 4]
                            .as_chunks_mut::<4>()
                            .0
                        {
                            px.copy_from_slice(&avg);
                        }
                    }
                    bx = ex;
                }
                by = ey;
            }
        }
    }
    Draw::Done
}
