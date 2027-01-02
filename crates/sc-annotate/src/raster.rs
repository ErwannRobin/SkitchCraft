//! CPU rasterizer built on tiny-skia (Skitch-style finish, model v3).
//!
//! Geometry rules: `docs/phase0/prototype-architecture.md`, "Geometry rules (v3)".

use crate::AnnotateError;
use crate::arrow::{arrow_centerline, arrow_outline};
use crate::draft;
use crate::emoji;
use crate::glass::{self, Outline};
use crate::icons;
use crate::magnifier::{Lens, magnifier_lens};
use crate::model::{Annotation, Color, Point, Rect, RedactionMethod, RedactionShape, StampSymbol};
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
const MAX_WIDTH: f32 = 1.0e5;
/// Upper bound on annotations per render; above it `render` errors (never skips silently).
pub const MAX_ANNOTATIONS: usize = 5000;
/// Largest shadow mask (pixels) we allocate; bigger shadows are skipped with a warning.
const SHADOW_BUDGET: u64 = 16_000_000;
/// Longest stamp label (chars) that is rendered.
const MAX_LABEL_CHARS: usize = 64;
const WHITE: Color = Color::WHITE;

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

fn round_stroke(width: f32) -> sk::Stroke {
    sk::Stroke {
        width: width.clamp(0.0, MAX_WIDTH),
        line_cap: sk::LineCap::Round,
        line_join: sk::LineJoin::Round,
        ..Default::default()
    }
}

/// One drawing primitive: a filled path, or a stroked path of the given width (round joins/caps).
#[derive(Clone)]
enum Op {
    Fill(sk::Path),
    Stroke(sk::Path, f32),
}

impl Op {
    fn draw(&self, pm: &mut sk::Pixmap, c: Color, tf: sk::Transform) {
        self.paint(pm, &paint(c), tf);
    }

    /// Erases the shape from `pm`.
    fn cut(&self, pm: &mut sk::Pixmap, tf: sk::Transform) {
        let mut p = paint(WHITE);
        p.blend_mode = sk::BlendMode::DestinationOut;
        self.paint(pm, &p, tf);
    }

    fn paint(&self, pm: &mut sk::Pixmap, paint: &sk::Paint, tf: sk::Transform) {
        match self {
            Op::Fill(p) => pm.fill_path(p, paint, sk::FillRule::Winding, tf, None),
            Op::Stroke(p, w) => pm.stroke_path(p, paint, &round_stroke(*w), tf, None),
        }
    }

    /// Bounding box of the shape after `rot`, inflated by the stroke half-width.
    fn bounds(&self, rot: sk::Transform) -> (f32, f32, f32, f32) {
        let (path, half) = match self {
            Op::Fill(p) => (p, 0.0),
            Op::Stroke(p, w) => (p, w.clamp(0.0, MAX_WIDTH) / 2.0),
        };
        let b = path.bounds();
        let (x0, y0, x1, y1) = rotated_aabb(b.left(), b.top(), b.right(), b.bottom(), rot);
        (x0 - half, y0 - half, x1 + half, y1 + half)
    }
}

/// Axis-aligned box of the rectangle `(x0, y0, x1, y1)` mapped through `tf`.
fn rotated_aabb(x0: f32, y0: f32, x1: f32, y1: f32, tf: sk::Transform) -> (f32, f32, f32, f32) {
    let mut corners = [
        sk::Point::from_xy(x0, y0),
        sk::Point::from_xy(x1, y0),
        sk::Point::from_xy(x1, y1),
        sk::Point::from_xy(x0, y1),
    ];
    tf.map_points(&mut corners);
    corners
        .iter()
        .fold((f32::MAX, f32::MAX, f32::MIN, f32::MIN), |bb, p| {
            (bb.0.min(p.x), bb.1.min(p.y), bb.2.max(p.x), bb.3.max(p.y))
        })
}

/// Rotation by `degrees` (clockwise on screen) about `(px, py)`; `None` when not finite.
fn rotation_about(degrees: f64, px: f32, py: f32) -> Option<sk::Transform> {
    if !degrees.is_finite() {
        return None;
    }
    let d = degrees.rem_euclid(360.0) as f32;
    Some(if d == 0.0 {
        sk::Transform::identity()
    } else {
        sk::Transform::from_rotate_at(d, px, py)
    })
}

/// A shape with the Skitch finish: shadow silhouette, halo, colored body.
struct Finish {
    shadow: Vec<Op>,
    halo: Vec<Op>,
    /// Halo color (own alpha); `halo` is empty when its alpha is 0.
    outline: Color,
    body: Vec<(Op, Color)>,
    /// Body alpha (0..=255).
    alpha: u8,
    /// Shadow offset `s`; blur sigma is `s / 2`.
    s: f32,
}

impl Finish {
    fn new(outline: Color, s: f32) -> Finish {
        Finish {
            shadow: vec![],
            halo: vec![],
            outline,
            body: vec![],
            alpha: 0,
            s,
        }
    }

    /// Adds a halo op; it also belongs to the shadow silhouette. Skipped without a halo.
    fn add_halo(&mut self, op: Op) {
        if self.outline.a > 0 {
            self.shadow.push(op.clone());
            self.halo.push(op);
        }
    }

    /// Adds a body op; it is part of the shadow only when there is no halo.
    fn add_body(&mut self, op: Op, color: Color) {
        if self.halo.is_empty() || matches!(op, Op::Fill(_)) {
            self.shadow.push(op.clone());
        }
        self.alpha = self.alpha.max(color.a);
        self.body.push((op, color));
    }

    /// Union of two finishes: one shadow, then all halos, then all bodies.
    fn merge(mut self, other: Finish) -> Finish {
        self.shadow.extend(other.shadow);
        self.halo.extend(other.halo);
        self.body.extend(other.body);
        self.alpha = self.alpha.max(other.alpha);
        self.s = self.s.max(other.s);
        self
    }

    /// Filled body: halo is a `2o` stroke under the fill.
    fn filled(path: sk::Path, color: Color, outline: Color, o: f32, s: f32) -> Finish {
        let mut fin = Finish::new(outline, s);
        fin.add_halo(Op::Stroke(path.clone(), 2.0 * o));
        fin.add_body(Op::Fill(path), color);
        fin
    }

    /// Stroked body: `w + 2o` halo stroke, then the color stroke; optional fill (an area and its color) first.
    fn stroked(
        path: sk::Path,
        stroke: Option<(Color, f32)>,
        fill: Option<(sk::Path, Color)>,
        outline: Color,
        o: f32,
        s: f32,
    ) -> Finish {
        let mut fin = Finish::new(outline, s);
        if let Some((area, c)) = fill {
            fin.add_body(Op::Fill(area), c);
        }
        if let Some((c, w)) = stroke {
            fin.add_halo(Op::Stroke(path.clone(), w + 2.0 * o));
            fin.add_body(Op::Stroke(path, w), c);
        }
        fin
    }
}

struct Canvas {
    pm: sk::Pixmap,
    w: u32,
    h: u32,
    /// Rotation of the annotation being drawn (identity when unrotated).
    rot: sk::Transform,
    /// Set when a cosmetic shadow was skipped for exceeding the pixel budget.
    shadow_skipped: bool,
    /// Set when a translucency layer exceeded the budget and the shape was drawn directly.
    layer_skipped: bool,
}

impl Canvas {
    fn fill_path(&mut self, path: &sk::Path, c: Color) {
        Op::Fill(path.clone()).draw(&mut self.pm, c, self.rot);
    }

    fn stroke_path(&mut self, path: &sk::Path, c: Color, width: f32) {
        if width > 0.0 {
            Op::Stroke(path.clone(), width).draw(&mut self.pm, c, self.rot);
        }
    }

    /// Shadow, then halo, then body. Translucent finishes are rendered into a layer
    /// limited to the annotation bounds (opaque body, halo at its own alpha) and
    /// composited at the body alpha.
    fn finish(&mut self, fin: &Finish) {
        if fin.alpha == 0 {
            if !fin.halo.is_empty() {
                self.hollow(fin);
            }
            return;
        }
        self.shadow(fin);
        let rot = self.rot;
        let layer_box = if fin.alpha == 255 {
            None
        } else {
            let Some(b) = self.bbox(fin, 0.0, 0.0) else {
                return;
            };
            if (b.2 - b.0) as u64 * (b.3 - b.1) as u64 > SHADOW_BUDGET {
                self.layer_skipped = true;
                None
            } else {
                Some(b)
            }
        };
        let Some((x0, y0, x1, y1)) = layer_box else {
            for op in &fin.halo {
                op.draw(&mut self.pm, fin.outline, rot);
            }
            for (op, c) in &fin.body {
                op.draw(&mut self.pm, *c, rot);
            }
            return;
        };
        let Some(mut layer) = sk::Pixmap::new(x1 - x0, y1 - y0) else {
            return;
        };
        let tf = sk::Transform::from_translate(-(x0 as f32), -(y0 as f32)).pre_concat(rot);
        for op in &fin.halo {
            op.draw(&mut layer, fin.outline, tf);
        }
        for (op, c) in &fin.body {
            let rel = (c.a as u32 * 255 + fin.alpha as u32 / 2) / fin.alpha as u32;
            op.draw(
                &mut layer,
                Color {
                    a: rel.min(255) as u8,
                    ..*c
                },
                tf,
            );
        }
        let pp = sk::PixmapPaint {
            opacity: fin.alpha as f32 / 255.0,
            ..sk::PixmapPaint::default()
        };
        self.pm.draw_pixmap(
            x0 as i32,
            y0 as i32,
            layer.as_ref(),
            &pp,
            sk::Transform::identity(),
            None,
        );
    }

    /// [`Canvas::finish`]; with a `grain`, drawn in chalk: border, body and shadow are thinned by the tile, and what was
    /// under them shows through its gaps.
    fn finish_with(&mut self, fin: &Finish, grain: Option<draft::Grain>) {
        let s = fin.s.clamp(0.0, MAX_WIDTH);
        let (Some(grain), Some((x0, y0, x1, y1))) = (grain, self.bbox(fin, 3.0 * s + 1.0, s))
        else {
            return self.finish(fin);
        };
        let (w, h) = ((x1 - x0) as usize, (y1 - y0) as usize);
        let Some(keep) = self.chalk(&grain, (x0, y0), (x1 - x0, y1 - y0)) else {
            return self.finish(fin);
        };
        let least = (grain.least * 255.0).round() as u32;
        let stride = self.w as usize * 4;
        let start = y0 as usize * stride + x0 as usize * 4;
        let before: Vec<u8> = (0..h)
            .flat_map(|y| &self.pm.data()[start + y * stride..][..w * 4])
            .copied()
            .collect();
        self.finish(fin);
        let data = self.pm.data_mut();
        for y in 0..h {
            let row = &mut data[start + y * stride..][..w * 4];
            let old = &before[y * w * 4..][..w * 4];
            let kept = &keep.data()[y * w * 4..][..w * 4];
            for ((d, o), k) in row
                .as_chunks_mut::<4>()
                .0
                .iter_mut()
                .zip(old.as_chunks::<4>().0)
                .zip(kept.as_chunks::<4>().0)
            {
                let k = least + (u32::from(k[3]) * (255 - least) + 127) / 255;
                for (d, o) in d.iter_mut().zip(o) {
                    *d = ((u32::from(*d) * k + u32::from(*o) * (255 - k) + 127) / 255) as u8;
                }
            }
        }
    }

    /// The chalk tile laid over the part of the canvas at `at`, of size `(w, h)`: its alpha is what stays of a drawing.
    fn chalk(
        &self,
        grain: &draft::Grain,
        at: (u32, u32),
        (w, h): (u32, u32),
    ) -> Option<sk::Pixmap> {
        static TILE: std::sync::OnceLock<Option<sk::Pixmap>> = std::sync::OnceLock::new();
        let tile = TILE
            .get_or_init(|| sk::Pixmap::decode_png(draft::CHALK).ok())
            .as_ref()?;
        let (ax, ay) = pt(grain.anchor)?;
        let k = f(grain.scale)?;
        let tf = sk::Transform::from_translate(-(at.0 as f32), -(at.1 as f32))
            .pre_concat(self.rot)
            .pre_translate(ax, ay)
            .pre_scale(k, k)
            .pre_translate(-(grain.shift.0 as f32), -(grain.shift.1 as f32));
        let paint = sk::Paint {
            shader: sk::Pattern::new(
                tile.as_ref(),
                sk::SpreadMode::Repeat,
                sk::FilterQuality::Bilinear,
                1.0,
                tf,
            ),
            anti_alias: false,
            ..sk::Paint::default()
        };
        let mut out = sk::Pixmap::new(w, h)?;
        let all = sk::Rect::from_xywh(0.0, 0.0, w as f32, h as f32)?;
        out.fill_rect(all, &paint, sk::Transform::identity(), None);
        Some(out)
    }

