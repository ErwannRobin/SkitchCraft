//! Magnifier: a rectangle or an ellipse with a `magnify` zoom shows what is behind it enlarged about its own center, as
//! the canvas is when the shape is drawn.

use sc_annotate::{
    Annotation, Color, FontSet, Point, Rect, RedactionMethod, RedactionShape, RenderReport, Stroke,
    cast_shadow, glass_layers, magnifier_lens, render, render_over,
};

const GRAY: [u8; 4] = [200, 200, 200, 255];
const RED: [u8; 4] = [255, 0, 0, 255];
const GREEN: [u8; 4] = [0, 255, 0, 255];
const BLUE: [u8; 4] = [0, 0, 255, 255];
const BLACK: [u8; 4] = [0, 0, 0, 255];
const NO_HALO: Color = Color {
    r: 0,
    g: 0,
    b: 0,
    a: 0,
};

fn canvas(w: u32, h: u32) -> Vec<u8> {
    GRAY.repeat((w * h) as usize)
}
fn px(buf: &[u8], w: u32, x: u32, y: u32) -> [u8; 4] {
    let i = ((y * w + x) * 4) as usize;
    [buf[i], buf[i + 1], buf[i + 2], buf[i + 3]]
}
fn fill(buf: &mut [u8], w: u32, (x, y, bw, bh): (u32, u32, u32, u32), c: [u8; 4]) {
    for yy in y..y + bh {
        for xx in x..x + bw {
            let i = ((yy * w + xx) * 4) as usize;
            buf[i..i + 4].copy_from_slice(&c);
        }
    }
}
fn r(x: f64, y: f64, w: f64, h: f64) -> Rect {
    Rect {
        x,
        y,
        width: w,
        height: h,
    }
}
fn color(c: [u8; 4]) -> Color {
    Color {
        r: c[0],
        g: c[1],
        b: c[2],
        a: c[3],
    }
}
fn rect(id: &str, bounds: Rect, fill: Option<Color>, magnify: Option<f64>) -> Annotation {
    Annotation::Rect {
        draft: None,
        id: id.into(),
        bounds,
        stroke: None,
        fill,
        corner_radius: 0.0,
        rotation: 0.0,
        outline: NO_HALO,
        spotlight: None,
        magnify,
        glass: false,
        cast_shadow: false,
        highlight: false,
    }
}
/// A magnifier without an outline: only the enlarged pixels.
fn lens(id: &str, bounds: Rect, zoom: f64) -> Annotation {
    rect(id, bounds, None, Some(zoom))
}
fn boxed(id: &str, bounds: Rect, c: [u8; 4]) -> Annotation {
    rect(id, bounds, Some(color(c)), None)
}
fn round(id: &str, bounds: Rect, zoom: f64) -> Annotation {
    Annotation::Ellipse {
        draft: None,
        id: id.into(),
        bounds,
        stroke: None,
        fill: None,
        rotation: 0.0,
        outline: NO_HALO,
        spotlight: None,
        magnify: Some(zoom),
        glass: false,
        cast_shadow: false,
        highlight: false,
    }
}
fn redaction(id: &str, bounds: Rect, method: RedactionMethod) -> Annotation {
    Annotation::Redaction {
        id: id.into(),
        bounds,
        method,
        shape: RedactionShape::Rect,
    }
}
fn run(w: u32, h: u32, buf: &mut [u8], a: &[Annotation]) -> RenderReport {
    render(w, h, buf, a, &FontSet::empty()).unwrap()
}

#[test]
fn it_enlarges_what_is_behind_it_about_its_center() {
    let (w, h) = (60, 40);
    let mut buf = canvas(w, h);
    // four blocks of 4 x 4 around (30, 20)
    fill(&mut buf, w, (26, 16, 4, 4), RED);
    fill(&mut buf, w, (30, 16, 4, 4), GREEN);
    fill(&mut buf, w, (26, 20, 4, 4), BLUE);
    fill(&mut buf, w, (30, 20, 4, 4), BLACK);
    let before = buf.clone();
    let report = run(w, h, &mut buf, &[lens("m", r(18.0, 8.0, 24.0, 24.0), 3.0)]);
    assert_eq!(report.drawn, 1);
    assert!(report.warnings.is_empty(), "{:?}", report.warnings);
    for y in 0..h {
        for x in 0..w {
            let inside = (18..42).contains(&x) && (8..32).contains(&y);
            // smoothed: a pixel near the edge of a block is a blend of two
            let blend = [18, 29, 30, 41].contains(&x) || [8, 19, 20, 31].contains(&y);
            let expected = match (inside, x < 30, y < 20) {
                (false, ..) => px(&before, w, x, y),
                (_, true, true) => RED,
                (_, false, true) => GREEN,
                (_, true, false) => BLUE,
                _ => BLACK,
            };
            if !inside || !blend {
                assert_eq!(px(&buf, w, x, y), expected, "at ({x}, {y})");
            }
        }
    }
    // across the edge between red and green
    assert_eq!(px(&buf, w, 29, 12), [170, 85, 0, 255]);
    assert_eq!(px(&buf, w, 30, 12), [85, 170, 0, 255]);
}

