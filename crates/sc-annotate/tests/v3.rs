//! Model v3: rotation, outline color, curved arrows, emoji, render order.

use sc_annotate::*;

const RED: Color = Color {
    r: 255,
    g: 0,
    b: 0,
    a: 255,
};
const BLUE: Color = Color {
    r: 0,
    g: 0,
    b: 255,
    a: 255,
};
const BLACK: Color = Color {
    r: 0,
    g: 0,
    b: 0,
    a: 255,
};
const NONE: Color = Color {
    r: 0,
    g: 0,
    b: 0,
    a: 0,
};

fn p(x: f64, y: f64) -> Point {
    Point { x, y }
}
fn r(x: f64, y: f64, w: f64, h: f64) -> Rect {
    Rect {
        x,
        y,
        width: w,
        height: h,
    }
}
fn px(buf: &[u8], w: u32, x: u32, y: u32) -> [u8; 4] {
    let i = ((y * w + x) * 4) as usize;
    [buf[i], buf[i + 1], buf[i + 2], buf[i + 3]]
}
fn white(w: u32, h: u32) -> Vec<u8> {
    vec![255; (w * h * 4) as usize]
}
fn run(w: u32, h: u32, buf: &mut [u8], a: &[Annotation]) -> RenderReport {
    render(w, h, buf, a, &FontSet::empty()).unwrap()
}
fn fill_rect(bounds: Rect, rotation: f64, outline: Color) -> Annotation {
    Annotation::Rect {
        draft: None,
        spotlight: None,
        magnify: None,
        glass: false,
        cast_shadow: false,
        id: "r".into(),
        bounds,
        stroke: None,
        fill: Some(BLUE),
        corner_radius: 0.0,
        rotation,
        outline,
        highlight: false,
    }
}
fn emoji(glyph: &str, rotation: f64, outline: Color) -> Annotation {
    Annotation::Emoji {
        id: "e".into(),
        center: p(50.0, 50.0),
        size: 40.0,
        glyph: glyph.into(),
        rotation,
        outline,
    }
}

#[test]
fn v3_json_round_trip_with_and_without_new_fields() {
    let v2 = serde_json::json!({"kind":"rect","id":"r","bounds":{"x":1,"y":2,"width":3,"height":4},"stroke":null,"fill":null});
    let a: Annotation = serde_json::from_value(v2).unwrap();
    let Annotation::Rect {
        rotation, outline, ..
    } = &a
    else {
        panic!("not a rect")
    };
    assert_eq!((*rotation, *outline), (0.0, Color::WHITE));

    let arrow: Annotation = serde_json::from_value(serde_json::json!({"kind":"arrow","id":"a",
        "start":{"x":0,"y":0},"end":{"x":9,"y":9},"via":null,
        "stroke":{"color":{"r":1,"g":2,"b":3,"a":4},"width":2}}))
    .unwrap();
    assert!(matches!(&arrow, Annotation::Arrow { via: None, .. }));

    let docs = [
        serde_json::json!({"kind":"arrow","id":"a","start":{"x":0,"y":0},"end":{"x":9,"y":9},"via":{"x":5,"y":1},
            "stroke":{"color":{"r":1,"g":2,"b":3,"a":4},"width":2},"outline":{"r":0,"g":0,"b":0,"a":9}}),
        serde_json::json!({"kind":"emoji","id":"e","center":{"x":5,"y":6},"size":32,"glyph":"1f600","rotation":30.5,
            "outline":{"r":0,"g":0,"b":0,"a":255}}),
        serde_json::json!({"kind":"emoji","id":"e","center":{"x":5,"y":6},"size":32,"glyph":"1f600"}),
        serde_json::json!({"kind":"text","id":"t","position":{"x":1,"y":2},"content":"x","color":{"r":1,"g":2,"b":3,"a":4},
            "size":12,"background":null,"rotation":-15}),
        serde_json::json!({"kind":"highlight","id":"h","bounds":{"x":1,"y":2,"width":3,"height":4},"color":{"r":1,"g":2,"b":3,"a":4},"rotation":90}),
    ];
    for d in docs {
        let ann: Annotation = serde_json::from_value(d).unwrap();
        let back: Annotation = serde_json::from_value(serde_json::to_value(&ann).unwrap()).unwrap();
        assert_eq!(ann, back);
    }
}

#[test]
fn rotated_rect_covers_what_unrotated_does_not() {
    let bounds = r(30.0, 48.0, 40.0, 4.0);
    let mut b = white(100, 100);
    run(100, 100, &mut b, &[fill_rect(bounds, 0.0, NONE)]);
    assert_eq!(px(&b, 100, 58, 58), [255; 4]);

    let mut b = white(100, 100);
    run(100, 100, &mut b, &[fill_rect(bounds, 45.0, NONE)]);
    assert_eq!(px(&b, 100, 58, 58), [0, 0, 255, 255]);
    assert_eq!(px(&b, 100, 42, 42), [0, 0, 255, 255]);
    assert_eq!(px(&b, 100, 70, 50), [255; 4]); // the old right end is vacated
}

