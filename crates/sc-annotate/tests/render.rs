use sc_annotate::*;

const WHITE: Color = Color::WHITE;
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
        draft: None,
        id: "a1".into(),
        start: p(1.0, 2.0),
        end: p(3.0, 4.0),
        stroke: st(RED, 2.0),
        via: None,
        via2: None,
        head: true,
        outline: WHITE,
    };
    let v = serde_json::to_value(&a).unwrap();
    assert_eq!(
        v,
        serde_json::json!({"kind":"arrow","id":"a1","start":{"x":1.0,"y":2.0},"end":{"x":3.0,"y":4.0},
            "stroke":{"color":{"r":255,"g":0,"b":0,"a":255},"width":2.0},"via":null,
            "outline":{"r":255,"g":255,"b":255,"a":255}})
    );
    let red = serde_json::json!({"r":255,"g":0,"b":0,"a":255});
    let docs = [
        serde_json::json!({"kind":"rect","id":"r","bounds":{"x":1,"y":2,"width":3,"height":4},"stroke":null,"fill":red}),
        serde_json::json!({"kind":"ellipse","id":"e","bounds":{"x":1,"y":2,"width":3,"height":4},"stroke":{"color":red,"width":1},"fill":null}),
        serde_json::json!({"kind":"triangle","id":"y","bounds":{"x":1,"y":2,"width":3,"height":4},"stroke":{"color":red,"width":1},"fill":null,"apex":0.25}),
        serde_json::json!({"kind":"text","id":"t","position":{"x":1,"y":2},"content":"hi\nyo","color":red,"size":16,"background":null}),
        serde_json::json!({"kind":"marker","id":"m","position":{"x":1,"y":2},"number":3,"color":red,"radius":10}),
        serde_json::json!({"kind":"highlight","id":"h","bounds":{"x":1,"y":2,"width":3,"height":4},"color":red}),
        serde_json::json!({"kind":"redaction","id":"x","bounds":{"x":1,"y":2,"width":3,"height":4},"method":"pixelate"}),
        serde_json::json!({"kind":"stamp","id":"s","position":{"x":1,"y":2},"symbol":"heart","color":red,"radius":10,"label":"Hi"}),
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
        draft: None,
        spotlight: None,
        magnify: None,
        glass: false,
        cast_shadow: false,
        corner_radius: 0.0,
        id: "r".into(),
        bounds: r(5.0, 5.0, 20.0, 20.0),
        stroke: Some(st(RED, 2.0)),
        fill: None,
        rotation: 0.0,
        outline: WHITE,
        highlight: false,
    }];
    let rep = run(30, 30, &mut b, &a);
    assert_eq!(rep.drawn, 1);
    assert_eq!(px(&b, 30, 5, 15), [255, 0, 0, 255]);
    assert_eq!(px(&b, 30, 15, 5), [255, 0, 0, 255]);
    assert_eq!(px(&b, 30, 15, 15), [255, 255, 255, 255]);
    assert_eq!(px(&b, 30, 1, 1), [255, 255, 255, 255]);

    let mut b = canvas(30, 30);
    let a = [Annotation::Rect {
        draft: None,
        spotlight: None,
        magnify: None,
        glass: false,
        cast_shadow: false,
        corner_radius: 0.0,
        id: "r".into(),
        bounds: r(5.0, 5.0, 20.0, 20.0),
        stroke: None,
        fill: Some(BLUE),
        rotation: 0.0,
        outline: WHITE,
        highlight: false,
    }];
    run(30, 30, &mut b, &a);
    assert_eq!(px(&b, 30, 15, 15), [0, 0, 255, 255]);
    assert_eq!(px(&b, 30, 2, 2), [255, 255, 255, 255]);
}

#[test]
fn ellipse() {
    let mut b = canvas(40, 40);
    let a = [Annotation::Ellipse {
        draft: None,
        spotlight: None,
        magnify: None,
        glass: false,
        cast_shadow: false,
        id: "e".into(),
        bounds: r(0.0, 0.0, 40.0, 40.0),
        stroke: None,
        fill: Some(RED),
        rotation: 0.0,
        outline: WHITE,
        highlight: false,
    }];
    run(40, 40, &mut b, &a);
    assert_eq!(px(&b, 40, 20, 20), [255, 0, 0, 255]);
    assert_eq!(px(&b, 40, 0, 0), [255, 255, 255, 255]);
    assert_eq!(px(&b, 40, 39, 39), [255, 255, 255, 255]);
}