#[test]
fn an_ellipse_and_rounded_corners_leave_the_corners_of_their_box() {
    let (w, h) = (80, 60);
    let picture = || {
        let mut buf = canvas(w, h);
        fill(&mut buf, w, (30, 20, 20, 20), RED);
        buf
    };
    let bounds = r(20.0, 10.0, 40.0, 40.0);
    let mut rounded = lens("m", bounds, 2.0);
    if let Annotation::Rect { corner_radius, .. } = &mut rounded {
        *corner_radius = 12.0;
    }
    for shape in [round("m", bounds, 2.0), rounded] {
        let mut buf = picture();
        run(w, h, &mut buf, &[shape]);
        assert_eq!(px(&buf, w, 40, 13), RED, "inside, near the top");
        assert_eq!(px(&buf, w, 23, 30), RED, "inside, near the left");
        for (x, y) in [(20, 10), (59, 10), (20, 49), (59, 49), (22, 12)] {
            assert_eq!(px(&buf, w, x, y), GRAY, "corner ({x}, {y})");
        }
    }
}

#[test]
fn a_turned_shape_turns_but_what_it_shows_stays_upright() {
    let (w, h) = (100, 100);
    let mut buf = canvas(w, h);
    // red above the center, blue below
    fill(&mut buf, w, (45, 40, 10, 10), RED);
    fill(&mut buf, w, (45, 50, 10, 10), BLUE);
    let mut m = lens("m", r(20.0, 40.0, 60.0, 20.0), 2.0);
    if let Annotation::Rect { rotation, .. } = &mut m {
        *rotation = 90.0;
    }
    // turned a quarter: it covers (40, 20) 20 x 60
    run(w, h, &mut buf, &[m]);
    assert_eq!(px(&buf, w, 50, 32), RED);
    assert_eq!(px(&buf, w, 50, 68), BLUE);
    assert_eq!(px(&buf, w, 50, 25), GRAY, "past the red block, enlarged");
    assert_eq!(px(&buf, w, 30, 50), GRAY, "outside the turned shape");
    assert_eq!(px(&buf, w, 36, 48), GRAY);
}

#[test]
fn it_keeps_its_outline_over_what_it_shows() {
    let (w, h) = (80, 60);
    let mut buf = canvas(w, h);
    fill(&mut buf, w, (30, 20, 20, 20), RED);
    let mut m = lens("m", r(20.0, 10.0, 40.0, 40.0), 2.0);
    if let Annotation::Rect { stroke, .. } = &mut m {
        *stroke = Some(Stroke {
            color: color(BLUE),
            width: 4.0,
        });
    }
    run(w, h, &mut buf, &[m]);
    assert_eq!(px(&buf, w, 20, 30), BLUE);
    assert_eq!(px(&buf, w, 40, 10), BLUE);
    assert_eq!(px(&buf, w, 40, 30), RED);
}