    /// Transparent body: the halo alone, with the body cut out of it, over its own shadow.
    fn hollow(&mut self, fin: &Finish) {
        let s = fin.s.clamp(0.0, MAX_WIDTH);
        let rot = self.rot;
        let paint_ring = |pm: &mut sk::Pixmap, c: Color, tf: sk::Transform| {
            for op in &fin.halo {
                op.draw(pm, c, tf);
            }
            for (op, _) in &fin.body {
                op.cut(pm, tf);
            }
        };
        if let Some(region) = self.bbox(fin, 3.0 * s, s) {
            let tf = sk::Transform::from_translate(-(region.0 as f32), -(region.1 as f32) + s)
                .pre_concat(rot);
            let black = Color {
                r: 0,
                g: 0,
                b: 0,
                a: 255,
            };
            self.shadow_with(region, s, 255, |mask| paint_ring(mask, black, tf));
        }
        let Some((x0, y0, x1, y1)) = self.bbox(fin, 0.0, 0.0) else {
            return;
        };
        // no budget here: the ring cannot be drawn without its layer, which is never larger than the canvas
        let Some(mut layer) = sk::Pixmap::new(x1 - x0, y1 - y0) else {
            return;
        };
        let tf = sk::Transform::from_translate(-(x0 as f32), -(y0 as f32)).pre_concat(rot);
        paint_ring(&mut layer, fin.outline, tf);
        self.pm.draw_pixmap(
            x0 as i32,
            y0 as i32,
            layer.as_ref(),
            &sk::PixmapPaint::default(),
            sk::Transform::identity(),
            None,
        );
    }

    /// Integer bounds of the (rotated) finish silhouettes, padded by `pad` and shifted
    /// down by `dy`, clipped to the canvas.
    fn bbox(&self, fin: &Finish, pad: f32, dy: f32) -> Option<(u32, u32, u32, u32)> {
        let mut bb = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
        for op in &fin.shadow {
            let b = op.bounds(self.rot);
            bb = (bb.0.min(b.0), bb.1.min(b.1), bb.2.max(b.2), bb.3.max(b.3));
        }
        self.clip_box(bb, pad, dy)
    }

    /// Pads `bb` by `pad`, extends it down by `dy` and clips it to the canvas.
    fn clip_box(
        &self,
        bb: (f32, f32, f32, f32),
        pad: f32,
        dy: f32,
    ) -> Option<(u32, u32, u32, u32)> {
        let x0 = ((bb.0 - pad).floor() as f64).clamp(0.0, self.w as f64) as u32;
        let y0 = ((bb.1 - pad).floor() as f64).clamp(0.0, self.h as f64) as u32;
        let x1 = ((bb.2 + pad).ceil() as f64).clamp(0.0, self.w as f64) as u32;
        let y1 = ((bb.3 + pad + dy).ceil() as f64).clamp(0.0, self.h as f64) as u32;
        (x1 > x0 && y1 > y0).then_some((x0, y0, x1, y1))
    }

    /// Soft drop shadow of the rotated silhouette: black at 0.35 x alpha, offset (0, s)
    /// in document axes, blurred with three box passes (sigma = s/2) inside the bounds
    /// padded by 3s.
    fn shadow(&mut self, fin: &Finish) {
        if fin.shadow.is_empty() || fin.alpha == 0 {
            return;
        }
        let s = fin.s.clamp(0.0, MAX_WIDTH);
        let Some(region) = self.bbox(fin, 3.0 * s, s) else {
            return;
        };
        let (x0, y0, ..) = region;
        let tf = sk::Transform::from_translate(-(x0 as f32), -(y0 as f32) + s).pre_concat(self.rot);
        let black = Color {
            r: 0,
            g: 0,
            b: 0,
            a: 255,
        };
        self.shadow_with(region, s, fin.alpha, |mask| {
            for op in &fin.shadow {
                op.draw(mask, black, tf);
            }
        });
    }

    /// Blurs the alpha drawn by `paint_mask` into a mask covering `region` and darkens
    /// the canvas with it. Skipped (and flagged) when the mask exceeds the budget.
    fn shadow_with(
        &mut self,
        region: (u32, u32, u32, u32),
        s: f32,
        alpha: u8,
        paint_mask: impl FnOnce(&mut sk::Pixmap),
    ) {
        let (x0, y0, x1, y1) = region;
        let (mw, mh) = (x1 - x0, y1 - y0);
        if mw as u64 * mh as u64 > SHADOW_BUDGET {
            self.shadow_skipped = true;
            return;
        }
        let Some(mut mask) = sk::Pixmap::new(mw, mh) else {
            return;
        };
        paint_mask(&mut mask);
        let mut alpha_mask: Vec<u8> = mask
            .data()
            .as_chunks::<4>()
            .0
            .iter()
            .map(|p| p[3])
            .collect();
        blur_alpha(&mut alpha_mask, mw as usize, mh as usize, s as f64 / 2.0);
        let k = 0.35 * alpha as f32 / 255.0 / 255.0;
        let stride = self.w as usize * 4;
        let data = self.pm.data_mut();
        for y in 0..mh as usize {
            let row = (y0 as usize + y) * stride + x0 as usize * 4;
            for x in 0..mw as usize {
                let m = alpha_mask[y * mw as usize + x];
                if m == 0 {
                    continue;
                }
                let a = m as f32 * k;
                let d = &mut data[row + x * 4..row + x * 4 + 4];
                for v in d.iter_mut().take(3) {
                    *v = (*v as f32 * (1.0 - a)).round() as u8;
                }
                d[3] = (a * 255.0 + d[3] as f32 * (1.0 - a)).round().min(255.0) as u8;
            }
        }
    }
}

/// Approximates a Gaussian blur of `sigma` on an alpha mask with three box passes.
fn blur_alpha(a: &mut [u8], w: usize, h: usize, sigma: f64) {
    if sigma < 0.3 || w == 0 || h == 0 {
        return;
    }
    // Box sizes per "Fast Gaussian Blur" (n = 3).
    let n = 3.0;
    let ideal = (12.0 * sigma * sigma / n + 1.0).sqrt();
    let mut wl = ideal.floor() as i64;
    if wl % 2 == 0 {
        wl -= 1;
    }
    let wl = wl.max(1);
    let wu = wl + 2;
    let m = ((12.0 * sigma * sigma - n * (wl * wl) as f64 - 4.0 * n * wl as f64 - 3.0 * n)
        / (-4.0 * wl as f64 - 4.0))
        .round() as i64;
    let mut line = vec![0u8; w.max(h)];
    for i in 0..3 {
        let size = if i < m { wl } else { wu } as usize;
        let r = size / 2;
        if r == 0 {
            continue;
        }
        for y in 0..h {
            box_line(&mut a[y * w..(y + 1) * w], &mut line[..w], r);
        }
        let mut col = vec![0u8; h];
        for x in 0..w {
            for y in 0..h {
                col[y] = a[y * w + x];
            }
            box_line(&mut col, &mut line[..h], r);
            for y in 0..h {
                a[y * w + x] = col[y];
            }
        }
    }
}

/// 1-D box blur with radius `r`, treating pixels outside the line as 0.
fn box_line(v: &mut [u8], tmp: &mut [u8], r: usize) {
    let n = v.len();
    let div = (2 * r + 1) as u32;
    let mut sum: u32 = v.iter().take(r.min(n)).map(|x| *x as u32).sum();
    for i in 0..n {
        if i + r < n {
            sum += v[i + r] as u32;
        }
        if i > r {
            sum -= v[i - r - 1] as u32;
        }
        tmp[i] = ((sum + div / 2) / div) as u8;
    }
    v.copy_from_slice(tmp);
}

/// Rounded rectangle path; radius is clamped to half the shorter side.
fn rrect(x: f32, y: f32, w: f32, h: f32, radius: f32) -> Option<sk::Path> {
    let r = radius.min(w / 2.0).min(h / 2.0).max(0.0);
    if r <= 0.0 {
        return Some(sk::PathBuilder::from_rect(sk::Rect::from_xywh(x, y, w, h)?));
    }
    let k = r * 0.552_284_8;
    let (x1, y1) = (x + w, y + h);
    let mut pb = sk::PathBuilder::new();
    pb.move_to(x + r, y);
    pb.line_to(x1 - r, y);
    pb.cubic_to(x1 - r + k, y, x1, y + r - k, x1, y + r);
    pb.line_to(x1, y1 - r);
    pb.cubic_to(x1, y1 - r + k, x1 - r + k, y1, x1 - r, y1);
    pb.line_to(x + r, y1);
    pb.cubic_to(x + r - k, y1, x, y1 - r + k, x, y1 - r);
    pb.line_to(x, y + r);
    pb.cubic_to(x, y + r - k, x + r - k, y, x + r, y);
    pb.close();
    pb.finish()
}

fn poly(points: &[(f32, f32)], close: bool) -> Option<sk::Path> {
    let mut pb = sk::PathBuilder::new();
    pb.move_to(points.first()?.0, points.first()?.1);
    for p in &points[1..] {
        pb.line_to(p.0, p.1);
    }
    if close {
        pb.close();
    }
    pb.finish()
}

/// `lines` as one path (every line open or closed); `None` when a point is not finite.
fn polys<L: AsRef<[Point]>>(lines: &[L], close: bool) -> Option<sk::Path> {
    let mut pb = sk::PathBuilder::new();
    for line in lines {
        let pts: Option<Vec<_>> = line.as_ref().iter().map(|p| pt(*p)).collect();
        pb.push_path(&poly(&pts?, close)?);
    }
    pb.finish()
}

/// Renders `annotations` onto `pixels` (RGBA8, straight alpha, tightly packed,
/// modified in place).
///
/// Pass 0 draws the image layers (array order), which are part of the picture; pass 1 applies every pixelate, blur and erase and then
/// every solid redaction (array order each) and then verifies every solid one; pass 2 draws all other annotations in
/// array order, so a redaction never alters an annotation. The spotlights share one dim layer, drawn in pass 2 just under
/// the first of them ([`dim_layer_at`]): it darkens what was drawn before it, once, with a hole for every spotlight.
/// With an empty [`FontSet`], text and marker numbers are skipped with a warning. Invalid
/// geometry (NaN, negative sizes, ...) is skipped with a warning, never a panic.
/// A shape with a `magnify` zoom shows the canvas as it is when its turn comes in pass 2: the picture after the
/// redactions and the annotations before it in the array, so it never shows what a redaction hides.
/// Note: converting through premultiplied alpha may change RGB of pixels whose
/// alpha is below 255.
pub fn render(
    width: u32,
    height: u32,
    pixels: &mut [u8],
    annotations: &[Annotation],
    fonts: &FontSet,
) -> Result<RenderReport, AnnotateError> {
    render_impl(width, height, pixels, annotations, fonts, None)
}

/// [`render`] on a layer that lies over the picture `below` (RGBA8, straight alpha, same size): `pixels` gets the
/// annotations only, and `below` is never changed. A magnifier shows `below` with the layer so far over it, so
/// `pixels` laid over `below` gives what [`render`] draws on `below` itself. Redactions apply to the layer alone:
/// burn them into `below` first.
pub fn render_over(
    width: u32,
    height: u32,
    below: &[u8],
    pixels: &mut [u8],
    annotations: &[Annotation],
    fonts: &FontSet,
) -> Result<RenderReport, AnnotateError> {
    render_impl(width, height, pixels, annotations, fonts, Some(below))
}

