//! Renders a Skitch-like composition: `cargo run -p sc-annotate --example demo -- out.png`.

use sc_annotate::*;

const WHITE: Color = Color::WHITE;

const W: u32 = 1600;
const H: u32 = 1000;

fn c(r: u8, g: u8, b: u8, a: u8) -> Color {
    Color { r, g, b, a }
}
fn p(x: f64, y: f64) -> Point {
    Point { x, y }
}
fn r(x: f64, y: f64, width: f64, height: f64) -> Rect {
    Rect {
        x,
        y,
        width,
        height,
    }
}

fn main() {
    let out = std::env::args().nth(1).expect("usage: demo <out.png>");
    let mut px = vec![0u8; (W * H * 4) as usize];
    for y in 0..H {
        for x in 0..W {
            let t = (x as f32 / W as f32 + y as f32 / H as f32) / 2.0;
            let i = ((y * W + x) * 4) as usize;
            let v = [10.0 + 14.0 * t, 14.0 + 16.0 * t, 30.0 + 24.0 * t];
            for k in 0..3 {
                px[i + k] = v[k] as u8;
            }
            // Fake content stripes so the pixelate has detail.
            let band = ((420..=560).contains(&y) && (120..900).contains(&x))
                || ((700..790).contains(&y) && (900..1280).contains(&x));
            if band && (x / 7 + y / 5) % 3 == 0 {
                px[i..i + 3].copy_from_slice(&[150, 160, 185]);
            }
            px[i + 3] = 255;
        }
    }
    let pink = c(255, 45, 120, 255);
    let green = c(46, 204, 64, 255);
    let st = |color, width| Stroke { color, width };
    let anns = vec![
        Annotation::Pen {
            id: "hl".into(),
            points: vec![p(130.0, 470.0), p(420.0, 466.0), p(700.0, 472.0)],
            stroke: st(c(255, 235, 0, 110), 38.0),
            highlighter: true,
            outline: WHITE,
            draft: None,
        },
        Annotation::Redaction {
            id: "px".into(),
            bounds: r(900.0, 700.0, 380.0, 90.0),
            method: RedactionMethod::Pixelate,
            shape: Default::default(),
        },
        Annotation::Redaction {
            id: "solid".into(),
            bounds: r(900.0, 820.0, 380.0, 50.0),
            method: RedactionMethod::Solid,
            shape: Default::default(),
        },
        Annotation::Rect {
            draft: None,
            spotlight: None,
            magnify: None,
            glass: false,
            cast_shadow: false,
            id: "rect".into(),
            bounds: r(100.0, 120.0, 760.0, 250.0),
            stroke: Some(st(pink, 7.0)),
            fill: None,
            corner_radius: 28.0,
            rotation: 0.0,
            outline: Color {
                r: 0,
                g: 0,
                b: 0,
                a: 255,
            },
            highlight: false,
        },
        Annotation::Arrow {
            draft: None,
            id: "a1".into(),
            start: p(1250.0, 650.0),
            end: p(950.0, 760.0),
            stroke: st(pink, 19.0),
            via: None,
            via2: None,
            head: true,
            outline: WHITE,
        },
        Annotation::Arrow {
            draft: None,
            id: "a2".into(),
            start: p(300.0, 640.0),
            end: p(840.0, 910.0),
            stroke: st(pink, 19.0),
            via: Some(p(520.0, 900.0)),
            via2: None,
            head: true,
            outline: WHITE,
        },
        Annotation::Text {
            draft: None,
            id: "t1".into(),
            position: p(330.0, 640.0),
            content: "Blur tool".into(),
            color: pink,
            size: 52.0,
            background: None,
            rotation: 0.0,
            outline: WHITE,
        },
        Annotation::Text {
            draft: None,
            id: "t2".into(),
            position: p(880.0, 930.0),
            content: "Best screenshot editing app".into(),
            color: pink,
            size: 46.0,
            background: None,
            rotation: -6.0,
            outline: WHITE,
        },
        Annotation::Emoji {
            id: "e1".into(),
            center: p(1400.0, 200.0),
            size: 150.0,
            glyph: "1f600".into(),
            rotation: 12.0,
            outline: WHITE,
        },
        Annotation::Stamp {
            draft: None,
            id: "s1".into(),
            position: p(1110.0, 300.0),
            symbol: StampSymbol::Check,
            icon: None,
            color: green,
            radius: 40.0,
            label: Some("Approved".into()),
            rotation: 0.0,
            outline: WHITE,
        },
        Annotation::Stamp {
            draft: None,
            id: "s2".into(),
            position: p(1400.0, 450.0),
            symbol: StampSymbol::Heart,
            icon: None,
            color: pink,
            radius: 40.0,
            label: None,
            rotation: 0.0,
            outline: WHITE,
        },
        Annotation::Marker {
            draft: None,
            id: "m".into(),
            position: p(1080.0, 560.0),
            number: 3,
            color: pink,
            radius: 30.0,
            rotation: 0.0,
            outline: WHITE,
        },
        Annotation::Stamp {
            draft: None,
            id: "s3".into(),
            position: p(1250.0, 560.0),
            symbol: StampSymbol::Star,
            icon: None,
            color: c(255, 160, 20, 255),
            radius: 30.0,
            label: None,
            rotation: 0.0,
            outline: WHITE,
        },
        Annotation::Ellipse {
            draft: None,
            spotlight: None,
            magnify: None,
            glass: false,
            cast_shadow: false,
            id: "e".into(),
            bounds: r(1300.0, 100.0, 180.0, 110.0),
            stroke: Some(st(c(60, 140, 255, 255), 6.0)),
            fill: None,
            rotation: 0.0,
            outline: WHITE,
            highlight: false,
        },
    ];
    let fonts = FontSet::system();
    eprintln!("font: {:?} bold={}", fonts.family(), fonts.is_bold());
    let rep = render(W, H, &mut px, &anns, &fonts).unwrap();
    eprintln!("{rep:?}");
    let file = std::fs::File::create(&out).unwrap();
    let mut enc = png::Encoder::new(std::io::BufWriter::new(file), W, H);
    enc.set_color(png::ColorType::Rgba);
    enc.set_depth(png::BitDepth::Eight);
    enc.write_header().unwrap().write_image_data(&px).unwrap();
}
