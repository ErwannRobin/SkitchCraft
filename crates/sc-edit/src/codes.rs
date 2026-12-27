//! QR codes and common barcodes in a picture, read on the device (pure Rust, the same on every platform).

use crate::RgbaImage;
use rayon::prelude::*;
use rxing::{BarcodeFormat, DecodeHints};
use std::collections::HashSet;

/// A code found in a picture: what it says, its kind and where it is (pixels of the image, top-left origin).
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct CodeHit {
    pub text: String,
    /// "QR code", "Data Matrix", "EAN-13"… (a name, not translated).
    pub format: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// Every QR code (and common barcode) in `img`, top to bottom, then left to right. None found is an empty list.
///
/// The picture is read several times at once (see [`Pass`]), so that codes in photos also read: blurred, low in
/// contrast, seen at an angle, or barcodes that are tilted.
pub fn read_codes(img: &RgbaImage) -> Vec<CodeHit> {
    let (w, h) = img.dimensions();
    if w == 0 || h == 0 {
        return Vec::new();
    }
    // luminance over white: a code drawn on a transparent background reads as on paper
    let luma: Vec<u8> = img
        .pixels()
        .map(|p| {
            let [r, g, b, a] = p.0;
            let y = (r as u32 * 299 + g as u32 * 587 + b as u32 * 114) / 1000;
            ((y * a as u32 + 255 * (255 - a as u32)) / 255) as u8
        })
        .collect();
    let passes = [Pass::Plain, Pass::Sharpened]
        .into_iter()
        .chain(TURNS.map(Pass::Turned))
        .collect::<Vec<_>>();
    // in pass order: a code found by several passes keeps what the first one found
    let found: Vec<Found> = passes
        .par_iter()
        .flat_map_iter(|p| p.decode(&luma, w, h))
        .collect();
    let mut out: Vec<CodeHit> = Vec::new();
    for f in found {
        if f.text.is_empty() {
            continue;
        }
        let (x, y, bw, bh) = code_box(&luma, w, h, &f.format, &f.points);
        let hit = CodeHit {
            text: f.text,
            format: format_name(&f.format),
            x,
            y,
            w: bw,
            h: bh,
        };
        // the same code found again (by another pass, or by the inverted reading)
        if out
            .iter()
            .any(|o| o.text == hit.text && o.format == hit.format && overlap(o, &hit))
        {
            continue;
        }
        out.push(hit);
    }
    out.sort_by(|a, b| {
        a.y.partial_cmp(&b.y)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then(a.x.partial_cmp(&b.x).unwrap_or(std::cmp::Ordering::Equal))
    });
    out
}

/// Barcodes are read along lines: tilted by more than a few degrees (less, the shorter their bars) they are missed.
/// With the picture as it is and the reader's own quarter turn of each, these turns read them at every angle in 15°
/// steps (0, 15, 30, 45, 150, 165, then 90 more of each).
const TURNS: [f32; 5] = [15.0, 30.0, 45.0, -15.0, -30.0];
/// The sharpened copy is made of the picture at most this big (it doubles the time a large picture takes).
const SHARPEN_MAX_PIXELS: f32 = 12_000_000.0;
/// Turned copies are made of the picture at most this big (barcodes are large enough to read in it).
const TURN_MAX_PIXELS: f32 = 6_000_000.0;

/// A code as a pass found it: points in pixels of the picture.
struct Found {
    format: BarcodeFormat,
    text: String,
    points: Vec<(f32, f32)>,
}

/// One reading of the picture.
enum Pass {
    /// The picture as it is.
    Plain,
    /// Edges made sharper and contrast higher: codes in photos (out of focus, dim, or at an angle in poor light).
    Sharpened,
    /// Turned by this many degrees, barcodes only.
    Turned(f32),
}

impl Pass {
    fn decode(&self, luma: &[u8], w: u32, h: u32) -> Vec<Found> {
        match *self {
            Pass::Plain => decode(luma.to_vec(), w, h, None),
            Pass::Sharpened => {
                let (small, sw, sh) = shrink(luma, w, h, SHARPEN_MAX_PIXELS);
                let mut found = decode(sharpen(&small, sw, sh), sw, sh, None);
                let back = (w as f32 / sw as f32, h as f32 / sh as f32);
                for p in found.iter_mut().flat_map(|f| f.points.iter_mut()) {
                    *p = (p.0 * back.0, p.1 * back.1);
                }
                found
            }
            Pass::Turned(deg) => {
                let (small, sw, sh) = shrink(luma, w, h, TURN_MAX_PIXELS);
                let back = (w as f32 / sw as f32, h as f32 / sh as f32);
                let t = Turn::new(sw, sh, deg);
                let mut found = decode(t.apply(&small), t.w, t.h, Some(one_d_formats()));
                for f in &mut found {
                    for p in &mut f.points {
                        let (x, y) = t.back(p.0, p.1);
                        *p = (x * back.0, y * back.1);
                    }
                }
                found
            }
        }
    }
}

fn decode(luma: Vec<u8>, w: u32, h: u32, formats: Option<HashSet<BarcodeFormat>>) -> Vec<Found> {
    let mut hints = DecodeHints {
        TryHarder: Some(true),
        // light on dark (dark mode screenshots)
        AlsoInverted: Some(true),
        PossibleFormats: formats,
        ..Default::default()
    };
    // none found, or the picture cannot be read: nothing
    rxing::helpers::detect_multiple_in_luma_with_hints(luma, w, h, &mut hints)
        .unwrap_or_default()
        .into_iter()
        .map(|r| Found {
            format: *r.getBarcodeFormat(),
            text: r.getText().to_string(),
            points: r.getPoints().iter().map(|p| (p.x, p.y)).collect(),
        })
        .collect()
}

fn one_d_formats() -> HashSet<BarcodeFormat> {
    use BarcodeFormat::*;
    [
        EAN_13, EAN_8, UPC_A, UPC_E, CODE_128, CODE_39, CODE_93, CODABAR, ITF,
    ]
    .into_iter()
    .collect()
}

/// Whether two boxes of the same code overlap (two copies of a code side by side stay two).
fn overlap(a: &CodeHit, b: &CodeHit) -> bool {
    a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h
}

/// Grain smoothed out (a 3 px box blur), then edges sharpened (unsharp mask: a 7 px box blur, twice the difference
/// added back). Tried on photos of codes: grain is what defeats the reader most, then soft edges.
fn sharpen(luma: &[u8], w: u32, h: u32) -> Vec<u8> {
    let smooth = box_blur(luma, w, h, 1);
    let wide = box_blur(&smooth, w, h, 3);
    smooth
        .par_iter()
        .zip(wide.par_iter())
        .map(|(&v, &b)| (3.0 * v as f32 - 2.0 * b as f32).clamp(0.0, 255.0) as u8)
        .collect()
}

/// A box blur of radius `r` (rows, then columns; the edges repeated).
fn box_blur(luma: &[u8], w: u32, h: u32, r: usize) -> Vec<u8> {
    let (w, h) = (w as usize, h as usize);
    let line = |src: &[u8], len: usize, step: usize, out: &mut dyn FnMut(usize, u8)| {
        let at = |i: isize| src[(i.clamp(0, len as isize - 1) as usize) * step] as u32;
        let mut sum: u32 = (-(r as isize)..=r as isize).map(at).sum();
        for i in 0..len {
            out(i, ((sum + r as u32) / (2 * r as u32 + 1)) as u8);
            sum += at(i as isize + r as isize + 1);
            sum -= at(i as isize - r as isize);
        }
    };
    let mut rows = vec![0u8; w * h];
    rows.par_chunks_mut(w).enumerate().for_each(|(y, row)| {
        line(&luma[y * w..], w, 1, &mut |i, v| row[i] = v);
    });
    let mut cols = vec![0u8; w * h]; // column-major
    cols.par_chunks_mut(h).enumerate().for_each(|(x, col)| {
        line(&rows[x..], h, w, &mut |i, v| col[i] = v);
    });
    let mut out = vec![0u8; w * h];
    out.par_chunks_mut(w).enumerate().for_each(|(y, row)| {
        for (x, o) in row.iter_mut().enumerate() {
            *o = cols[x * h + y];
        }
    });
    out
}

/// `luma` made at most `max` pixels (averaging), with its new size.
fn shrink(luma: &[u8], w: u32, h: u32, max: f32) -> (Vec<u8>, u32, u32) {
    let k = (max / (w as f32 * h as f32)).sqrt();
    if k >= 1.0 {
        return (luma.to_vec(), w, h);
    }
    let (nw, nh) = (
        ((w as f32 * k) as u32).max(1),
        ((h as f32 * k) as u32).max(1),
    );
    let img = image::GrayImage::from_raw(w, h, luma.to_vec()).expect("luma is w × h");
    let small = image::imageops::resize(&img, nw, nh, image::imageops::FilterType::Triangle);
    (small.into_raw(), nw, nh)
}

/// A picture turned about its center onto a canvas that holds all of it (the corners are white).
struct Turn {
    /// Size of the turned picture.
    w: u32,
    h: u32,
    src: (u32, u32),
    sin: f32,
    cos: f32,
}

impl Turn {
    fn new(w: u32, h: u32, deg: f32) -> Self {
        let (sin, cos) = deg.to_radians().sin_cos();
        let (fw, fh) = (w as f32, h as f32);
        Turn {
            w: (fw * cos.abs() + fh * sin.abs()).ceil() as u32,
            h: (fw * sin.abs() + fh * cos.abs()).ceil() as u32,
            src: (w, h),
            sin,
            cos,
        }
    }

    /// Where a point of the turned picture is in the original.
    fn back(&self, x: f32, y: f32) -> (f32, f32) {
        let (dx, dy) = (x - self.w as f32 / 2.0, y - self.h as f32 / 2.0);
        (
            self.src.0 as f32 / 2.0 + dx * self.cos + dy * self.sin,
            self.src.1 as f32 / 2.0 - dx * self.sin + dy * self.cos,
        )
    }

    fn apply(&self, luma: &[u8]) -> Vec<u8> {
        let (sw, sh) = (self.src.0 as usize, self.src.1 as usize);
        let mut out = vec![255u8; self.w as usize * self.h as usize];
        out.par_chunks_mut(self.w as usize)
            .enumerate()
            .for_each(|(y, row)| {
                for (x, o) in row.iter_mut().enumerate() {
                    let (fx, fy) = self.back(x as f32 + 0.5, y as f32 + 0.5);
                    let (fx, fy) = (fx - 0.5, fy - 0.5);
                    if fx < 0.0 || fy < 0.0 || fx > (sw - 1) as f32 || fy > (sh - 1) as f32 {
                        continue;
                    }
                    let (x0, y0) = (fx as usize, fy as usize);
                    let (x1, y1) = ((x0 + 1).min(sw - 1), (y0 + 1).min(sh - 1));
                    let (tx, ty) = (fx - x0 as f32, fy - y0 as f32);
                    let p = |x: usize, y: usize| luma[y * sw + x] as f32;
                    let top = p(x0, y0) * (1.0 - tx) + p(x1, y0) * tx;
                    let bottom = p(x0, y1) * (1.0 - tx) + p(x1, y1) * tx;
                    *o = (top * (1.0 - ty) + bottom * ty).round() as u8;
                }
            });
        out
    }
}

/// The box a code covers. The decoder gives points inside it: for QR codes the centers of the finder patterns (their
/// outer edge is found by walking out of each pattern: ink, gap, ink, then the quiet zone), for barcodes the two
/// ends of the line it read (the bars' height is not known: a quarter of the width).
fn code_box(
    luma: &[u8],
    w: u32,
    h: u32,
    format: &BarcodeFormat,
    pts: &[(f32, f32)],
) -> (f64, f64, f64, f64) {
    if pts.is_empty() {
        return (0.0, 0.0, 0.0, 0.0);
    }
    let mut all = pts.to_vec();
    let qr = matches!(
        format,
        BarcodeFormat::QR_CODE
            | BarcodeFormat::MICRO_QR_CODE
            | BarcodeFormat::RECTANGULAR_MICRO_QR_CODE
    );
    if qr {
        let at = |x: i64, y: i64| luma[(y as usize) * w as usize + x as usize];
        for &(cx, cy) in pts.iter().take(3) {
            let (cx, cy) = (cx.round() as i64, cy.round() as i64);
            if cx < 0 || cy < 0 || cx >= w as i64 || cy >= h as i64 {
                continue;
            }
            let ink = at(cx, cy);
            for (dx, dy) in [(-1i64, 0i64), (1, 0), (0, -1), (0, 1)] {
                // runs: the center's ink, a gap, the ring's ink; the edge is where the ring ends
                let (mut x, mut y, mut run, mut steps) = (cx, cy, 0u8, 0u32);
                loop {
                    let (nx, ny) = (x + dx, y + dy);
                    if nx < 0 || ny < 0 || nx >= w as i64 || ny >= h as i64 || steps > 4000 {
                        break;
                    }
                    let is_ink = at(nx, ny).abs_diff(ink) < 96;
                    if is_ink == (run % 2 == 1) {
                        run += 1;
                        if run == 3 {
                            break;
                        }
                    }
                    x = nx;
                    y = ny;
                    steps += 1;
                }
                if run == 3 {
                    all.push((x as f32 + 0.5 * dx as f32, y as f32 + 0.5 * dy as f32));
                }
            }
        }
    }
    let (mut x0, mut y0, mut x1, mut y1) = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
    for &(x, y) in &all {
        x0 = x0.min(x);
        y0 = y0.min(y);
        x1 = x1.max(x);
        y1 = y1.max(y);
    }
    if one_d_formats().contains(format) && pts.len() >= 2 {
        // the line read, grown across to the ends of the bars
        let (a, b) = (pts[0], pts[pts.len() - 1]);
        let (up, down) = bar_reach(luma, w, h, a, b);
        let len = ((b.0 - a.0).powi(2) + (b.1 - a.1).powi(2)).sqrt().max(1.0);
        let n = (-(b.1 - a.1) / len, (b.0 - a.0) / len);
        (x0, y0, x1, y1) = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
        for (px, py) in [a, b] {
            for k in [up, -down] {
                let (x, y) = (px + n.0 * k, py + n.1 * k);
                x0 = x0.min(x);
                y0 = y0.min(y);
                x1 = x1.max(x);
                y1 = y1.max(y);
            }
        }
        (x0, y0) = (x0.max(0.0), y0.max(0.0));
        (x1, y1) = (x1.min(w as f32), y1.min(h as f32));
    }
    (x0 as f64, y0 as f64, (x1 - x0) as f64, (y1 - y0) as f64)
}

/// How far the bars of a barcode reach on each side of the line `a`–`b` it was read along (px; on the side of the
/// line's normal, then the other). The line is slid across the code: while it crosses the bars, it meets many changes
/// from ink to paper; past their ends, few. A quarter of the line's length each way when that cannot be measured.
fn bar_reach(luma: &[u8], w: u32, h: u32, a: (f32, f32), b: (f32, f32)) -> (f32, f32) {
    let len = ((b.0 - a.0).powi(2) + (b.1 - a.1).powi(2)).sqrt();
    let fallback = (len * 0.125, len * 0.125);
    if len < 8.0 {
        return fallback;
    }
    let d = ((b.0 - a.0) / len, (b.1 - a.1) / len);
    let n = (-d.1, d.0);
    let samples = (len as usize).clamp(16, 800);
    // changes between ink and paper along the line moved `off` px along the normal (None: off the picture)
    let changes = |off: f32| -> Option<usize> {
        let mut vals = Vec::with_capacity(samples);
        for i in 0..samples {
            let t = len * (0.05 + 0.9 * i as f32 / (samples - 1) as f32);
            let (x, y) = (
                (a.0 + d.0 * t + n.0 * off).round(),
                (a.1 + d.1 * t + n.1 * off).round(),
            );
            if x < 0.0 || y < 0.0 || x >= w as f32 || y >= h as f32 {
                return None;
            }
            vals.push(luma[y as usize * w as usize + x as usize]);
        }
        let (lo, hi) = (*vals.iter().min()?, *vals.iter().max()?);
        if hi - lo < 48 {
            return Some(0);
        }
        let mid = (lo as u16 + hi as u16) / 2;
        let dark: Vec<bool> = vals.iter().map(|&v| (v as u16) < mid).collect();
        Some(dark.windows(2).filter(|p| p[0] != p[1]).count())
    };
    // the line itself may run along an end of the bars: start from the best line near it
    let (start, base) = (-6i32..=6)
        .filter_map(|o| changes(o as f32).map(|c| (o, c)))
        .max_by_key(|&(o, c)| (c, -o.abs()))
        .unwrap_or((0, 0));
    if base < 8 {
        return fallback;
    }
    let max = (len * 2.0) as i32;
    let reach = |sign: i32| {
        let mut o = start;
        while (o - start).abs() < max && changes((o + sign) as f32).is_some_and(|c| c * 2 >= base) {
            o += sign;
        }
        o as f32
    };
    (reach(1).max(0.0), (-reach(-1)).max(0.0))
}

fn format_name(f: &BarcodeFormat) -> String {
    match f {
        BarcodeFormat::QR_CODE => "QR code",
        BarcodeFormat::MICRO_QR_CODE => "Micro QR code",
        BarcodeFormat::RECTANGULAR_MICRO_QR_CODE => "rMQR code",
        BarcodeFormat::DATA_MATRIX => "Data Matrix",
        BarcodeFormat::AZTEC => "Aztec",
        BarcodeFormat::PDF_417 => "PDF417",
        BarcodeFormat::EAN_13 => "EAN-13",
        BarcodeFormat::EAN_8 => "EAN-8",
        BarcodeFormat::UPC_A => "UPC-A",
        BarcodeFormat::UPC_E => "UPC-E",
        BarcodeFormat::CODE_128 => "Code 128",
        BarcodeFormat::CODE_39 => "Code 39",
        BarcodeFormat::CODE_93 => "Code 93",
        BarcodeFormat::CODABAR => "Codabar",
        BarcodeFormat::ITF => "ITF",
        other => return format!("{other:?}"),
    }
    .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use rxing::{EncodeHints, MultiFormatWriter, Writer};

    /// `text` as `format`, `scale` px a module, with a quiet zone, its top-left corner at (`ox`, `oy`), in `fg` on `bg`.
    fn draw(
        img: &mut RgbaImage,
        text: &str,
        format: BarcodeFormat,
        scale: u32,
        (ox, oy): (u32, u32),
        (fg, bg): ([u8; 4], [u8; 4]),
    ) -> (f64, f64, f64, f64) {
        let m = MultiFormatWriter
            .encode_with_hints(text, &format, 0, 0, &EncodeHints::default())
            .unwrap();
        let (mw, mh) = (m.getWidth(), m.getHeight());
        let bar = format != BarcodeFormat::QR_CODE;
        let rows = if bar { 60 } else { mh * scale };
        let q = 4 * scale;
        // the box of the ink drawn
        let (mut x0, mut y0, mut x1, mut y1) = (u32::MAX, u32::MAX, 0, 0);
        for y in 0..rows + 2 * q {
            for x in 0..mw * scale + 2 * q {
                let (px, py) = (ox + x, oy + y);
                if px >= img.width() || py >= img.height() {
                    continue;
                }
                let inside = x >= q && y >= q && x < q + mw * scale && y < q + rows;
                let on = inside && m.get((x - q) / scale, if bar { 0 } else { (y - q) / scale });
                img.put_pixel(px, py, image::Rgba(if on { fg } else { bg }));
                if on {
                    (x0, y0, x1, y1) = (x0.min(px), y0.min(py), x1.max(px + 1), y1.max(py + 1));
                }
            }
        }
        (x0 as f64, y0 as f64, (x1 - x0) as f64, (y1 - y0) as f64)
    }

    /// `hit`'s box matches `drawn` within `slop` px on every side.
    fn covers(hit: &CodeHit, drawn: (f64, f64, f64, f64), slop: f64) -> bool {
        let (x, y, w, h) = drawn;
        (hit.x - x).abs() <= slop
            && (hit.y - y).abs() <= slop
            && (hit.x + hit.w - x - w).abs() <= slop
            && (hit.y + hit.h - y - h).abs() <= slop
    }

    const BLACK: [u8; 4] = [0, 0, 0, 255];
    const WHITE: [u8; 4] = [255, 255, 255, 255];

    #[test]
    fn reads_a_qr_code_and_where_it_is() {
        let mut img = RgbaImage::from_pixel(600, 500, image::Rgba(WHITE));
        let drawn = draw(
            &mut img,
            "https://example.com/a?b=1",
            BarcodeFormat::QR_CODE,
            6,
            (200, 120),
            (BLACK, WHITE),
        );
        let hits = read_codes(&img);
        assert_eq!(hits.len(), 1, "{hits:?}");
        assert_eq!(hits[0].text, "https://example.com/a?b=1");
        assert_eq!(hits[0].format, "QR code");
        // the whole code, not only its finder patterns' centers
        assert!(covers(&hits[0], drawn, 3.0), "{:?} vs {drawn:?}", hits[0]);
    }

    #[test]
    fn reads_several_codes_top_to_bottom() {
        let mut img = RgbaImage::from_pixel(700, 700, image::Rgba(WHITE));
        draw(
            &mut img,
            "second",
            BarcodeFormat::QR_CODE,
            5,
            (380, 400),
            (BLACK, WHITE),
        );
        draw(
            &mut img,
            "first",
            BarcodeFormat::QR_CODE,
            5,
            (40, 30),
            (BLACK, WHITE),
        );
        let texts: Vec<_> = read_codes(&img).into_iter().map(|h| h.text).collect();
        assert_eq!(texts, ["first", "second"]);
    }

    #[test]
    fn reads_a_barcode() {
        let mut img = RgbaImage::from_pixel(500, 200, image::Rgba(WHITE));
        let (x, y, w, h) = draw(
            &mut img,
            "4006381333931",
            BarcodeFormat::EAN_13,
            3,
            (40, 40),
            (BLACK, WHITE),
        );
        let hits = read_codes(&img);
        let hit = hits
            .iter()
            .find(|h| h.text == "4006381333931" && h.format == "EAN-13")
            .unwrap_or_else(|| panic!("{hits:?}"));
        // the bars from end to end, and a band across their middle
        assert!(
            (hit.x - x).abs() <= 6.0 && (hit.x + hit.w - x - w).abs() <= 6.0,
            "{hit:?}"
        );
        assert!(
            hit.y <= y + h / 2.0 && hit.y + hit.h >= y + h / 2.0 && hit.h >= w * 0.2,
            "{hit:?}"
        );
    }

    #[test]
    fn reads_light_on_dark_and_on_transparent() {
        let mut dark = RgbaImage::from_pixel(400, 400, image::Rgba(BLACK));
        let drawn = draw(
            &mut dark,
            "dark mode",
            BarcodeFormat::QR_CODE,
            6,
            (60, 60),
            (WHITE, BLACK),
        );
        let hits = read_codes(&dark);
        assert_eq!(hits.first().map(|h| h.text.as_str()), Some("dark mode"));
        assert!(covers(&hits[0], drawn, 3.0), "{:?} vs {drawn:?}", hits[0]);

        let clear = [0, 0, 0, 0];
        let mut glass = RgbaImage::from_pixel(400, 400, image::Rgba(clear));
        draw(
            &mut glass,
            "no background",
            BarcodeFormat::QR_CODE,
            6,
            (60, 60),
            (BLACK, clear),
        );
        assert_eq!(
            read_codes(&glass).first().map(|h| h.text.as_str()),
            Some("no background")
        );
    }

    #[test]
    fn nothing_in_a_plain_picture() {
        assert!(
            read_codes(&RgbaImage::from_pixel(
                300,
                200,
                image::Rgba([120, 160, 200, 255])
            ))
            .is_empty()
        );
        assert!(read_codes(&RgbaImage::new(0, 0)).is_empty());
    }

    // ---- codes as photos show them: at an angle, out of focus, dim

    /// The code alone, with its quiet zone.
    fn alone(text: &str, format: BarcodeFormat, scale: u32) -> RgbaImage {
        let mut big = RgbaImage::from_pixel(2000, 1000, image::Rgba(WHITE));
        let (x, y, w, h) = draw(&mut big, text, format, scale, (0, 0), (BLACK, WHITE));
        let q = 4 * scale;
        image::imageops::crop_imm(&big, 0, 0, (x + w) as u32 + q, (y + h) as u32 + q).to_image()
    }

    /// `src` drawn on a white `size`² picture with its corners (clockwise from top-left) at `to`, its black as `ink` and
    /// its white as `paper`.
    fn place(src: &RgbaImage, size: u32, to: [(f64, f64); 4], ink: u8, paper: u8) -> RgbaImage {
        // the homography from the unit square to `to`, inverted by solving for each pixel's (u, v)
        let mut m = [[0f64; 9]; 8];
        for (i, (&(u, v), &(x, y))) in [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
            .iter()
            .zip(&to)
            .enumerate()
        {
            m[2 * i] = [u, v, 1.0, 0.0, 0.0, 0.0, -u * x, -v * x, x];
            m[2 * i + 1] = [0.0, 0.0, 0.0, u, v, 1.0, -u * y, -v * y, y];
        }
        for c in 0..8 {
            let p = (c..8)
                .max_by(|&i, &j| m[i][c].abs().total_cmp(&m[j][c].abs()))
                .unwrap();
            m.swap(c, p);
            for r in 0..8 {
                if r != c {
                    let f = m[r][c] / m[c][c];
                    for k in c..9 {
                        m[r][k] -= f * m[c][k];
                    }
                }
            }
        }
        let g: Vec<f64> = (0..8).map(|i| m[i][8] / m[i][i]).chain([1.0]).collect();
        let (sw, sh) = (src.width() as f64, src.height() as f64);
        RgbaImage::from_fn(size, size, |x, y| {
            let (x, y) = (x as f64 + 0.5, y as f64 + 0.5);
            // solve [g0 - x g6, g1 - x g7; g3 - y g6, g4 - y g7] (u, v) = (x - g2, y - g5)
            let (a, b, c) = (g[0] - x * g[6], g[1] - x * g[7], x - g[2]);
            let (d, e, f) = (g[3] - y * g[6], g[4] - y * g[7], y - g[5]);
            let det = a * e - b * d;
            let (u, v) = ((c * e - b * f) / det, (a * f - c * d) / det);
            let l = if (0.0..1.0).contains(&u) && (0.0..1.0).contains(&v) {
                // blended between the 4 nearest pixels, as a camera sees edges
                let (fx, fy) = ((u * sw - 0.5).max(0.0), (v * sh - 0.5).max(0.0));
                let (x0, y0) = (fx as u32, fy as u32);
                let (x1, y1) = (
                    (x0 + 1).min(src.width() - 1),
                    (y0 + 1).min(src.height() - 1),
                );
                let (tx, ty) = (fx.fract(), fy.fract());
                let at = |x, y| src.get_pixel(x, y).0[0] as f64 / 255.0;
                (at(x0, y0) * (1.0 - tx) + at(x1, y0) * tx) * (1.0 - ty)
                    + (at(x0, y1) * (1.0 - tx) + at(x1, y1) * tx) * ty
            } else {
                1.0
            };
            let c = (ink as f64 + (paper as f64 - ink as f64) * l).round() as u8;
            image::Rgba([c, c, c, 255])
        })
    }

    /// Corners of a `w`×`h` box centered on (`c`, `c`) and turned by `deg`.
    fn turned(c: f64, w: f64, h: f64, deg: f64) -> [(f64, f64); 4] {
        let (sn, cs) = deg.to_radians().sin_cos();
        [(-0.5, -0.5), (0.5, -0.5), (0.5, 0.5), (-0.5, 0.5)]
            .map(|(x, y)| (c + w * x * cs - h * y * sn, c + w * x * sn + h * y * cs))
    }

    fn reads(img: &RgbaImage, text: &str) -> bool {
        read_codes(img).iter().any(|h| h.text == text)
    }

    const URL: &str = "https://example.com/some/path?item=12345";

    #[test]
    fn reads_qr_codes_seen_at_an_angle() {
        let qr = alone(URL, BarcodeFormat::QR_CODE, 4);
        let s = qr.width() as f64;
        for deg in [10.0, 30.0, 45.0] {
            assert!(
                reads(&place(&qr, 700, turned(350.0, s, s, deg), 0, 255), URL),
                "turned {deg}°"
            );
        }
        // farther at the top, then also turned
        let mut p = turned(350.0, s, s, 0.0);
        (p[0].0, p[1].0) = (p[0].0 + s * 0.2, p[1].0 - s * 0.2);
        assert!(reads(&place(&qr, 700, p, 0, 255), URL), "perspective");
        let mut p = turned(350.0, s, s, 20.0);
        (p[1].1, p[2].1) = (p[1].1 + s * 0.2, p[2].1 - s * 0.2);
        assert!(
            reads(&place(&qr, 700, p, 0, 255), URL),
            "perspective, turned"
        );
    }

    #[test]
    fn reads_qr_codes_out_of_focus_or_dim() {
        let qr = alone(URL, BarcodeFormat::QR_CODE, 4);
        let s = qr.width() as f64;
        let sharp = place(&qr, 700, turned(350.0, s, s, 0.0), 0, 255);
        assert!(reads(&image::imageops::blur(&sharp, 2.0), URL), "blurred");
        assert!(
            reads(&place(&qr, 700, turned(350.0, s, s, 0.0), 110, 150), URL),
            "low contrast"
        );
        // a photo: at an angle, out of focus, grainy, lit from one side
        let mut p = turned(350.0, s * 0.9, s * 0.9, 18.0);
        (p[0].0, p[1].1) = (p[0].0 + s * 0.1, p[1].1 + s * 0.08);
        let mut photo = image::imageops::blur(&place(&qr, 700, p, 40, 220), 1.3);
        let mut seed: u32 = 7;
        for (x, _, px) in photo.enumerate_pixels_mut() {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let grain = ((seed >> 24) as f32 - 128.0) * 30.0 / 128.0;
            let light = 0.45 + 0.55 * x as f32 / 700.0;
            for c in &mut px.0[..3] {
                *c = ((*c as f32 + grain) * light).clamp(0.0, 255.0) as u8;
            }
        }
        assert!(reads(&photo, URL), "photo");
    }

    #[test]
    fn reads_tilted_barcodes_and_where_their_bars_are() {
        const EAN: &str = "4006381333931";
        let bars = alone(EAN, BarcodeFormat::EAN_13, 3);
        let (bw, bh) = (bars.width() as f64, bars.height() as f64);
        for deg in [0.0, 20.0, 45.0, 70.0, 100.0, 135.0, 160.0] {
            let img = place(&bars, 700, turned(350.0, bw, bh, deg), 0, 255);
            let hits = read_codes(&img);
            let hit = hits
                .iter()
                .find(|h| h.text == EAN)
                .unwrap_or_else(|| panic!("turned {deg}°: {hits:?}"));
            // the box is on the bars: around the middle, and not much bigger than them
            let (sn, cs) = deg.to_radians().sin_cos();
            let (ex, ey) = (bw * cs.abs() + bh * sn.abs(), bw * sn.abs() + bh * cs.abs());
            assert!(
                (hit.x + hit.w / 2.0 - 350.0).abs() < 30.0
                    && (hit.y + hit.h / 2.0 - 350.0).abs() < 30.0,
                "turned {deg}°: {hit:?}"
            );
            assert!(
                hit.w <= ex + 10.0 && hit.h <= ey + 10.0 && hit.w * hit.h >= 0.3 * ex * ey,
                "turned {deg}°: {hit:?}"
            );
        }
    }
}
