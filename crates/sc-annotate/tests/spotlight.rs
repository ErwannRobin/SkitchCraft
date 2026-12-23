//! Spotlight: one dim layer for the whole picture, with a hole for every spotlight.

use sc_annotate::{
    Annotation, Color, DEFAULT_SPOTLIGHT_DIM, FontSet, Rect, RenderReport, SpotlightShape, render,
};

const GREY: u8 = 200;

fn canvas(w: u32, h: u32) -> Vec<u8> {
    [GREY, GREY, GREY, 255].repeat((w * h) as usize)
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
    Annotation::Spotlight {
        id: id.into(),
        bounds,
        shape,
        dim,
        rotation: 0.0,
    }
}
fn red_box(id: &str, bounds: Rect) -> Annotation {
    Annotation::Rect {
        id: id.into(),
        bounds,
        stroke: None,
        fill: Some(Color {
            r: 255,
            g: 0,
            b: 0,
            a: 255,
        }),
        corner_radius: 0.0,
        rotation: 0.0,
        outline: Color {
            r: 0,
            g: 0,
            b: 0,
            a: 0,
        },
    }
}
fn run(w: u32, h: u32, buf: &mut [u8], a: &[Annotation]) -> RenderReport {
    render(w, h, buf, a, &FontSet::empty()).unwrap()
}
const BRIGHT: [u8; 4] = [GREY, GREY, GREY, 255];
const HALF: [u8; 4] = [100, 100, 100, 255];

#[test]
fn json_round_trip_and_defaults() {
    let a = spot("s", r(1.0, 2.0, 3.0, 4.0), SpotlightShape::Ellipse, 0.7);
    let v = serde_json::to_value(&a).unwrap();
    assert_eq!(
        v,
        serde_json::json!({"kind":"spotlight","id":"s","bounds":{"x":1.0,"y":2.0,"width":3.0,"height":4.0},
            "shape":"ellipse","dim":0.7,"rotation":0.0})
    );
    assert_eq!(serde_json::from_value::<Annotation>(v).unwrap(), a);
    // what the app writes for a plain rectangle: no rotation; a file without shape or dim still reads
    let bare: Annotation = serde_json::from_value(serde_json::json!({
        "kind":"spotlight","id":"s","bounds":{"x":1,"y":2,"width":3,"height":4}}))
    .unwrap();
    assert_eq!(
        bare,
        Annotation::Spotlight {
            id: "s".into(),
            bounds: r(1.0, 2.0, 3.0, 4.0),
            shape: SpotlightShape::Rect,
            dim: DEFAULT_SPOTLIGHT_DIM,
            rotation: 0.0,
        }
    );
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
        (0.0, GREY),
        (0.25, 150),
        (0.55, 90),
        (1.0, 0),
        (7.0, 0),
        (-1.0, GREY),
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
fn a_rotated_spotlight_turns_about_its_centre() {
    let (w, h) = (60u32, 60u32);
    let mut b = canvas(w, h);
    run(
        w,
        h,
        &mut b,
        &[Annotation::Spotlight {
            id: "s".into(),
            bounds: r(10.0, 25.0, 40.0, 10.0),
            shape: SpotlightShape::Rect,
            dim: 0.5,
            rotation: 90.0,
        }],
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
fn invalid_spotlights_are_skipped_with_a_warning() {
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
    assert_eq!(report.drawn, 2);
    assert_eq!(report.warnings.len(), 3, "{:?}", report.warnings);
    assert!(report.warnings[0].starts_with("nan: skipped"));
    assert_eq!(px(&b, w, 15, 10), BRIGHT);
    assert_eq!(px(&b, w, 2, 2), HALF, "the invalid ones cut no hole");
    assert_eq!(px(&b, w, 30, 10), HALF);
}

#[test]
fn no_spotlight_no_dim() {
    let (w, h) = (20u32, 20u32);
    let mut b = canvas(w, h);
    run(w, h, &mut b, &[red_box("r", r(2.0, 2.0, 5.0, 5.0))]);
    assert_eq!(px(&b, w, 15, 15), BRIGHT);
}