fn render_impl(
    width: u32,
    height: u32,
    pixels: &mut [u8],
    annotations: &[Annotation],
    fonts: &FontSet,
    below: Option<&[u8]>,
) -> Result<RenderReport, AnnotateError> {
    if annotations.len() > MAX_ANNOTATIONS {
        return Err(AnnotateError::TooManyAnnotations {
            count: annotations.len(),
            max: MAX_ANNOTATIONS,
        });
    }
    let expected = (width as usize)
        .checked_mul(height as usize)
        .and_then(|n| n.checked_mul(4));
    for len in [Some(pixels.len()), below.map(<[u8]>::len)] {
        if len.is_some_and(|len| expected != Some(len)) {
            return Err(AnnotateError::BadBuffer {
                width,
                height,
                expected: expected.unwrap_or(usize::MAX),
                actual: len.unwrap_or(0),
            });
        }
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
        rot: sk::Transform::identity(),
        shadow_skipped: false,
        layer_skipped: false,
    };
    let mut warned_font = false;
    let mut solid = Vec::new();
    // Image layers are part of the picture: drawn first, so redactions apply on top of them.
    for a in annotations {
        if matches!(a, Annotation::Image { .. }) {
            draw_one(&mut cv, a, fonts, &mut report, &mut warned_font);
        }
    }
    // Pixelate, blur and erase first, then solid, so a solid redaction always wins where they overlap.
    for pass_solid in [false, true] {
        for a in annotations {
            let Annotation::Redaction {
                id,
                bounds,
                method,
                shape,
            } = a
            else {
                continue;
            };
            if matches!(method, RedactionMethod::Solid) != pass_solid {
                continue;
            }
            let round = matches!(shape, RedactionShape::Ellipse);
            let outcome = redact(&mut cv, bounds, *method, round, &mut report, &mut solid);
            record(&mut report, id, outcome);
        }
    }
    verify_solid(&cv, &solid, &mut report);
    let dim_at = dim_layer_at(annotations);
    for (i, a) in annotations.iter().enumerate() {
        if matches!(a, Annotation::Redaction { .. } | Annotation::Image { .. }) {
            continue;
        }
        if dim_at == Some(i)
            && let Some(dim) = spotlight_of(a)
            && !dim_layer(&mut cv, annotations, dim)
        {
            report
                .warnings
                .push(format!("{}: spotlight skipped (too large)", a.id()));
        }
        if let Some((lens, path, tf)) = lens_of(a) {
            magnify(&mut cv, a, &lens, &path, tf, below);
        }
        draw_one(&mut cv, a, fonts, &mut report, &mut warned_font);
    }
    for (dst, src) in pixels.as_chunks_mut::<4>().0.iter_mut().zip(cv.pm.pixels()) {
        let c = src.demultiply();
        dst.copy_from_slice(&[c.red(), c.green(), c.blue(), c.alpha()]);
    }
    Ok(report)
}

/// The dim strength of a shape that is a spotlight.
fn spotlight_of(a: &Annotation) -> Option<f64> {
    match a {
        Annotation::Rect { spotlight, .. }
        | Annotation::Ellipse { spotlight, .. }
        | Annotation::Triangle { spotlight, .. } => *spotlight,
        _ => None,
    }
}

/// Index of the spotlight the dim layer of `annotations` is drawn at and takes its strength from: the first shape with
/// a spotlight that can be drawn. One with bounds, a rotation or a strength that are not finite, or with a negative
/// size, counts for nothing. `None`: the picture has no dim layer.
///
/// The app follows the same rule on screen (`app/src/annotate/spotlight.ts`, `dimLayer`).
pub fn dim_layer_at(annotations: &[Annotation]) -> Option<usize> {
    annotations.iter().position(|a| spotlight_hole(a).is_some())
}

/// The bright area of a spotlight: its outline (`None` when the area is empty: nothing stays bright) and its rotation.
/// `None` when `a` is no spotlight, or one that cannot be drawn.
fn spotlight_hole(a: &Annotation) -> Option<(Option<sk::Path>, sk::Transform)> {
    spotlight_of(a).filter(|dim| dim.is_finite())?;
    shape_area(a)
}

/// The area of a rectangle, an ellipse or a triangle: its outline (`None` when it is empty) and its rotation. `None` for another
/// kind, or when it cannot be drawn.
fn shape_area(a: &Annotation) -> Option<(Option<sk::Path>, sk::Transform)> {
    enum Area {
        Rect(f64),
        Ellipse,
        Triangle(f64),
    }
    let (bounds, rotation, area) = match a {
        Annotation::Rect {
            bounds,
            rotation,
            corner_radius,
            ..
        } => (bounds, rotation, Area::Rect(*corner_radius)),
        Annotation::Ellipse {
            bounds, rotation, ..
        } => (bounds, rotation, Area::Ellipse),
        Annotation::Triangle {
            bounds,
            rotation,
            apex,
            ..
        } => (bounds, rotation, Area::Triangle(*apex)),
        _ => return None,
    };
    let r = sk_rect(bounds)?;
    let (cx, cy) = rect_center(&r);
    let tf = rotation_about(*rotation, cx, cy)?;
    let path = if r.width() <= 0.0 || r.height() <= 0.0 {
        None
    } else {
        match area {
            Area::Rect(radius) => {
                let radius = f(radius).unwrap_or(0.0).max(0.0);
                rrect(r.x(), r.y(), r.width(), r.height(), radius)
            }
            Area::Ellipse => sk::PathBuilder::from_oval(r),
            Area::Triangle(apex) => {
                let pts: Vec<_> = triangle_points(bounds, apex)
                    .iter()
                    .filter_map(|p| pt(*p))
                    .collect();
                poly(&pts, true)
            }
        }
    };
    Some((path, tf))
}

/// The dim layer of the spotlights: black at opacity `dim` (0..=1) over the whole canvas, except in the bright area
/// of every spotlight of `annotations`. One layer whatever the number of spotlights: nothing is darkened twice.
/// False when the canvas is too large for it.
fn dim_layer(cv: &mut Canvas, annotations: &[Annotation], dim: f64) -> bool {
    let Some(mut holes) = sk::Mask::new(cv.w, cv.h) else {
        return false;
    };
    for a in annotations {
        if let Some((Some(path), tf)) = spotlight_hole(a) {
            holes.fill_path(&path, sk::FillRule::Winding, true, tf);
        }
    }
    let dim = dim.clamp(0.0, 1.0) as f32;
    for (px, hole) in cv.pm.pixels_mut().iter_mut().zip(holes.data()) {
        // black over the pixel at opacity k, in premultiplied alpha
        let k = dim * f32::from(255 - *hole) / 255.0;
        if k <= 0.0 {
            continue;
        }
        let keep = 1.0 - k;
        let ch = |v: u8| (f32::from(v) * keep).round() as u8;
        let alpha = (f32::from(px.alpha()) * keep + 255.0 * k)
            .round()
            .min(255.0) as u8;
        let (r, g, b) = (ch(px.red()), ch(px.green()), ch(px.blue()));
        if let Some(c) =
            sk::PremultipliedColorU8::from_rgba(r.min(alpha), g.min(alpha), b.min(alpha), alpha)
        {
            *px = c;
        }
    }
    true
}

/// The pixels a magnifier enlarges, copied before any of them is drawn over:
/// the canvas over the area of the source, one pixel wider on each side for the interpolation, cut to the picture.
/// Premultiplied alpha, 8 bits a channel (4 bytes a pixel, as the canvas itself: a source over a whole large
/// capture costs one more copy of it, not four). Only that area is copied, whatever the size of the picture.
struct Patch {
    x0: usize,
    y0: usize,
    w: usize,
    h: usize,
    px: Vec<[u8; 4]>,
}

impl Patch {
    /// `None` when the source lies wholly outside the picture.
    fn copy(cv: &Canvas, below: Option<&[u8]>, source: &Rect) -> Option<Patch> {
        let edge = |v: f64, max: u32| v.clamp(0.0, f64::from(max)) as usize;
        let x0 = edge(source.x.floor() - 1.0, cv.w);
        let y0 = edge(source.y.floor() - 1.0, cv.h);
        let x1 = edge((source.x + source.width).ceil() + 1.0, cv.w);
        let y1 = edge((source.y + source.height).ceil() + 1.0, cv.h);
        if x1 <= x0 || y1 <= y0 {
            return None;
        }
        let (w, h, stride) = (x1 - x0, y1 - y0, cv.w as usize);
        let top = cv.pm.pixels();
        let mut px = Vec::with_capacity(w * h);
        for y in y0..y1 {
            for x in x0..x1 {
                let t = top[y * stride + x];
                let mut p = [t.red(), t.green(), t.blue(), t.alpha()];
                // on a layer: the picture below shows wherever the layer does not cover it
                if let Some(b) = below.and_then(|b| b.get((y * stride + x) * 4..)) {
                    let mut over = p.map(f32::from);
                    let (through, alpha) = (1.0 - over[3] / 255.0, f32::from(b[3]) / 255.0);
                    for (v, under) in over.iter_mut().zip(b).take(3) {
                        *v += f32::from(*under) * alpha * through;
                    }
                    over[3] += f32::from(b[3]) * through;
                    p = over.map(|v| v.round().clamp(0.0, 255.0) as u8);
                }
                px.push(p);
            }
        }
        Some(Patch { x0, y0, w, h, px })
    }

    /// The pixel at `(x, y)` of the picture (the nearest one of the patch when outside it).
    fn at(&self, x: usize, y: usize) -> [f32; 4] {
        let x = x.clamp(self.x0, self.x0 + self.w - 1) - self.x0;
        let y = y.clamp(self.y0, self.y0 + self.h - 1) - self.y0;
        self.px[y * self.w + x].map(f32::from)
    }

    /// The color at the point `(u, v)` of the picture, between the centers of the four pixels around it.
    fn sample(&self, u: f64, v: f64, w: u32, h: u32) -> [f32; 4] {
        let fx = (u - 0.5).clamp(0.0, f64::from(w - 1));
        let fy = (v - 0.5).clamp(0.0, f64::from(h - 1));
        let (ix, iy) = (fx.floor() as usize, fy.floor() as usize);
        let (tx, ty) = ((fx - fx.floor()) as f32, (fy - fy.floor()) as f32);
        let (a, b) = (self.at(ix, iy), self.at(ix + 1, iy));
        let (c, d) = (self.at(ix, iy + 1), self.at(ix + 1, iy + 1));
        std::array::from_fn(|i| {
            let top = a[i] + (b[i] - a[i]) * tx;
            let bottom = c[i] + (d[i] - c[i]) * tx;
            top + (bottom - top) * ty
        })
    }
}

/// What a shape with a `magnify` zoom enlarges, its outline and its rotation. `None` when `a` is no magnifier, or one
/// that cannot be drawn.
fn lens_of(a: &Annotation) -> Option<(Lens, sk::Path, sk::Transform)> {
    let (Annotation::Rect {
        bounds,
        rotation,
        magnify,
        ..
    }
    | Annotation::Ellipse {
        bounds,
        rotation,
        magnify,
        ..
    }) = a
    else {
        return None;
    };
    let lens = magnifier_lens(bounds, *rotation, (*magnify)?)?;
    let (path, tf) = shape_area(a)?;
    Some((lens, path?, tf))
}

/// Fills a shape (`path` turned by `tf`) with what is behind it, enlarged: each of its pixels takes the color of the
/// point of the picture it shows ([`Lens::source_point`]), smoothly between the pixels around that point. A point outside
/// the picture shows nothing: what is there stays. `below`: the picture under the layer being drawn ([`render_over`]).
/// With `castShadow` its shadow is drawn under it, after the pixels to enlarge are copied: it never shows its own shadow.
/// With `glass` the light on the glass is drawn over it.
fn magnify(
    cv: &mut Canvas,
    a: &Annotation,
    lens: &Lens,
    path: &sk::Path,
    tf: sk::Transform,
    below: Option<&[u8]>,
) {
    let patch = Patch::copy(cv, below, &lens.source);
    let (Annotation::Rect {
        bounds,
        stroke,
        rotation,
        glass,
        cast_shadow,
        ..
    }
    | Annotation::Ellipse {
        bounds,
        stroke,
        rotation,
        glass,
        cast_shadow,
        ..
    }) = a
    else {
        return;
    };
    let line = stroke
        .and_then(|s| f(s.width))
        .map_or(0.0, |w| w.clamp(0.0, MAX_WIDTH));
    if *cast_shadow {
        cast_shadow_of(cv, bounds, lens, path, tf, line);
    }
    if let Some(patch) = patch {
        enlarge(cv, &patch, lens, path, tf);
    }
    if *glass {
        let radius = match a {
            Annotation::Rect { corner_radius, .. } => {
                Some(*corner_radius).filter(|r| r.is_finite()).or(Some(0.0))
            }
            _ => None,
        };
        let layers = glass::glass_layers(bounds, radius, *rotation, f64::from(line));
        draw_glass(cv, &layers, lens, tf);
    }
}