#[test]
fn it_shows_redacted_pixels_never_what_a_redaction_hides() {
    let (w, h) = (120, 60);
    let secret = [255, 0, 255, 255];
    let fresh = || {
        let mut buf = canvas(w, h);
        // a secret under the solid redaction, and a checker of red and blue under the pixelated one
        fill(&mut buf, w, (20, 24, 12, 12), secret);
        for y in 24..36 {
            for x in 80..96 {
                let c = if (x + y) % 2 == 0 { RED } else { BLUE };
                fill(&mut buf, w, (x, y, 1, 1), c);
            }
        }
        buf
    };
    let solid = redaction("s", r(20.0, 24.0, 12.0, 12.0), RedactionMethod::Solid);
    let pixelate = redaction("p", r(80.0, 24.0, 16.0, 12.0), RedactionMethod::Pixelate);
    let a = lens("a", r(2.0, 6.0, 48.0, 48.0), 2.0);
    let b = lens("b", r(64.0, 6.0, 48.0, 48.0), 3.0);
    // before the redactions in the list or after them: redactions are applied first all the same
    for list in [
        [a.clone(), b.clone(), solid.clone(), pixelate.clone()],
        [solid, pixelate, a, b],
    ] {
        let mut buf = fresh();
        let report = run(w, h, &mut buf, &list);
        assert!(report.redactions_verified);
        assert_eq!(report.drawn, 4);
        for y in 0..h {
            for x in 0..w {
                let c = px(&buf, w, x, y);
                // the secret, red and blue all have a channel far above the others that nothing visible has
                let leak = i16::from(c[0].max(c[2])) - i16::from(c[1]) > 135;
                assert!(!leak, "hidden pixel at ({x}, {y}): {c:?}");
            }
        }
        assert_eq!(px(&buf, w, 16, 20), BLACK, "the solid redaction, enlarged");
        assert_eq!(px(&buf, w, 6, 10), GRAY, "around it");
        let mixed = px(&buf, w, 88, 30);
        assert!(mixed[0].abs_diff(128) <= 2 && mixed[2].abs_diff(128) <= 2 && mixed[1] == 0);
    }
}

#[test]
fn it_shows_the_annotations_before_it_and_not_those_after_it() {
    let (w, h) = (60, 60);
    let mut buf = canvas(w, h);
    let list = [
        boxed("before", r(20.0, 20.0, 10.0, 10.0), RED),
        lens("m", r(10.0, 10.0, 40.0, 40.0), 2.0),
        boxed("after", r(32.0, 32.0, 6.0, 6.0), GREEN),
    ];
    run(w, h, &mut buf, &list);
    assert_eq!(px(&buf, w, 14, 14), RED, "enlarged");
    assert_eq!(px(&buf, w, 34, 34), GREEN, "as it is");
    assert_eq!(px(&buf, w, 42, 42), GRAY);
}

#[test]
fn a_spotlight_before_it_dims_what_it_shows_once() {
    let (w, h) = (60, 60);
    let spotlight = Annotation::Rect {
        draft: None,
        id: "s".into(),
        bounds: r(20.0, 20.0, 10.0, 10.0),
        stroke: None,
        fill: None,
        corner_radius: 0.0,
        rotation: 0.0,
        outline: Color::WHITE,
        spotlight: Some(0.5),
        magnify: None,
        glass: false,
        cast_shadow: false,
        highlight: false,
    };
    let list = [spotlight, lens("m", r(10.0, 10.0, 40.0, 40.0), 2.0)];
    let mut flat = canvas(w, h);
    run(w, h, &mut flat, &list);
    let mut layer = vec![0u8; flat.len()];
    render_over(w, h, &canvas(w, h), &mut layer, &list, &FontSet::empty()).unwrap();
    for buf in [&flat, &layer] {
        assert_eq!(px(buf, w, 14, 14), GRAY, "the hole, enlarged");
        assert_eq!(px(buf, w, 42, 42), [100, 100, 100, 255], "dimmed once");
    }
}

#[test]
fn a_shape_can_be_a_spotlight_and_a_magnifier() {
    let (w, h) = (60, 60);
    let mut buf = canvas(w, h);
    fill(&mut buf, w, (25, 25, 10, 10), RED);
    let mut m = lens("m", r(20.0, 20.0, 20.0, 20.0), 2.0);
    if let Annotation::Rect { spotlight, .. } = &mut m {
        *spotlight = Some(0.5);
    }
    run(w, h, &mut buf, &[m]);
    assert_eq!(px(&buf, w, 22, 22), RED, "bright and enlarged");
    assert_eq!(px(&buf, w, 5, 5), [100, 100, 100, 255]);
}

#[test]
fn a_magnifier_enlarges_an_earlier_one() {
    let (w, h) = (100, 100);
    let mut buf = canvas(w, h);
    fill(&mut buf, w, (45, 45, 10, 10), RED);
    let list = [
        lens("a", r(30.0, 30.0, 40.0, 40.0), 2.0),
        lens("b", r(10.0, 10.0, 80.0, 80.0), 2.0),
    ];
    assert_eq!(run(w, h, &mut buf, &list).drawn, 2);
    // the red block is 20 px wide in the first, 40 in the second: (30, 30) to (70, 70)
    assert_eq!(px(&buf, w, 33, 33), RED);
    assert_eq!(px(&buf, w, 66, 66), RED);
    assert_eq!(px(&buf, w, 24, 24), GRAY);
}

