//! The formats beyond JPEG / PNG / WebP / GIF / BMP / TIFF: ICO, TGA, OpenEXR, Radiance HDR, QOI, JPEG XL, PSD,
//! camera RAW (embedded preview) and HEIC.

use image::{DynamicImage, ImageFormat, Rgb32FImage, Rgba32FImage, RgbaImage};
use sc_engine::*;
use std::path::{Path, PathBuf};

fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures")
        .join(name)
}

fn sample() -> RgbaImage {
    RgbaImage::from_fn(5, 3, |x, y| {
        image::Rgba([x as u8 * 50, y as u8 * 100, 30, 255])
    })
}

fn roundtrip(ext: &str, format: ImageFormat, name: &str) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join(format!("a.{ext}"));
    sample().save_with_format(&path, format).unwrap();
    let (r, info, _) = decode_file(&path, &DecodeOptions::default()).unwrap();
    assert_eq!(info.format, name, "{ext}");
    assert_eq!((r.width, r.height), (5, 3), "{ext}");
    assert_eq!(r.pixels, sample().into_raw(), "{ext}");
}

#[test]
fn opens_lossless_formats_of_the_image_crate() {
    roundtrip("ico", ImageFormat::Ico, "ico");
    roundtrip("tga", ImageFormat::Tga, "tga");
    roundtrip("qoi", ImageFormat::Qoi, "qoi");
}

#[test]
fn linear_float_formats_get_the_srgb_curve() {
    let dir = tempfile::tempdir().unwrap();
    // Linear 0.2159 is sRGB 128; 2.0 clips to white.
    let exr = dir.path().join("a.exr");
    let f = Rgba32FImage::from_raw(
        2,
        1,
        vec![0.215_861, 0.215_861, 0.215_861, 1.0, 2.0, 0.0, 1.0, 1.0],
    )
    .unwrap();
    DynamicImage::ImageRgba32F(f).save(&exr).unwrap();
    let (r, info, _) = decode_file(&exr, &DecodeOptions::default()).unwrap();
    assert_eq!(info.format, "exr");
    assert_eq!(r.pixels, vec![128, 128, 128, 255, 255, 0, 255, 255]);

    let hdr = dir.path().join("a.hdr");
    let f =
        Rgb32FImage::from_raw(2, 1, vec![0.215_861, 0.215_861, 0.215_861, 1.0, 1.0, 1.0]).unwrap();
    DynamicImage::ImageRgb32F(f).save(&hdr).unwrap();
    let (r, info, _) = decode_file(&hdr, &DecodeOptions::default()).unwrap();
    assert_eq!(info.format, "hdr");
    // Radiance stores a shared exponent: allow one step.
    for (got, want) in r
        .pixels
        .iter()
        .zip([128, 128, 128, 255, 255, 255, 255, 255])
    {
        assert!(got.abs_diff(want) <= 1, "{:?}", r.pixels);
    }
}

#[test]
fn opens_jpeg_xl_from_file_and_bytes() {
    let want: Vec<u8> = (0..4u8)
        .flat_map(|y| {
            (0..6u8).flat_map(move |x| [x * 40, y * 60, 200, if x < 3 { 255 } else { 128 }])
        })
        .collect();
    let path = fixture("rgba.jxl");
    let (r, info, _) = decode_file(&path, &DecodeOptions::default()).unwrap();
    assert_eq!((r.width, r.height, info.format.as_str()), (6, 4, "jxl"));
    assert!(info.has_alpha);
    assert_eq!(r.pixels, want);
    let (r, _, _) =
        decode_bytes(&std::fs::read(&path).unwrap(), &DecodeOptions::default()).unwrap();
    assert_eq!(r.pixels, want);
    let small = DecodeOptions {
        max_pixels: 10,
        ..DecodeOptions::default()
    };
    assert!(matches!(
        decode_file(&path, &small),
        Err(EngineError::TooLarge { .. })
    ));
}

