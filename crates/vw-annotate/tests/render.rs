use vw_annotate::*;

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

fn canvas(w: u32, h: u32) -> Vec<u8> {
    vec![255; (w * h * 4) as usize]
}
fn px(buf: &[u8], w: u32, x: u32, y: u32) -> [u8; 4] {
    let i = ((y * w + x) * 4) as usize;
    [buf[i], buf[i + 1], buf[i + 2], buf[i + 3]]
}
fn r(x: f64, y: f64, w: f64, h: f64) -> Rect {
    Rect {
        x,
        y,
        width: w,
        height: h,
    }
}
fn p(x: f64, y: f64) -> Point {
    Point { x, y }
}
fn st(c: Color, w: f64) -> Stroke {
    Stroke { color: c, width: w }
}
fn run(w: u32, h: u32, buf: &mut [u8], a: &[Annotation]) -> RenderReport {
    render(w, h, buf, a, &FontSet::empty()).unwrap()
}

#[test]
fn json_shapes() {
    let a = Annotation::Arrow {
        id: "a1".into(),
        start: p(1.0, 2.0),
        end: p(3.0, 4.0),
        stroke: st(RED, 2.0),
    };
    let v = serde_json::to_value(&a).unwrap();
    assert_eq!(
        v,
        serde_json::json!({"kind":"arrow","id":"a1","start":{"x":1.0,"y":2.0},"end":{"x":3.0,"y":4.0},
            "stroke":{"color":{"r":255,"g":0,"b":0,"a":255},"width":2.0}})
    );
    let red = serde_json::json!({"r":255,"g":0,"b":0,"a":255});
    let docs = [
        serde_json::json!({"kind":"rect","id":"r","bounds":{"x":1,"y":2,"width":3,"height":4},"stroke":null,"fill":red}),
        serde_json::json!({"kind":"ellipse","id":"e","bounds":{"x":1,"y":2,"width":3,"height":4},"stroke":{"color":red,"width":1},"fill":null}),
        serde_json::json!({"kind":"text","id":"t","position":{"x":1,"y":2},"content":"hi\nyo","color":red,"size":16,"background":null}),
        serde_json::json!({"kind":"marker","id":"m","position":{"x":1,"y":2},"number":3,"color":red,"radius":10}),
        serde_json::json!({"kind":"highlight","id":"h","bounds":{"x":1,"y":2,"width":3,"height":4},"color":red}),
        serde_json::json!({"kind":"redaction","id":"x","bounds":{"x":1,"y":2,"width":3,"height":4},"method":"pixelate"}),
        serde_json::json!({"kind":"pen","id":"p","points":[{"x":1,"y":2},{"x":3,"y":4}],"stroke":{"color":red,"width":2}}),
    ];
    for d in docs {
        let ann: Annotation = serde_json::from_value(d.clone()).unwrap();
        let back = serde_json::to_value(&ann).unwrap();
        // Integer-valued input equals float output numerically.
        assert_eq!(
            back,
            serde_json::from_str::<serde_json::Value>(&back.to_string()).unwrap()
        );
        let again: Annotation = serde_json::from_value(back).unwrap();
        assert_eq!(ann, again);
        assert_eq!(serde_json::to_value(&ann).unwrap()["kind"], d["kind"]);
    }
    let red_ann: Annotation = serde_json::from_value(
        serde_json::json!({"kind":"redaction","id":"x","bounds":{"x":1,"y":2,"width":3,"height":4},"method":"solid"}),
    )
    .unwrap();
    assert_eq!(serde_json::to_value(&red_ann).unwrap()["method"], "solid");
}