#[test]
fn a_layer_over_the_picture_gives_what_the_flat_render_draws() {
    let (w, h) = (80, 60);
    let mut picture = canvas(w, h);
    for y in 0..h {
        for x in 0..w {
            fill(
                &mut picture,
                w,
                (x, y, 1, 1),
                [(x * 3) as u8, (y * 4) as u8, 90, 255],
            );
        }
    }
    let list = [
        boxed("before", r(30.0, 20.0, 10.0, 10.0), RED),
        round("m", r(10.0, 5.0, 50.0, 50.0), 2.5),
        boxed("after", r(2.0, 2.0, 6.0, 6.0), GREEN),
    ];
    let mut flat = picture.clone();
    run(w, h, &mut flat, &list);
    let kept = picture.clone();
    let mut layer = vec![0u8; picture.len()];
    render_over(w, h, &picture, &mut layer, &list, &FontSet::empty()).unwrap();
    assert_eq!(picture, kept, "the picture below is not changed");
    assert_eq!(px(&layer, w, 75, 55), [0, 0, 0, 0]);
    for (i, want) in flat.iter().enumerate().filter(|(i, _)| i % 4 != 3) {
        let a = f32::from(layer[i / 4 * 4 + 3]) / 255.0;
        let got = f32::from(layer[i]) * a + f32::from(picture[i]) * (1.0 - a);
        assert!((got - f32::from(*want)).abs() <= 2.0, "byte {i}");
    }
    // a picture of another size is refused
    let mut layer = vec![0u8; picture.len()];
    assert!(render_over(w, h, &picture[4..], &mut layer, &list, &FontSet::empty()).is_err());
}

#[test]
fn past_the_edges_only_the_picture_shows_and_nothing_panics() {
    let (w, h) = (40, 30);
    let mut buf = canvas(w, h);
    fill(&mut buf, w, (0, 0, 1, 1), RED);
    let list = [
        lens("across", r(-10.0, -10.0, 20.0, 20.0), 4.0),
        round("outside", r(-90.0, -90.0, 20.0, 20.0), 2.0),
        lens("far", r(1e12, -1e12, 8.0, 8.0), 2.0),
        lens("wide", r(-1e6, -1e6, 2e6, 2e6), 1.0),
    ];
    let report = run(w, h, &mut buf, &list);
    assert!(report.warnings.is_empty(), "{:?}", report.warnings);
    assert_eq!(px(&buf, w, 1, 1), RED, "pixel (0, 0), enlarged");
    assert_eq!(px(&buf, w, 8, 8), GRAY);
    let mut one = canvas(1, 1);
    run(1, 1, &mut one, &list);
}

#[test]
fn one_that_cannot_be_drawn_enlarges_nothing() {
    let (w, h) = (40, 30);
    let mut picture = canvas(w, h);
    fill(&mut picture, w, (18, 13, 4, 4), RED);
    for bad in [
        lens("m", r(10.0, 5.0, 0.0, 20.0), 2.0),
        lens("m", r(10.0, 5.0, -20.0, 20.0), 2.0),
        lens("m", r(f64::NAN, 5.0, 20.0, 20.0), 2.0),
        lens("m", r(10.0, 5.0, 20.0, 20.0), f64::NAN),
        lens("m", r(10.0, 5.0, 20.0, 20.0), f64::INFINITY),
        lens("m", r(10.0, 5.0, 20.0, 20.0), 1.0),
        lens("m", r(10.0, 5.0, 20.0, 20.0), 0.0),
    ] {
        let mut buf = picture.clone();
        run(w, h, &mut buf, std::slice::from_ref(&bad));
        assert_eq!(buf, picture, "{bad:?}");
    }
}

#[test]
fn transparent_pixels_stay_transparent() {
    let (w, h) = (40, 40);
    let mut buf = vec![0u8; (w * h * 4) as usize];
    fill(&mut buf, w, (15, 15, 5, 10), RED);
    run(w, h, &mut buf, &[lens("m", r(10.0, 10.0, 20.0, 20.0), 2.0)]);
    assert_eq!(px(&buf, w, 13, 20), RED);
    assert_eq!(px(&buf, w, 26, 20), [0, 0, 0, 0]);
}

