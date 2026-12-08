use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::PngEncoder;
use image::{ExtendedColorType, ImageEncoder};
use lcms2::{CIExyY, CIExyYTRIPLE, Profile, ToneCurve};
use sc_engine::*;
use std::path::{Path, PathBuf};
use std::sync::Arc;

fn tmp() -> tempfile::TempDir {
    tempfile::tempdir().unwrap()
}

fn gradient(w: u32, h: u32) -> Vec<u8> {
    let mut v = Vec::with_capacity((w * h * 4) as usize);
    for y in 0..h {
        for x in 0..w {
            v.extend_from_slice(&[(x * 255 / w) as u8, (y * 255 / h) as u8, 128, 255]);
        }
    }
    v
}

fn write_png(path: &Path, w: u32, h: u32, rgba: &[u8], icc: Option<Vec<u8>>) {
    let f = std::fs::File::create(path).unwrap();
    let mut enc = PngEncoder::new(f);
    if let Some(icc) = icc {
        enc.set_icc_profile(icc).unwrap();
    }
    enc.write_image(rgba, w, h, ExtendedColorType::Rgba8)
        .unwrap();
}

fn write_jpeg(path: &Path, w: u32, h: u32) {
    let rgba = gradient(w, h);
    let rgb: Vec<u8> = rgba.chunks(4).flat_map(|p| [p[0], p[1], p[2]]).collect();
    let f = std::fs::File::create(path).unwrap();
    JpegEncoder::new_with_quality(f, 85)
        .write_image(&rgb, w, h, ExtendedColorType::Rgb8)
        .unwrap();
}

fn p3_profile() -> Vec<u8> {
    p3_profile_desc(None)
}

fn p3_profile_desc(desc: Option<&str>) -> Vec<u8> {
    let d65 = CIExyY {
        x: 0.3127,
        y: 0.3290,
        Y: 1.0,
    };
    let prim = CIExyYTRIPLE {
        Red: CIExyY {
            x: 0.680,
            y: 0.320,
            Y: 1.0,
        },
        Green: CIExyY {
            x: 0.265,
            y: 0.690,
            Y: 1.0,
        },
        Blue: CIExyY {
            x: 0.150,
            y: 0.060,
            Y: 1.0,
        },
    };
    let curve =
        ToneCurve::new_parametric(4, &[2.4, 1.0 / 1.055, 0.055 / 1.055, 1.0 / 12.92, 0.04045])
            .unwrap();
    let mut p = Profile::new_rgb(&d65, &prim, &[&curve, &curve, &curve]).unwrap();
    if let Some(d) = desc {
        let mut mlu = lcms2::MLU::new(1);
        mlu.set_text_ascii(d, lcms2::Locale::none());
        p.write_tag(
            lcms2::TagSignature::ProfileDescriptionTag,
            lcms2::Tag::MLU(&mlu),
        );
    }
    p.icc().unwrap()
}

#[test]
fn icc_p3_converts_and_preserves_alpha() {
    let dir = tmp();
    let px = [200u8, 60, 60, 123];
    let rgba: Vec<u8> = px.iter().copied().cycle().take(16 * 16 * 4).collect();
    let tagged = dir.path().join("p3.png");
    let plain = dir.path().join("plain.png");
    write_png(&tagged, 16, 16, &rgba, Some(p3_profile()));
    write_png(&plain, 16, 16, &rgba, None);
    let opts = DecodeOptions::default();
    let (a, ia, _) = decode_file(&tagged, &opts).unwrap();
    let (b, ib, _) = decode_file(&plain, &opts).unwrap();
    assert!(ia.color_converted && ia.icc_profile.is_some());
    assert!(!ib.color_converted && ib.icc_profile.is_none());
    let diff: i32 = (0..3)
        .map(|i| (i32::from(a.pixels[i]) - i32::from(b.pixels[i])).abs())
        .sum();
    assert!(diff > 10, "saturated color should change, diff {diff}");
    assert_eq!(a.pixels[3], 123);
    assert!(a.pixels.chunks(4).all(|p| p[3] == 123));
    // color_manage = false leaves the pixels alone.
    let off = DecodeOptions {
        color_manage: false,
        ..opts
    };
    let (c, ic, _) = decode_file(&tagged, &off).unwrap();
    assert!(!ic.color_converted);
    assert_eq!(c.pixels, b.pixels);
}