#[test]
fn rect_stroke_and_fill() {
    let mut b = canvas(30, 30);
    let a = [Annotation::Rect {
        id: "r".into(),
        bounds: r(5.0, 5.0, 20.0, 20.0),
        stroke: Some(st(RED, 2.0)),
        fill: None,
    }];
    let rep = run(30, 30, &mut b, &a);
    assert_eq!(rep.drawn, 1);
    assert_eq!(px(&b, 30, 5, 15), [255, 0, 0, 255]);
    assert_eq!(px(&b, 30, 15, 5), [255, 0, 0, 255]);
    assert_eq!(px(&b, 30, 15, 15), [255, 255, 255, 255]);
    assert_eq!(px(&b, 30, 1, 1), [255, 255, 255, 255]);

    let mut b = canvas(30, 30);
    let a = [Annotation::Rect {
        id: "r".into(),
        bounds: r(5.0, 5.0, 20.0, 20.0),
        stroke: None,
        fill: Some(BLUE),
    }];
    run(30, 30, &mut b, &a);
    assert_eq!(px(&b, 30, 15, 15), [0, 0, 255, 255]);
    assert_eq!(px(&b, 30, 2, 2), [255, 255, 255, 255]);
}

#[test]
fn ellipse() {
    let mut b = canvas(40, 40);
    let a = [Annotation::Ellipse {
        id: "e".into(),
        bounds: r(0.0, 0.0, 40.0, 40.0),
        stroke: None,
        fill: Some(RED),
    }];
    run(40, 40, &mut b, &a);
    assert_eq!(px(&b, 40, 20, 20), [255, 0, 0, 255]);
    assert_eq!(px(&b, 40, 0, 0), [255, 255, 255, 255]);
    assert_eq!(px(&b, 40, 39, 39), [255, 255, 255, 255]);
}

#[test]
fn arrow_head_formula() {
    let tri = arrow_head(p(0.0, 0.0), p(100.0, 0.0), 2.0).unwrap();
    // h = max(8,12)=12, B=(88,0), n=(0,1)
    assert_eq!(tri[0], p(100.0, 0.0));
    assert_eq!(tri[1], p(88.0, 6.0));
    assert_eq!(tri[2], p(88.0, -6.0));
    // head length capped by L
    let tri = arrow_head(p(0.0, 0.0), p(5.0, 0.0), 10.0).unwrap();
    assert_eq!(tri[1], p(0.0, 2.5));
    assert!(arrow_head(p(0.0, 0.0), p(0.5, 0.0), 2.0).is_none());
    assert!(arrow_head(p(f64::NAN, 0.0), p(5.0, 0.0), 2.0).is_none());
}

#[test]
fn arrow_pixels() {
    let mut b = canvas(60, 40);
    let a = [Annotation::Arrow {
        id: "a".into(),
        start: p(5.0, 20.0),
        end: p(55.0, 20.0),
        stroke: st(RED, 2.0),
    }];
    run(60, 40, &mut b, &a);
    assert_eq!(px(&b, 60, 52, 20), [255, 0, 0, 255]); // head near end
    assert_eq!(px(&b, 60, 30, 20)[1], 0); // shaft (row 19/20 boundary)
    assert_eq!(px(&b, 60, 46, 16), [255, 0, 0, 255]); // within head half-width 6
    assert_eq!(px(&b, 60, 30, 25), [255, 255, 255, 255]); // beside shaft
    assert_eq!(px(&b, 60, 30, 16), [255, 255, 255, 255]);
    assert_eq!(px(&b, 60, 59, 20), [255, 255, 255, 255]); // beyond tip
}

#[test]
fn highlight_blend() {
    let mut b = canvas(10, 10);
    let a = [Annotation::Highlight {
        id: "h".into(),
        bounds: r(2.0, 2.0, 5.0, 5.0),
        color: Color {
            r: 255,
            g: 255,
            b: 0,
            a: 128,
        },
    }];
    run(10, 10, &mut b, &a);
    let v = px(&b, 10, 4, 4);
    assert_eq!(v[0], 255);
    assert_eq!(v[3], 255);
    assert!((v[2] as i32 - 127).abs() <= 2, "blue {}", v[2]);
    assert_eq!(px(&b, 10, 0, 0), [255, 255, 255, 255]);
}

