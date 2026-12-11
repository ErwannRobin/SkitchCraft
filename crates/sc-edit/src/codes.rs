//! QR codes and common barcodes in a picture, read on the device (pure Rust, the same on every platform).

use crate::RgbaImage;
use rxing::{BarcodeFormat, DecodeHints};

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
    let mut hints = DecodeHints {
        TryHarder: Some(true),
        // light on dark (dark mode screenshots)
        AlsoInverted: Some(true),
        ..Default::default()
    };
    let found =
        match rxing::helpers::detect_multiple_in_luma_with_hints(luma.clone(), w, h, &mut hints) {
            Ok(v) => v,
            Err(_) => return Vec::new(), // none found, or the picture cannot be read
        };
    let mut out: Vec<CodeHit> = Vec::new();
    for r in found {
        let text = r.getText().to_string();
        if text.is_empty() {
            continue;
        }
        let pts: Vec<(f32, f32)> = r.getPoints().iter().map(|p| (p.x, p.y)).collect();
        let (x, y, bw, bh) = code_box(&luma, w, h, r.getBarcodeFormat(), &pts);
        let format = format_name(r.getBarcodeFormat());
        // the same code found twice (once per pass)
        if out.iter().any(|o| o.text == text && o.format == format) {
            continue;
        }
        out.push(CodeHit {
            text,
            format,
            x,
            y,
            w: bw,
            h: bh,
        });
    }
    out.sort_by(|a, b| {
        a.y.partial_cmp(&b.y)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then(a.x.partial_cmp(&b.x).unwrap_or(std::cmp::Ordering::Equal))
    });
    out
}

/// The box a code covers. The decoder gives points inside it: for QR codes the centres of the finder patterns (their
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
                // runs: the centre's ink, a gap, the ring's ink; the edge is where the ring ends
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
    let (bw, mut bh) = (x1 - x0, y1 - y0);
    if !qr && bh < bw * 0.25 {
        let grow = bw * 0.25 - bh;
        y0 = (y0 - grow / 2.0).max(0.0);
        bh = (bw * 0.25).min(h as f32 - y0);
    }
    (x0 as f64, y0 as f64, bw as f64, bh as f64)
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
        // the whole code, not only its finder patterns' centres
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
}
