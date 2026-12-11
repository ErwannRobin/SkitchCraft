//! SVG / SVGZ rasterisation through usvg + resvg.

use std::io::Read;
use std::path::Path;
use std::sync::OnceLock;

use resvg::{tiny_skia, usvg};

use crate::decode::{DecodeOptions, Raster};
use crate::error::EngineError;

/// Target long side for small vector images (they render at a larger scale for sharpness).
const TARGET_SIDE: f32 = 2048.0;
/// Hard cap on the rendered long side.
const MAX_SIDE: f32 = 8192.0;
/// Largest SVG text accepted, compressed file or decompressed (64 MiB).
const MAX_SVG_BYTES: u64 = 64 << 20;
/// Deepest nesting of isolated groups (opacity, filter, mask, clip) accepted.
const MAX_LAYER_DEPTH: u32 = 32;
/// Most layer memory the nesting may need (depth x width x height x 4).
const MAX_LAYER_BYTES: u64 = 1 << 30;

/// True for `.svg` and `.svgz` paths (case-insensitive).
pub(crate) fn is_svg_path(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("svg") || e.eq_ignore_ascii_case("svgz"))
}

/// True when `bytes` look like SVG text or a gzip stream (SVGZ).
pub(crate) fn looks_like_svg(bytes: &[u8]) -> bool {
    if is_gzip(bytes) {
        return true;
    }
    let head = &bytes[..bytes.len().min(2048)];
    let text = String::from_utf8_lossy(head);
    let text = text.trim_start_matches('\u{feff}').trim_start();
    text.contains("<svg") && (text.starts_with('<'))
}

fn is_gzip(bytes: &[u8]) -> bool {
    bytes.starts_with(&[0x1f, 0x8b])
}

/// Reads an SVG/SVGZ file, refusing anything over the size cap.
pub(crate) fn read_file(path: &Path) -> Result<Vec<u8>, EngineError> {
    let file = std::fs::File::open(path)?;
    if file.metadata()?.len() > MAX_SVG_BYTES {
        return Err(too_big());
    }
    let mut bytes = Vec::new();
    file.take(MAX_SVG_BYTES + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_SVG_BYTES {
        return Err(too_big());
    }
    Ok(bytes)
}

fn too_big() -> EngineError {
    EngineError::Decode("svg: file is larger than 64 MiB".into())
}

/// Plain SVG text: gunzips SVGZ here with a bounded reader, so usvg never decompresses anything itself.
fn plain_svg(bytes: &[u8]) -> Result<std::borrow::Cow<'_, [u8]>, EngineError> {
    if bytes.len() as u64 > MAX_SVG_BYTES {
        return Err(too_big());
    }
    if !is_gzip(bytes) {
        return Ok(bytes.into());
    }
    let mut out = Vec::new();
    flate2::read::GzDecoder::new(bytes)
        .take(MAX_SVG_BYTES + 1)
        .read_to_end(&mut out)
        .map_err(|e| EngineError::Decode(format!("svg: invalid gzip data: {e}")))?;
    if out.len() as u64 > MAX_SVG_BYTES {
        return Err(EngineError::Decode(
            "svg: decompressed size exceeds 64 MiB".into(),
        ));
    }
    if is_gzip(&out) {
        return Err(EngineError::Unsupported("svg: nested gzip".into()));
    }
    Ok(out.into())
}

/// Deepest chain of isolated groups (each one allocates a layer when rendered).
fn layer_depth(group: &usvg::Group, depth: u32) -> u32 {
    let depth = depth + u32::from(group.should_isolate());
    if depth > MAX_LAYER_DEPTH {
        return depth;
    }
    let mut subs: Vec<&usvg::Group> = Vec::new();
    for node in group.children() {
        match node {
            usvg::Node::Group(g) => subs.push(g),
            usvg::Node::Text(t) => subs.push(t.flattened()),
            usvg::Node::Image(i) => {
                if let usvg::ImageKind::SVG(tree) = i.kind() {
                    subs.push(tree.root());
                }
            }
            usvg::Node::Path(_) => {}
        }
    }
    subs.extend(group.clip_path().map(|c| c.root()));
    subs.extend(group.mask().map(|m| m.root()));
    for f in group.filters() {
        for n in f.nodes() {
            if let usvg::filtra_types::Primitive::Image(g) = &n.primitive {
                subs.push(g);
            }
        }
    }
    let mut max = depth;
    for g in subs {
        max = max.max(layer_depth(g, depth));
        if max > MAX_LAYER_DEPTH {
            break;
        }
    }
    max
}

/// System fonts, loaded once (when text first needs a font).
fn fonts() -> &'static usvg::FontdbResolver {
    static FONTS: OnceLock<usvg::FontdbResolver> = OnceLock::new();
    FONTS.get_or_init(usvg::FontdbResolver::system)
}