/// The soft shadow of a magnifier, `line` being the width of its outline: black, moved away from the light and blurred.
/// The mask is made small when the blur is large (nothing of it can be seen then), so a shadow is never skipped.
fn cast_shadow_of(
    cv: &mut Canvas,
    bounds: &Rect,
    lens: &Lens,
    path: &sk::Path,
    tf: sk::Transform,
    line: f32,
) {
    let s = glass::cast_shadow(bounds);
    let (a, blur) = (&lens.area, s.blur as f32);
    let bb = (
        (a.x + s.dx) as f32,
        (a.y + s.dy) as f32,
        (a.x + a.width + s.dx) as f32,
        (a.y + a.height + s.dy) as f32,
    );
    let Some((x0, y0, x1, y1)) = cv.clip_box(bb, line + 3.0 * blur + 1.0, 0.0) else {
        return;
    };
    // a margin outside the canvas, so the blur sees what is just past its edge
    let margin = (3.0 * blur).ceil();
    let k = (8.0 / blur).min(1.0);
    let side = |from: u32, to: u32| (((to - from) as f32 + 2.0 * margin) * k).ceil() as u32 + 1;
    let (mw, mh) = (side(x0, x1), side(y0, y1));
    let Some(mut mask) = sk::Pixmap::new(mw, mh) else {
        return;
    };
    let to_mask = sk::Transform::from_translate(
        s.dx as f32 - x0 as f32 + margin,
        s.dy as f32 - y0 as f32 + margin,
    )
    .post_scale(k, k)
    .pre_concat(tf);
    Op::Fill(path.clone()).draw(&mut mask, WHITE, to_mask);
    if line > 0.0 {
        Op::Stroke(path.clone(), line).draw(&mut mask, WHITE, to_mask);
    }
    let mut soft: Vec<u8> = mask.pixels().iter().map(|p| p.alpha()).collect();
    let (mw, mh) = (mw as usize, mh as usize);
    blur_alpha(&mut soft, mw, mh, f64::from(blur * k));
    let at = |x: usize, y: usize| f32::from(soft[y.min(mh - 1) * mw + x.min(mw - 1)]);
    let place = |v: u32, from: u32| {
        let p = (((v - from) as f32 + 0.5 + margin) * k - 0.5).max(0.0);
        (p as usize, p.fract())
    };
    let stride = cv.w as usize;
    let pixels = cv.pm.pixels_mut();
    for y in y0..y1 {
        let (my, ty) = place(y, y0);
        for x in x0..x1 {
            let (mx, tx) = place(x, x0);
            let top = at(mx, my) + (at(mx + 1, my) - at(mx, my)) * tx;
            let bottom = at(mx, my + 1) + (at(mx + 1, my + 1) - at(mx, my + 1)) * tx;
            let shade = (top + (bottom - top) * ty) / 255.0 * glass::SHADOW_ALPHA as f32;
            if shade > 0.0 {
                darken(&mut pixels[y as usize * stride + x as usize], shade);
            }
        }
    }
}

/// Black over a pixel at opacity `k` (0..=1).
fn darken(px: &mut sk::PremultipliedColorU8, k: f32) {
    let keep = 1.0 - k;
    let ch = |v: u8| (f32::from(v) * keep).round() as u8;
    let alpha = (f32::from(px.alpha()) * keep + 255.0 * k)
        .round()
        .clamp(0.0, 255.0) as u8;
    let (r, g, b) = (ch(px.red()), ch(px.green()), ch(px.blue()));
    if let Some(c) =
        sk::PremultipliedColorU8::from_rgba(r.min(alpha), g.min(alpha), b.min(alpha), alpha)
    {
        *px = c;
    }
}

/// The light on a magnifier ([`glass::glass_layers`]), turned with the shape by `tf`.
fn draw_glass(cv: &mut Canvas, layers: &[glass::GlassLayer], lens: &Lens, tf: sk::Transform) {
    let b = &lens.area;
    let bb = (
        b.x as f32,
        b.y as f32,
        (b.x + b.width) as f32,
        (b.y + b.height) as f32,
    );
    let Some((x0, y0, x1, y1)) = cv.clip_box(bb, 1.0, 0.0) else {
        return;
    };
    let Some(mut light) = sk::Pixmap::new(x1 - x0, y1 - y0) else {
        return;
    };
    let tf = sk::Transform::from_translate(-(x0 as f32), -(y0 as f32)).pre_concat(tf);
    let point = |p: &Point| sk::Point::from_xy(p.x as f32, p.y as f32);
    // the layers with a clip share the same one
    let mut cut: Option<(&Outline, sk::Mask)> = None;
    for layer in layers {
        let mut all = sk::PathBuilder::new();
        for o in &layer.paths {
            if let Some(p) = outline_path(o) {
                all.push_path(&p);
            }
        }
        let tone = if layer.white { 1.0 } else { 0.0 };
        let stops = layer.stops.iter().map(|(at, alpha)| {
            let color = sk::Color::from_rgba(tone, tone, tone, *alpha as f32);
            sk::GradientStop::new(*at as f32, color.unwrap_or(sk::Color::TRANSPARENT))
        });
        let shader = sk::LinearGradient::new(
            point(&layer.from),
            point(&layer.to),
            stops.collect(),
            sk::SpreadMode::Pad,
            sk::Transform::identity(),
        );
        let (Some(all), Some(shader)) = (all.finish(), shader) else {
            continue;
        };
        if let Some(clip) = &layer.clip
            && cut.as_ref().is_none_or(|(c, _)| *c != clip)
        {
            let (Some(path), Some(mut mask)) =
                (outline_path(clip), sk::Mask::new(x1 - x0, y1 - y0))
            else {
                continue;
            };
            mask.fill_path(&path, sk::FillRule::Winding, true, tf);
            cut = Some((clip, mask));
        }
        let mask = cut.as_ref().filter(|_| layer.clip.is_some()).map(|c| &c.1);
        let paint = sk::Paint {
            shader,
            anti_alias: true,
            ..Default::default()
        };
        light.fill_path(&all, &paint, sk::FillRule::EvenOdd, tf, mask);
    }
    cv.pm.draw_pixmap(
        x0 as i32,
        y0 as i32,
        light.as_ref(),
        &sk::PixmapPaint::default(),
        sk::Transform::identity(),
        None,
    );
}

/// An outline of the glass as a path (`None` when it has no area).
fn outline_path(o: &Outline) -> Option<sk::Path> {
    let v = |v: &f64| *v as f32;
    match o {
        Outline::Rect {
            x,
            y,
            width,
            height,
            radius,
        } if *width > 0.0 && *height > 0.0 => rrect(v(x), v(y), v(width), v(height), v(radius)),
        Outline::Ellipse {
            x,
            y,
            width,
            height,
        } if *width > 0.0 && *height > 0.0 => {
            sk::PathBuilder::from_oval(sk::Rect::from_xywh(v(x), v(y), v(width), v(height))?)
        }
        Outline::Poly { points } => {
            let points: Vec<_> = points.iter().map(|p| (v(&p.x), v(&p.y))).collect();
            poly(&points, true)
        }
        _ => None,
    }
}

/// The enlarged pixels of a magnifier (`patch`, copied from the area of its source), cut to its shape.
fn enlarge(cv: &mut Canvas, patch: &Patch, lens: &Lens, path: &sk::Path, tf: sk::Transform) {
    let b = &lens.area;
    let bb = (
        b.x as f32,
        b.y as f32,
        (b.x + b.width) as f32,
        (b.y + b.height) as f32,
    );
    let Some((x0, y0, x1, y1)) = cv.clip_box(bb, 1.0, 0.0) else {
        return;
    };
    let Some(mut cover) = sk::Mask::new(x1 - x0, y1 - y0) else {
        return;
    };
    let shift = sk::Transform::from_translate(-(x0 as f32), -(y0 as f32));
    cover.fill_path(path, sk::FillRule::Winding, true, shift.pre_concat(tf));
    let (w, h, stride) = (f64::from(cv.w), f64::from(cv.h), cv.w as usize);
    let row_len = (x1 - x0) as usize;
    let pixels = cv.pm.pixels_mut();
    for (row, y) in cover.data().chunks(row_len).zip(y0 as usize..) {
        for (k, x) in row.iter().zip(x0 as usize..) {
            if *k == 0 {
                continue;
            }
            let at = lens.source_point(Point {
                x: x as f64 + 0.5,
                y: y as f64 + 0.5,
            });
            if at.x < 0.0 || at.y < 0.0 || at.x >= w || at.y >= h {
                continue;
            }
            let src = patch.sample(at.x, at.y, cv.w, cv.h);
            let (k, through) = (f32::from(*k) / 255.0, src[3] / 255.0);
            let px = &mut pixels[y * stride + x];
            let dst = [px.red(), px.green(), px.blue(), px.alpha()].map(f32::from);
            let out: [u8; 4] = std::array::from_fn(|i| {
                (dst[i] + (src[i] - dst[i] * through) * k)
                    .round()
                    .clamp(0.0, 255.0) as u8
            });
            let alpha = out[3];
            if let Some(c) = sk::PremultipliedColorU8::from_rgba(
                out[0].min(alpha),
                out[1].min(alpha),
                out[2].min(alpha),
                alpha,
            ) {
                *px = c;
            }
        }
    }
}

fn draw_one(
    cv: &mut Canvas,
    a: &Annotation,
    fonts: &FontSet,
    report: &mut RenderReport,
    warned_font: &mut bool,
) {
    let outcome = draw(cv, a, fonts, report, warned_font);
    record(report, a.id(), outcome);
    if std::mem::take(&mut cv.shadow_skipped) {
        report
            .warnings
            .push(format!("{}: shadow skipped (too large)", a.id()));
    }
    if std::mem::take(&mut cv.layer_skipped) {
        report.warnings.push(format!(
            "{}: translucency layer skipped (too large), drawn directly",
            a.id()
        ));
    }
}

fn record(report: &mut RenderReport, id: &str, outcome: Draw) {
    match outcome {
        Draw::Done => report.drawn += 1,
        Draw::Skipped(why) => report.warnings.push(format!("{id}: skipped ({why})")),
        Draw::Silent => {}
    }
}

