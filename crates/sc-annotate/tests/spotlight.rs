//! Spotlight: one dim layer for the whole picture, with a hole for every spotlight.

use sc_annotate::{
    Annotation, Color, FontSet, Rect, RedactionMethod, RedactionShape, RenderReport, dim_layer_at,
    render,
};

const GRAY: u8 = 200;

#[derive(Debug, Clone, Copy)]
enum SpotlightShape {
    Rect,
    Ellipse,
}

fn canvas(w: u32, h: u32) -> Vec<u8> {
    [GRAY, GRAY, GRAY, 255].repeat((w * h) as usize)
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
fn spot(id: &str, bounds: Rect, shape: SpotlightShape, dim: f64) -> Annotation {
    turned(id, bounds, shape, dim, 0.0)
}
/// A shape that only lights: no stroke and no fill, so the pixels are those of the dim layer alone.
fn turned(id: &str, bounds: Rect, shape: SpotlightShape, dim: f64, rotation: f64) -> Annotation {
    let (id, spotlight, outline) = (id.into(), Some(dim), CLEAR);
    match shape {
        SpotlightShape::Rect => Annotation::Rect {
            draft: None,
            id,
            bounds,
            stroke: None,
            fill: None,
            corner_radius: 0.0,
            rotation,
            outline,
            spotlight,
            magnify: None,
            glass: false,
            cast_shadow: false,
            highlight: false,
        },
        SpotlightShape::Ellipse => Annotation::Ellipse {
            draft: None,
            id,
            bounds,
            stroke: None,
            fill: None,
            rotation,
            outline,
            spotlight,
            magnify: None,
            glass: false,
            cast_shadow: false,
            highlight: false,
        },
    }
}
const CLEAR: Color = Color {
    r: 0,
    g: 0,
    b: 0,
    a: 0,
};
const RED: Color = Color {
    r: 255,
    g: 0,
    b: 0,
    a: 255,
};
fn red_box(id: &str, bounds: Rect) -> Annotation {
    Annotation::Rect {
        draft: None,
        id: id.into(),
        bounds,
        stroke: None,
        fill: Some(RED),
        corner_radius: 0.0,
        rotation: 0.0,
        outline: CLEAR,
        spotlight: None,
        magnify: None,
        glass: false,
        cast_shadow: false,
        highlight: false,
    }
}
fn run(w: u32, h: u32, buf: &mut [u8], a: &[Annotation]) -> RenderReport {
    render(w, h, buf, a, &FontSet::empty()).unwrap()
}
const BRIGHT: [u8; 4] = [GRAY, GRAY, GRAY, 255];
const HALF: [u8; 4] = [100, 100, 100, 255];

#[test]
fn json_round_trip_and_absent_when_off() {
    let on = spot("s", r(1.0, 2.0, 3.0, 4.0), SpotlightShape::Ellipse, 0.7);
    let v = serde_json::to_value(&on).unwrap();
    assert_eq!(v["kind"], "ellipse");
    assert_eq!(v["spotlight"], 0.7);
    assert_eq!(serde_json::from_value::<Annotation>(v).unwrap(), on);
    // a shape that is no spotlight is written as before
    let off = red_box("r", r(1.0, 2.0, 3.0, 4.0));
    let v = serde_json::to_value(&off).unwrap();
    assert!(v.get("spotlight").is_none());
    assert_eq!(serde_json::from_value::<Annotation>(v).unwrap(), off);
}

#[test]
fn the_shape_keeps_its_outline_over_the_dim_layer() {
    let (w, h) = (60u32, 40u32);
    let mut b = canvas(w, h);
    let shape = Annotation::Rect {
        draft: None,
        id: "s".into(),
        bounds: r(15.0, 10.0, 30.0, 20.0),
        stroke: Some(sc_annotate::Stroke {
            color: RED,
            width: 4.0,
        }),
        fill: None,
        corner_radius: 0.0,
        rotation: 0.0,
        outline: CLEAR,
        spotlight: Some(0.5),
        magnify: None,
        glass: false,
        cast_shadow: false,
        highlight: false,
    };
    run(w, h, &mut b, &[shape]);
    assert_eq!(px(&b, w, 30, 10), [255, 0, 0, 255], "the outline is bright");
    assert_eq!(px(&b, w, 30, 20), BRIGHT);
    assert_eq!(px(&b, w, 3, 3), HALF);
}

#[test]
fn a_rounded_rectangle_lights_its_rounded_area() {
    let (w, h) = (60u32, 40u32);
    let mut b = canvas(w, h);
    let mut shape = spot("s", r(10.0, 10.0, 40.0, 20.0), SpotlightShape::Rect, 0.5);
    if let Annotation::Rect { corner_radius, .. } = &mut shape {
        *corner_radius = 10.0;
    }
    run(w, h, &mut b, &[shape]);
    assert_eq!(px(&b, w, 30, 11), BRIGHT);
    assert_eq!(px(&b, w, 10, 10), HALF, "the corner is outside");
}

#[test]
fn inside_is_unchanged_and_outside_is_darkened_by_the_dim() {
    let (w, h) = (60u32, 40u32);
    let mut b = canvas(w, h);
    let report = run(
        w,
        h,
        &mut b,
        &[spot(
            "s",
            r(20.0, 10.0, 20.0, 20.0),
            SpotlightShape::Rect,
            0.5,
        )],
    );
    assert_eq!(report.drawn, 1);
    assert!(report.warnings.is_empty());
    for (x, y) in [(20, 10), (30, 20), (39, 29)] {
        assert_eq!(px(&b, w, x, y), BRIGHT, "inside {x},{y}");
    }
    for (x, y) in [(0, 0), (19, 20), (40, 20), (30, 9), (30, 30), (59, 39)] {
        assert_eq!(px(&b, w, x, y), HALF, "outside {x},{y}");
    }
}

#[test]
fn the_dim_strength_is_the_opacity_of_black() {
    let (w, h) = (20u32, 20u32);
    for (dim, expected) in [
        (0.0, GRAY),
        (0.25, 150),
        (0.55, 90),
        (1.0, 0),
        (7.0, 0),
        (-1.0, GRAY),
    ] {
        let mut b = canvas(w, h);
        run(
            w,
            h,
            &mut b,
            &[spot("s", r(5.0, 5.0, 5.0, 5.0), SpotlightShape::Rect, dim)],
        );
        assert_eq!(
            px(&b, w, 15, 15),
            [expected, expected, expected, 255],
            "dim {dim}"
        );
        assert_eq!(px(&b, w, 7, 7), BRIGHT, "dim {dim}");
    }
}

#[test]
fn two_spotlights_share_one_layer() {
    let (w, h) = (90u32, 40u32);
    let mut b = canvas(w, h);
    // apart, and a third one over the second
    let report = run(
        w,
        h,
        &mut b,
        &[
            spot("a", r(5.0, 5.0, 20.0, 20.0), SpotlightShape::Rect, 0.5),
            spot("b", r(50.0, 5.0, 20.0, 20.0), SpotlightShape::Rect, 0.5),
            spot("c", r(60.0, 15.0, 20.0, 20.0), SpotlightShape::Rect, 0.5),
        ],
    );
    assert_eq!(report.drawn, 3);
    // each area stays bright: a spotlight does not darken another one's area
    for (x, y) in [(15, 15), (55, 10), (65, 20), (75, 30)] {
        assert_eq!(px(&b, w, x, y), BRIGHT, "inside {x},{y}");
    }
    // the rest is darkened once, not once per spotlight
    for (x, y) in [(0, 0), (35, 15), (85, 5), (52, 30)] {
        assert_eq!(px(&b, w, x, y), HALF, "outside {x},{y}");
    }
}

#[test]
fn an_ellipse_keeps_only_its_inside_bright() {
    let (w, h) = (80u32, 60u32);
    let mut b = canvas(w, h);
    run(
        w,
        h,
        &mut b,
        &[spot(
            "s",
            r(10.0, 10.0, 60.0, 40.0),
            SpotlightShape::Ellipse,
            0.5,
        )],
    );
    assert_eq!(px(&b, w, 40, 30), BRIGHT);
    assert_eq!(px(&b, w, 12, 30), BRIGHT);
    // the corners of the box are outside the ellipse
    for (x, y) in [(11, 11), (68, 11), (11, 48), (68, 48)] {
        assert_eq!(px(&b, w, x, y), HALF, "corner {x},{y}");
    }
}

#[test]
fn a_rotated_spotlight_turns_about_its_center() {
    let (w, h) = (60u32, 60u32);
    let mut b = canvas(w, h);
    run(
        w,
        h,
        &mut b,
        &[turned(
            "s",
            r(10.0, 25.0, 40.0, 10.0),
            SpotlightShape::Rect,
            0.5,
            90.0,
        )],
    );
    // a quarter turn: 10 wide, 40 high, around (30, 30)
    assert_eq!(px(&b, w, 30, 12), BRIGHT);
    assert_eq!(px(&b, w, 30, 48), BRIGHT);
    assert_eq!(px(&b, w, 12, 30), HALF);
    assert_eq!(px(&b, w, 48, 30), HALF);
}

#[test]
fn it_darkens_what_is_below_it_and_not_what_is_above() {
    let (w, h) = (80u32, 40u32);
    let mut b = canvas(w, h);
    run(
        w,
        h,
        &mut b,
        &[
            red_box("below", r(2.0, 2.0, 10.0, 10.0)),
            spot("s", r(30.0, 10.0, 20.0, 20.0), SpotlightShape::Rect, 0.5),
            red_box("above", r(60.0, 2.0, 10.0, 10.0)),
            // a later spotlight adds its hole to the layer of the first: it does not move the layer up
            spot("t", r(60.0, 25.0, 10.0, 10.0), SpotlightShape::Rect, 0.5),
        ],
    );
    assert_eq!(px(&b, w, 7, 7), [128, 0, 0, 255], "below: darkened");
    assert_eq!(px(&b, w, 65, 7), [255, 0, 0, 255], "above: bright");
    assert_eq!(px(&b, w, 65, 30), BRIGHT);
    assert_eq!(px(&b, w, 40, 20), BRIGHT);
}

#[test]
fn the_layer_takes_the_dim_of_the_first_spotlight() {
    let (w, h) = (60u32, 20u32);
    let mut b = canvas(w, h);
    run(
        w,
        h,
        &mut b,
        &[
            spot("a", r(2.0, 2.0, 10.0, 10.0), SpotlightShape::Rect, 0.5),
            spot("b", r(30.0, 2.0, 10.0, 10.0), SpotlightShape::Rect, 1.0),
        ],
    );
    assert_eq!(px(&b, w, 55, 15), HALF);
}

#[test]
fn on_a_transparent_canvas_it_is_a_layer_to_put_over_the_picture() {
    // the annotation layer of an OpenRaster file and the overlay of a PDF page are drawn on transparent pixels
    let (w, h) = (40u32, 20u32);
    let mut b = vec![0u8; (w * h * 4) as usize];
    run(
        w,
        h,
        &mut b,
        &[spot(
            "s",
            r(10.0, 5.0, 10.0, 10.0),
            SpotlightShape::Rect,
            0.5,
        )],
    );
    assert_eq!(px(&b, w, 15, 10), [0, 0, 0, 0]);
    assert_eq!(px(&b, w, 30, 10), [0, 0, 0, 128]);
}

#[test]
fn invalid_spotlights_cut_no_hole() {
    let (w, h) = (40u32, 20u32);
    let mut b = canvas(w, h);
    let report = run(
        w,
        h,
        &mut b,
        &[
            spot("nan", r(f64::NAN, 0.0, 5.0, 5.0), SpotlightShape::Rect, 0.5),
            spot("neg", r(0.0, 0.0, -5.0, 5.0), SpotlightShape::Ellipse, 0.5),
            spot("dim", r(0.0, 0.0, 5.0, 5.0), SpotlightShape::Rect, f64::NAN),
            spot("ok", r(10.0, 5.0, 10.0, 10.0), SpotlightShape::Rect, 0.5),
            // an empty area: nothing stays bright for it, the layer is still there
            spot(
                "empty",
                r(30.0, 5.0, 0.0, 10.0),
                SpotlightShape::Ellipse,
                0.5,
            ),
        ],
    );
    // the shapes with bad bounds are skipped as shapes; a bad strength only turns the spotlight off
    assert_eq!(report.warnings.len(), 2, "{:?}", report.warnings);
    assert!(report.warnings[0].starts_with("nan: skipped"));
    assert_eq!(px(&b, w, 15, 10), BRIGHT);
    assert_eq!(px(&b, w, 2, 2), HALF, "the invalid ones cut no hole");
    assert_eq!(px(&b, w, 30, 10), HALF);
}

// The same case as app/src/annotate/spotlight.test.ts ("a spotlight that cannot be drawn"): both sides must agree on
// where the layer is and how strong.
#[test]
fn a_spotlight_that_cannot_be_drawn_is_neither_the_place_nor_the_strength() {
    let (w, h) = (40u32, 20u32);
    let list = [
        spot("bad", r(0.0, 0.0, -5.0, 20.0), SpotlightShape::Rect, 0.2),
        red_box("r", r(0.0, 0.0, 10.0, 10.0)),
        spot("b", r(20.0, 5.0, 10.0, 10.0), SpotlightShape::Rect, 0.8),
    ];
    assert_eq!(dim_layer_at(&list), Some(2));
    let mut b = canvas(w, h);
    let report = run(w, h, &mut b, &list);
    assert_eq!(report.drawn, 2);
    assert_eq!(report.warnings.len(), 1, "{:?}", report.warnings);
    // the layer is over the rectangle, at 80 %
    assert_eq!(px(&b, w, 5, 5), [51, 0, 0, 255]);
    assert_eq!(px(&b, w, 15, 15), [40, 40, 40, 255]);
    assert_eq!(px(&b, w, 25, 10), BRIGHT);

    assert_eq!(dim_layer_at(&list[..2]), None);
    assert_eq!(dim_layer_at(&[]), None);
    let nan = |dim, rotation| {
        turned(
            "n",
            r(0.0, 0.0, 5.0, 5.0),
            SpotlightShape::Rect,
            dim,
            rotation,
        )
    };
    let ok = spot("ok", r(0.0, 0.0, 5.0, 5.0), SpotlightShape::Rect, 0.5);
    for bad in [
        nan(f64::NAN, 0.0),
        nan(0.5, f64::NAN),
        spot("n", r(f64::NAN, 0.0, 5.0, 5.0), SpotlightShape::Rect, 0.5),
        spot(
            "n",
            r(0.0, 0.0, f64::INFINITY, 5.0),
            SpotlightShape::Rect,
            0.5,
        ),
        spot("n", r(0.0, 0.0, 5.0, -1.0), SpotlightShape::Rect, 0.5),
    ] {
        assert_eq!(dim_layer_at(&[bad, ok.clone()]), Some(1));
    }
    // an empty area can be drawn (it leaves nothing bright): it is the layer
    let empty = spot("e", r(0.0, 0.0, 0.0, 0.0), SpotlightShape::Rect, 0.5);
    assert_eq!(dim_layer_at(&[empty, ok]), Some(0));
}

fn redaction(method: RedactionMethod, shape: RedactionShape) -> Annotation {
    Annotation::Redaction {
        id: "x".into(),
        bounds: r(8.0, 8.0, 16.0, 8.0),
        method,
        shape,
    }
}
/// A picture with something to hide: a different color for every pixel.
fn busy(w: u32, h: u32) -> Vec<u8> {
    (0..h)
        .flat_map(|y| {
            (0..w).flat_map(move |x| [(x * 6) as u8, (y * 9) as u8, ((x + y) * 3) as u8, 255])
        })
        .collect()
}

#[test]
fn the_dim_goes_over_redacted_pixels_and_redactions_stay_verified() {
    let (w, h) = (40u32, 24u32);
    let spotlight = spot("s", r(30.0, 2.0, 8.0, 8.0), SpotlightShape::Rect, 0.5);
    for (method, shape) in [
        (RedactionMethod::Pixelate, RedactionShape::Rect),
        (RedactionMethod::Pixelate, RedactionShape::Ellipse),
        (RedactionMethod::Solid, RedactionShape::Rect),
    ] {
        // the redaction alone, then with a spotlight (before or after it in the list: redactions are always under)
        let mut hidden = busy(w, h);
        let alone = run(w, h, &mut hidden, &[redaction(method, shape)]);
        assert!(alone.redactions_verified);
        for list in [
            vec![redaction(method, shape), spotlight.clone()],
            vec![spotlight.clone(), redaction(method, shape)],
        ] {
            let mut b = busy(w, h);
            let report = run(w, h, &mut b, &list);
            assert!(report.redactions_verified, "{method:?}");
            assert!(report.warnings.is_empty(), "{:?}", report.warnings);
            for y in 0..h {
                for x in 0..w {
                    let p = px(&hidden, w, x, y);
                    let inside = (30..38).contains(&x) && (2..10).contains(&y);
                    let half = |v: u8| (f32::from(v) * 0.5).round() as u8;
                    let want = if inside {
                        p
                    } else {
                        [half(p[0]), half(p[1]), half(p[2]), 255]
                    };
                    assert_eq!(px(&b, w, x, y), want, "{method:?} at {x},{y}");
                }
            }
            if method == RedactionMethod::Solid {
                assert_eq!(px(&b, w, 12, 12), [0, 0, 0, 255]);
            } else {
                // what is under the redaction is the pixelated picture, not the original one
                assert_ne!(px(&hidden, w, 12, 12), px(&busy(w, h), w, 12, 12));
            }
        }
    }
}

#[test]
fn a_spotlight_past_the_edges_or_empty_never_panics() {
    let (w, h) = (20u32, 20u32);
    let render_one = |bounds: Rect, shape: SpotlightShape| {
        let mut b = canvas(w, h);
        let report = run(w, h, &mut b, &[spot("s", bounds, shape, 0.5)]);
        assert_eq!(report.drawn, 1);
        assert!(report.warnings.is_empty(), "{:?}", report.warnings);
        b
    };
    // partly outside: only the part on the picture stays bright
    let b = render_one(r(-10.0, -10.0, 20.0, 20.0), SpotlightShape::Rect);
    assert_eq!(px(&b, w, 4, 4), BRIGHT);
    assert_eq!(px(&b, w, 8, 8), BRIGHT);
    assert_eq!(px(&b, w, 15, 15), HALF);
    assert_eq!(px(&b, w, 4, 15), HALF);
    let b = render_one(r(-10.0, -10.0, 20.0, 20.0), SpotlightShape::Ellipse);
    assert_eq!(px(&b, w, 2, 2), BRIGHT);
    assert_eq!(px(&b, w, 8, 8), HALF, "past the ellipse, inside its box");
    assert_eq!(px(&b, w, 15, 15), HALF);
    for shape in [SpotlightShape::Rect, SpotlightShape::Ellipse] {
        // fully outside, very far outside, and with no size: everything is darkened
        for bounds in [
            r(30.0, 30.0, 10.0, 10.0),
            r(-50.0, 5.0, 10.0, 10.0),
            r(1e12, -1e12, 1e12, 1e12),
            r(5.0, 5.0, 0.0, 0.0),
            r(5.0, 5.0, 0.0, 10.0),
            r(5.0, 5.0, 10.0, 0.0),
        ] {
            let b = render_one(bounds, shape);
            assert!(
                b.as_chunks::<4>().0.iter().all(|p| *p == HALF),
                "{bounds:?} {shape:?}"
            );
        }
    }
    // larger than the picture: nothing is darkened
    let b = render_one(r(-5.0, -5.0, 100.0, 100.0), SpotlightShape::Rect);
    assert!(b.as_chunks::<4>().0.iter().all(|p| *p == BRIGHT));
}

#[test]
fn no_spotlight_no_dim() {
    let (w, h) = (20u32, 20u32);
    let mut b = canvas(w, h);
    run(w, h, &mut b, &[red_box("r", r(2.0, 2.0, 5.0, 5.0))]);
    assert_eq!(px(&b, w, 15, 15), BRIGHT);
}

#[test]
fn a_triangle_keeps_only_its_inside_bright() {
    use serde_json::json;
    let mut a = json!({"kind": "triangle", "id": "t", "bounds": {"x": 10, "y": 10, "width": 40, "height": 40}, "apex": 0.0,
        "stroke": null, "fill": null, "spotlight": 0.5});
    let lit = |a: &serde_json::Value| {
        let list: Vec<Annotation> = serde_json::from_value(json!([a])).unwrap();
        assert_eq!(serde_json::to_value(&list[0]).unwrap()["spotlight"], 0.5);
        let mut buf = vec![200; 60 * 60 * 4];
        run(60, 60, &mut buf, &list);
        [(15, 45), (45, 15), (5, 5)].map(|(x, y)| px(&buf, 60, x, y)[0] == 200)
    };
    // its top corner is at the left
    assert_eq!(lit(&a), [true, false, false]);
    a["rotation"] = json!(180);
    assert_eq!(lit(&a), [false, true, false]);
}