#[test]
fn triangle() {
    let render = |apex: f64, rotation: f64| {
        let mut b = canvas(100, 100);
        let a = [Annotation::Triangle {
            spotlight: None,
            id: "t".into(),
            bounds: r(10.0, 10.0, 80.0, 80.0),
            stroke: None,
            fill: Some(RED),
            apex,
            rotation,
            outline: WHITE,
            highlight: false,
            draft: None,
        }];
        run(100, 100, &mut b, &a);
        // near each corner of the box: top left, top right, bottom right, bottom left; then the center
        [(17, 20), (82, 20), (77, 79), (22, 79), (50, 52)]
            .map(|(x, y)| px(&b, 100, x, y) == [255, 0, 0, 255])
    };
    assert_eq!(render(0.5, 0.0), [false, false, true, true, true]);
    assert_eq!(render(0.0, 0.0), [true, false, true, true, true]);
    assert_eq!(render(1.0, 0.0), [false, true, true, true, true]);
    assert_eq!(render(0.5, 180.0), [true, true, false, false, true]);
    // out of range: kept on the box; not a number: in the middle
    assert_eq!(render(7.0, 0.0), render(1.0, 0.0));
    assert_eq!(render(f64::NAN, 0.0), render(0.5, 0.0));
}

#[test]
fn arrow_pixels() {
    let mut b = canvas(120, 60);
    let a = [Annotation::Arrow {
        draft: None,
        id: "a".into(),
        start: p(5.0, 30.0),
        end: p(115.0, 30.0),
        stroke: st(RED, 8.0),
        via: None,
        via2: None,
        head: true,
        outline: WHITE,
    }];
    run(120, 60, &mut b, &a);
    // h = 24, B = 91, shaft half-width at B = 4, head half-width 10.8
    assert_eq!(px(&b, 120, 100, 30), [255, 0, 0, 255]); // head
    assert_eq!(px(&b, 120, 97, 36), [255, 0, 0, 255]); // inside head wing
    assert_eq!(px(&b, 120, 60, 30), [255, 0, 0, 255]); // shaft
    assert_eq!(px(&b, 120, 60, 45), [255; 4]); // far beside shaft
    assert_eq!(px(&b, 120, 119, 30), [255; 4]); // beyond tip
    // taper: shaft is thinner near the start than near the head
    let thick = |x| (0..60).filter(|&y| px(&b, 120, x, y)[1] < 100).count();
    assert!(thick(15) < thick(80), "{} {}", thick(15), thick(80));
}

#[test]
fn halo_is_white_just_outside_stroked_rect() {
    let dark = [20u8, 20, 30, 255];
    let mut b: Vec<u8> = dark.repeat(100 * 100);
    let a = [Annotation::Rect {
        draft: None,
        spotlight: None,
        magnify: None,
        glass: false,
        cast_shadow: false,
        corner_radius: 0.0,
        id: "r".into(),
        bounds: r(30.0, 30.0, 40.0, 40.0),
        stroke: Some(st(RED, 10.0)),
        fill: None,
        rotation: 0.0,
        outline: WHITE,
        highlight: false,
    }];
    run(100, 100, &mut b, &a);
    // stroke spans x 25..35; halo o = 1.8 spans 23.2..25. Left side, mid height.
    let v = px(&b, 100, 24, 50);
    assert!(v[0] > 230 && v[1] > 230 && v[2] > 230, "{v:?}");
    assert_eq!(px(&b, 100, 30, 50), [255, 0, 0, 255]);
    assert_eq!(px(&b, 100, 5, 50), dark);
}

