//! Image annotations: PNG data URL stretched into bounds, rotation, opacity, bad data.

use base64::Engine as _;
use sc_annotate::{Annotation, FontSet, Rect, RedactionMethod, render};

/// A `w`x`h` opaque PNG data URL of one colour.
fn data_url(w: u32, h: u32, rgba: [u8; 4]) -> String {
    let mut pm = tiny_skia::Pixmap::new(w, h).unwrap();
    pm.fill(tiny_skia::Color::from_rgba8(
        rgba[0], rgba[1], rgba[2], rgba[3],
    ));
    let png = pm.encode_png().unwrap();
    format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(png)
    )
}

fn image(bounds: Rect, src: String, rotation: Option<f64>, opacity: Option<f64>) -> Annotation {
    Annotation::Image {
        id: "i".into(),
        bounds,
        src,
        rotation,
        opacity,
        outline: None,
    }
}

fn rect(x: f64, y: f64, width: f64, height: f64) -> Rect {
    Rect {
        x,
        y,
        width,
        height,
    }
}

fn px(b: &[u8], w: u32, x: u32, y: u32) -> [u8; 4] {
    let i = ((y * w + x) * 4) as usize;
    [b[i], b[i + 1], b[i + 2], b[i + 3]]
}

fn white(w: u32, h: u32) -> Vec<u8> {
    vec![255u8; (w * h * 4) as usize]
}

#[test]
fn draws_scaled_into_bounds() {
    let (w, h) = (40u32, 40u32);
    let mut b = white(w, h);
    let a = [image(
        rect(10.0, 10.0, 20.0, 10.0),
        data_url(4, 2, [255, 0, 0, 255]),
        None,
        None,
    )];
    let report = render(w, h, &mut b, &a, &FontSet::empty()).unwrap();
    assert_eq!(report.drawn, 1);
    assert!(report.warnings.is_empty(), "{:?}", report.warnings);
    assert_eq!(px(&b, w, 20, 15), [255, 0, 0, 255]);
    assert_eq!(px(&b, w, 5, 15), [255, 255, 255, 255]);
    assert_eq!(px(&b, w, 20, 25), [255, 255, 255, 255]);
    assert_eq!(px(&b, w, 31, 15), [255, 255, 255, 255]);
}

#[test]
fn rotation_turns_the_box_around_its_centre() {
    let (w, h) = (60u32, 60u32);
    let mut b = white(w, h);
    // a 40x10 bar centred at (30,30), rotated 90 degrees: becomes vertical
    let a = [image(
        rect(10.0, 25.0, 40.0, 10.0),
        data_url(8, 2, [0, 0, 255, 255]),
        Some(90.0),
        None,
    )];
    render(w, h, &mut b, &a, &FontSet::empty()).unwrap();
    assert_eq!(px(&b, w, 30, 12), [0, 0, 255, 255]);
    assert_eq!(px(&b, w, 30, 48), [0, 0, 255, 255]);
    assert_eq!(px(&b, w, 12, 30), [255, 255, 255, 255]);
    assert_eq!(px(&b, w, 48, 30), [255, 255, 255, 255]);
}

#[test]
fn opacity_blends_with_what_is_below() {
    let (w, h) = (20u32, 20u32);
    let mut b = white(w, h);
    let a = [image(
        rect(0.0, 0.0, 20.0, 20.0),
        data_url(2, 2, [0, 0, 0, 255]),
        None,
        Some(0.5),
    )];
    render(w, h, &mut b, &a, &FontSet::empty()).unwrap();
    let p = px(&b, w, 10, 10);
    assert!((120..=135).contains(&p[0]), "{p:?}");
    assert_eq!(p[3], 255);
}

#[test]
fn bad_data_is_skipped_with_a_warning() {
    let (w, h) = (20u32, 20u32);
    for src in [
        "not a url".to_string(),
        "data:image/png;base64,@@@@".to_string(),
        "data:image/png;base64,AAAA".to_string(),
        "data:image/jpeg;base64,AAAA".to_string(),
        String::new(),
    ] {
        let mut b = white(w, h);
        let a = [image(rect(0.0, 0.0, 10.0, 10.0), src, None, None)];
        let report = render(w, h, &mut b, &a, &FontSet::empty()).unwrap();
        assert_eq!(report.drawn, 0);
        assert_eq!(report.warnings.len(), 1, "{:?}", report.warnings);
        assert_eq!(b, white(w, h));
    }
}

#[test]
fn json_roundtrip() {
    let json = r#"{"kind":"image","id":"x","bounds":{"x":1,"y":2,"width":3,"height":4},"src":"data:image/png;base64,AA"}"#;
    let a: Annotation = serde_json::from_str(json).unwrap();
    match &a {
        Annotation::Image {
            rotation,
            opacity,
            outline,
            ..
        } => assert!(rotation.is_none() && opacity.is_none() && outline.is_none()),
        _ => panic!("not an image"),
    }
    let v: serde_json::Value = serde_json::to_value(&a).unwrap();
    assert_eq!(v["kind"], "image");
}

#[test]
fn redaction_applies_on_top_of_image_layers() {
    let (w, h) = (40u32, 40u32);
    let red = Annotation::Redaction {
        id: "x".into(),
        bounds: rect(10.0, 10.0, 10.0, 10.0),
        method: RedactionMethod::Solid,
        shape: Default::default(),
    };
    let img = image(
        rect(0.0, 0.0, 30.0, 30.0),
        data_url(4, 4, [255, 0, 0, 255]),
        None,
        None,
    );
    // whatever the array order, the image is part of the picture and the redaction sits on it
    for list in [[img.clone(), red.clone()], [red.clone(), img.clone()]] {
        let mut b = white(w, h);
        let report = render(w, h, &mut b, &list, &FontSet::empty()).unwrap();
        assert!(report.redactions_verified, "{:?}", report.warnings);
        assert_eq!(px(&b, w, 15, 15), [0, 0, 0, 255]);
        assert_eq!(px(&b, w, 5, 5), [255, 0, 0, 255]);
        assert_eq!(px(&b, w, 35, 35), [255, 255, 255, 255]);
    }
}

#[test]
fn strong_downscale_averages_instead_of_aliasing() {
    // 64x64 checkerboard of black/white 1px cells drawn at 8x8: should read mid grey, not black or white
    let mut pm = tiny_skia::Pixmap::new(64, 64).unwrap();
    for y in 0..64u32 {
        for x in 0..64u32 {
            let v = if (x + y) % 2 == 0 { 0 } else { 255 };
            pm.pixels_mut()[(y * 64 + x) as usize] =
                tiny_skia::ColorU8::from_rgba(v, v, v, 255).premultiply();
        }
    }
    let src = format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(pm.encode_png().unwrap())
    );
    let (w, h) = (8u32, 8u32);
    let mut b = white(w, h);
    let a = [image(rect(0.0, 0.0, 8.0, 8.0), src, None, None)];
    render(w, h, &mut b, &a, &FontSet::empty()).unwrap();
    for y in 1..7 {
        for x in 1..7 {
            let v = px(&b, w, x, y)[0];
            assert!((100..=156).contains(&v), "({x},{y}) = {v}");
        }
    }
}
