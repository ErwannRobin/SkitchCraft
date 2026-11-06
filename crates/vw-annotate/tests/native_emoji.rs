//! Emoji stickers drawn by the platform font (registered PNG) replace the bundled artwork in exports.

use vw_annotate::{Annotation, Color, FontSet, Point, render, set_native_emoji};

fn solid_png(side: u32, rgba: [u8; 4]) -> Vec<u8> {
    let mut out = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut out, side, side);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        let mut w = enc.write_header().unwrap();
        w.write_image_data(&rgba.repeat((side * side) as usize))
            .unwrap();
    }
    out
}

fn emoji(glyph: &str) -> Annotation {
    Annotation::Emoji {
        id: "e".into(),
        center: Point { x: 50.0, y: 50.0 },
        size: 40.0,
        glyph: glyph.into(),
        rotation: 0.0,
        outline: Color {
            r: 0,
            g: 0,
            b: 0,
            a: 0,
        },
    }
}

#[test]
fn registered_bitmap_is_drawn_instead_of_the_bundled_svg() {
    let id = vw_annotate::emoji_ids().next().expect("bundled emoji");
    set_native_emoji(id, &solid_png(32, [0, 0, 255, 255])).unwrap();
    let (w, h) = (100u32, 100u32);
    let mut buf = [255u8, 255, 255, 255].repeat((w * h) as usize);
    render(w, h, &mut buf, &[emoji(id)], &FontSet::empty()).unwrap();
    let i = ((50 * w + 50) * 4) as usize;
    assert_eq!(&buf[i..i + 4], &[0, 0, 255, 255]);
    // outside the 40 px box stays untouched (apart from the soft shadow)
    let j = ((5 * w + 5) * 4) as usize;
    assert_eq!(&buf[j..j + 4], &[255, 255, 255, 255]);
}

#[test]
fn bad_bitmaps_are_refused() {
    assert!(set_native_emoji("1f600", b"not a png").is_err());
    assert!(set_native_emoji("", &solid_png(8, [0; 4])).is_err());
}