#[test]
fn too_large_is_rejected_before_decode() {
    let dir = tmp();
    let p = dir.path().join("a.png");
    write_png(&p, 40, 30, &gradient(40, 30), None);
    let opts = DecodeOptions {
        max_pixels: 1000,
        color_manage: true,
    };
    match decode_file(&p, &opts) {
        Err(EngineError::TooLarge {
            width: 40,
            height: 30,
            max_pixels: 1000,
        }) => {}
        other => panic!("unexpected {:?}", other.map(|_| ())),
    }
}

#[test]
fn garbage_file_errors_without_panic() {
    let dir = tmp();
    let p = dir.path().join("bad.jpg");
    std::fs::write(&p, b"not an image at all").unwrap();
    assert!(decode_file(&p, &DecodeOptions::default()).is_err());
    let mut jpeg = Vec::new();
    {
        let rgb = vec![100u8; 64 * 64 * 3];
        JpegEncoder::new(&mut jpeg)
            .write_image(&rgb, 64, 64, ExtendedColorType::Rgb8)
            .unwrap();
    }
    jpeg.truncate(jpeg.len() / 2);
    let _ = decode_bytes(&jpeg, &DecodeOptions::default());
    assert!(decode_file(&dir.path().join("missing.png"), &DecodeOptions::default()).is_err());
}

fn img_files(dir: &Path, n: usize, w: u32, h: u32) -> Vec<PathBuf> {
    (0..n)
        .map(|i| {
            let p = dir.join(format!("i{i}.jpg"));
            write_jpeg(&p, w + i as u32, h);
            p
        })
        .collect()
}

#[test]
fn store_budget_eviction_never_evicts_active() {
    let dir = tmp();
    let files = img_files(dir.path(), 3, 600, 600);
    // One 600x600 pyramid is ~1.9 MB; budget fits roughly one and a half.
    let store = ImageStore::new(3_000_000, DecodeOptions::default());
    let (a, from_cache) = store.open(&files[0]).unwrap();
    assert!(!from_cache);
    assert_eq!(a.id, 1);
    // Preloads fit only by evicting the active image -> skipped or evicting themselves, never the active one.
    let _ = store.preload(&files[1]).unwrap();
    assert!(store.get(a.id).is_some());
    let (b, _) = store.open(&files[2]).unwrap();
    assert!(store.get(b.id).is_some(), "new active stays");
    assert!(store.stats().resident_bytes <= 3_000_000 || store.stats().open_images == 1);
    // Reopening resolves from cache when still resident.
    let (b2, cached) = store.open(&files[2]).unwrap();
    assert!(cached && b2.id == b.id);
    // Ids never reused.
    let id_before = b.id;
    store.close(b.id);
    let (c, _) = store.open(&files[2]).unwrap();
    assert!(c.id > id_before);
}

#[test]
fn store_lru_evicts_oldest_non_active() {
    let dir = tmp();
    let files = img_files(dir.path(), 3, 600, 600);
    let one = {
        let s = ImageStore::new(u64::MAX, DecodeOptions::default());
        s.open(&files[0]).unwrap().0.pyramid.memory_bytes()
    };
    let store = ImageStore::new(one * 2 + one / 2, DecodeOptions::default());
    let (a, _) = store.open(&files[0]).unwrap();
    let (b, _) = store.open(&files[1]).unwrap();
    let (c, _) = store.open(&files[2]).unwrap(); // evicts a (oldest, non-active)
    assert!(store.get(a.id).is_none());
    assert!(store.get(b.id).is_some());
    assert!(store.get(c.id).is_some());
    assert_eq!(store.stats().open_images, 2);
}

#[test]
fn concurrent_open_decodes_once() {
    let dir = tmp();
    let files = img_files(dir.path(), 1, 1500, 1200);
    let store = Arc::new(ImageStore::new(u64::MAX, DecodeOptions::default()));
    let results: Vec<_> = std::thread::scope(|s| {
        let hs: Vec<_> = (0..6)
            .map(|_| {
                let st = store.clone();
                let p = files[0].clone();
                s.spawn(move || st.open(&p).unwrap())
            })
            .collect();
        hs.into_iter().map(|h| h.join().unwrap()).collect()
    });
    assert_eq!(results.iter().filter(|(_, cached)| !cached).count(), 1);
    assert!(results.iter().all(|(i, _)| i.id == results[0].0.id));
    assert_eq!(store.stats().open_images, 1);
}