#[test]
fn non_finite_rotation_is_skipped() {
    let mut b = white(40, 40);
    let rep = run(
        40,
        40,
        &mut b,
        &[fill_rect(r(5.0, 5.0, 20.0, 20.0), f64::NAN, NONE)],
    );
    assert_eq!(rep.drawn, 0);
    assert!(rep.warnings.iter().any(|w| w.contains("rotation")));
    assert_eq!(px(&b, 40, 15, 15), [255; 4]);
}

#[test]
fn outline_color_none_and_black() {
    let bounds = r(10.0, 10.0, 20.0, 20.0);
    let mut b = white(40, 40);
    run(40, 40, &mut b, &[fill_rect(bounds, 0.0, BLACK)]);
    assert_eq!(px(&b, 40, 9, 15), [0, 0, 0, 255]);

    let mut b = white(40, 40);
    run(40, 40, &mut b, &[fill_rect(bounds, 0.0, NONE)]);
    assert!(px(&b, 40, 9, 15)[0] > 200, "no halo expected");
    // the shadow remains below the shape
    assert!(px(&b, 40, 20, 30)[0] < 255);
}

#[test]
fn emoji_renders_inside_box_with_halo_outside() {
    let mut b = vec![0u8; 100 * 100 * 4];
    let rep = run(100, 100, &mut b, &[emoji("1f600", 0.0, BLACK)]);
    assert_eq!(rep.drawn, 1, "{:?}", rep.warnings);
    assert_eq!(px(&b, 100, 50, 50)[3], 255);
    // the face circle spans 2..30 of a 32 viewBox: its left edge is at x = 32.5
    assert_eq!(px(&b, 100, 31, 50), [0, 0, 0, 255]);
    assert_eq!(px(&b, 100, 2, 2)[3], 0);

    let mut rotated = vec![0u8; 100 * 100 * 4];
    run(100, 100, &mut rotated, &[emoji("1f600", 90.0, BLACK)]);
    assert_ne!(b, rotated);
}

#[test]
fn unknown_emoji_warns_and_known_ids_are_listed() {
    let mut b = white(40, 40);
    let rep = run(40, 40, &mut b, &[emoji("nope", 0.0, Color::WHITE)]);
    assert_eq!(rep.drawn, 0);
    assert!(rep.warnings.iter().any(|w| w.contains("unknown emoji")));
    assert!(emoji_ids().any(|id| id == "1f600"));
    assert!(emoji_ids().count() >= 100);
}

#[test]
fn emoji_invalid_size_is_skipped() {
    for size in [0.0, -3.0, f64::NAN, 1.0e12] {
        let mut b = white(40, 40);
        let a = Annotation::Emoji {
            id: "e".into(),
            center: p(20.0, 20.0),
            size,
            glyph: "1f600".into(),
            rotation: 0.0,
            outline: Color::WHITE,
        };
        assert_eq!(run(40, 40, &mut b, &[a]).drawn, 0);
    }
}

fn checkerboard(w: u32, h: u32) -> Vec<u8> {
    let mut b = white(w, h);
    for y in 0..h {
        for x in 0..w {
            if (x + y) % 2 == 0 {
                let i = ((y * w + x) * 4) as usize;
                b[i..i + 3].copy_from_slice(&[0, 0, 0]);
            }
        }
    }
    b
}

#[test]
fn redactions_apply_before_annotations_whatever_the_array_order() {
    let arrow = Annotation::Arrow {
        draft: None,
        id: "a".into(),
        start: p(10.0, 40.0),
        end: p(190.0, 40.0),
        stroke: Stroke {
            color: RED,
            width: 10.0,
        },
        via: None,
        via2: None,
        head: true,
        outline: Color::WHITE,
    };
    let pixelate = Annotation::Redaction {
        id: "x".into(),
        bounds: r(0.0, 0.0, 200.0, 80.0),
        method: RedactionMethod::Pixelate,
        shape: Default::default(),
    };
    let mut b = checkerboard(200, 80);
    run(200, 80, &mut b, &[arrow, pixelate]);
    assert_eq!(px(&b, 200, 100, 40), [255, 0, 0, 255]);
}