/// Render scale for an intrinsic size: `max(1, 2048 / long side)`, capped so the long side stays <= 8192.
pub(crate) fn render_scale(width: f32, height: f32) -> f32 {
    let long = width.max(height).max(f32::MIN_POSITIVE);
    (TARGET_SIDE / long).max(1.0).min(MAX_SIDE / long)
}

/// Rasterises SVG (or gzip-compressed SVG) bytes to straight-alpha RGBA8.
pub(crate) fn render(bytes: &[u8], opts: &DecodeOptions) -> Result<Raster, EngineError> {
    let bytes = plain_svg(bytes)?;
    // No filesystem access from `<image href>`; embedded data URLs only (and never gzip inside them).
    let data_resolver = usvg::ImageHrefResolver::default_data_resolver();
    let resolvers = usvg::Resolvers {
        image_href: usvg::ImageHrefResolver {
            resolve_data: Box::new(move |mime, data, opts, res| {
                if is_gzip(&data) {
                    None
                } else {
                    data_resolver(mime, data, opts, res)
                }
            }),
            resolve_string: Box::new(|_, _, _| None),
        },
        font: fonts(),
    };
    let tree = usvg::Tree::from_data(&bytes, &usvg::Options::default(), &resolvers)
        .map_err(|e| EngineError::Decode(format!("svg: {e}")))?;
    let size = tree.size();
    let scale = render_scale(size.width(), size.height());
    let width = ((size.width() * scale).round() as u32).max(1);
    let height = ((size.height() * scale).round() as u32).max(1);
    if u64::from(width) * u64::from(height) > opts.max_pixels {
        return Err(EngineError::TooLarge {
            width,
            height,
            max_pixels: opts.max_pixels,
        });
    }
    let depth = layer_depth(tree.root(), 0);
    if depth > MAX_LAYER_DEPTH
        || u64::from(depth) * u64::from(width) * u64::from(height) * 4 > MAX_LAYER_BYTES
    {
        return Err(EngineError::Decode(format!(
            "svg: too many nested transparency, filter, mask or clip layers ({depth})"
        )));
    }
    let mut pixmap = tiny_skia::Pixmap::new(width, height)
        .ok_or_else(|| EngineError::Decode("svg: invalid raster size".into()))?;
    let transform = tiny_skia::Transform::from_scale(
        width as f32 / size.width(),
        height as f32 / size.height(),
    );
    resvg::render(&tree, transform, &mut pixmap.as_mut());
    let mut pixels = pixmap.take();
    for p in pixels.as_chunks_mut::<4>().0 {
        let a = u32::from(p[3]);
        if a == 0 {
            *p = [0; 4];
        } else if a < 255 {
            for c in &mut p[..3] {
                *c = ((u32::from(*c) * 255 + a / 2) / a).min(255) as u8;
            }
        }
    }
    Ok(Raster {
        width,
        height,
        pixels,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const SVG: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20" viewBox="0 0 40 20">
        <rect x="0" y="0" width="20" height="20" fill="#ff0000"/>
        <rect x="20" y="0" width="10" height="20" fill="#0000ff" fill-opacity="0.5"/>
    </svg>"##;

    #[test]
    fn scale_rules() {
        assert_eq!(render_scale(2048.0, 100.0), 1.0);
        assert_eq!(render_scale(1024.0, 100.0), 2.0);
        assert_eq!(render_scale(100.0, 50.0), 20.48);
        assert_eq!(render_scale(16384.0, 10.0), 0.5);
    }

    #[test]
    fn renders_with_alpha_at_scale() {
        let r = render(SVG.as_bytes(), &DecodeOptions::default()).unwrap();
        // 40 px long side -> scale 51.2 -> 2048 x 1024.
        assert_eq!((r.width, r.height), (2048, 1024));
        let px = |x: usize, y: usize| {
            let i = (y * r.width as usize + x) * 4;
            [
                r.pixels[i],
                r.pixels[i + 1],
                r.pixels[i + 2],
                r.pixels[i + 3],
            ]
        };
        assert_eq!(px(100, 500), [255, 0, 0, 255]);
        let half = px(1300, 500);
        assert!(
            half[2] > 250 && half[0] < 5 && (126..=129).contains(&half[3]),
            "{half:?}"
        );
        assert_eq!(px(2000, 500), [0, 0, 0, 0]);
    }

    #[test]
    fn sniffing_and_errors() {
        assert!(looks_like_svg(SVG.as_bytes()));
        assert!(looks_like_svg(b"<?xml version=\"1.0\"?>\n<svg></svg>"));
        assert!(!looks_like_svg(b"\x89PNG\r\n"));
        assert!(is_svg_path(Path::new("a.SVGZ")));
        assert!(render(b"<svg", &DecodeOptions::default()).is_err());
        let small = DecodeOptions {
            max_pixels: 100,
            ..DecodeOptions::default()
        };
        assert!(matches!(
            render(SVG.as_bytes(), &small),
            Err(EngineError::TooLarge { .. })
        ));
    }

    fn gzip(data: &[u8]) -> Vec<u8> {
        use std::io::Write;
        let mut enc = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
        enc.write_all(data).unwrap();
        enc.finish().unwrap()
    }

    #[test]
    fn gzip_bomb_is_rejected() {
        let mut big =
            br#"<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><!--"#.to_vec();
        big.resize(MAX_SVG_BYTES as usize + 1024, b'a');
        big.extend_from_slice(b"--></svg>");
        let z = gzip(&big);
        assert!(z.len() < 1 << 20);
        assert!(render(&z, &DecodeOptions::default()).is_err());
        // Double gzip is refused rather than handed to usvg.
        assert!(render(&gzip(&gzip(SVG.as_bytes())), &DecodeOptions::default()).is_err());
        // A normal SVGZ still works.
        assert!(render(&gzip(SVG.as_bytes()), &DecodeOptions::default()).is_ok());
    }

    #[test]
    fn oversized_file_is_rejected_before_reading() {
        let dir = std::env::temp_dir().join(format!("sc-svg-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("big.svg");
        let f = std::fs::File::create(&path).unwrap();
        f.set_len(MAX_SVG_BYTES + 1).unwrap();
        assert!(read_file(&path).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn image_href_never_reads_the_filesystem() {
        let dir = std::env::temp_dir().join(format!("sc-svg-href-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let png = dir.join("secret.png");
        let img = image::RgbaImage::from_pixel(4, 4, image::Rgba([255, 0, 0, 255]));
        img.save(&png).unwrap();
        let svg = format!(
            r#"<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="40" height="40">
            <image xlink:href="{}" width="40" height="40"/></svg>"#,
            png.display()
        );
        let r = render(svg.as_bytes(), &DecodeOptions::default()).unwrap();
        assert!(
            r.pixels.chunks(4).all(|p| p[3] == 0),
            "file content was drawn"
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }

    fn base64(data: &[u8]) -> String {
        const A: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut out = String::new();
        for c in data.chunks(3) {
            let n = c
                .iter()
                .enumerate()
                .fold(0u32, |n, (i, b)| n | u32::from(*b) << (16 - 8 * i));
            for i in 0..4 {
                out.push(if i <= c.len() {
                    A[(n >> (18 - 6 * i) & 63) as usize] as char
                } else {
                    '='
                });
            }
        }
        out
    }

    fn opaque(r: &Raster) -> usize {
        r.pixels.chunks(4).filter(|p| p[3] > 0).count()
    }

    #[test]
    fn embedded_svgs_are_drawn_but_not_gzipped_ones() {
        let with = |mime: &str, data: &[u8]| {
            format!(
                r#"<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="40" height="40">
                <image xlink:href="data:{mime};base64,{}" width="40" height="40"/></svg>"#,
                base64(data)
            )
        };
        // an SVG inside a data URL is drawn, a gzipped one is not (pictures are not drawn: no raster-images feature)
        let r = render(
            with("image/svg+xml", SVG.as_bytes()).as_bytes(),
            &DecodeOptions::default(),
        )
        .unwrap();
        assert!(opaque(&r) > 0);
        let r = render(
            with("image/svg+xml", &gzip(SVG.as_bytes())).as_bytes(),
            &DecodeOptions::default(),
        )
        .unwrap();
        assert_eq!(opaque(&r), 0, "gzipped content was drawn");
    }

    #[test]
    fn text_is_drawn_with_system_fonts() {
        let svg = r#"<svg xmlns="http://www.w3.org/2000/svg" width="200" height="60">
            <text x="10" y="45" font-size="40" font-family="sans-serif" fill="black">Hello</text></svg>"#;
        let r = render(svg.as_bytes(), &DecodeOptions::default()).unwrap();
        assert!(opaque(&r) > 1000, "no text drawn");
    }

    #[test]
    fn deep_layer_nesting_is_rejected() {
        let nest = |n: usize| {
            format!(
                r#"<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">{}<rect width="5" height="5"/>{}</svg>"#,
                r#"<g opacity="0.9">"#.repeat(n),
                "</g>".repeat(n)
            )
        };
        assert!(render(nest(8).as_bytes(), &DecodeOptions::default()).is_ok());
        assert!(render(nest(200).as_bytes(), &DecodeOptions::default()).is_err());
    }
}