#[test]
fn failed_open_can_be_retried() {
    let dir = tmp();
    let p = dir.path().join("x.jpg");
    std::fs::write(&p, b"junk").unwrap();
    let store = ImageStore::new(u64::MAX, DecodeOptions::default());
    assert!(store.open(&p).is_err());
    write_jpeg(&p, 64, 64);
    assert!(store.open(&p).is_ok());
}

#[test]
fn summary_shape() {
    let dir = tmp();
    let files = img_files(dir.path(), 1, 1000, 700);
    let store = ImageStore::new(u64::MAX, DecodeOptions::default());
    let (img, _) = store.open(&files[0]).unwrap();
    let v = serde_json::to_value(img.summary(false)).unwrap();
    assert_eq!(v["docId"], 1);
    assert_eq!(v["fileName"], "i0.jpg");
    assert_eq!(v["tileSize"], 512);
    assert_eq!(v["width"], 1000);
    assert_eq!(v["levels"].as_array().unwrap().len(), 2);
    assert_eq!(v["levels"][0]["cols"], 2);
    assert!(v["timings"]["pyramidMs"].is_number());
    assert_eq!(v["fromCache"], false);
    assert!(v["iccProfile"].is_null());
}

#[test]
fn thumbnail_aspect_and_max_side() {
    let dir = tmp();
    let p = dir.path().join("t.jpg");
    write_jpeg(&p, 1000, 500);
    let t = thumbnail(&p, 256).unwrap();
    assert_eq!((t.width, t.height), (256, 128));
    assert_eq!(t.mime, "image/jpeg");
    let small = thumbnail(&p, 4000).unwrap();
    assert_eq!((small.width, small.height), (1000, 500));
    let png = dir.path().join("t.png");
    write_png(&png, 300, 600, &gradient(300, 600), None);
    let t = thumbnail(&png, 100).unwrap();
    assert_eq!((t.width, t.height), (50, 100));
    assert_eq!(t.mime, "image/png");
}

#[test]
fn encode_round_trip() {
    let raster = Raster {
        width: 20,
        height: 10,
        pixels: gradient(20, 10),
    };
    let png = encode(&raster, ExportFormat::Png).unwrap();
    let (back, info, _) = decode_bytes(&png, &DecodeOptions::default()).unwrap();
    assert_eq!(info.format, "png");
    assert_eq!(back.pixels, raster.pixels);
    let jpg = encode(&raster, ExportFormat::Jpeg { quality: 90 }).unwrap();
    let (back, info, _) = decode_bytes(&jpg, &DecodeOptions::default()).unwrap();
    assert_eq!(info.format, "jpeg");
    assert_eq!((back.width, back.height), (20, 10));
    assert!(
        encode(
            &Raster {
                width: 5,
                height: 5,
                pixels: vec![0; 3]
            },
            ExportFormat::Png
        )
        .is_err()
    );
}

#[test]
fn export_format_by_extension() {
    assert_eq!(
        export_format_for_path(Path::new("a.PNG")),
        Some(ExportFormat::Png)
    );
    assert_eq!(
        export_format_for_path(Path::new("a.jpeg")),
        Some(ExportFormat::Jpeg { quality: 90 })
    );
    assert_eq!(
        export_format_for_path(Path::new("a.jpg")),
        Some(ExportFormat::Jpeg { quality: 90 })
    );
    assert_eq!(export_format_for_path(Path::new("a.gif")), None);
    assert_eq!(export_format_for_path(Path::new("a")), None);
}

#[test]
fn srgb_profile_is_skipped_p3_is_converted_even_if_named_srgb() {
    let dir = tmp();
    let rgba: Vec<u8> = [200u8, 60, 60, 255]
        .iter()
        .copied()
        .cycle()
        .take(16 * 16 * 4)
        .collect();
    let opts = DecodeOptions::default();
    let cases = [
        ("srgb.png", Profile::new_srgb().icc().unwrap(), false),
        ("p3.png", p3_profile(), true),
        (
            "p3named.png",
            p3_profile_desc(Some("sRGB IEC61966-2.1")),
            true,
        ),
    ];
    for (name, icc, expect) in cases {
        let p = dir.path().join(name);
        write_png(&p, 16, 16, &rgba, Some(icc));
        let (_, info, _) = decode_file(&p, &opts).unwrap();
        assert_eq!(info.color_converted, expect, "{name}");
        assert!(info.icc_profile.is_some());
    }
}