#[test]
fn the_json_form_leaves_the_field_out_when_it_is_off() {
    let plain = serde_json::json!({"kind": "ellipse", "id": "e", "stroke": null, "fill": null,
        "bounds": {"x": 1.0, "y": 2.0, "width": 3.0, "height": 4.0}});
    let a: Annotation = serde_json::from_value(plain.clone()).unwrap();
    assert!(matches!(a, Annotation::Ellipse { magnify: None, .. }));
    assert!(serde_json::to_value(&a).unwrap().get("magnify").is_none());
    for kind in ["ellipse", "rect"] {
        let mut on = plain.clone();
        on["kind"] = kind.into();
        on["cornerRadius"] = 0.0.into();
        on["magnify"] = 2.5.into();
        let a: Annotation = serde_json::from_value(on).unwrap();
        assert_eq!(serde_json::to_value(&a).unwrap()["magnify"], 2.5);
    }
}

#[test]
fn the_geometry_matches_the_cases_shared_with_the_app() {
    let fixture: serde_json::Value =
        serde_json::from_str(include_str!("fixtures/magnifier_geometry.json")).unwrap();
    let num = |v: &serde_json::Value| v.as_f64().unwrap();
    let cases = fixture["cases"].as_array().unwrap();
    assert!(cases.len() > 5);
    for c in cases {
        let bounds: Rect = serde_json::from_value(c["bounds"].clone()).unwrap();
        let got = magnifier_lens(&bounds, num(&c["rotation"]), num(&c["magnify"]));
        let want = &c["lens"];
        let near = |a: f64, b: f64| assert!((a - b).abs() < 1e-6, "{}: {a} {b}", c["name"]);
        let Some(got) = got else {
            assert!(want.is_null(), "{}", c["name"]);
            continue;
        };
        near(got.zoom, num(&want["zoom"]));
        for (rect, name) in [(got.area, "area"), (got.source, "source")] {
            near(rect.x, num(&want[name]["x"]));
            near(rect.y, num(&want[name]["y"]));
            near(rect.width, num(&want[name]["width"]));
            near(rect.height, num(&want[name]["height"]));
        }
        for p in want["points"].as_array().unwrap() {
            let at: Point = serde_json::from_value(p["at"].clone()).unwrap();
            let shown = got.source_point(at);
            near(shown.x, num(&p["shows"]["x"]));
            near(shown.y, num(&p["shows"]["y"]));
        }
    }
}

/// `a` with the look of a magnifying glass.
fn look(mut a: Annotation, on_glass: bool, on_shadow: bool) -> Annotation {
    let (Annotation::Rect {
        glass, cast_shadow, ..
    }
    | Annotation::Ellipse {
        glass, cast_shadow, ..
    }) = &mut a
    else {
        unreachable!()
    };
    (*glass, *cast_shadow) = (on_glass, on_shadow);
    a
}

#[test]
fn the_shadow_falls_to_the_bottom_right_and_is_not_enlarged() {
    for (shape, turned) in [
        (round("m", r(60.0, 60.0, 80.0, 80.0), 2.0), false),
        (lens("m", r(60.0, 60.0, 80.0, 80.0), 2.0), false),
        (lens("m", r(60.0, 60.0, 80.0, 80.0), 2.0), true),
    ] {
        let mut shape = look(shape, false, true);
        if turned && let Annotation::Rect { rotation, .. } = &mut shape {
            *rotation = 180.0;
        }
        let mut buf = canvas(200, 200);
        assert!(run(200, 200, &mut buf, &[shape]).warnings.is_empty());
        // under the shape and to its right: darker; on the side of the light: untouched
        assert!(
            px(&buf, 200, 100, 143)[0] < 170,
            "{:?}",
            px(&buf, 200, 100, 143)
        );
        assert!(px(&buf, 200, 142, 100)[0] < 190);
        assert_eq!(px(&buf, 200, 100, 54), GRAY);
        assert_eq!(px(&buf, 200, 54, 100), GRAY);
        // what it shows holds no shadow, up to its edge
        for at in [100, 120, 136] {
            assert_eq!(px(&buf, 200, 100, at), GRAY);
        }
    }
}