#[test]
fn solid_redaction_fractional() {
    let mut b = canvas(30, 30);
    let a = [Annotation::Redaction {
        id: "x".into(),
        bounds: r(10.4, 3.0, 5.2, 4.0),
        method: RedactionMethod::Solid,
    }];
    let rep = run(30, 30, &mut b, &a);
    assert!(rep.redactions_verified);
    for x in 0..30 {
        let want = if (10..=15).contains(&x) {
            [0, 0, 0, 255]
        } else {
            [255; 4]
        };
        assert_eq!(px(&b, 30, x, 4), want, "x={x}");
    }
    assert_eq!(px(&b, 30, 12, 2), [255; 4]);
    assert_eq!(px(&b, 30, 12, 7), [255; 4]);
}

#[test]
fn pixelate_blocks_uniform() {
    let (w, h) = (64u32, 64u32);
    let mut b = vec![0u8; (w * h * 4) as usize];
    for y in 0..h {
        for x in 0..w {
            let i = ((y * w + x) * 4) as usize;
            b[i..i + 4].copy_from_slice(&[(x * 4) as u8, (y * 4) as u8, ((x + y) * 2) as u8, 255]);
        }
    }
    let orig = b.clone();
    let a = [Annotation::Redaction {
        id: "x".into(),
        bounds: r(0.0, 0.0, 64.0, 64.0),
        method: RedactionMethod::Pixelate,
    }];
    run(w, h, &mut b, &a);
    // block = max(16, 8) = 16
    for by in 0..4 {
        for bx in 0..4 {
            let first = px(&b, w, bx * 16, by * 16);
            for y in 0..16 {
                for x in 0..16 {
                    assert_eq!(px(&b, w, bx * 16 + x, by * 16 + y), first);
                }
            }
        }
    }
    assert_ne!(b, orig);
}

#[test]
fn pen_draws() {
    let mut b = canvas(30, 30);
    let a = [Annotation::Pen {
        id: "p".into(),
        points: vec![p(5.0, 15.0), p(15.0, 15.0), p(25.0, 15.0)],
        stroke: st(RED, 4.0),
    }];
    run(30, 30, &mut b, &a);
    assert_eq!(px(&b, 30, 15, 15), [255, 0, 0, 255]);
    assert_eq!(px(&b, 30, 15, 25), [255; 4]);
    // single point dot and empty pen
    let mut b = canvas(30, 30);
    let a = [
        Annotation::Pen {
            id: "p".into(),
            points: vec![p(10.0, 10.0)],
            stroke: st(RED, 6.0),
        },
        Annotation::Pen {
            id: "q".into(),
            points: vec![],
            stroke: st(RED, 6.0),
        },
    ];
    let rep = run(30, 30, &mut b, &a);
    assert_eq!(px(&b, 30, 10, 10), [255, 0, 0, 255]);
    assert_eq!(rep.drawn, 1);
}

#[test]
fn draw_order() {
    let mut b = canvas(30, 30);
    let a = [
        Annotation::Redaction {
            id: "x".into(),
            bounds: r(5.0, 5.0, 20.0, 20.0),
            method: RedactionMethod::Solid,
        },
        Annotation::Rect {
            id: "r".into(),
            bounds: r(10.0, 10.0, 10.0, 10.0),
            stroke: None,
            fill: Some(BLUE),
        },
    ];
    let rep = run(30, 30, &mut b, &a);
    assert!(rep.redactions_verified);
    assert_eq!(px(&b, 30, 15, 15), [0, 0, 255, 255]);
    assert_eq!(px(&b, 30, 7, 7), [0, 0, 0, 255]);
}