#[test]
fn thumbnail_alpha_edge_has_no_dark_fringe() {
    let dir = tmp();
    let (w, h) = (64u32, 8u32);
    let mut px = Vec::new();
    for _ in 0..h {
        for x in 0..w {
            if x < w / 2 {
                px.extend_from_slice(&[255, 0, 0, 0]);
            } else {
                px.extend_from_slice(&[0, 0, 255, 255]);
            }
        }
    }
    let p = dir.path().join("edge.png");
    write_png(&p, w, h, &px, None);
    let t = thumbnail(&p, 10).unwrap();
    let img = image::load_from_memory(&t.bytes).unwrap().to_rgba8();
    for q in img.pixels() {
        // Transparent red + opaque blue: any visible pixel must be pure blue, never a dark mix.
        if q[3] > 0 {
            assert!(q[0] <= 3 && q[1] <= 3, "fringe: {q:?}");
            assert!(q[2] >= 252, "dark fringe: {q:?}");
        }
    }
}

/// A 4x2 raster: left half opaque red, right half fully transparent green.
fn alpha_raster() -> Raster {
    let mut pixels = Vec::new();
    for _ in 0..2 {
        for x in 0..4 {
            pixels.extend_from_slice(if x < 2 {
                &[255, 0, 0, 255]
            } else {
                &[0, 255, 0, 0]
            });
        }
    }
    Raster {
        width: 4,
        height: 2,
        pixels,
    }
}

fn decode_back(bytes: &[u8]) -> (Raster, SourceInfo) {
    let (r, info, _) = decode_bytes(bytes, &DecodeOptions::default()).unwrap();
    (r, info)
}

#[test]
fn export_webp_lossless_is_exact_and_keeps_alpha() {
    let raster = Raster {
        width: 20,
        height: 10,
        pixels: gradient(20, 10),
    };
    let bytes = encode(&raster, ExportFormat::Webp { quality: None }).unwrap();
    let (back, info) = decode_back(&bytes);
    assert_eq!(info.format, "webp");
    assert_eq!(back.pixels, raster.pixels);
    let (back, _) =
        decode_back(&encode(&alpha_raster(), ExportFormat::Webp { quality: None }).unwrap());
    assert_eq!(back.pixels[3], 255);
    assert_eq!(back.pixels[4 * 3 + 3], 0);
}

#[test]
fn export_webp_lossy_decodes_and_quality_changes_size() {
    let raster = Raster {
        width: 64,
        height: 64,
        pixels: gradient(64, 64),
    };
    let low = encode(&raster, ExportFormat::Webp { quality: Some(10) }).unwrap();
    let high = encode(&raster, ExportFormat::Webp { quality: Some(95) }).unwrap();
    assert!(low.len() < high.len());
    let (back, info) = decode_back(&high);
    assert_eq!(info.format, "webp");
    assert_eq!((back.width, back.height), (64, 64));
    let diff: u64 = back
        .pixels
        .iter()
        .zip(&raster.pixels)
        .map(|(a, b)| u64::from(a.abs_diff(*b)))
        .sum();
    assert!(diff / (64 * 64 * 4) < 6, "mean error too high");
    // Lossy keeps alpha.
    let (back, _) =
        decode_back(&encode(&alpha_raster(), ExportFormat::Webp { quality: Some(90) }).unwrap());
    assert_eq!(back.pixels[3], 255);
    assert_eq!(back.pixels[4 * 3 + 3], 0);
}