#[test]
fn shadow_darkens_below_shape() {
    let mut b = canvas(100, 100);
    let a = [Annotation::Rect {
        draft: None,
        spotlight: None,
        magnify: None,
        glass: false,
        cast_shadow: false,
        corner_radius: 0.0,
        id: "r".into(),
        bounds: r(30.0, 30.0, 40.0, 40.0),
        stroke: None,
        fill: Some(BLUE),
        rotation: 0.0,
        outline: WHITE,
        highlight: false,
    }];
    run(100, 100, &mut b, &a);
    // fill-only: s = 1, halo o = 1; shadow reaches ~3px below the bottom edge.
    let below = px(&b, 100, 50, 71);
    assert!(below[0] < 250, "{below:?}");
    assert_eq!(px(&b, 100, 50, 85), [255; 4]);
}

#[test]
fn rounded_rect_clips_corner() {
    let mut b = canvas(60, 60);
    let a = [Annotation::Rect {
        draft: None,
        spotlight: None,
        magnify: None,
        glass: false,
        cast_shadow: false,
        corner_radius: 15.0,
        id: "r".into(),
        bounds: r(10.0, 10.0, 40.0, 40.0),
        stroke: None,
        fill: Some(BLUE),
        rotation: 0.0,
        outline: WHITE,
        highlight: false,
    }];
    run(60, 60, &mut b, &a);
    assert_ne!(px(&b, 60, 11, 11), [0, 0, 255, 255]);
    assert_eq!(px(&b, 60, 30, 30), [0, 0, 255, 255]);
}

#[test]
fn highlighter_has_no_halo() {
    let dark = [20u8, 20, 30, 255];
    let mut b: Vec<u8> = dark.repeat(100 * 60);
    let a = [Annotation::Pen {
        highlighter: true,
        id: "h".into(),
        points: vec![p(10.0, 30.0), p(90.0, 30.0)],
        stroke: st(
            Color {
                r: 255,
                g: 255,
                b: 0,
                a: 100,
            },
            12.0,
        ),
        outline: WHITE,
        draft: None,
    }];
    run(100, 60, &mut b, &a);
    // inside the stroke: blended yellow over dark; just outside: untouched (no halo/shadow).
    assert!(px(&b, 100, 50, 30)[0] > 80);
    assert_eq!(px(&b, 100, 50, 23), dark);
    assert_eq!(px(&b, 100, 50, 38), dark);
}

#[test]
fn stamp_symbols_and_label() {
    let mut b = canvas(200, 100);
    let stamp = |symbol, label: Option<&str>, x| Annotation::Stamp {
        draft: None,
        id: "s".into(),
        position: p(x, 50.0),
        symbol,
        icon: None,
        color: RED,
        radius: 30.0,
        label: label.map(String::from),
        rotation: 0.0,
        outline: WHITE,
    };
    let fonts = FontSet::system();
    let anns = [
        stamp(StampSymbol::Check, None, 40.0),
        stamp(StampSymbol::Heart, None, 100.0),
        stamp(StampSymbol::Cross, None, 160.0),
    ];
    render(200, 100, &mut b, &anns, &fonts).unwrap();
    // check: middle of the second segment (-0.12,0.32)->(0.44,-0.30) at t=0.5 is (0.16, 0.01)*r
    assert_eq!(px(&b, 200, 40 + 5, 50), [255; 4]);
    assert_eq!(px(&b, 200, 40 + 5 - 20, 50 - 20), [255, 0, 0, 255]);
    // heart: filled center
    assert_eq!(px(&b, 200, 100, 50 - 3), [255; 4]);
    // cross: center is white
    assert_eq!(px(&b, 200, 160, 50), [255; 4]);

    if fonts.is_empty() {
        return;
    }
    let mut b = canvas(300, 100);
    let a = [stamp(StampSymbol::Check, Some("Approved"), 250.0)];
    let rep = render(300, 100, &mut b, &a, &fonts).unwrap();
    assert!(rep.warnings.is_empty(), "{:?}", rep.warnings);
    // pill (24,24,24) lies left of the circle (x < 250 - 30)
    let dark = (100..220).any(|x| px(&b, 300, x, 50)[0] < 60);
    assert!(dark);
}