#[test]
fn solid_redaction_under_a_later_rect_is_still_verified() {
    let solid = Annotation::Redaction {
        id: "x".into(),
        bounds: r(10.0, 10.0, 20.0, 20.0),
        method: RedactionMethod::Solid,
        shape: Default::default(),
    };
    let mut b = white(50, 50);
    let rep = run(
        50,
        50,
        &mut b,
        &[fill_rect(r(0.0, 0.0, 50.0, 50.0), 0.0, NONE), solid],
    );
    assert!(rep.redactions_verified);
    assert_eq!(px(&b, 50, 20, 20), [0, 0, 255, 255]); // the rect is drawn above
}

/// Name, start, end, via, via2, width.
type ArrowCase = (
    &'static str,
    Point,
    Point,
    Option<Point>,
    Option<Point>,
    f64,
);

fn cases() -> Vec<ArrowCase> {
    vec![
        ("straight", p(0.0, 0.0), p(200.0, 0.0), None, None, 10.0),
        ("diagonal", p(10.0, 20.0), p(310.0, 220.0), None, None, 8.8),
        ("short", p(0.0, 0.0), p(30.0, 0.0), None, None, 10.0),
        (
            "bent",
            p(0.0, 0.0),
            p(300.0, 0.0),
            Some(p(150.0, -80.0)),
            None,
            12.0,
        ),
        (
            "extreme",
            p(0.0, 0.0),
            p(100.0, 0.0),
            Some(p(50.0, 200.0)),
            None,
            6.0,
        ),
        ("thin", p(0.0, 0.0), p(120.0, 40.0), None, None, 0.5),
        (
            "two bends",
            p(0.0, 0.0),
            p(300.0, 0.0),
            Some(p(75.0, -60.0)),
            Some(p(225.0, 60.0)),
            12.0,
        ),
        (
            "two bends, same side",
            p(10.0, 200.0),
            p(260.0, 180.0),
            Some(p(40.0, 40.0)),
            Some(p(210.0, 20.0)),
            8.0,
        ),
        (
            "two bends, tight",
            p(100.0, 0.0),
            p(0.0, 120.0),
            Some(p(0.0, 30.0)),
            Some(p(100.0, 90.0)),
            10.0,
        ),
        (
            "two bends on the ends",
            p(0.0, 0.0),
            p(120.0, 40.0),
            Some(p(0.0, 0.0)),
            Some(p(120.0, 40.0)),
            6.0,
        ),
    ]
}

fn round6(v: f64) -> f64 {
    let r = (v * 1e6).round() / 1e6;
    if r == 0.0 { 0.0 } else { r }
}

#[test]
fn arrow_outline_matches_fixture() {
    let doc: Vec<serde_json::Value> = cases()
        .into_iter()
        .map(|(name, start, end, via, via2, width)| {
            let outline = arrow_outline(start, end, via, via2, width).unwrap();
            assert_eq!(
                outline.len(),
                if via2.is_some() { 230 } else { 102 },
                "{name}"
            );
            let pt = |q: Point| serde_json::json!({"x": q.x, "y": q.y});
            let mut case = serde_json::json!({
                "name": name,
                "start": pt(start),
                "end": pt(end),
                "via": via.map(pt),
                "width": width,
                "outline": outline.iter().map(|q| [round6(q.x), round6(q.y)]).collect::<Vec<_>>(),
            });
            if let Some(v) = via2 {
                case["via2"] = pt(v);
            }
            case
        })
        .collect();
    let path =
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/arrow_outline.json");
    if std::env::var_os("UPDATE_FIXTURES").is_some_and(|v| v == "1") {
        std::fs::write(&path, serde_json::to_string_pretty(&doc).unwrap() + "\n").unwrap();
        return;
    }
    let want: Vec<serde_json::Value> =
        serde_json::from_str(&std::fs::read_to_string(&path).expect("fixture missing")).unwrap();
    assert_eq!(want.len(), doc.len());
    for (w, g) in want.iter().zip(&doc) {
        assert_eq!(w["name"], g["name"]);
        let (wo, go) = (
            w["outline"].as_array().unwrap(),
            g["outline"].as_array().unwrap(),
        );
        assert_eq!(wo.len(), go.len());
        for (a, b) in wo.iter().zip(go) {
            for k in 0..2 {
                let d = (a[k].as_f64().unwrap() - b[k].as_f64().unwrap()).abs();
                assert!(d <= 1e-6, "{} differs by {d}", g["name"]);
            }
        }
    }
}

#[test]
fn second_bend_is_optional_and_left_out_when_absent() {
    let json = serde_json::json!({"kind":"arrow","id":"a","start":{"x":0.0,"y":0.0},"end":{"x":90.0,"y":0.0},
        "via":{"x":30.0,"y":20.0},"via2":{"x":60.0,"y":-20.0},
        "stroke":{"color":{"r":1,"g":2,"b":3,"a":255},"width":2.0},"outline":{"r":255,"g":255,"b":255,"a":255}});
    let two: Annotation = serde_json::from_value(json.clone()).unwrap();
    assert_eq!(serde_json::to_value(&two).unwrap(), json);
    let mut one = json;
    one.as_object_mut().unwrap().remove("via2");
    let a: Annotation = serde_json::from_value(one.clone()).unwrap();
    assert!(matches!(&a, Annotation::Arrow { via2: None, .. }));
    assert_eq!(serde_json::to_value(&a).unwrap(), one);
}