#[test]
fn degenerate_inputs_do_not_panic() {
    let nan = f64::NAN;
    let inf = f64::INFINITY;
    let mut b = canvas(20, 20);
    let big = 1e300;
    let anns = vec![
        Annotation::Rect {
            id: "1".into(),
            bounds: r(nan, 0.0, 5.0, 5.0),
            stroke: Some(st(RED, 1.0)),
            fill: None,
        },
        Annotation::Rect {
            id: "2".into(),
            bounds: r(-50.0, -50.0, 0.0, 0.0),
            stroke: Some(st(RED, 1.0)),
            fill: Some(RED),
        },
        Annotation::Rect {
            id: "3".into(),
            bounds: r(0.0, 0.0, -5.0, 5.0),
            stroke: None,
            fill: Some(RED),
        },
        Annotation::Ellipse {
            id: "4".into(),
            bounds: r(0.0, 0.0, 0.0, 0.0),
            stroke: Some(st(RED, 1.0)),
            fill: Some(RED),
        },
        Annotation::Ellipse {
            id: "5".into(),
            bounds: r(big, big, big, big),
            stroke: Some(st(RED, big)),
            fill: Some(RED),
        },
        Annotation::Arrow {
            id: "6".into(),
            start: p(nan, 0.0),
            end: p(inf, 1.0),
            stroke: st(RED, nan),
        },
        Annotation::Arrow {
            id: "7".into(),
            start: p(0.0, 0.0),
            end: p(-big, big),
            stroke: st(RED, -3.0),
        },
        Annotation::Arrow {
            id: "7b".into(),
            start: p(0.0, 0.0),
            end: p(10.0, 0.0),
            stroke: st(RED, 0.0),
        },
        Annotation::Highlight {
            id: "8".into(),
            bounds: r(-10.0, -10.0, 1e9, 1e9),
            color: RED,
        },
        Annotation::Redaction {
            id: "9".into(),
            bounds: r(-10.0, -10.0, 1e12, 1e12),
            method: RedactionMethod::Pixelate,
        },
        Annotation::Redaction {
            id: "10".into(),
            bounds: r(nan, 1.0, 1.0, 1.0),
            method: RedactionMethod::Solid,
        },
        Annotation::Redaction {
            id: "11".into(),
            bounds: r(50.0, 50.0, 5.0, 5.0),
            method: RedactionMethod::Solid,
        },
        Annotation::Redaction {
            id: "12".into(),
            bounds: r(5.0, 5.0, 0.0, 0.0),
            method: RedactionMethod::Solid,
        },
        Annotation::Redaction {
            id: "13".into(),
            bounds: r(-5.0, -5.0, 10.0, 10.0),
            method: RedactionMethod::Solid,
        },
        Annotation::Pen {
            id: "14".into(),
            points: vec![p(nan, nan), p(inf, 0.0), p(1.0, 1.0)],
            stroke: st(RED, inf),
        },
        Annotation::Pen {
            id: "15".into(),
            points: vec![p(0.0, 0.0), p(big, -big)],
            stroke: st(RED, 1e12),
        },
        Annotation::Marker {
            id: "16".into(),
            position: p(nan, 0.0),
            number: 1,
            color: RED,
            radius: 5.0,
        },
        Annotation::Marker {
            id: "17".into(),
            position: p(5.0, 5.0),
            number: u32::MAX,
            color: RED,
            radius: -5.0,
        },
        Annotation::Marker {
            id: "17b".into(),
            position: p(5.0, 5.0),
            number: 7,
            color: RED,
            radius: 1e30,
        },
        Annotation::Text {
            id: "18".into(),
            position: p(nan, 0.0),
            content: "x".into(),
            color: RED,
            size: 10.0,
            background: None,
        },
        Annotation::Text {
            id: "19".into(),
            position: p(0.0, 0.0),
            content: "x\n\n\r".into(),
            color: RED,
            size: 1e30,
            background: Some(BLUE),
        },
        Annotation::Text {
            id: "20".into(),
            position: p(0.0, 0.0),
            content: "".into(),
            color: RED,
            size: -1.0,
            background: None,
        },
    ];
    for fonts in [FontSet::empty(), FontSet::system()] {
        let mut b2 = b.clone();
        render(20, 20, &mut b2, &anns, &fonts).unwrap();
    }
    run(20, 20, &mut b, &anns);
    // zero-size and bad buffers
    let mut e: Vec<u8> = vec![];
    assert!(render(0, 0, &mut e, &anns, &FontSet::empty()).is_ok());
    assert!(render(0, 5, &mut e, &anns, &FontSet::empty()).is_ok());
    let mut short = vec![0u8; 7];
    assert!(render(10, 10, &mut short, &anns, &FontSet::empty()).is_err());
    assert!(render(u32::MAX, u32::MAX, &mut short, &anns, &FontSet::empty()).is_err());
}