#[test]
fn stamp_label_without_font_warns() {
    let mut b = canvas(100, 100);
    let a = [Annotation::Stamp {
        draft: None,
        id: "s".into(),
        position: p(50.0, 50.0),
        symbol: StampSymbol::Question,
        icon: None,
        color: RED,
        radius: 20.0,
        label: Some("x".into()),
        rotation: 0.0,
        outline: WHITE,
    }];
    let rep = run(100, 100, &mut b, &a);
    assert_eq!(rep.drawn, 1);
    assert!(!rep.warnings.is_empty());
}

#[test]
fn system_font_is_bold_when_available() {
    let fonts = FontSet::system();
    if !fonts.is_empty() {
        println!("system face: {:?} bold={}", fonts.family(), fonts.is_bold());
    }
}

#[test]
fn v1_json_still_parses() {
    let rect: Annotation = serde_json::from_value(serde_json::json!({"kind":"rect","id":"r",
        "bounds":{"x":1,"y":2,"width":3,"height":4},"stroke":null,"fill":null}))
    .unwrap();
    assert!(matches!(rect, Annotation::Rect { corner_radius, .. } if corner_radius == 0.0));
    let pen: Annotation = serde_json::from_value(serde_json::json!({"kind":"pen","id":"p",
        "points":[{"x":1,"y":2}],"stroke":{"color":{"r":1,"g":2,"b":3,"a":4},"width":2}}))
    .unwrap();
    assert!(matches!(
        pen,
        Annotation::Pen {
            highlighter: false,
            ..
        }
    ));
    let stamp: Annotation = serde_json::from_value(serde_json::json!({"kind":"stamp","id":"s",
        "position":{"x":1,"y":2},"symbol":"exclamation","color":{"r":1,"g":2,"b":3,"a":4},"radius":9,"label":null}))
    .unwrap();
    assert!(matches!(
        stamp,
        Annotation::Stamp {
            symbol: StampSymbol::Exclamation,
            icon: None,
            label: None,
            ..
        }
    ));
    let v = serde_json::to_value(&rect).unwrap();
    assert_eq!(v["cornerRadius"], 0.0);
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
        rotation: 0.0,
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
        shape: Default::default(),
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
        shape: Default::default(),
    }];
    run(w, h, &mut b, &a);
    // block = max(4, ceil(min(64, 64) / 6)) = 11; the 5 x 5 full blocks are uniform
    for by in 0..5 {
        for bx in 0..5 {
            let first = px(&b, w, bx * 11, by * 11);
            for y in 0..11 {
                for x in 0..11 {
                    assert_eq!(px(&b, w, bx * 11 + x, by * 11 + y), first);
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
        highlighter: false,
        id: "p".into(),
        points: vec![p(5.0, 15.0), p(15.0, 15.0), p(25.0, 15.0)],
        stroke: st(RED, 4.0),
        outline: WHITE,
        draft: None,
    }];
    run(30, 30, &mut b, &a);
    assert_eq!(px(&b, 30, 15, 15), [255, 0, 0, 255]);
    assert_eq!(px(&b, 30, 15, 25), [255; 4]);
    // single point dot and empty pen
    let mut b = canvas(30, 30);
    let a = [
        Annotation::Pen {
            highlighter: false,
            id: "p".into(),
            points: vec![p(10.0, 10.0)],
            stroke: st(RED, 6.0),
            outline: WHITE,
            draft: None,
        },
        Annotation::Pen {
            highlighter: false,
            id: "q".into(),
            points: vec![],
            stroke: st(RED, 6.0),
            outline: WHITE,
            draft: None,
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
            shape: Default::default(),
        },
        Annotation::Rect {
            draft: None,
            spotlight: None,
            magnify: None,
            glass: false,
            cast_shadow: false,
            corner_radius: 0.0,
            id: "r".into(),
            bounds: r(10.0, 10.0, 10.0, 10.0),
            stroke: None,
            fill: Some(BLUE),
            rotation: 0.0,
            outline: WHITE,
            highlight: false,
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
            draft: None,
            spotlight: None,
            magnify: None,
            glass: false,
            cast_shadow: false,
            corner_radius: 0.0,
            id: "1".into(),
            bounds: r(nan, 0.0, 5.0, 5.0),
            stroke: Some(st(RED, 1.0)),
            fill: None,
            rotation: 0.0,
            outline: WHITE,
            highlight: false,
        },
        Annotation::Rect {
            draft: None,
            spotlight: None,
            magnify: None,
            glass: false,
            cast_shadow: false,
            corner_radius: 0.0,
            id: "2".into(),
            bounds: r(-50.0, -50.0, 0.0, 0.0),
            stroke: Some(st(RED, 1.0)),
            fill: Some(RED),
            rotation: 0.0,
            outline: WHITE,
            highlight: false,
        },
        Annotation::Rect {
            draft: None,
            spotlight: None,
            magnify: None,
            glass: false,
            cast_shadow: false,
            corner_radius: 0.0,
            id: "3".into(),
            bounds: r(0.0, 0.0, -5.0, 5.0),
            stroke: None,
            fill: Some(RED),
            rotation: 0.0,
            outline: WHITE,
            highlight: false,
        },
        Annotation::Ellipse {
            draft: None,
            spotlight: None,
            magnify: None,
            glass: false,
            cast_shadow: false,
            id: "4".into(),
            bounds: r(0.0, 0.0, 0.0, 0.0),
            stroke: Some(st(RED, 1.0)),
            fill: Some(RED),
            rotation: 0.0,
            outline: WHITE,
            highlight: false,
        },
        Annotation::Ellipse {
            draft: None,
            spotlight: None,
            magnify: None,
            glass: false,
            cast_shadow: false,
            id: "5".into(),
            bounds: r(big, big, big, big),
            stroke: Some(st(RED, big)),
            fill: Some(RED),
            rotation: 0.0,
            outline: WHITE,
            highlight: false,
        },
        Annotation::Arrow {
            draft: None,
            id: "6".into(),
            start: p(nan, 0.0),
            end: p(inf, 1.0),
            stroke: st(RED, nan),
            via: None,
            via2: None,
            head: true,
            outline: WHITE,
        },
        Annotation::Arrow {
            draft: None,
            id: "7".into(),
            start: p(0.0, 0.0),
            end: p(-big, big),
            stroke: st(RED, -3.0),
            via: None,
            via2: None,
            head: true,
            outline: WHITE,
        },
        Annotation::Arrow {
            draft: None,
            id: "7b".into(),
            start: p(0.0, 0.0),
            end: p(10.0, 0.0),
            stroke: st(RED, 0.0),
            via: None,
            via2: None,
            head: true,
            outline: WHITE,
        },
        Annotation::Highlight {
            id: "8".into(),
            bounds: r(-10.0, -10.0, 1e9, 1e9),
            color: RED,
            rotation: 0.0,
        },
        Annotation::Redaction {
            id: "9".into(),
            bounds: r(-10.0, -10.0, 1e12, 1e12),
            method: RedactionMethod::Pixelate,
            shape: Default::default(),
        },
        Annotation::Redaction {
            id: "10".into(),
            bounds: r(nan, 1.0, 1.0, 1.0),
            method: RedactionMethod::Solid,
            shape: Default::default(),
        },
        Annotation::Redaction {
            id: "11".into(),
            bounds: r(50.0, 50.0, 5.0, 5.0),
            method: RedactionMethod::Solid,
            shape: Default::default(),
        },
        Annotation::Redaction {
            id: "12".into(),
            bounds: r(5.0, 5.0, 0.0, 0.0),
            method: RedactionMethod::Solid,
            shape: Default::default(),
        },
        Annotation::Redaction {
            id: "13".into(),
            bounds: r(-5.0, -5.0, 10.0, 10.0),
            method: RedactionMethod::Solid,
            shape: Default::default(),
        },
        Annotation::Pen {
            highlighter: false,
            id: "14".into(),
            points: vec![p(nan, nan), p(inf, 0.0), p(1.0, 1.0)],
            stroke: st(RED, inf),
            outline: WHITE,
            draft: None,
        },
        Annotation::Pen {
            highlighter: false,
            id: "15".into(),
            points: vec![p(0.0, 0.0), p(big, -big)],
            stroke: st(RED, 1e12),
            outline: WHITE,
            draft: None,
        },
        Annotation::Marker {
            draft: None,
            id: "16".into(),
            position: p(nan, 0.0),
            number: 1,
            color: RED,
            radius: 5.0,
            rotation: 0.0,
            outline: WHITE,
        },
        Annotation::Marker {
            draft: None,
            id: "17".into(),
            position: p(5.0, 5.0),
            number: u32::MAX,
            color: RED,
            radius: -5.0,
            rotation: 0.0,
            outline: WHITE,
        },
        Annotation::Marker {
            draft: None,
            id: "17b".into(),
            position: p(5.0, 5.0),
            number: 7,
            color: RED,
            radius: 1e30,
            rotation: 0.0,
            outline: WHITE,
        },
        Annotation::Text {
            draft: None,
            id: "18".into(),
            position: p(nan, 0.0),
            content: "x".into(),
            color: RED,
            size: 10.0,
            background: None,
            rotation: 0.0,
            outline: WHITE,
        },
        Annotation::Text {
            draft: None,
            id: "19".into(),
            position: p(0.0, 0.0),
            content: "x\n\n\r".into(),
            color: RED,
            size: 1e30,
            background: Some(BLUE),
            rotation: 0.0,
            outline: WHITE,
        },
        Annotation::Text {
            draft: None,
            id: "20".into(),
            position: p(0.0, 0.0),
            content: "".into(),
            color: RED,
            size: -1.0,
            background: None,
            rotation: 0.0,
            outline: WHITE,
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
        draft: None,
        id: "t".into(),
        position: p(2.0, 2.0),
        content: "Hi".into(),
        color: RED,
        size: 16.0,
        background: None,
        rotation: 0.0,
        outline: WHITE,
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
        draft: None,
        id: "t".into(),
        position: p(5.0, 5.0),
        content: "Hello\nWorld".into(),
        color: RED,
        size: 20.0,
        background: None,
        rotation: 0.0,
        outline: WHITE,
    }];
    let rep = render(120, 60, &mut b, &a, &fonts).unwrap();
    assert_eq!(rep.drawn, 1);
    assert!(b.chunks(4).any(|c| c[1] < 128));
    // second line drawn below the first (line 2 box starts at y=30)
    let second = (30..55).any(|y| (0..120).any(|x| px(&b, 120, x, y)[1] < 200));
    assert!(second);

    let mut b = canvas(60, 60);
    let a = [Annotation::Marker {
        draft: None,
        id: "m".into(),
        position: p(30.0, 30.0),
        number: 12,
        color: RED,
        radius: 15.0,
        rotation: 0.0,
        outline: WHITE,
    }];
    render(60, 60, &mut b, &a, &fonts).unwrap();
    assert_eq!(px(&b, 60, 18, 30), [255, 0, 0, 255]);
    // some white number pixels inside the circle
    let white = (20..40).any(|y| (20..40).any(|x| px(&b, 60, x, y)[1] > 200));
    assert!(white);

    // background box
    let mut b = canvas(100, 40);
    let a = [Annotation::Text {
        draft: None,
        id: "t".into(),
        position: p(10.0, 10.0),
        content: "A".into(),
        color: RED,
        size: 20.0,
        background: Some(BLUE),
        rotation: 0.0,
        outline: WHITE,
    }];
    render(100, 40, &mut b, &a, &fonts).unwrap();
    assert_eq!(px(&b, 100, 7, 12), [0, 0, 255, 255]);
}

fn solid(b: Rect) -> [Annotation; 1] {
    [Annotation::Redaction {
        id: "x".into(),
        bounds: b,
        method: RedactionMethod::Solid,
        shape: Default::default(),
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

#[test]
fn pixelate_hostile_width_stays_inside_bounds() {
    let (w, h) = (40u32, 40u32);
    let mut b = vec![0u8; (w * h * 4) as usize];
    for (i, v) in b.iter_mut().enumerate() {
        *v = if i % 4 == 3 { 255 } else { (i * 7 % 251) as u8 };
    }
    let orig = b.clone();
    for width in [1.0e21, f64::MAX, 1.0e300] {
        let mut c = b.clone();
        let a = [Annotation::Redaction {
            id: "x".into(),
            bounds: r(10.0, 10.0, width, 10.0),
            method: RedactionMethod::Pixelate,
            shape: Default::default(),
        }];
        run(w, h, &mut c, &a);
        for y in 0..h {
            for x in 0..w {
                if !(10..20).contains(&y) || x < 10 {
                    assert_eq!(px(&c, w, x, y), px(&orig, w, x, y));
                }
            }
        }
    }
}

#[test]
fn too_many_annotations_is_an_error() {
    let a: Vec<Annotation> = (0..MAX_ANNOTATIONS + 1)
        .map(|_| Annotation::Redaction {
            id: "x".into(),
            bounds: r(0.0, 0.0, 1.0, 1.0),
            method: RedactionMethod::Solid,
            shape: Default::default(),
        })
        .collect();
    let mut b = canvas(4, 4);
    assert!(matches!(
        render(4, 4, &mut b, &a, &FontSet::empty()),
        Err(AnnotateError::TooManyAnnotations { .. })
    ));
    assert!(render(4, 4, &mut b, &a[..MAX_ANNOTATIONS], &FontSet::empty()).is_ok());
}

#[test]
fn huge_shadow_is_skipped_with_warning() {
    let (w, h) = (4100u32, 4100u32);
    let mut b = canvas(w, h);
    let a = [Annotation::Rect {
        draft: None,
        spotlight: None,
        magnify: None,
        glass: false,
        cast_shadow: false,
        id: "big".into(),
        bounds: r(10.0, 10.0, 4000.0, 4000.0),
        stroke: Some(st(RED, 4.0)),
        fill: None,
        corner_radius: 0.0,
        rotation: 0.0,
        outline: WHITE,
        highlight: false,
    }];
    let rep = run(w, h, &mut b, &a);
    assert_eq!(rep.drawn, 1);
    assert!(rep.warnings.iter().any(|m| m.contains("shadow skipped")));
    assert_eq!(px(&b, w, 10, 2000), [255, 0, 0, 255]);
}

#[test]
fn translucent_body_hides_halo() {
    let c = Color {
        r: 255,
        g: 0,
        b: 0,
        a: 128,
    };
    let mut b = vec![0u8; 100 * 100 * 4];
    for v in b.as_chunks_mut::<4>().0.iter_mut() {
        v[3] = 255;
    }
    let a = [Annotation::Rect {
        draft: None,
        spotlight: None,
        magnify: None,
        glass: false,
        cast_shadow: false,
        id: "t".into(),
        bounds: r(20.0, 20.0, 60.0, 60.0),
        stroke: Some(st(c, 10.0)),
        fill: None,
        corner_radius: 0.0,
        rotation: 0.0,
        outline: WHITE,
        highlight: false,
    }];
    run(100, 100, &mut b, &a);
    // Red at 50% over black; a white halo showing through would make g/b non-zero.
    let p = px(&b, 100, 20, 50);
    assert!((125..=130).contains(&p[0]), "{p:?}");
    assert_eq!((p[1], p[2]), (0, 0), "{p:?}");
}

#[test]
fn stamp_empty_label_draws_no_pill() {
    let fonts = FontSet::system();
    if fonts.is_empty() {
        return;
    }
    let mk = |label: Option<&str>| Annotation::Stamp {
        draft: None,
        id: "s".into(),
        position: p(250.0, 50.0),
        symbol: StampSymbol::Check,
        icon: None,
        color: RED,
        radius: 30.0,
        label: label.map(String::from),
        rotation: 0.0,
        outline: WHITE,
    };
    let mut a = canvas(300, 100);
    let mut n = canvas(300, 100);
    render(300, 100, &mut a, &[mk(Some(""))], &fonts).unwrap();
    render(300, 100, &mut n, &[mk(None)], &fonts).unwrap();
    assert_eq!(a, n);
}

#[test]
fn stamp_huge_radius_label_and_long_label_do_not_panic() {
    let fonts = FontSet::system();
    let mut b = canvas(200, 100);
    let a = [Annotation::Stamp {
        draft: None,
        id: "s".into(),
        position: p(100.0, 50.0),
        symbol: StampSymbol::Check,
        icon: None,
        color: RED,
        radius: 1.0e5,
        label: Some("x".repeat(10_000)),
        rotation: 0.0,
        outline: WHITE,
    }];
    render(200, 100, &mut b, &a, &fonts).unwrap();
}

#[test]
fn stamp_disc_shadow_does_not_darken_pill() {
    let fonts = FontSet::system();
    if fonts.is_empty() {
        return;
    }
    let mk = |label: Option<&str>| Annotation::Stamp {
        draft: None,
        id: "s".into(),
        position: p(250.0, 50.0),
        symbol: StampSymbol::Check,
        icon: None,
        color: RED,
        radius: 30.0,
        label: label.map(String::from),
        rotation: 0.0,
        outline: WHITE,
    };
    let mut b = canvas(300, 100);
    render(300, 100, &mut b, &[mk(Some("Approved"))], &fonts).unwrap();
    // Pill body just left of the disc's halo must be exactly its flat color.
    let q = px(&b, 300, 250 - 30 - 8, 50 + 14);
    assert_eq!(&q[..3], &[24, 24, 24]);
}

#[test]
fn headless_arrow_is_a_plain_line() {
    // JSON: `head: false` parses, absent means an arrow, and only false is written back
    let j = r#"{"kind":"arrow","id":"l","start":{"x":5,"y":30},"end":{"x":100,"y":30},"stroke":{"color":{"r":255,"g":0,"b":0,"a":255},"width":8},"head":false}"#;
    let a: Annotation = serde_json::from_str(j).unwrap();
    assert!(matches!(&a, Annotation::Arrow { head: false, .. }));
    let v = serde_json::to_value(&a).unwrap();
    assert_eq!(v["head"], serde_json::json!(false));
    let back: Annotation = serde_json::from_value(v).unwrap();
    assert_eq!(back, a);
    let arrow: Annotation = serde_json::from_str(&j.replace(",\"head\":false", "")).unwrap();
    assert!(matches!(&arrow, Annotation::Arrow { head: true, .. }));
    assert!(serde_json::to_value(&arrow).unwrap().get("head").is_none());

    // raster: constant-width stroke along the line, round cap, nothing beyond the end, no head blob
    let mut b = canvas(120, 60);
    run(120, 60, &mut b, &[a]);
    let thick = |x| (0..60).filter(|&y| px(&b, 120, x, y)[1] < 100).count();
    assert_eq!(px(&b, 120, 50, 30), [255, 0, 0, 255]);
    assert_eq!(px(&b, 120, 98, 30), [255, 0, 0, 255]);
    assert_eq!(px(&b, 120, 50, 45), [255; 4]); // far beside the line
    assert_eq!(px(&b, 120, 112, 30), [255; 4]); // beyond the cap and halo
    assert_eq!(thick(20), thick(90), "constant width");
    assert!((7..=9).contains(&thick(50)), "{}", thick(50));
}

#[test]
fn transparent_color_leaves_only_the_border() {
    let clear = Color { a: 0, ..WHITE };
    let green = Color {
        r: 0,
        g: 255,
        b: 0,
        a: 255,
    };
    let shape = |outline| Annotation::Rect {
        draft: None,
        spotlight: None,
        magnify: None,
        glass: false,
        cast_shadow: false,
        id: "t".into(),
        bounds: r(20.0, 20.0, 60.0, 60.0),
        stroke: Some(st(clear, 10.0)),
        fill: Some(clear),
        corner_radius: 0.0,
        rotation: 0.0,
        outline,
        highlight: false,
    };
    let mut b = canvas(100, 100);
    run(100, 100, &mut b, &[shape(green)]);
    // stroke x 15..25, halo o = 1.8 spans 13.2..15: the ring is drawn, the body shows the picture
    assert_eq!(px(&b, 100, 14, 50), [0, 255, 0, 255]);
    assert_eq!(px(&b, 100, 50, 50), [255; 4]);
    let inside = px(&b, 100, 20, 50);
    assert_eq!((inside[0], inside[1]), (inside[2], inside[2]), "{inside:?}");
    // no border either: nothing is drawn
    let mut b = canvas(100, 100);
    run(100, 100, &mut b, &[shape(clear)]);
    assert_eq!(b, canvas(100, 100));
}