enum Draw {
    Done,
    Skipped(&'static str),
    /// Nothing to draw, not worth a warning (already reported or no-op).
    Silent,
}

fn font_warning(report: &mut RenderReport, warned: &mut bool) {
    if !*warned {
        report
            .warnings
            .push("no font available: text and marker numbers skipped".into());
        *warned = true;
    }
}

fn stroke_of(s: &crate::model::Stroke) -> Option<(Color, f32)> {
    f(s.width)
        .filter(|w| *w > 0.0)
        .map(|w| (s.color, w.min(MAX_WIDTH)))
}

/// Sets the annotation's rotation on the canvas; `None` for a non-finite angle.
fn set_rotation(cv: &mut Canvas, degrees: f64, pivot: (f32, f32)) -> Option<()> {
    cv.rot = rotation_about(degrees, pivot.0, pivot.1)?;
    Some(())
}

fn rect_center(r: &sk::Rect) -> (f32, f32) {
    (r.x() + r.width() / 2.0, r.y() + r.height() / 2.0)
}

fn draw(
    cv: &mut Canvas,
    a: &Annotation,
    fonts: &FontSet,
    report: &mut RenderReport,
    warned_font: &mut bool,
) -> Draw {
    cv.rot = sk::Transform::identity();
    match a {
        Annotation::Arrow {
            start,
            end,
            stroke,
            via,
            via2,
            head,
            outline,
            draft,
            ..
        } => {
            if let Some(seed) = *draft {
                // both are one filled outline; a line keeps the halo of a line
                let Some(pts) =
                    draft::draft_arrow(*start, *end, *via, *via2, stroke.width, *head, seed)
                else {
                    return Draw::Silent;
                };
                let Some(path) = polys(&[pts], true) else {
                    return Draw::Skipped("invalid coordinates");
                };
                let w = stroke.width.clamp(0.0, 1.0e5) as f32;
                if w <= 0.0 && !*head {
                    return Draw::Done;
                }
                let o = (if *head { 0.12 * w } else { 0.18 * w }).max(1.0);
                let s = (0.12 * w).max(1.0);
                let grain = draft::draft_grain(*start, f64::from(w), false, seed);
                cv.finish_with(
                    &Finish::filled(path, stroke.color, *outline, o, s),
                    Some(grain),
                );
                return Draw::Done;
            }
            if !*head {
                // a plain line: the centerline stroked like a straight pen stroke
                let Some(center) = arrow_centerline(*start, *end, *via, *via2) else {
                    return Draw::Silent;
                };
                let pts: Vec<_> = center.iter().filter_map(|p| pt(*p)).collect();
                let Some(path) = (pts.len() == center.len())
                    .then(|| poly(&pts, false))
                    .flatten()
                else {
                    return Draw::Skipped("invalid coordinates");
                };
                let Some((color, w)) = stroke_of(stroke) else {
                    return Draw::Done;
                };
                let o = (0.18 * w).max(1.0);
                let s = (0.12 * w).max(1.0);
                cv.finish(&Finish::stroked(
                    path,
                    Some((color, w)),
                    None,
                    *outline,
                    o,
                    s,
                ));
                return Draw::Done;
            }
            let Some(outline_pts) = arrow_outline(*start, *end, *via, *via2, stroke.width) else {
                return Draw::Silent;
            };
            let pts: Vec<_> = outline_pts.iter().filter_map(|p| pt(*p)).collect();
            let Some(path) = (pts.len() == outline_pts.len())
                .then(|| poly(&pts, true))
                .flatten()
            else {
                return Draw::Skipped("invalid coordinates");
            };
            let w = stroke.width.clamp(0.0, 1.0e5) as f32;
            let o = (0.12 * w).max(1.0);
            let s = (0.12 * w).max(1.0);
            cv.finish(&Finish::filled(path, stroke.color, *outline, o, s));
            Draw::Done
        }
        Annotation::Rect {
            bounds,
            stroke,
            fill,
            corner_radius,
            rotation,
            outline,
            spotlight,
            magnify,
            highlight,
            draft,
            ..
        } => {
            let Some(r) = sk_rect(bounds) else {
                return Draw::Skipped("invalid bounds");
            };
            if set_rotation(cv, *rotation, rect_center(&r)).is_none() {
                return Draw::Skipped("invalid rotation");
            }
            let radius = f(*corner_radius).unwrap_or(0.0).max(0.0);
            if let Some(seed) = draft.filter(|_| !highlight && r.width() > 0.0 && r.height() > 0.0)
            {
                let tight = spotlight.is_some() || magnify.is_some();
                let w = line_width(stroke.as_ref());
                let shape = draft::draft_rect(bounds, f64::from(radius), w, tight, seed);
                return finish_draft(cv, &shape, bounds, seed, stroke.as_ref(), *fill, *outline);
            }
            let Some(path) = rrect(r.x(), r.y(), r.width(), r.height(), radius) else {
                return Draw::Skipped("invalid bounds");
            };
            if *highlight {
                return draw_highlight(cv, &path, stroke.as_ref(), *fill);
            }
            finish_shape(
                cv,
                path.clone(),
                path,
                stroke.as_ref(),
                *fill,
                *outline,
                None,
            );
            Draw::Done
        }
        Annotation::Ellipse {
            bounds,
            stroke,
            fill,
            rotation,
            outline,
            spotlight,
            magnify,
            highlight,
            draft,
            ..
        } => {
            let Some(r) = sk_rect(bounds) else {
                return Draw::Skipped("invalid bounds");
            };
            if set_rotation(cv, *rotation, rect_center(&r)).is_none() {
                return Draw::Skipped("invalid rotation");
            }
            if let Some(seed) = draft.filter(|_| !highlight && r.width() > 0.0 && r.height() > 0.0)
            {
                let tight = spotlight.is_some() || magnify.is_some();
                let shape = draft::draft_ellipse(bounds, line_width(stroke.as_ref()), tight, seed);
                return finish_draft(cv, &shape, bounds, seed, stroke.as_ref(), *fill, *outline);
            }
            let Some(path) = sk::PathBuilder::from_oval(r) else {
                return Draw::Skipped("invalid bounds");
            };
            if *highlight {
                return draw_highlight(cv, &path, stroke.as_ref(), *fill);
            }
            finish_shape(
                cv,
                path.clone(),
                path,
                stroke.as_ref(),
                *fill,
                *outline,
                None,
            );
            Draw::Done
        }
        Annotation::Triangle {
            bounds,
            stroke,
            fill,
            apex,
            rotation,
            outline,
            highlight,
            spotlight,
            draft,
            ..
        } => {
            let Some(r) = sk_rect(bounds) else {
                return Draw::Skipped("invalid bounds");
            };
            if set_rotation(cv, *rotation, rect_center(&r)).is_none() {
                return Draw::Skipped("invalid rotation");
            }
            if let Some(seed) = draft.filter(|_| !highlight && r.width() > 0.0 && r.height() > 0.0)
            {
                let shape = draft::draft_triangle(
                    bounds,
                    *apex,
                    line_width(stroke.as_ref()),
                    spotlight.is_some(),
                    seed,
                );
                return finish_draft(cv, &shape, bounds, seed, stroke.as_ref(), *fill, *outline);
            }
            let pts: Vec<_> = triangle_points(bounds, *apex)
                .iter()
                .filter_map(|p| pt(*p))
                .collect();
            let Some(path) = (pts.len() == 3).then(|| poly(&pts, true)).flatten() else {
                return Draw::Skipped("invalid bounds");
            };
            if *highlight {
                return draw_highlight(cv, &path, stroke.as_ref(), *fill);
            }
            finish_shape(
                cv,
                path.clone(),
                path,
                stroke.as_ref(),
                *fill,
                *outline,
                None,
            );
            Draw::Done
        }
        Annotation::Highlight {
            bounds,
            color,
            rotation,
            ..
        } => {
            let Some(r) = sk_rect(bounds) else {
                return Draw::Skipped("invalid bounds");
            };
            if set_rotation(cv, *rotation, rect_center(&r)).is_none() {
                return Draw::Skipped("invalid rotation");
            }
            cv.fill_path(&sk::PathBuilder::from_rect(r), *color);
            Draw::Done
        }
        Annotation::Pen {
            points,
            stroke,
            highlighter,
            outline,
            draft,
            ..
        } => {
            let pts: Vec<_> = points.iter().filter_map(|p| pt(*p)).collect();
            let Some(&(x0, y0)) = pts.first() else {
                return Draw::Skipped("no points");
            };
            let Some((color, w)) = stroke_of(stroke) else {
                return Draw::Done;
            };
            let path = if pts.len() == 1 {
                sk::PathBuilder::from_circle(x0, y0, w / 2.0)
            } else {
                poly(&pts, false)
            };
            let Some(path) = path else {
                return Draw::Done;
            };
            let dot = pts.len() == 1;
            if *highlighter {
                if dot {
                    cv.fill_path(&path, color);
                } else {
                    cv.stroke_path(&path, color, w);
                }
                return Draw::Done;
            }
            let o = (0.18 * w).max(1.0);
            let s = (0.12 * w).max(1.0);
            if let Some(seed) = *draft {
                let width = f64::from(w);
                let Some(path) = polys(&draft::draft_stroke(points, width, seed), true) else {
                    return Draw::Skipped("invalid coordinates");
                };
                let grain = draft::draft_grain(points[0], width, false, seed);
                cv.finish_with(&Finish::filled(path, color, *outline, o, s), Some(grain));
                return Draw::Done;
            }
            if dot {
                cv.finish(&Finish::filled(path, color, *outline, o, s));
            } else {
                cv.finish(&Finish::stroked(
                    path,
                    Some((color, w)),
                    None,
                    *outline,
                    o,
                    s,
                ));
            }
            Draw::Done
        }
        Annotation::Redaction { .. } => Draw::Silent,
        Annotation::Text {
            position,
            content,
            color,
            size,
            background,
            rotation,
            outline,
            draft,
            ..
        } => {
            let Some(font) = fonts.typeface(draft.is_some()) else {
                font_warning(report, warned_font);
                return Draw::Silent;
            };
            let (Some((px, py)), true) = (pt(*position), size.is_finite() && *size > 0.0) else {
                return Draw::Skipped("invalid position or size");
            };
            if set_rotation(cv, *rotation, (px, py)).is_none() {
                return Draw::Skipped("invalid rotation");
            }
            let size = size.min(MAX_FONT_SIZE) as f32;
            let lines: Vec<&str> = content.split('\n').collect();
            if let Some(bg) = background {
                let maxw = lines
                    .iter()
                    .map(|l| text::line_width(font, size, l))
                    .fold(0.0f32, f32::max);
                if let Some(p) = rrect(
                    px - 0.2 * size,
                    py - 0.2 * size,
                    maxw + 0.4 * size,
                    lines.len() as f32 * 1.25 * size + 0.4 * size,
                    0.25 * size,
                ) {
                    cv.fill_path(&p, *bg);
                }
            }
            let mut pb = sk::PathBuilder::new();
            for (i, line) in lines.iter().enumerate() {
                let baseline = py + 0.8 * size + i as f32 * 1.25 * size;
                text::add_line_outline(&mut pb, font, size, px, baseline, line);
            }
            if let Some(path) = pb.finish() {
                cv.finish(&Finish::filled(
                    path,
                    *color,
                    *outline,
                    0.12 * size,
                    0.06 * size,
                ));
            }
            Draw::Done
        }
        Annotation::Marker {
            position,
            number,
            color,
            radius,
            rotation,
            outline,
            draft,
            ..
        } => {
            let (Some((px, py)), Some(r)) = (pt(*position), f(*radius).filter(|r| *r > 0.0)) else {
                return Draw::Skipped("invalid position or radius");
            };
            if set_rotation(cv, *rotation, (px, py)).is_none() {
                return Draw::Skipped("invalid rotation");
            }
            let r = r.min(MAX_WIDTH);
            if let Some(c) = disc(*position, px, py, r, *draft) {
                cv.finish_with(
                    &Finish::filled(c, *color, *outline, (0.1 * r).max(1.5), 0.08 * r),
                    disc_grain(*position, r, *draft),
                );
            }
            let Some(font) = fonts.typeface(draft.is_some()) else {
                font_warning(report, warned_font);
                return Draw::Done;
            };
            let fs = (1.1 * r).min(MAX_FONT_SIZE as f32);
            // without a disc under it, the number takes the border's color
            let ink = if color.a == 0 && outline.a > 0 {
                *outline
            } else {
                WHITE
            };
            glyphs_centered(cv, font, fs, px, py + 0.38 * fs, &number.to_string(), ink);
            Draw::Done
        }
        Annotation::Stamp {
            id,
            position,
            symbol,
            icon,
            color,
            radius,
            label,
            rotation,
            outline,
            draft,
        } => {
            let (Some((px, py)), Some(r)) = (pt(*position), f(*radius).filter(|r| *r > 0.0)) else {
                return Draw::Skipped("invalid position or radius");
            };
            if set_rotation(cv, *rotation, (px, py)).is_none() {
                return Draw::Skipped("invalid rotation");
            }
            let r = r.min(MAX_WIDTH);
            let (o, s) = ((0.1 * r).max(1.5), 0.08 * r);
            let label: Option<String> = label
                .as_deref()
                .filter(|l| !l.is_empty())
                .map(|l| l.chars().take(MAX_LABEL_CHARS).collect());
            let mut fin = disc(*position, px, py, r, *draft)
                .map(|c| Finish::filled(c, *color, *outline, o, s));
            let mut label_path = None;
            if let Some(label) = &label {
                match fonts.typeface(draft.is_some()) {
                    None => font_warning(report, warned_font),
                    Some(font) => {
                        let ts = (0.62 * r).min(MAX_FONT_SIZE as f32);
                        let pad = 0.45 * r;
                        let tw = text::line_width(font, ts, label);
                        let left = px - r - pad - tw - pad;
                        let pill = match *draft {
                            Some(seed) => {
                                let r = f64::from(r);
                                let left = f64::from(left);
                                let area = Rect {
                                    x: left,
                                    y: position.y - 0.575 * r,
                                    width: position.x - left,
                                    height: 1.15 * r,
                                };
                                polys(&[draft::draft_pill(&area, 0.575 * r, r, seed)], true)
                            }
                            None => rrect(left, py - 0.575 * r, px - left, 1.15 * r, 0.575 * r),
                        };
                        if let Some(pill) = pill {
                            let dark = Color {
                                r: 24,
                                g: 24,
                                b: 24,
                                a: 255,
                            };
                            let pf = Finish::filled(pill, dark, *outline, o, s);
                            fin = Some(match fin {
                                Some(d) => pf.merge(d),
                                None => pf,
                            });
                            let mut pb = sk::PathBuilder::new();
                            text::add_line_outline(
                                &mut pb,
                                font,
                                ts,
                                left + pad,
                                py + 0.36 * ts,
                                label,
                            );
                            label_path = pb.finish();
                        }
                    }
                }
            }
            if let Some(fin) = &fin {
                cv.finish_with(fin, disc_grain(*position, r, *draft));
            }
            if let Some(p) = label_path {
                cv.fill_path(&p, WHITE);
            }
            // the icon's own drawing, or the built-in symbol when this build does not have that icon
            let parts = icon.as_deref().filter(|n| !n.is_empty()).map(|name| {
                let parts = icons::paths(name, px, py, r);
                if parts.is_none() {
                    report.warnings.push(format!(
                        "{id}: unknown icon {}, built-in symbol drawn",
                        printable_name(name)
                    ));
                }
                parts
            });
            match parts.flatten() {
                Some(parts) => {
                    for p in &parts {
                        cv.fill_path(p, WHITE);
                    }
                }
                None => {
                    let font = fonts.typeface(false);
                    stamp_symbol(cv, *symbol, px, py, r, font, report, warned_font);
                }
            }
            Draw::Done
        }
        Annotation::Emoji {
            center,
            size,
            glyph,
            rotation,
            outline,
            ..
        } => draw_emoji(cv, *center, *size, glyph, *rotation, *outline),
        Annotation::Image {
            bounds,
            src,
            rotation,
            opacity,
            ..
        } => draw_image(cv, bounds, src, *rotation, *opacity),
    }
}

/// Largest accepted `src` data URL (bytes of text).
const IMAGE_SRC_LIMIT: usize = 256 * 1024 * 1024;

/// Decodes a `data:image/png;base64,` URL; `None` for anything else or undecodable data.
fn decode_data_url(src: &str) -> Option<sk::Pixmap> {
    use base64::Engine as _;
    const PREFIX: &str = "data:image/png;base64,";
    if src.len() > IMAGE_SRC_LIMIT || src.len() < PREFIX.len() {
        return None;
    }
    let head = src.get(..PREFIX.len())?;
    if !head.eq_ignore_ascii_case(PREFIX) {
        return None;
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(src[PREFIX.len()..].trim())
        .ok()?;
    sk::Pixmap::decode_png(&bytes).ok()
}

/// Box-filtered half-size copy (per axis when asked); averages premultiplied pixels.
fn halve(src: &sk::Pixmap, hx: bool, hy: bool) -> Option<sk::Pixmap> {
    let (sw, sh) = (src.width() as usize, src.height() as usize);
    let (dw, dh) = (
        if hx { sw.div_ceil(2) } else { sw },
        if hy { sh.div_ceil(2) } else { sh },
    );
    let mut dst = sk::Pixmap::new(dw as u32, dh as u32)?;
    let (kx, ky) = (if hx { 2 } else { 1 }, if hy { 2 } else { 1 });
    let px = src.data();
    let out = dst.data_mut();
    for y in 0..dh {
        for x in 0..dw {
            let mut acc = [0u32; 4];
            let mut n = 0u32;
            for yy in (y * ky)..((y * ky + ky).min(sh)) {
                for xx in (x * kx)..((x * kx + kx).min(sw)) {
                    let i = (yy * sw + xx) * 4;
                    for c in 0..4 {
                        acc[c] += u32::from(px[i + c]);
                    }
                    n += 1;
                }
            }
            let o = (y * dw + x) * 4;
            for c in 0..4 {
                out[o + c] = ((acc[c] + n / 2) / n) as u8;
            }
        }
    }
    Some(dst)
}

/// Picture stretched into `bounds`, rotated about the center of `bounds`, at `opacity`.
fn draw_image(
    cv: &mut Canvas,
    bounds: &Rect,
    src: &str,
    rotation: Option<f64>,
    opacity: Option<f64>,
) -> Draw {
    let Some(r) = sk_rect(bounds) else {
        return Draw::Skipped("invalid bounds");
    };
    if r.width() <= 0.0 || r.height() <= 0.0 {
        return Draw::Silent;
    }
    if set_rotation(cv, rotation.unwrap_or(0.0), rect_center(&r)).is_none() {
        return Draw::Skipped("invalid rotation");
    }
    let Some(pm) = decode_data_url(src) else {
        return Draw::Skipped("invalid image data");
    };
    // Drawn well below half size, bilinear/bicubic sampling aliases: average 2x2 blocks first.
    let mut pm = pm;
    while (r.width() < pm.width() as f32 * 0.5 && pm.width() > 1)
        || (r.height() < pm.height() as f32 * 0.5 && pm.height() > 1)
    {
        let halve_x = r.width() < pm.width() as f32 * 0.5 && pm.width() > 1;
        let halve_y = r.height() < pm.height() as f32 * 0.5 && pm.height() > 1;
        match halve(&pm, halve_x, halve_y) {
            Some(h) => pm = h,
            None => break,
        }
    }
    let (sx, sy) = (
        r.width() / pm.width() as f32,
        r.height() / pm.height() as f32,
    );
    let opacity = opacity.and_then(f).unwrap_or(1.0).clamp(0.0, 1.0);
    let exact = (sx - 1.0).abs() < 1e-4
        && (sy - 1.0).abs() < 1e-4
        && cv.rot.is_identity()
        && r.x().fract() == 0.0
        && r.y().fract() == 0.0;
    let paint = sk::PixmapPaint {
        opacity,
        quality: if exact {
            sk::FilterQuality::Nearest
        } else {
            sk::FilterQuality::Bicubic
        },
        ..sk::PixmapPaint::default()
    };
    let tf = cv.rot.pre_translate(r.x(), r.y()).pre_scale(sx, sy);
    cv.pm.draw_pixmap(0, 0, pm.as_ref(), &paint, tf, None);
    Draw::Done
}

/// Emoji sticker: glyph fitted (xMidYMid meet) into the `size` box, rotated about its center.
/// Halo = glyph alpha unioned with 16 copies offset by `o` on a circle.
fn draw_emoji(
    cv: &mut Canvas,
    center: Point,
    size: f64,
    glyph: &str,
    rotation: f64,
    outline: Color,
) -> Draw {
    let (Some((cx, cy)), true) = (
        pt(center),
        size.is_finite() && size > 0.0 && size <= COORD_LIMIT,
    ) else {
        return Draw::Skipped("invalid center or size");
    };
    let Some(rot) = rotation_about(rotation, cx, cy) else {
        return Draw::Skipped("invalid rotation");
    };
    let native = emoji::native(glyph);
    let tree = if native.is_some() {
        None
    } else {
        emoji::tree(glyph)
    };
    if native.is_none() && tree.is_none() {
        return Draw::Skipped("unknown emoji");
    }
    let size = size as f32;
    let o = (0.05 * size).max(1.5);
    let s = 0.04 * size;
    let halo = outline.a > 0;
    let half = size / 2.0;
    // Layer: rotated box plus halo, clipped to the canvas grown by the halo reach.
    let pad = if halo { o + 1.0 } else { 1.0 };
    let bb = rotated_aabb(
        cx - half - pad,
        cy - half - pad,
        cx + half + pad,
        cy + half + pad,
        rot,
    );
    let reach = pad + 1.0;
    let lx0 = (bb.0.floor().max(-reach)) as i32;
    let ly0 = (bb.1.floor().max(-reach)) as i32;
    let lx1 = (bb.2.ceil().min(cv.w as f32 + reach)) as i32;
    let ly1 = (bb.3.ceil().min(cv.h as f32 + reach)) as i32;
    if lx1 <= lx0 || ly1 <= ly0 {
        return Draw::Silent;
    }
    let (lw, lh) = ((lx1 - lx0) as u32, (ly1 - ly0) as u32);
    if lw as u64 * lh as u64 > SHADOW_BUDGET {
        return Draw::Skipped("too large");
    }
    let Some(mut glyph_layer) = sk::Pixmap::new(lw, lh) else {
        return Draw::Skipped("too large");
    };
    let base = sk::Transform::from_translate(-(lx0 as f32), -(ly0 as f32)).pre_concat(rot);
    if let Some(pm) = &native {
        let scale = size / pm.width() as f32;
        let tf = base
            .pre_translate(cx - size / 2.0, cy - size / 2.0)
            .pre_scale(scale, scale);
        let paint = sk::PixmapPaint {
            quality: sk::FilterQuality::Bicubic,
            ..sk::PixmapPaint::default()
        };
        glyph_layer.draw_pixmap(0, 0, pm.as_ref().as_ref(), &paint, tf, None);
    } else if let Some(tree) = &tree {
        let tsize = tree.size();
        let scale = size / tsize.width().max(tsize.height());
        let fit = sk::Transform::from_translate(
            cx - tsize.width() * scale / 2.0,
            cy - tsize.height() * scale / 2.0,
        )
        .pre_scale(scale, scale);
        resvg::render(tree, base.pre_concat(fit), &mut glyph_layer.as_mut());
    }

    let halo_layer = halo.then(|| halo_silhouette(&glyph_layer, outline, o));
    let silhouette = halo_layer.as_ref().unwrap_or(&glyph_layer);
    let bounds = (lx0 as f32, ly0 as f32, lx1 as f32, ly1 as f32);
    if let Some(region) = cv.clip_box(bounds, 3.0 * s, s) {
        let shift = sk::Transform::from_translate(
            (lx0 - region.0 as i32) as f32,
            (ly0 - region.1 as i32) as f32 + s,
        );
        cv.shadow_with(region, s, 255, |mask| {
            let pp = sk::PixmapPaint {
                quality: sk::FilterQuality::Bilinear,
                ..sk::PixmapPaint::default()
            };
            mask.draw_pixmap(0, 0, silhouette.as_ref(), &pp, shift, None);
        });
    }
    let id = sk::Transform::identity();
    if let Some(h) = &halo_layer {
        let pp = sk::PixmapPaint {
            opacity: outline.a as f32 / 255.0,
            ..sk::PixmapPaint::default()
        };
        cv.pm.draw_pixmap(lx0, ly0, h.as_ref(), &pp, id, None);
    }
    cv.pm.draw_pixmap(
        lx0,
        ly0,
        glyph_layer.as_ref(),
        &sk::PixmapPaint::default(),
        id,
        None,
    );
    Draw::Done
}

/// The glyph's alpha unioned with 16 copies offset by `o` on a circle, in `color`.
fn halo_silhouette(glyph: &sk::Pixmap, color: Color, o: f32) -> sk::Pixmap {
    let mut tinted = glyph.clone();
    let (r, g, b) = (color.r as u32, color.g as u32, color.b as u32);
    for px in tinted.pixels_mut() {
        let a = px.alpha() as u32;
        *px = sk::PremultipliedColorU8::from_rgba(
            ((r * a + 127) / 255) as u8,
            ((g * a + 127) / 255) as u8,
            ((b * a + 127) / 255) as u8,
            a as u8,
        )
        .unwrap_or(sk::PremultipliedColorU8::TRANSPARENT);
    }
    let mut halo = sk::Pixmap::new(glyph.width(), glyph.height()).unwrap_or_else(|| glyph.clone());
    let pp = sk::PixmapPaint {
        quality: sk::FilterQuality::Bilinear,
        ..sk::PixmapPaint::default()
    };
    for k in 0..16 {
        let a = std::f32::consts::TAU * k as f32 / 16.0;
        let tf = sk::Transform::from_translate(o * a.cos(), o * a.sin());
        halo.draw_pixmap(0, 0, tinted.as_ref(), &pp, tf, None);
    }
    halo.draw_pixmap(
        0,
        0,
        tinted.as_ref(),
        &sk::PixmapPaint::default(),
        sk::Transform::identity(),
        None,
    );
    halo
}

/// The corners of a triangle before its rotation: top, bottom right, bottom left (`trianglePoints` in the app).
pub(crate) fn triangle_points(b: &Rect, apex: f64) -> [Point; 3] {
    let k = if apex.is_finite() {
        apex.clamp(0.0, 1.0)
    } else {
        0.5
    };
    let (right, bottom) = (b.x + b.width, b.y + b.height);
    let at = |x, y| Point { x, y };
    [
        at(b.x + k * b.width, b.y),
        at(right, bottom),
        at(b.x, bottom),
    ]
}

/// Opacity of a highlight (`HIGHLIGHT_ALPHA` in the app).
const HIGHLIGHT_ALPHA: u8 = 115;

/// A shape that is a highlight: only its area, translucent, in the color of the line it does not draw.
fn draw_highlight(
    cv: &mut Canvas,
    path: &sk::Path,
    stroke: Option<&crate::model::Stroke>,
    fill: Option<Color>,
) -> Draw {
    if let Some(c) = stroke.map(|s| s.color).or(fill) {
        cv.fill_path(
            path,
            Color {
                a: HIGHLIGHT_ALPHA,
                ..c
            },
        );
    }
    Draw::Done
}

/// Width of the line of a shape; 0 without one.
fn line_width(stroke: Option<&crate::model::Stroke>) -> f64 {
    stroke
        .and_then(stroke_of)
        .map_or(0.0, |(_, w)| f64::from(w))
}

/// [`finish_shape`] for a rectangle, an ellipse or a triangle in the Draft style.
fn finish_draft(
    cv: &mut Canvas,
    shape: &draft::DraftShape,
    bounds: &Rect,
    seed: u32,
    stroke: Option<&crate::model::Stroke>,
    fill: Option<Color>,
    outline: Color,
) -> Draw {
    let (Some(area), Some(lines)) = (polys(&[&shape.area], true), polys(&shape.strokes, true))
    else {
        return Draw::Skipped("invalid bounds");
    };
    let w = match line_width(stroke) {
        w if w > 0.0 => w,
        _ => draft::area_width(bounds.width.min(bounds.height)),
    };
    let corner = Point {
        x: bounds.x,
        y: bounds.y,
    };
    let grain = draft::draft_grain(corner, w, false, seed);
    let Some((c, w)) = stroke.and_then(stroke_of) else {
        finish_shape(cv, area.clone(), area, None, fill, outline, Some(grain));
        return Draw::Done;
    };
    // the lines are outlines to fill: their border is a ring around them
    let mut fin = Finish::new(outline, (0.12 * w).max(1.0));
    if let Some(ink) = fill {
        fin.add_body(Op::Fill(area), ink);
    }
    fin.add_halo(Op::Stroke(lines.clone(), 2.0 * (0.18 * w).max(1.0)));
    fin.add_body(Op::Fill(lines), c);
    cv.finish_with(&fin, Some(grain));
    Draw::Done
}

/// Finish for rect/ellipse/triangle: halo `max(1, 0.18 w)`, shadow `max(1, 0.12 w)`. `area` is filled, `path` is stroked: the same
/// for a clean shape.
fn finish_shape(
    cv: &mut Canvas,
    area: sk::Path,
    path: sk::Path,
    stroke: Option<&crate::model::Stroke>,
    fill: Option<Color>,
    outline: Color,
    grain: Option<draft::Grain>,
) {
    let st = stroke.and_then(stroke_of);
    let w = st.map_or(0.0, |s| s.1);
    let o = (0.18 * w).max(1.0);
    let s = (0.12 * w).max(1.0);
    if st.is_none() && fill.is_none() {
        return;
    }
    if st.is_none() {
        // Fill only: shadow and a halo ring around the fill.
        if let Some(c) = fill {
            cv.finish_with(&Finish::filled(area, c, outline, o, s), grain);
        }
        return;
    }
    let fin = Finish::stroked(path, st, fill.map(|c| (area, c)), outline, o, s);
    cv.finish_with(&fin, grain);
}

/// The grain of a draft marker or stamp.
fn disc_grain(center: Point, r: f32, draft: Option<u32>) -> Option<draft::Grain> {
    let width = draft::area_width(2.0 * f64::from(r));
    draft.map(|seed| draft::draft_grain(center, width, true, seed))
}

/// The disc of a marker or a stamp at `center` (`(px, py)` once checked), clean or in the Draft style.
fn disc(center: Point, px: f32, py: f32, r: f32, draft: Option<u32>) -> Option<sk::Path> {
    match draft {
        Some(seed) => polys(&[draft::draft_disc(center, f64::from(r), seed)], true),
        None => sk::PathBuilder::from_circle(px, py, r),
    }
}

/// Glyphs in `ink`, centered horizontally on `cx` with the given baseline.
fn glyphs_centered(
    cv: &mut Canvas,
    font: text::Typeface,
    size: f32,
    cx: f32,
    baseline: f32,
    s: &str,
    ink: Color,
) {
    let w = text::line_width(font, size, s);
    let mut pb = sk::PathBuilder::new();
    text::add_line_outline(&mut pb, font, size, cx - w / 2.0, baseline, s);
    if let Some(p) = pb.finish() {
        cv.fill_path(&p, ink);
    }
}

/// An icon name as it may appear in a warning: icon names are lower-case words joined by `_`; anything else
/// (the name comes from the document) is not echoed.
fn printable_name(name: &str) -> &str {
    let plain = name.len() <= 64
        && name
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'_');
    if plain { name } else { "(unreadable name)" }
}

#[allow(clippy::too_many_arguments)]
fn stamp_symbol(
    cv: &mut Canvas,
    symbol: StampSymbol,
    px: f32,
    py: f32,
    r: f32,
    font: Option<text::Typeface>,
    report: &mut RenderReport,
    warned_font: &mut bool,
) {
    let m = |x: f32, y: f32| (px + x * r, py + y * r);
    match symbol {
        StampSymbol::Check => {
            if let Some(p) = poly(&[m(-0.42, 0.02), m(-0.12, 0.32), m(0.44, -0.30)], false) {
                cv.stroke_path(&p, WHITE, 0.2 * r);
            }
        }
        StampSymbol::Cross => {
            for (a, b) in [
                ((-0.32, -0.32), (0.32, 0.32)),
                ((-0.32, 0.32), (0.32, -0.32)),
            ] {
                if let Some(p) = poly(&[m(a.0, a.1), m(b.0, b.1)], false) {
                    cv.stroke_path(&p, WHITE, 0.2 * r);
                }
            }
        }
        StampSymbol::Heart => {
            let mut pb = sk::PathBuilder::new();
            let c = |pb: &mut sk::PathBuilder, a: (f32, f32), b: (f32, f32), d: (f32, f32)| {
                let (a, b, d) = (m(a.0, a.1), m(b.0, b.1), m(d.0, d.1));
                pb.cubic_to(a.0, a.1, b.0, b.1, d.0, d.1);
            };
            let s0 = m(0.0, 0.42);
            pb.move_to(s0.0, s0.1);
            c(&mut pb, (-0.1, 0.34), (-0.52, 0.08), (-0.52, -0.14));
            c(&mut pb, (-0.52, -0.38), (-0.22, -0.48), (0.0, -0.24));
            c(&mut pb, (0.22, -0.48), (0.52, -0.38), (0.52, -0.14));
            c(&mut pb, (0.52, 0.08), (0.1, 0.34), (0.0, 0.42));
            pb.close();
            if let Some(p) = pb.finish() {
                cv.fill_path(&p, WHITE);
            }
        }
        StampSymbol::Star => {
            let pts: Vec<(f32, f32)> = (0..10)
                .map(|i| {
                    let rad = if i % 2 == 0 { 0.5 } else { 0.21 };
                    let ang = -std::f32::consts::FRAC_PI_2 + i as f32 * std::f32::consts::PI / 5.0;
                    m(rad * ang.cos(), rad * ang.sin())
                })
                .collect();
            if let Some(p) = poly(&pts, true) {
                cv.fill_path(&p, WHITE);
            }
        }
        StampSymbol::Flag => {
            if let Some(p) = poly(&[m(-0.26, 0.42), m(-0.26, -0.4)], false) {
                cv.stroke_path(&p, WHITE, 0.14 * r);
            }
            let flag = [m(-0.22, -0.4), m(0.42, -0.2), m(-0.22, 0.02)];
            if let Some(p) = poly(&flag, true) {
                cv.fill_path(&p, WHITE);
            }
        }
        StampSymbol::Lock => {
            let (x0, y0) = m(-0.34, -0.06);
            if let Some(rect) = sk::Rect::from_xywh(x0, y0, 0.68 * r, 0.5 * r) {
                cv.fill_path(&sk::PathBuilder::from_rect(rect), WHITE);
            }
            let mut pb = sk::PathBuilder::new();
            let (a, b) = (m(-0.2, -0.06), m(0.2, -0.06));
            pb.move_to(a.0, a.1);
            let (c1, c2) = (m(-0.2, -0.46), m(0.2, -0.46));
            pb.cubic_to(c1.0, c1.1, c2.0, c2.1, b.0, b.1);
            if let Some(p) = pb.finish() {
                cv.stroke_path(&p, WHITE, 0.13 * r);
            }
        }
        StampSymbol::Pause => {
            for x in [-0.28f32, 0.1] {
                let (x0, y0) = m(x, -0.32);
                if let Some(rect) = sk::Rect::from_xywh(x0, y0, 0.18 * r, 0.64 * r) {
                    cv.fill_path(&sk::PathBuilder::from_rect(rect), WHITE);
                }
            }
        }
        StampSymbol::Info => {
            let Some(font) = font else {
                font_warning(report, warned_font);
                return;
            };
            let fs = (1.25 * r).min(MAX_FONT_SIZE as f32);
            glyphs_centered(cv, font, fs, px, py + 0.43 * fs, "i", WHITE);
        }
        StampSymbol::Question | StampSymbol::Exclamation => {
            let Some(font) = font else {
                font_warning(report, warned_font);
                return;
            };
            let fs = (1.25 * r).min(MAX_FONT_SIZE as f32);
            let g = if symbol == StampSymbol::Question {
                "?"
            } else {
                "!"
            };
            glyphs_centered(cv, font, fs, px, py + 0.43 * fs, g, WHITE);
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
    round: bool,
    report: &mut RenderReport,
    solid_rects: &mut Vec<(usize, usize, usize, usize)>,
) -> Draw {
    let solid = matches!(method, RedactionMethod::Solid);
    let (x, y, bw, bh) = normalize(bounds);
    // Round: only pixels whose center lies in the inscribed ellipse change.
    let (ecx, ecy, erx, ery) = (x + bw / 2.0, y + bh / 2.0, bw / 2.0, bh / 2.0);
    let inside = |px: usize, py: usize| {
        let dx = (px as f64 + 0.5 - ecx) / erx;
        let dy = (py as f64 + 0.5 - ecy) / ery;
        dx * dx + dy * dy <= 1.0
    };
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
        let overlaps = x < cv.w as f64 && x + bw > 0.0 && y < cv.h as f64 && y + bh > 0.0;
        if solid && overlaps {
            report.redactions_verified = false;
            report
                .warnings
                .push("solid redaction snapped to an empty pixel box and was not applied".into());
            return Draw::Skipped("empty pixel box");
        }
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
            solid_rects.push((x0, y0, x1, y1));
        }
        RedactionMethod::Erase => {
            let (w, h) = (cv.w as usize, cv.h as usize);
            if round {
                erase_fill_round(data, stride, w, h, (x0, y0, x1, y1), (ecx, ecy, erx, ery));
            } else {
                erase_fill(data, stride, w, h, (x0, y0, x1, y1));
            }
        }
        RedactionMethod::Pixelate | RedactionMethod::Blur => {
            let span = (x1 - x0).max(y1 - y0);
            // squares follow the smaller side, so a thin strip still gets several rows
            let want = (bw.min(bh) / 6.0).ceil().max(4.0);
            let block = want.min(span as f64).max(1.0) as usize;
            let area = (x0, y0, x1, y1);
            let (cols, blocks) = block_averages(data, stride, area, block);
            let smooth = matches!(method, RedactionMethod::Blur);
            let across = smooth.then(|| spline_weights(x1 - x0, block, cols));
            let down = smooth.then(|| spline_weights(y1 - y0, block, blocks.len() / cols));
            for y in y0..y1 {
                let row = &mut data[y * stride + x0 * 4..y * stride + x1 * 4];
                for (i, px) in row.as_chunks_mut::<4>().0.iter_mut().enumerate() {
                    if round && !inside(x0 + i, y) {
                        continue;
                    }
                    *px = match (&across, &down) {
                        (Some(a), Some(d)) => blend_blocks(&blocks, cols, &a[i], &d[y - y0]),
                        _ => blocks[(y - y0) / block * cols + i / block],
                    };
                }
            }
        }
    }
    Draw::Done
}

/// The mean color of each `block` x `block` square of `area` (x0, y0, x1, y1), row by row, and the number of columns.
/// The last column and row can be narrower.
fn block_averages(
    data: &[u8],
    stride: usize,
    (x0, y0, x1, y1): (usize, usize, usize, usize),
    block: usize,
) -> (usize, Vec<[u8; 4]>) {
    let mut out = Vec::new();
    for by in (y0..y1).step_by(block) {
        let ey = by.saturating_add(block).min(y1);
        for bx in (x0..x1).step_by(block) {
            let ex = bx.saturating_add(block).min(x1);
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
            out.push(sum.map(|s| ((s + n / 2) / n) as u8));
        }
    }
    ((x1 - x0).div_ceil(block), out)
}

/// For each of `len` pixels along one axis, the four blocks (of `count`) that a blur mixes there and their weights: a
/// cubic B-spline over the centers of the blocks (mirrors `splineWeights` in app/src/annotate/pixelate.ts).
fn spline_weights(len: usize, block: usize, count: usize) -> Vec<[(usize, f32); 4]> {
    (0..len)
        .map(|i| {
            let u = (i as f32 + 0.5) / block as f32 - 0.5;
            let (first, t) = (u.floor() as i64 - 1, u - u.floor());
            let w = [
                (1.0 - t).powi(3),
                3.0 * t.powi(3) - 6.0 * t * t + 4.0,
                -3.0 * t.powi(3) + 3.0 * t * t + 3.0 * t + 1.0,
                t.powi(3),
            ];
            [0, 1, 2, 3].map(|k| {
                let at = (first + k as i64).clamp(0, count as i64 - 1);
                (at as usize, w[k] / 6.0)
            })
        })
        .collect()
}

/// The color of a blurred pixel: the blocks around it, by weight.
fn blend_blocks(
    blocks: &[[u8; 4]],
    cols: usize,
    across: &[(usize, f32); 4],
    down: &[(usize, f32); 4],
) -> [u8; 4] {
    let mut acc = [0f32; 4];
    for (row, wy) in down {
        for (col, wx) in across {
            for (a, v) in acc.iter_mut().zip(blocks[row * cols + col]) {
                *a += v as f32 * wx * wy;
            }
        }
    }
    acc.map(|v| v.round() as u8)
}

type Px = [f32; 4];

/// The pixels at `pts`.
fn read_px(data: &[u8], stride: usize, pts: impl Iterator<Item = (usize, usize)>) -> Vec<Px> {
    pts.map(|(x, y)| {
        let i = y * stride + x * 4;
        [0, 1, 2, 3].map(|k| data[i + k] as f32)
    })
    .collect()
}

/// One side of the frame around an erased area, lightly smoothed (a box of a sixth of its length).
fn smooth_side(raw: &[Px]) -> Vec<Px> {
    let n = raw.len();
    let r = (n / 12).max(1);
    (0..n)
        .map(|i| {
            let (a, b) = (i.saturating_sub(r), (i + r + 1).min(n));
            let mut acc = [0f32; 4];
            for p in &raw[a..b] {
                for k in 0..4 {
                    acc[k] += p[k];
                }
            }
            acc.map(|v| v / (b - a) as f32)
        })
        .collect()
}

/// Depth (px) over which a removed area goes from the exact pixels around it to its smooth blend.
fn feather_of(w: f32, h: f32) -> f32 {
    (0.15 * w.min(h)).max(1.5)
}

fn mix(a: Px, b: Px, t: f32) -> Px {
    [0, 1, 2, 3].map(|k| a[k] + (b[k] - a[k]) * t)
}

/// Writes a blended pixel (premultiplied: color never above alpha).
fn put_px(data: &mut [u8], o: usize, v: Px) {
    let px = v.map(|c| c.round().clamp(0.0, 255.0) as u8);
    data[o..o + 4].copy_from_slice(&[px[0].min(px[3]), px[1].min(px[3]), px[2].min(px[3]), px[3]]);
}

/// Coons patch of four sides (a missing side is interpolated from its corners), `aw` x `ah` values.
fn coons_patch(
    aw: usize,
    ah: usize,
    top: Option<Vec<Px>>,
    bottom: Option<Vec<Px>>,
    left: Option<Vec<Px>>,
    right: Option<Vec<Px>>,
) -> Vec<Px> {
    let avg = |vs: &[Option<Px>]| -> Option<Px> {
        let got: Vec<Px> = vs.iter().flatten().copied().collect();
        (!got.is_empty()).then(|| {
            let mut a = [0f32; 4];
            for g in &got {
                for k in 0..4 {
                    a[k] += g[k];
                }
            }
            a.map(|v| v / got.len() as f32)
        })
    };
    let first = |s: &Option<Vec<Px>>| s.as_ref().map(|v| v[0]);
    let last = |s: &Option<Vec<Px>>| s.as_ref().map(|v| v[v.len() - 1]);
    let mean = avg(&[
        first(&top),
        last(&top),
        first(&bottom),
        last(&bottom),
        first(&left),
        last(&left),
        first(&right),
        last(&right),
    ])
    .unwrap_or([128.0, 128.0, 128.0, 255.0]);
    let tl = avg(&[first(&top), first(&left)]).unwrap_or(mean);
    let tr = avg(&[last(&top), first(&right)]).unwrap_or(mean);
    let bl = avg(&[first(&bottom), last(&left)]).unwrap_or(mean);
    let br = avg(&[last(&bottom), last(&right)]).unwrap_or(mean);
    let side = |s: Option<Vec<Px>>, a: Px, b: Px, n: usize| {
        s.unwrap_or_else(|| {
            (0..n)
                .map(|i| mix(a, b, (i as f32 + 0.5) / n as f32))
                .collect()
        })
    };
    let (top, bottom) = (side(top, tl, tr, aw), side(bottom, bl, br, aw));
    let (left, right) = (side(left, tl, bl, ah), side(right, tr, br, ah));
    let mut out = Vec::with_capacity(aw * ah);
    for j in 0..ah {
        let v = (j as f32 + 0.5) / ah as f32;
        for i in 0..aw {
            let u = (i as f32 + 0.5) / aw as f32;
            out.push([0, 1, 2, 3].map(|k| {
                let edges = (1.0 - v) * top[i][k]
                    + v * bottom[i][k]
                    + (1.0 - u) * left[j][k]
                    + u * right[j][k];
                let corners = (1.0 - u) * (1.0 - v) * tl[k]
                    + u * (1.0 - v) * tr[k]
                    + (1.0 - u) * v * bl[k]
                    + u * v * br[k];
                edges - corners
            }));
        }
    }
    out
}

/// Replaces the area with a Coons patch of the colors around it (a smooth gradient from every side). Near each side
/// the fill uses the exact pixels next to it, so the area has no visible edge. Sides outside the image are
/// interpolated from their corners, so the hidden pixels are never used. Mirrors `eraseFill` in the UI.
fn erase_fill(
    data: &mut [u8],
    stride: usize,
    w: usize,
    h: usize,
    (x0, y0, x1, y1): (usize, usize, usize, usize),
) {
    let (aw, ah) = (x1 - x0, y1 - y0);
    let top = (y0 > 0).then(|| read_px(data, stride, (x0..x1).map(|x| (x, y0 - 1))));
    let bottom = (y1 < h).then(|| read_px(data, stride, (x0..x1).map(|x| (x, y1))));
    let left = (x0 > 0).then(|| read_px(data, stride, (y0..y1).map(|y| (x0 - 1, y))));
    let right = (x1 < w).then(|| read_px(data, stride, (y0..y1).map(|y| (x1, y))));
    let sm = |s: &Option<Vec<Px>>| s.as_deref().map(smooth_side);
    let soft = coons_patch(aw, ah, sm(&top), sm(&bottom), sm(&left), sm(&right));
    let sharp = coons_patch(aw, ah, top, bottom, left, right);
    let feather = feather_of(aw as f32, ah as f32);
    for j in 0..ah {
        for i in 0..aw {
            let d = (i as f32 + 0.5)
                .min(aw as f32 - i as f32 - 0.5)
                .min(j as f32 + 0.5)
                .min(ah as f32 - j as f32 - 0.5);
            let f = (1.0 - d / feather).max(0.0);
            let n = j * aw + i;
            put_px(
                data,
                (y0 + j) * stride + (x0 + i) * 4,
                mix(soft[n], sharp[n], f),
            );
        }
    }
}

/// Round "remove": fills the ellipse (center `cx`, `cy`, radii `rx`, `ry`; a pixel belongs to it when its center
/// does) with a gradient from the pixels just outside its edge to their mean at the center. The edge itself takes the
/// exact pixels around it; samples outside the image take the colors of the nearest ones. Mirrors `eraseFillRound`.
fn erase_fill_round(
    data: &mut [u8],
    stride: usize,
    w: usize,
    h: usize,
    (x0, y0, x1, y1): (usize, usize, usize, usize),
    (cx, cy, rx, ry): (f64, f64, f64, f64),
) {
    if !(rx > 0.0 && ry > 0.0) {
        return;
    }
    let n = ((2.0 * std::f64::consts::PI * rx.max(ry)).ceil() as usize).clamp(16, 4096);
    let got: Vec<Option<Px>> = (0..n)
        .map(|k| {
            let a = 2.0 * std::f64::consts::PI * k as f64 / n as f64;
            let (x, y) = (
                (cx + (rx + 1.0) * a.cos()).floor(),
                (cy + (ry + 1.0) * a.sin()).floor(),
            );
            (x >= 0.0 && y >= 0.0 && (x as usize) < w && (y as usize) < h)
                .then(|| read_px(data, stride, std::iter::once((x as usize, y as usize)))[0])
        })
        .collect();
    let raw: Vec<Px> = if got.iter().all(Option::is_none) {
        vec![[128.0, 128.0, 128.0, 255.0]; n]
    } else {
        (0..n)
            .map(|i| {
                got[i].unwrap_or_else(|| {
                    let (mut a, mut b) = (i as isize, i as isize);
                    let at = |k: isize| got[k.rem_euclid(n as isize) as usize];
                    while at(a).is_none() {
                        a -= 1;
                    }
                    while at(b).is_none() {
                        b += 1;
                    }
                    mix(
                        at(a).unwrap(),
                        at(b).unwrap(),
                        (i as isize - a) as f32 / (b - a) as f32,
                    )
                })
            })
            .collect()
    };
    let r = (n / 24).max(1) as isize;
    let smooth: Vec<Px> = (0..n as isize)
        .map(|i| {
            let mut acc = [0f32; 4];
            for d in -r..=r {
                let p = raw[(i + d).rem_euclid(n as isize) as usize];
                for k in 0..4 {
                    acc[k] += p[k];
                }
            }
            acc.map(|v| v / (2 * r + 1) as f32)
        })
        .collect();
    let mut center = [0f32; 4];
    for p in &raw {
        for k in 0..4 {
            center[k] += p[k] / n as f32;
        }
    }
    let feather = feather_of(2.0 * rx as f32, 2.0 * ry as f32);
    let rmin = rx.min(ry) as f32;
    for y in y0..y1 {
        for x in x0..x1 {
            let dx = (x as f64 + 0.5 - cx) / rx;
            let dy = (y as f64 + 0.5 - cy) / ry;
            let rho = dx.hypot(dy);
            if rho > 1.0 {
                continue;
            }
            let mut t = dy.atan2(dx) / (2.0 * std::f64::consts::PI) * n as f64;
            if t < 0.0 {
                t += n as f64;
            }
            let k0 = (t.floor() as usize) % n;
            let k1 = (k0 + 1) % n;
            let fr = (t - t.floor()) as f32;
            let f = (1.0 - (1.0 - rho as f32) * rmin / feather).max(0.0);
            let edge = mix(
                mix(smooth[k0], smooth[k1], fr),
                mix(raw[k0], raw[k1], fr),
                f,
            );
            put_px(data, y * stride + x * 4, mix(center, edge, rho as f32));
        }
    }
}

/// Checks that every solid redaction still reads (0, 0, 0, 255) after all redactions ran.
fn verify_solid(cv: &Canvas, rects: &[(usize, usize, usize, usize)], report: &mut RenderReport) {
    let stride = cv.w as usize * 4;
    let data = cv.pm.data();
    for &(x0, y0, x1, y1) in rects {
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
}