#[test]
fn export_tiff_exact_with_alpha_and_bmp_flattens_on_white() {
    let raster = alpha_raster();
    let tiff = encode(&raster, ExportFormat::Tiff).unwrap();
    let (back, info) = decode_back(&tiff);
    assert_eq!(info.format, "tiff");
    assert_eq!(back.pixels[..4], [255, 0, 0, 255]);
    assert_eq!(back.pixels[4 * 3 + 3], 0);
    let bmp = encode(&raster, ExportFormat::Bmp).unwrap();
    let (back, info) = decode_back(&bmp);
    assert_eq!(info.format, "bmp");
    assert_eq!(back.pixels[..4], [255, 0, 0, 255]);
    assert_eq!(back.pixels[4 * 3..4 * 3 + 4], [255, 255, 255, 255]);
    // JPEG also flattens onto white.
    let jpg = encode(&raster, ExportFormat::Jpeg { quality: 95 }).unwrap();
    let (back, _) = decode_back(&jpg);
    assert!(back.pixels[4 * 3] > 240 && back.pixels[4 * 3 + 1] > 240);
}

#[test]
fn export_format_for_new_extensions() {
    let f = |n: &str| export_format_for_path(Path::new(n));
    assert_eq!(f("a.webp"), Some(ExportFormat::Webp { quality: Some(90) }));
    assert_eq!(f("a.TIF"), Some(ExportFormat::Tiff));
    assert_eq!(f("a.tiff"), Some(ExportFormat::Tiff));
    assert_eq!(f("a.bmp"), Some(ExportFormat::Bmp));
}

#[test]
fn svg_opens_through_the_store_and_thumbnails() {
    let dir = tmp();
    let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50">
        <rect width="50" height="50" fill="#00ff00"/></svg>"##;
    let path = dir.path().join("pic.svg");
    std::fs::write(&path, svg).unwrap();
    let store = ImageStore::new(u64::MAX, DecodeOptions::default());
    let (img, _) = store.open(&path).unwrap();
    let s = img.summary(false);
    assert_eq!(s.format, "svg");
    assert!(s.has_alpha);
    // 100 px long side -> scale 20.48.
    assert_eq!((s.width, s.height), (2048, 1024));
    let t = thumbnail(&path, 200).unwrap();
    assert_eq!((t.width, t.height), (200, 100));
    assert_eq!(t.mime, "image/png");
    // SVGZ.
    use std::io::Write;
    let mut enc = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
    enc.write_all(svg.as_bytes()).unwrap();
    let zpath = dir.path().join("pic.svgz");
    std::fs::write(&zpath, enc.finish().unwrap()).unwrap();
    let (raster, info, _) = decode_file(&zpath, &DecodeOptions::default()).unwrap();
    assert_eq!(info.format, "svg");
    assert_eq!((raster.width, raster.height), (2048, 1024));
}

#[test]
fn ora_opens_through_the_store_and_thumbnails() {
    let dir = tmp();
    let image = image::RgbaImage::from_raw(40, 20, gradient(40, 20)).unwrap();
    let doc = sc_ora::Document {
        width: 40,
        height: 20,
        layers: vec![sc_ora::Layer {
            name: "Background".into(),
            x: 0,
            y: 0,
            opacity: 1.0,
            visible: true,
            blend: sc_ora::Blend::Normal,
            foreign_op: None,
            image,
        }],
    };
    let path = dir.path().join("pic.ora");
    sc_ora::write(&doc, &path).unwrap();
    let store = ImageStore::new(u64::MAX, DecodeOptions::default());
    let (img, _) = store.open(&path).unwrap();
    let s = img.summary(false);
    assert_eq!(s.format, "ora");
    assert!(s.has_alpha);
    assert_eq!((s.width, s.height), (40, 20));
    store.preload(&path).unwrap();
    let t = thumbnail(&path, 20).unwrap();
    assert_eq!((t.width, t.height), (20, 10));
}

#[test]
fn webp_rejects_sides_over_16383() {
    for (w, h) in [(16384u32, 1u32), (1, 16384)] {
        let raster = Raster {
            width: w,
            height: h,
            pixels: vec![200; (w * h * 4) as usize],
        };
        for q in [None, Some(80)] {
            let err = encode(&raster, ExportFormat::Webp { quality: q }).unwrap_err();
            assert!(err.to_string().contains("16383"), "{err}");
        }
    }
    let ok = Raster {
        width: 16383,
        height: 1,
        pixels: vec![200; 16383 * 4],
    };
    let bytes = encode(&ok, ExportFormat::Webp { quality: None }).unwrap();
    assert_eq!(
        decode_bytes(&bytes, &DecodeOptions::default())
            .unwrap()
            .0
            .width,
        16383
    );
}