#[test]
fn opens_the_flattened_image_of_a_psd() {
    let (r, info, _) =
        decode_file(&fixture("imagemagick-alpha.psd"), &DecodeOptions::default()).unwrap();
    assert_eq!((r.width, r.height, info.format.as_str()), (6, 4, "psd"));
    assert!(info.has_alpha);
    assert_eq!(&r.pixels[..4], &[0, 0, 255, 255]);
    let a = r.pixels[4 * 5 + 3];
    assert!(
        a.abs_diff(128) <= 1 && r.pixels[4 * 5] == 255,
        "{:?}",
        &r.pixels[20..24]
    );
}

#[test]
fn opens_a_greyscale_psd() {
    let (r, info, _) =
        decode_file(&fixture("imagemagick-grey.psd"), &DecodeOptions::default()).unwrap();
    assert_eq!((r.width, r.height), (4, 2));
    assert!(!info.has_alpha);
    for p in r.pixels.as_chunks::<4>().0 {
        assert!(p[0] == p[1] && p[1] == p[2] && p[3] == 255, "{p:?}");
    }
}

/// A minimal 8-bit RGB PSD, raw composite, with an optional ICC resource.
fn psd(w: u32, h: u32, depth: u16, mode: u16, rgb: [u8; 3]) -> Vec<u8> {
    let mut b = b"8BPS".to_vec();
    b.extend_from_slice(&1u16.to_be_bytes());
    b.extend_from_slice(&[0; 6]);
    b.extend_from_slice(&3u16.to_be_bytes());
    b.extend_from_slice(&h.to_be_bytes());
    b.extend_from_slice(&w.to_be_bytes());
    b.extend_from_slice(&depth.to_be_bytes());
    b.extend_from_slice(&mode.to_be_bytes());
    b.extend_from_slice(&0u32.to_be_bytes()); // colour mode data
    b.extend_from_slice(&0u32.to_be_bytes()); // image resources
    b.extend_from_slice(&0u32.to_be_bytes()); // layers and masks
    b.extend_from_slice(&0u16.to_be_bytes()); // raw image data
    for c in rgb {
        b.extend(std::iter::repeat_n(c, (w * h) as usize));
    }
    b
}

#[test]
fn psd_without_layers_and_unsupported_modes() {
    let dir = tempfile::tempdir().unwrap();
    let ok = dir.path().join("a.psd");
    std::fs::write(&ok, psd(3, 2, 8, 3, [10, 20, 30])).unwrap();
    let (r, info, _) = decode_file(&ok, &DecodeOptions::default()).unwrap();
    assert_eq!((r.width, r.height), (3, 2));
    assert!(!info.has_alpha);
    assert_eq!(&r.pixels[..4], &[10, 20, 30, 255]);

    let cmyk = dir.path().join("c.psd");
    std::fs::write(&cmyk, psd(3, 2, 8, 4, [0, 0, 0])).unwrap();
    let e = decode_file(&cmyk, &DecodeOptions::default()).unwrap_err();
    assert!(
        matches!(&e, EngineError::Unsupported(m) if m.contains("CMYK")),
        "{e}"
    );

    let deep = dir.path().join("d.psd");
    std::fs::write(&deep, psd(3, 2, 16, 3, [0, 0, 0])).unwrap();
    assert!(matches!(
        decode_file(&deep, &DecodeOptions::default()),
        Err(EngineError::Unsupported(_))
    ));

    let broken = dir.path().join("e.psd");
    std::fs::write(&broken, &psd(3, 2, 8, 3, [1, 2, 3])[..40]).unwrap();
    assert!(decode_file(&broken, &DecodeOptions::default()).is_err());
}