#[test]
fn empty_fontset_warns() {
    let mut b = canvas(30, 30);
    let a = [Annotation::Text {
        id: "t".into(),
        position: p(2.0, 2.0),
        content: "Hi".into(),
        color: RED,
        size: 16.0,
        background: None,
    }];
    let rep = run(30, 30, &mut b, &a);
    assert_eq!(rep.drawn, 0);
    assert!(!rep.warnings.is_empty());
    assert!(b.iter().all(|v| *v == 255));
}

#[test]
fn text_and_marker_with_system_font() {
    let fonts = FontSet::system();
    if fonts.is_empty() {
        println!("NOTE: no system font; skipping text assertions");
        return;
    }
    println!("system font family: {:?}", fonts.family());
    let mut b = canvas(120, 60);
    let a = [Annotation::Text {
        id: "t".into(),
        position: p(5.0, 5.0),
        content: "Hello\nWorld".into(),
        color: RED,
        size: 20.0,
        background: None,
    }];
    let rep = render(120, 60, &mut b, &a, &fonts).unwrap();
    assert_eq!(rep.drawn, 1);
    assert!(b.chunks(4).any(|c| c[1] < 128));
    // second line drawn below the first (line 2 box starts at y=30)
    let second = (30..55).any(|y| (0..120).any(|x| px(&b, 120, x, y)[1] < 200));
    assert!(second);

    let mut b = canvas(60, 60);
    let a = [Annotation::Marker {
        id: "m".into(),
        position: p(30.0, 30.0),
        number: 12,
        color: RED,
        radius: 15.0,
    }];
    render(60, 60, &mut b, &a, &fonts).unwrap();
    assert_eq!(px(&b, 60, 18, 30), [255, 0, 0, 255]);
    // some white number pixels inside the circle
    let white = (20..40).any(|y| (20..40).any(|x| px(&b, 60, x, y)[1] > 200));
    assert!(white);

    // background box
    let mut b = canvas(100, 40);
    let a = [Annotation::Text {
        id: "t".into(),
        position: p(10.0, 10.0),
        content: "A".into(),
        color: RED,
        size: 20.0,
        background: Some(BLUE),
    }];
    render(100, 40, &mut b, &a, &fonts).unwrap();
    assert_eq!(px(&b, 100, 7, 12), [0, 0, 255, 255]);
}

fn solid(b: Rect) -> [Annotation; 1] {
    [Annotation::Redaction {
        id: "x".into(),
        bounds: b,
        method: RedactionMethod::Solid,
    }]
}

#[test]
fn solid_redaction_negative_size_is_applied_and_verified() {
    let mut b = canvas(30, 30);
    let rep = run(30, 30, &mut b, &solid(r(15.0, 8.0, -5.0, -4.0)));
    assert!(rep.redactions_verified);
    assert_eq!(px(&b, 30, 12, 5), [0, 0, 0, 255]);
    assert_eq!(px(&b, 30, 20, 5), [255; 4]);
}

#[test]
fn solid_redaction_nan_is_unverified() {
    let mut b = canvas(30, 30);
    let rep = run(30, 30, &mut b, &solid(r(f64::NAN, 1.0, 5.0, 5.0)));
    assert!(!rep.redactions_verified);
    assert!(!rep.warnings.is_empty());
}

#[test]
fn solid_redaction_zero_area_is_unverified() {
    let mut b = canvas(30, 30);
    let rep = run(30, 30, &mut b, &solid(r(5.0, 5.0, 0.0, 5.0)));
    assert!(!rep.redactions_verified);
}

#[test]
fn solid_redaction_outside_image_is_verified_with_warning() {
    let mut b = canvas(30, 30);
    let rep = run(30, 30, &mut b, &solid(r(100.0, 100.0, 5.0, 5.0)));
    assert!(rep.redactions_verified);
    assert!(!rep.warnings.is_empty());
}
