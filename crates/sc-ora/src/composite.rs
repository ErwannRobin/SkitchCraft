use image::RgbaImage;

use crate::model::{Blend, Document, Layer};

/// Flattens the document to a canvas-sized straight-alpha image.
///
/// Porter-Duff source-over with a separable blend function (W3C compositing
/// spec), computed in f32 on premultiplied values.
pub fn composite(doc: &Document) -> RgbaImage {
    composite_layers(doc.width, doc.height, &doc.layers, 0, 0)
}

/// Composites `layers` (bottom first) onto a `w` x `h` canvas whose top-left
/// corner is at (`ox`, `oy`) in layer coordinates.
pub(crate) fn composite_layers(w: u32, h: u32, layers: &[Layer], ox: i64, oy: i64) -> RgbaImage {
    let mut out = RgbaImage::new(w, h);
    let mut acc = vec![[0f32; 4]; w as usize];
    for y in 0..h {
        acc.fill([0.0; 4]);
        for layer in layers {
            blend_row(&mut acc, layer, y as i64 + oy, ox);
        }
        let row = &mut out.as_mut()[y as usize * w as usize * 4..][..w as usize * 4];
        for (px, a) in row.as_chunks_mut::<4>().0.iter_mut().zip(&acc) {
            *px = to_straight(*a);
        }
    }
    out
}

fn to_straight(p: [f32; 4]) -> [u8; 4] {
    let a = p[3];
    if a <= 0.0 {
        return [0; 4];
    }
    let c = |v: f32| ((v / a).clamp(0.0, 1.0) * 255.0).round() as u8;
    [
        c(p[0]),
        c(p[1]),
        c(p[2]),
        (a.clamp(0.0, 1.0) * 255.0).round() as u8,
    ]
}

fn blend_row(acc: &mut [[f32; 4]], layer: &Layer, y: i64, ox: i64) {
    if !layer.visible || layer.opacity.is_nan() || layer.opacity <= 0.0 {
        return;
    }
    let (lw, lh) = layer.image.dimensions();
    let row = y - layer.y as i64;
    if row < 0 || row >= lh as i64 {
        return;
    }
    // Destination columns covered by the layer, in canvas coordinates.
    let start = layer.x as i64 - ox;
    let x0 = start.max(0);
    let x1 = (start + lw as i64).min(acc.len() as i64);
    if x0 >= x1 {
        return;
    }
    let opacity = layer.opacity.min(1.0);
    let src_row = &layer.image.as_raw()[row as usize * lw as usize * 4..][..lw as usize * 4];
    for dx in x0..x1 {
        let sx = (dx - start) as usize;
        let p = &src_row[sx * 4..sx * 4 + 4];
        let a_s = p[3] as f32 / 255.0 * opacity;
        if a_s <= 0.0 {
            continue;
        }
        let cs = [
            p[0] as f32 / 255.0,
            p[1] as f32 / 255.0,
            p[2] as f32 / 255.0,
        ];
        let b = &mut acc[dx as usize];
        let a_b = b[3];
        if a_b <= 0.0 {
            *b = [cs[0] * a_s, cs[1] * a_s, cs[2] * a_s, a_s];
            continue;
        }
        let mut out = [0f32; 4];
        for c in 0..3 {
            let cb = (b[c] / a_b).clamp(0.0, 1.0);
            let mixed = match layer.blend {
                Blend::Normal => cs[c],
                Blend::Multiply => cb * cs[c],
                Blend::Screen => cb + cs[c] - cb * cs[c],
            };
            out[c] = (1.0 - a_s) * b[c] + a_s * (1.0 - a_b) * cs[c] + a_s * a_b * mixed;
        }
        out[3] = a_s + a_b * (1.0 - a_s);
        *b = out;
    }
}

const THUMB_MAX: u32 = 256;

/// Scales the image down to fit 256 x 256 (box filter on premultiplied
/// values). Images that already fit are returned unchanged.
pub fn thumbnail(img: &RgbaImage) -> RgbaImage {
    let (w, h) = img.dimensions();
    if w <= THUMB_MAX && h <= THUMB_MAX {
        return img.clone();
    }
    let scale = THUMB_MAX as f64 / w.max(h) as f64;
    let dw = ((w as f64 * scale).round() as u32).clamp(1, THUMB_MAX);
    let dh = ((h as f64 * scale).round() as u32).clamp(1, THUMB_MAX);
    let xs = axis_weights(w, dw);
    let ys = axis_weights(h, dh);
    let mut out = RgbaImage::new(dw, dh);
    let src = img.as_raw();
    let mut row = vec![[0f32; 4]; w as usize];
    for (j, (y_start, y_w)) in ys.iter().enumerate() {
        row.fill([0.0; 4]);
        for (k, wy) in y_w.iter().enumerate() {
            let line = &src[(y_start + k) * w as usize * 4..][..w as usize * 4];
            for (acc, p) in row.iter_mut().zip(line.as_chunks::<4>().0) {
                let a = p[3] as f32 / 255.0 * wy;
                acc[0] += p[0] as f32 / 255.0 * a;
                acc[1] += p[1] as f32 / 255.0 * a;
                acc[2] += p[2] as f32 / 255.0 * a;
                acc[3] += a;
            }
        }
        for (i, (x_start, x_w)) in xs.iter().enumerate() {
            let mut sum = [0f32; 4];
            for (k, wx) in x_w.iter().enumerate() {
                let p = row[x_start + k];
                for c in 0..4 {
                    sum[c] += p[c] * wx;
                }
            }
            out.put_pixel(i as u32, j as u32, image::Rgba(to_straight(sum)));
        }
    }
    out
}

/// For each destination index: the first source index and normalized
/// coverage weights over the source span it covers.
fn axis_weights(src: u32, dst: u32) -> Vec<(usize, Vec<f32>)> {
    let ratio = src as f64 / dst as f64;
    (0..dst)
        .map(|i| {
            let lo = i as f64 * ratio;
            let hi = ((i + 1) as f64 * ratio).min(src as f64);
            let first = lo.floor() as usize;
            let last = (hi.ceil() as usize).max(first + 1).min(src as usize);
            let mut weights: Vec<f32> = (first..last)
                .map(|s| ((s as f64 + 1.0).min(hi) - (s as f64).max(lo)).max(0.0) as f32)
                .collect();
            let total: f32 = weights.iter().sum();
            if total > 0.0 {
                weights.iter_mut().for_each(|w| *w /= total);
            } else {
                weights = vec![1.0; weights.len().max(1)];
            }
            (first, weights)
        })
        .collect()
}