#[test]
fn the_glass_is_lit_on_the_side_of_the_light_and_only_inside() {
    let dark = [60, 60, 60, 255];
    for shape in [
        round("m", r(40.0, 40.0, 120.0, 120.0), 2.0),
        lens("m", r(40.0, 40.0, 120.0, 120.0), 2.0),
    ] {
        let mut buf = dark.repeat(200 * 200);
        run(200, 200, &mut buf, &[look(shape.clone(), true, false)]);
        let brightest = |from: u32, to: u32| (from..to).map(|x| px(&buf, 200, x, x)[0]).max();
        // along the diagonal, the half near the light against the other one
        assert!(brightest(41, 80).unwrap() > 130);
        assert!(brightest(41, 80) > brightest(120, 159));
        // the middle stays readable, what is around is untouched
        assert!(px(&buf, 200, 100, 110)[0].abs_diff(60) < 30);
        for (x, y) in [(38, 100), (162, 100), (100, 38), (100, 162)] {
            assert_eq!(px(&buf, 200, x, y), dark);
        }
        // off: the plain magnifier
        let mut plain = dark.repeat(200 * 200);
        run(200, 200, &mut plain, &[shape]);
        assert_eq!(plain, dark.repeat(200 * 200));
    }
}

#[test]
fn the_look_never_fails_whatever_the_shape() {
    for b in [
        r(5.0, 5.0, 0.5, 30.0),
        r(-4.0e6, -4.0e6, 8.0e6, 8.0e6),
        r(-50.0, -50.0, 30.0, 30.0),
        r(35.0, 35.0, 60.0, 2.0),
    ] {
        for a in [lens("m", b, 2.0), round("m", b, 2.0)] {
            let mut buf = canvas(40, 40);
            let report = run(40, 40, &mut buf, &[look(a, true, true)]);
            assert!(report.warnings.is_empty());
            assert!(buf.chunks(4).all(|p| p[3] == 255));
        }
    }
    // without a zoom the two fields change nothing
    let bare = rect("m", r(5.0, 5.0, 20.0, 20.0), None, None);
    let mut buf = canvas(40, 40);
    run(40, 40, &mut buf, &[look(bare, true, true)]);
    assert_eq!(buf, canvas(40, 40));
}

#[test]
fn the_json_form_of_the_look_leaves_out_what_is_off() {
    let a = lens("m", r(0.0, 0.0, 9.0, 9.0), 2.0);
    let off = serde_json::to_value(&a).unwrap();
    assert!(off.get("glass").is_none() && off.get("castShadow").is_none());
    let on = serde_json::to_value(look(a.clone(), true, true)).unwrap();
    assert_eq!(
        (&on["glass"], &on["castShadow"]),
        (&true.into(), &true.into())
    );
    let back: Annotation = serde_json::from_value(on).unwrap();
    assert_eq!(back, look(a, true, true));
}

fn same(name: &str, a: &serde_json::Value, b: &serde_json::Value) {
    use serde_json::Value::{Array, Number, Object};
    match (a, b) {
        (Number(x), Number(y)) => {
            let (x, y) = (x.as_f64().unwrap(), y.as_f64().unwrap());
            assert!((x - y).abs() < 1e-3, "{name}: {x} {y}");
        }
        (Array(x), Array(y)) => {
            assert_eq!(x.len(), y.len(), "{name}");
            x.iter().zip(y).for_each(|(x, y)| same(name, x, y));
        }
        (Object(x), Object(y)) => {
            assert_eq!(x.len(), y.len(), "{name}");
            x.iter().for_each(|(k, v)| same(name, v, &y[k]));
        }
        _ => assert_eq!(a, b, "{name}"),
    }
}

#[test]
fn the_glass_matches_the_cases_shared_with_the_app() {
    let fixture: serde_json::Value =
        serde_json::from_str(include_str!("fixtures/magnifier_glass.json")).unwrap();
    let cases = fixture["cases"].as_array().unwrap();
    assert!(cases.len() > 2);
    for c in cases {
        let name = c["name"].as_str().unwrap();
        let bounds: Rect = serde_json::from_value(c["bounds"].clone()).unwrap();
        let num = |k: &str| c[k].as_f64();
        let layers = glass_layers(
            &bounds,
            num("radius"),
            num("rotation").unwrap(),
            num("stroke").unwrap(),
        );
        same(name, &serde_json::to_value(layers).unwrap(), &c["layers"]);
        let shadow = serde_json::to_value(cast_shadow(&bounds)).unwrap();
        same(name, &shadow, &c["shadow"]);
    }
}