#[test]
fn second_bend_without_a_first_is_ignored() {
    let (a, b, v) = (p(0.0, 0.0), p(100.0, 0.0), p(60.0, 40.0));
    assert_eq!(
        arrow_outline(a, b, None, Some(v), 8.0),
        arrow_outline(a, b, None, None, 8.0)
    );
}

#[test]
fn arrow_outline_rejects_degenerate_input() {
    let nan = Some(p(f64::NAN, 0.0));
    assert!(arrow_outline(p(0.0, 0.0), p(50.0, 0.0), Some(p(9.0, 9.0)), nan, 2.0).is_none());
    assert!(arrow_outline(p(0.0, 0.0), p(0.5, 0.0), None, None, 2.0).is_none());
    assert!(arrow_outline(p(f64::NAN, 0.0), p(5.0, 0.0), None, None, 2.0).is_none());
    assert!(
        arrow_outline(
            p(0.0, 0.0),
            p(50.0, 0.0),
            Some(p(f64::INFINITY, 0.0)),
            None,
            2.0
        )
        .is_none()
    );
    let o = arrow_outline(p(0.0, 0.0), p(100.0, 0.0), None, None, 10.0).unwrap();
    assert!(o.iter().any(|q| q.x == 100.0 && q.y == 0.0), "tip present");
}

#[test]
fn bent_arrow_passes_through_via() {
    let arrow = Annotation::Arrow {
        draft: None,
        id: "a".into(),
        start: p(10.0, 100.0),
        end: p(310.0, 100.0),
        stroke: Stroke {
            color: RED,
            width: 12.0,
        },
        via: Some(p(160.0, 20.0)),
        via2: None,
        head: true,
        outline: Color::WHITE,
    };
    let mut b = white(330, 120);
    run(330, 120, &mut b, &[arrow]);
    assert_eq!(px(&b, 330, 160, 20), [255, 0, 0, 255]);
    assert_eq!(px(&b, 330, 160, 100), [255; 4]); // the straight line is not drawn
}

#[test]
fn solid_wins_over_overlapping_pixelate_in_either_order() {
    let solid = Annotation::Redaction {
        id: "s".into(),
        bounds: r(10.0, 10.0, 30.0, 30.0),
        method: RedactionMethod::Solid,
        shape: Default::default(),
    };
    let pixelate = Annotation::Redaction {
        id: "p".into(),
        bounds: r(0.0, 0.0, 60.0, 60.0),
        method: RedactionMethod::Pixelate,
        shape: Default::default(),
    };
    for anns in [
        [solid.clone(), pixelate.clone()],
        [pixelate.clone(), solid.clone()],
    ] {
        let mut b = checkerboard(60, 60);
        let rep = run(60, 60, &mut b, &anns);
        assert!(rep.redactions_verified, "{:?}", rep.warnings);
        for y in 10..40 {
            for x in 10..40 {
                assert_eq!(px(&b, 60, x, y), [0, 0, 0, 255]);
            }
        }
    }
}

#[test]
fn oversized_translucency_layer_is_drawn_directly_with_warning() {
    let translucent = Annotation::Rect {
        draft: None,
        spotlight: None,
        magnify: None,
        glass: false,
        cast_shadow: false,
        id: "t".into(),
        bounds: r(0.0, 0.0, 4100.0, 4100.0),
        stroke: None,
        fill: Some(Color { a: 128, ..BLUE }),
        corner_radius: 0.0,
        rotation: 0.0,
        outline: NONE,
        highlight: false,
    };
    let mut b = white(4100, 4100);
    let rep = run(4100, 4100, &mut b, &[translucent]);
    assert_eq!(rep.drawn, 1);
    assert!(rep.warnings.iter().any(|w| w.contains("translucency")));
    assert_ne!(px(&b, 4100, 2000, 2000), [255; 4]);
}

#[test]
fn solid_redaction_touching_the_image_edge_is_outside_not_failed() {
    let solid = Annotation::Redaction {
        id: "x".into(),
        bounds: r(-10.0, 5.0, 10.0, 5.0),
        method: RedactionMethod::Solid,
        shape: Default::default(),
    };
    let mut b = white(20, 20);
    let rep = run(20, 20, &mut b, &[solid]);
    assert!(rep.redactions_verified);
    assert!(rep.warnings.iter().any(|w| w.contains("outside")));
}