/// A TIFF-like RAW file (orientation 6 in IFD0) holding a small thumbnail and a bigger preview JPEG.
fn fake_raw() -> Vec<u8> {
    let jpeg = |w: u32, h: u32| {
        let mut out = Vec::new();
        let img = image::RgbImage::from_pixel(w, h, image::Rgb([200, 40, 40]));
        img.write_to(&mut std::io::Cursor::new(&mut out), ImageFormat::Jpeg)
            .unwrap();
        out
    };
    let mut b = b"II*\0\x08\0\0\0".to_vec();
    b.extend_from_slice(&[1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0]);
    b.extend_from_slice(&[0xFF, 0xD8, 0xFF, 0x00, 1, 2, 3]); // a false start
    b.extend(jpeg(16, 8));
    b.extend_from_slice(&[0x55; 100]); // sensor data
    b.extend(jpeg(64, 32));
    b.extend_from_slice(&[0x55; 100]);
    b
}

#[test]
fn raw_without_a_system_decoder_shows_its_largest_preview() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("IMG_0001.NEF");
    std::fs::write(&path, fake_raw()).unwrap();
    let (r, info, _) = decode_file(&path, &DecodeOptions::default()).unwrap();
    assert_eq!(info.format, "raw");
    // 64x32 preview, turned by the RAW's orientation 6.
    assert_eq!((r.width, r.height, info.exif_orientation), (32, 64, 6));
    assert!(r.pixels[0].abs_diff(200) < 8 && r.pixels[1].abs_diff(40) < 8);

    let empty = dir.path().join("b.dng");
    std::fs::write(&empty, b"II*\0\x08\0\0\0\0\0").unwrap();
    assert!(matches!(
        decode_file(&empty, &DecodeOptions::default()),
        Err(EngineError::Unsupported(_))
    ));
}

#[cfg(not(any(target_os = "macos", windows)))]
#[test]
fn heic_says_it_needs_a_system_decoder() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("photo.HEIC");
    std::fs::write(&path, b"\0\0\0\x18ftypheic\0\0\0\0mif1heic").unwrap();
    assert!(matches!(
        decode_file(&path, &DecodeOptions::default()),
        Err(EngineError::Unsupported(_))
    ));
}

#[test]
fn extension_lists_are_lowercase_and_distinct() {
    for e in HEIF_EXTENSIONS.iter().chain(RAW_EXTENSIONS) {
        assert_eq!(*e, e.to_ascii_lowercase());
    }
    assert!(!RAW_EXTENSIONS.iter().any(|e| HEIF_EXTENSIONS.contains(e)));
}

/// GIMP files against the flattened PNG GIMP itself exported (`tests/fixtures/xcf/make.scm`).
#[test]
fn xcf_layers_are_stacked_like_gimp() {
    // Linear-light files differ by a few levels in dark Multiply areas.
    for (name, bits, tolerance) in [
        ("rgb8", 8, 0),
        ("grey8", 8, 0),
        ("indexed", 8, 0),
        ("rgbhalf", 16, 0),
        ("rgbfloat", 32, 6),
    ] {
        let (r, info, _) = decode_file(
            &fixture(&format!("xcf/{name}.xcf")),
            &DecodeOptions::default(),
        )
        .unwrap();
        let (gimp, _, _) = decode_file(
            &fixture(&format!("xcf/{name}.png")),
            &DecodeOptions::default(),
        )
        .unwrap();
        assert_eq!(info.format, "xcf", "{name}");
        assert_eq!(info.source_bit_depth, bits, "{name}");
        assert_eq!((r.width, r.height), (gimp.width, gimp.height), "{name}");
        let worst = r
            .pixels
            .iter()
            .zip(&gimp.pixels)
            .map(|(a, b)| a.abs_diff(*b))
            .max()
            .unwrap();
        assert!(worst <= tolerance, "{name}: off by {worst}");
    }
    // From memory too.
    let bytes = std::fs::read(fixture("xcf/rgb8.xcf")).unwrap();
    let (r, info, _) = decode_bytes(&bytes, &DecodeOptions::default()).unwrap();
    assert_eq!((info.format.as_str(), r.width, r.height), ("xcf", 150, 90));
}
