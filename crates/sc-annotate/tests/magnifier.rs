//! Magnifier: a bubble that shows an area of the canvas enlarged, as the canvas is when the magnifier is drawn.

use sc_annotate::{
    Annotation, Color, DEFAULT_MAGNIFIER_ZOOM, FontSet, MAX_MAGNIFIER_ZOOM, MagnifierShape, Point,
    Rect, RedactionMethod, RedactionShape, RenderReport, SpotlightShape, Stroke,
    magnifier_detail_width, magnifier_lens, magnifier_zoom, render, render_over,
};

const GREY: [u8; 4] = [200, 200, 200, 255];
const RED: [u8; 4] = [255, 0, 0, 255];
const GREEN: [u8; 4] = [0, 255, 0, 255];
const BLUE: [u8; 4] = [0, 0, 255, 255];
const YELLOW: [u8; 4] = [255, 255, 0, 255];
const BLACK: [u8; 4] = [0, 0, 0, 255];
const NO_HALO: Color = Color {
    r: 0,
    g: 0,
    b: 0,
    a: 0,
};

fn canvas(w: u32, h: u32) -> Vec<u8> {
    GREY.repeat((w * h) as usize)
}
fn px(buf: &[u8], w: u32, x: u32, y: u32) -> [u8; 4] {
    let i = ((y * w + x) * 4) as usize;
    [buf[i], buf[i + 1], buf[i + 2], buf[i + 3]]
}
fn put(buf: &mut [u8], w: u32, x: u32, y: u32, c: [u8; 4]) {
    let i = ((y * w + x) * 4) as usize;
    buf[i..i + 4].copy_from_slice(&c);
}
fn fill(buf: &mut [u8], w: u32, (x, y, bw, bh): (u32, u32, u32, u32), c: [u8; 4]) {
    for yy in y..y + bh {
        for xx in x..x + bw {
            put(buf, w, xx, yy, c);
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
fn p(x: f64, y: f64) -> Point {
    Point { x, y }
}
fn colour(c: [u8; 4]) -> Color {
    Color {
        r: c[0],
        g: c[1],
        b: c[2],
        a: c[3],
    }
}

/// A magnifier without a border, a mark or a line: only the enlarged pixels.
fn bare(
    id: &str,
    source: Rect,
    center: Point,
    zoom: f64,
    shape: MagnifierShape,
    pixelated: bool,
) -> Annotation {
    Annotation::Magnifier {
        id: id.into(),
        source,
        center,
        zoom,
        shape,
        stroke: Stroke {
            color: colour(BLUE),
            width: 0.0,
        },
        connector: false,
        pixelated,
        outline: NO_HALO,
    }
}
fn framed(source: Rect, center: Point, shape: MagnifierShape, connector: bool) -> Annotation {
    Annotation::Magnifier {
        id: "m".into(),
        source,
        center,
        zoom: 2.0,
        shape,
        stroke: Stroke {
            color: colour(BLUE),
            width: 4.0,
        },
        connector,
        pixelated: true,
        outline: NO_HALO,
    }
}
fn red_box(id: &str, bounds: Rect, c: [u8; 4]) -> Annotation {
    Annotation::Rect {
        id: id.into(),
        bounds,
        stroke: None,
        fill: Some(colour(c)),
        corner_radius: 0.0,
        rotation: 0.0,
        outline: NO_HALO,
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

/// A 2 x 2 block of four colours at (4, 4), on grey.
fn four_colours(w: u32, h: u32) -> Vec<u8> {
    let mut buf = canvas(w, h);
    put(&mut buf, w, 4, 4, RED);
    put(&mut buf, w, 5, 4, GREEN);
    put(&mut buf, w, 4, 5, BLUE);
    put(&mut buf, w, 5, 5, YELLOW);
    buf
}

#[test]
fn a_2x2_block_enlarged_3_times_is_a_6x6_block_of_sharp_pixels() {
    let (w, h) = (40, 30);
    let mut buf = four_colours(w, h);
    let before = buf.clone();
    // source (4, 4) 2 x 2, three times larger around (23, 13): the bubble is (20, 10) 6 x 6
    let m = bare(
        "m",
        r(4.0, 4.0, 2.0, 2.0),
        p(23.0, 13.0),
        3.0,
        MagnifierShape::Rect,
        true,
    );
    let report = run(w, h, &mut buf, &[m]);
    assert_eq!(report.drawn, 1);
    assert!(report.warnings.is_empty(), "{:?}", report.warnings);
    for y in 0..h {
        for x in 0..w {
            let inside = (20..26).contains(&x) && (10..16).contains(&y);
            let expected = if !inside {
                px(&before, w, x, y)
            } else {
                match ((x - 20) / 3, (y - 10) / 3) {
                    (0, 0) => RED,
                    (1, 0) => GREEN,
                    (0, 1) => BLUE,
                    _ => YELLOW,
                }
            };
            // the corners of the bubble are rounded (radius 0.72 px): their four pixels are partly covered
            let corner = inside && [20, 25].contains(&x) && [10, 15].contains(&y);
            if !corner {
                assert_eq!(px(&buf, w, x, y), expected, "at ({x}, {y})");
            }
        }
    }
}

#[test]
fn smooth_enlarging_keeps_the_colours_inside_each_block_and_blends_between_them() {
    let (w, h) = (60, 40);
    let mut buf = canvas(w, h);
    // four blocks of 2 x 2 pixels at (4, 4)
    fill(&mut buf, w, (4, 4, 2, 2), RED);
    fill(&mut buf, w, (6, 4, 2, 2), GREEN);
    fill(&mut buf, w, (4, 6, 2, 2), BLUE);
    fill(&mut buf, w, (6, 6, 2, 2), YELLOW);
    let before = buf.clone();
    // 4 x 4 source, three times larger: the bubble is (30, 10) 12 x 12, each block 6 x 6
    let m = bare(
        "m",
        r(4.0, 4.0, 4.0, 4.0),
        p(36.0, 16.0),
        3.0,
        MagnifierShape::Rect,
        false,
    );
    run(w, h, &mut buf, &[m]);
    // inside a block, away from its edges by more than half a source pixel: the exact colour
    for (x0, y0, c) in [
        (30, 10, RED),
        (36, 10, GREEN),
        (30, 16, BLUE),
        (36, 16, YELLOW),
    ] {
        for y in y0 + 1..y0 + 5 {
            for x in x0 + 1..x0 + 5 {
                assert_eq!(px(&buf, w, x, y), c, "at ({x}, {y})");
            }
        }
    }
    // across the edge between red and green: a blend of the two, one third then two thirds
    assert_eq!(px(&buf, w, 35, 12), [170, 85, 0, 255]);
    assert_eq!(px(&buf, w, 36, 12), [85, 170, 0, 255]);
    // outside the bubble nothing changed
    for y in 0..h {
        for x in 0..w {
            if !((30..42).contains(&x) && (10..22).contains(&y)) {
                assert_eq!(px(&buf, w, x, y), px(&before, w, x, y), "at ({x}, {y})");
            }
        }
    }
}

#[test]
fn a_round_bubble_leaves_the_corners_of_its_box_untouched() {
    let (w, h) = (80, 60);
    let mut buf = canvas(w, h);
    fill(&mut buf, w, (4, 4, 10, 10), RED);
    // the bubble is the circle inscribed in (40, 10) 40 x 40
    let m = bare(
        "m",
        r(4.0, 4.0, 10.0, 10.0),
        p(60.0, 30.0),
        4.0,
        MagnifierShape::Ellipse,
        false,
    );
    run(w, h, &mut buf, &[m]);
    assert_eq!(px(&buf, w, 60, 30), RED, "the centre");
    assert_eq!(px(&buf, w, 42, 30), RED, "just inside, on the left");
    assert_eq!(px(&buf, w, 60, 46), RED, "inside, near the bottom");
    for (x, y) in [(40, 10), (79, 10), (40, 49), (79, 49), (43, 13), (76, 46)] {
        assert_eq!(px(&buf, w, x, y), GREY, "corner ({x}, {y})");
    }
    // the rectangle has rounded corners: its corner pixel stays too, the one next to its middle does not
    let mut buf = canvas(w, h);
    fill(&mut buf, w, (4, 4, 10, 10), RED);
    let m = bare(
        "m",
        r(4.0, 4.0, 10.0, 10.0),
        p(60.0, 30.0),
        4.0,
        MagnifierShape::Rect,
        false,
    );
    run(w, h, &mut buf, &[m]);
    assert_eq!(px(&buf, w, 40, 10), GREY);
    assert_eq!(px(&buf, w, 42, 30), RED);
    assert_eq!(px(&buf, w, 45, 13), RED);
}

#[test]
fn the_bubble_shows_redacted_pixels_never_what_a_redaction_hides() {
    let (w, h) = (120, 60);
    let secret = [255, 0, 255, 255];
    let fresh = || {
        let mut buf = canvas(w, h);
        // a secret under the solid redaction, and a fine checker of two colours under the pixelated one
        fill(&mut buf, w, (4, 4, 12, 12), secret);
        for y in 4..16 {
            for x in 20..36 {
                put(&mut buf, w, x, y, if (x + y) % 2 == 0 { RED } else { BLUE });
            }
        }
        buf
    };
    let solid = redaction("s", r(4.0, 4.0, 12.0, 12.0), RedactionMethod::Solid);
    let pixelate = redaction("p", r(20.0, 4.0, 16.0, 12.0), RedactionMethod::Pixelate);
    // the source covers both redactions; the bubble is (40, 26) 80 x 32 and touches neither
    let m = bare(
        "m",
        r(0.0, 2.0, 40.0, 16.0),
        p(80.0, 42.0),
        2.0,
        MagnifierShape::Rect,
        true,
    );
    // the magnifier is before the redactions in the list: redactions are applied first all the same
    for list in [
        vec![m.clone(), solid.clone(), pixelate.clone()],
        vec![solid.clone(), pixelate.clone(), m.clone()],
    ] {
        let mut buf = fresh();
        let report = run(w, h, &mut buf, &list);
        assert!(report.redactions_verified);
        assert_eq!(report.drawn, 3);
        // every pixel of the bubble is the pixel of the redacted picture it shows
        for y in 27..57 {
            for x in 41..119 {
                let (sx, sy) = ((x - 40) / 2, 2 + (y - 26) / 2);
                assert_eq!(px(&buf, w, x, y), px(&buf, w, sx, sy), "at ({x}, {y})");
                let c = px(&buf, w, x, y);
                assert!(
                    c != secret && c != RED && c != BLUE,
                    "hidden pixel at ({x}, {y})"
                );
            }
        }
        assert_eq!(px(&buf, w, 60, 40), BLACK, "the solid redaction, enlarged");
        // the pixelated area, enlarged: the mix of the two colours of the checker
        let mixed = px(&buf, w, 28, 10);
        assert_eq!(px(&buf, w, 96, 42), mixed);
        assert!(mixed[0].abs_diff(128) <= 2 && mixed[2].abs_diff(128) <= 2 && mixed[1] == 0);
    }
    // the smooth bubble too: nothing of the secret colour, only black and what is around the redaction
    let mut buf = fresh();
    let smooth = bare(
        "m",
        r(0.0, 2.0, 40.0, 16.0),
        p(80.0, 42.0),
        2.0,
        MagnifierShape::Rect,
        false,
    );
    assert!(run(w, h, &mut buf, &[smooth, solid, pixelate]).redactions_verified);
    for y in 26..58 {
        for x in 40..120 {
            let c = px(&buf, w, x, y);
            assert!(
                !(c[0] > 210 && c[1] < 100),
                "red or magenta at ({x}, {y}): {c:?}"
            );
        }
    }
}

#[test]
fn annotations_before_the_magnifier_are_enlarged_and_those_after_it_are_not() {
    let (w, h) = (100, 50);
    let mut buf = canvas(w, h);
    let m = bare(
        "m",
        r(0.0, 0.0, 20.0, 20.0),
        p(70.0, 25.0),
        2.0,
        MagnifierShape::Rect,
        true,
    );
    let list = [
        red_box("before", r(2.0, 2.0, 6.0, 6.0), RED),
        m,
        red_box("after", r(10.0, 10.0, 6.0, 6.0), GREEN),
    ];
    run(w, h, &mut buf, &list);
    // the bubble is (50, 5) 40 x 40: the red box shows at (54, 9) 12 x 12, the green one would at (70, 25)
    assert_eq!(px(&buf, w, 60, 15), RED);
    assert_eq!(px(&buf, w, 76, 31), GREY);
    assert_eq!(px(&buf, w, 12, 12), GREEN, "drawn on the picture itself");
}

#[test]
fn a_spotlight_before_the_magnifier_dims_what_the_bubble_shows() {
    let (w, h) = (100, 50);
    let spotlight = |x: f64| Annotation::Spotlight {
        id: "s".into(),
        bounds: r(x, 0.0, 10.0, 10.0),
        shape: SpotlightShape::Rect,
        dim: 0.5,
        rotation: 0.0,
    };
    let m = bare(
        "m",
        r(0.0, 0.0, 20.0, 20.0),
        p(70.0, 25.0),
        2.0,
        MagnifierShape::Rect,
        true,
    );
    // before: the bubble shows the dimmed picture and the bright hole, and is not dimmed again
    let mut buf = canvas(w, h);
    run(w, h, &mut buf, &[spotlight(0.0), m.clone()]);
    assert_eq!(px(&buf, w, 55, 10), GREY, "the hole, enlarged");
    assert_eq!(px(&buf, w, 80, 35), [100, 100, 100, 255], "dimmed once");
    // after: the layer darkens the bubble like the rest of the picture
    let mut buf = canvas(w, h);
    run(w, h, &mut buf, &[m, spotlight(0.0)]);
    assert_eq!(px(&buf, w, 80, 35), [100, 100, 100, 255]);
    assert_eq!(px(&buf, w, 55, 10), [100, 100, 100, 255]);
}

#[test]
fn a_magnifier_enlarges_the_bubble_of_an_earlier_one_and_its_own_source_under_it() {
    let (w, h) = (160, 80);
    let mut buf = canvas(w, h);
    fill(&mut buf, w, (4, 4, 4, 4), RED);
    // the first bubble is (20, 0) 16 x 16 and shows the red block at (24, 4) 8 x 8
    let first = bare(
        "a",
        r(2.0, 2.0, 8.0, 8.0),
        p(28.0, 8.0),
        2.0,
        MagnifierShape::Rect,
        true,
    );
    // the second one enlarges the first bubble: (60, 20) 48 x 48, the red block at (72, 32) 24 x 24
    let second = bare(
        "b",
        r(20.0, 0.0, 16.0, 16.0),
        p(84.0, 44.0),
        3.0,
        MagnifierShape::Rect,
        true,
    );
    // each one in the source of the other: no endless loop, each shows the canvas as it was at its turn
    let third = bare(
        "c",
        r(60.0, 20.0, 48.0, 48.0),
        p(28.0, 8.0),
        1.0,
        MagnifierShape::Rect,
        true,
    );
    let report = run(w, h, &mut buf, &[first, second, third]);
    assert_eq!(report.drawn, 3);
    assert_eq!(px(&buf, w, 84, 44), RED);
    assert_eq!(px(&buf, w, 66, 26), GREY);
    // over its own source: the bubble shows the source as it was before the bubble was drawn
    let mut buf = canvas(w, h);
    fill(&mut buf, w, (10, 10, 2, 2), RED);
    let own = bare(
        "m",
        r(8.0, 8.0, 6.0, 6.0),
        p(11.0, 11.0),
        4.0,
        MagnifierShape::Rect,
        true,
    );
    run(w, h, &mut buf, &[own]);
    // the bubble is (-1, -1) 24 x 24: the 2 x 2 red block is 8 x 8 at (7, 7)
    assert_eq!(px(&buf, w, 7, 7), RED);
    assert_eq!(px(&buf, w, 14, 14), RED);
    assert_eq!(px(&buf, w, 6, 6), GREY);
    assert_eq!(px(&buf, w, 15, 15), GREY);
}

#[test]
fn the_border_the_mark_around_the_source_and_the_line_are_drawn_in_the_stroke_colour() {
    let (w, h) = (200, 100);
    // source (10, 30) 40 x 40, bubble (100, 10) 80 x 80: the line runs along y = 50 from x = 50 to x = 100
    let with_line = framed(
        r(10.0, 30.0, 40.0, 40.0),
        p(140.0, 50.0),
        MagnifierShape::Rect,
        true,
    );
    let mut buf = canvas(w, h);
    let report = run(w, h, &mut buf, &[with_line]);
    assert_eq!(report.drawn, 1);
    assert_eq!(px(&buf, w, 100, 50), BLUE, "the border of the bubble");
    assert_eq!(px(&buf, w, 140, 10), BLUE);
    assert_eq!(px(&buf, w, 10, 50), BLUE, "the mark around the source");
    assert_eq!(px(&buf, w, 75, 50), BLUE, "the line");
    assert_eq!(px(&buf, w, 30, 50), GREY, "inside the source");
    // the mark around the source is not in the bubble: the source was read before it was drawn
    assert_eq!(px(&buf, w, 104, 50), GREY);
    let without = framed(
        r(10.0, 30.0, 40.0, 40.0),
        p(140.0, 50.0),
        MagnifierShape::Rect,
        false,
    );
    let mut buf = canvas(w, h);
    run(w, h, &mut buf, &[without]);
    assert_ne!(px(&buf, w, 75, 50), BLUE, "no line");
    assert_eq!(px(&buf, w, 100, 50), BLUE);
    assert_eq!(px(&buf, w, 10, 50), BLUE);
    // round: the border follows the circle, and the mark the circle in the source
    let round = framed(
        r(10.0, 30.0, 40.0, 40.0),
        p(140.0, 50.0),
        MagnifierShape::Ellipse,
        true,
    );
    let mut buf = canvas(w, h);
    run(w, h, &mut buf, &[round]);
    assert_eq!(px(&buf, w, 100, 50), BLUE);
    assert_ne!(px(&buf, w, 101, 11), BLUE, "the corner of the box");
    assert_eq!(px(&buf, w, 75, 50), BLUE);
}

#[test]
fn sources_and_bubbles_past_the_edges_never_panic() {
    let (w, h) = (40, 30);
    let list = [
        // source partly outside: the part inside the picture is shown, the rest of the bubble stays
        bare(
            "partly",
            r(-4.0, -4.0, 8.0, 8.0),
            p(20.0, 15.0),
            2.0,
            MagnifierShape::Rect,
            true,
        ),
        bare(
            "outside",
            r(-50.0, -50.0, 8.0, 8.0),
            p(30.0, 5.0),
            2.0,
            MagnifierShape::Ellipse,
            false,
        ),
        bare(
            "bubble out",
            r(2.0, 2.0, 8.0, 8.0),
            p(-100.0, 400.0),
            2.0,
            MagnifierShape::Rect,
            false,
        ),
        bare(
            "bubble across",
            r(30.0, 20.0, 9.0, 9.0),
            p(39.0, 29.0),
            3.0,
            MagnifierShape::Ellipse,
            false,
        ),
        bare(
            "far",
            r(1e12, -1e12, 8.0, 8.0),
            p(-1e12, 1e12),
            2.0,
            MagnifierShape::Rect,
            false,
        ),
        bare(
            "wide",
            r(-1e6, -1e6, 2e6, 2e6),
            p(20.0, 15.0),
            16.0,
            MagnifierShape::Rect,
            false,
        ),
        framed(
            r(-10.0, -10.0, 30.0, 30.0),
            p(60.0, 60.0),
            MagnifierShape::Ellipse,
            true,
        ),
    ];
    let mut buf = canvas(w, h);
    put(&mut buf, w, 0, 0, RED);
    let report = run(w, h, &mut buf, &list);
    assert_eq!(report.drawn, list.len());
    assert!(report.warnings.is_empty(), "{:?}", report.warnings);
    // 1 x 1 picture, and a canvas smaller than everything
    let mut one = canvas(1, 1);
    assert_eq!(run(1, 1, &mut one, &list).drawn, list.len());

    // the first one alone: source (-4, -4) 8 x 8, bubble (12, 7) 16 x 16; its lower right quarter shows the picture
    let mut buf = canvas(w, h);
    put(&mut buf, w, 0, 0, RED);
    fill(&mut buf, w, (12, 7, 16, 16), GREEN);
    run(w, h, &mut buf, &list[..1]);
    assert_eq!(px(&buf, w, 20, 15), RED, "pixel (0, 0), enlarged");
    assert_eq!(px(&buf, w, 21, 16), RED);
    assert_eq!(px(&buf, w, 24, 20), GREY);
    assert_eq!(px(&buf, w, 14, 10), GREEN, "outside the picture: untouched");
    assert_eq!(px(&buf, w, 19, 20), GREEN);
}

#[test]
fn a_magnifier_that_cannot_be_drawn_is_skipped_and_an_empty_one_draws_nothing() {
    let (w, h) = (40, 30);
    let m = |source: Rect, center: Point, zoom: f64| {
        bare("m", source, center, zoom, MagnifierShape::Rect, false)
    };
    for bad in [
        m(r(10.0, 10.0, -5.0, 5.0), p(20.0, 20.0), 2.0),
        m(r(10.0, 10.0, 5.0, -5.0), p(20.0, 20.0), 2.0),
        m(r(f64::NAN, 10.0, 5.0, 5.0), p(20.0, 20.0), 2.0),
        m(r(10.0, 10.0, f64::INFINITY, 5.0), p(20.0, 20.0), 2.0),
        m(r(10.0, 10.0, 5.0, 5.0), p(f64::NAN, 20.0), 2.0),
        m(r(10.0, 10.0, 5.0, 5.0), p(20.0, f64::NEG_INFINITY), 2.0),
        m(r(10.0, 10.0, 5.0, 5.0), p(20.0, 20.0), f64::NAN),
        Annotation::Magnifier {
            id: "m".into(),
            source: r(10.0, 10.0, 5.0, 5.0),
            center: p(20.0, 20.0),
            zoom: 2.0,
            shape: MagnifierShape::Rect,
            stroke: Stroke {
                color: colour(BLUE),
                width: f64::NAN,
            },
            connector: true,
            pixelated: false,
            outline: NO_HALO,
        },
    ] {
        let mut buf = canvas(w, h);
        let report = run(w, h, &mut buf, std::slice::from_ref(&bad));
        assert_eq!(report.drawn, 0, "{bad:?}");
        assert_eq!(report.warnings.len(), 1, "{bad:?}");
        assert!(report.warnings[0].starts_with("m: skipped"), "{bad:?}");
        assert_eq!(buf, canvas(w, h), "{bad:?}");
    }
    // no area: nothing to show, nothing drawn, no warning (the border neither)
    for empty in [
        r(10.0, 10.0, 0.0, 5.0),
        r(10.0, 10.0, 5.0, 0.0),
        r(10.0, 10.0, 0.0, 0.0),
    ] {
        let mut buf = canvas(w, h);
        let report = run(
            w,
            h,
            &mut buf,
            &[framed(empty, p(20.0, 20.0), MagnifierShape::Rect, true)],
        );
        assert_eq!((report.drawn, report.warnings.len()), (0, 0));
        assert_eq!(buf, canvas(w, h));
    }
}

#[test]
fn the_zoom_is_clamped() {
    assert_eq!(magnifier_zoom(f64::NAN), DEFAULT_MAGNIFIER_ZOOM);
    assert_eq!(magnifier_zoom(f64::INFINITY), DEFAULT_MAGNIFIER_ZOOM);
    assert_eq!(magnifier_zoom(1e300), MAX_MAGNIFIER_ZOOM);
    // a zoom of a million is drawn as 16: source 2 x 2 at (4, 4), bubble 32 x 32 around (40, 30)
    let (w, h) = (80, 60);
    let mut buf = four_colours(w, h);
    let m = bare(
        "m",
        r(4.0, 4.0, 2.0, 2.0),
        p(40.0, 30.0),
        1e6,
        MagnifierShape::Rect,
        true,
    );
    run(w, h, &mut buf, &[m]);
    assert_eq!(px(&buf, w, 30, 20), RED);
    assert_eq!(px(&buf, w, 50, 40), YELLOW);
    assert_eq!(px(&buf, w, 22, 30), GREY, "outside the 32 x 32 bubble");
    // below 1: drawn at 1, the bubble is a copy of the source
    let mut buf = four_colours(w, h);
    let m = bare(
        "m",
        r(4.0, 4.0, 2.0, 2.0),
        p(41.0, 31.0),
        0.01,
        MagnifierShape::Rect,
        false,
    );
    run(w, h, &mut buf, &[m]);
    // 2 x 2 with rounded corners: every pixel is a corner, partly covered; the colours lean the right way
    assert!(px(&buf, w, 40, 30)[0] > px(&buf, w, 40, 30)[1]);
    assert_eq!(px(&buf, w, 42, 32), GREY);
}

#[test]
fn a_transparent_picture_stays_transparent_where_the_source_is() {
    let (w, h) = (60, 40);
    let mut buf = vec![0u8; (w * h * 4) as usize];
    fill(&mut buf, w, (4, 4, 4, 4), RED);
    fill(&mut buf, w, (8, 4, 4, 4), [0, 0, 255, 128]);
    // the bubble (20, 10) 32 x 16 lies over an opaque green area on its right half
    fill(&mut buf, w, (36, 10, 16, 16), GREEN);
    let m = bare(
        "m",
        r(2.0, 2.0, 16.0, 8.0),
        p(36.0, 18.0),
        2.0,
        MagnifierShape::Rect,
        true,
    );
    run(w, h, &mut buf, &[m]);
    assert_eq!(px(&buf, w, 22, 12), [0, 0, 0, 0], "transparent source");
    assert_eq!(px(&buf, w, 26, 16), RED);
    // half-transparent blue over nothing, and nothing over the green that was under the bubble
    assert_eq!(px(&buf, w, 34, 16), [0, 0, 255, 128]);
    assert_eq!(
        px(&buf, w, 44, 20),
        GREEN,
        "transparent source: what is under the bubble stays"
    );
}

#[test]
fn a_layer_over_the_picture_holds_what_the_flat_render_draws() {
    let (w, h) = (120, 80);
    let mut picture = canvas(w, h);
    for y in 0..h {
        for x in 0..w {
            put(
                &mut picture,
                w,
                x,
                y,
                [(x * 2) as u8, (y * 3) as u8, 90, 255],
            );
        }
    }
    let list = [
        red_box("before", r(6.0, 6.0, 10.0, 6.0), RED),
        framed(
            r(2.0, 2.0, 24.0, 24.0),
            p(80.0, 40.0),
            MagnifierShape::Ellipse,
            true,
        ),
        bare(
            "smooth",
            r(60.0, 20.0, 20.0, 10.0),
            p(30.0, 60.0),
            2.0,
            MagnifierShape::Rect,
            false,
        ),
    ];
    let mut flat = picture.clone();
    run(w, h, &mut flat, &list);
    let mut layer = vec![0u8; picture.len()];
    let report = render_over(w, h, &picture, &mut layer, &list, &FontSet::empty()).unwrap();
    assert_eq!(report.drawn, 3);
    assert_eq!(
        px(&layer, w, 2, 70),
        [0, 0, 0, 0],
        "the layer holds no picture"
    );
    assert_eq!(px(&layer, w, 80, 40)[3], 255, "the bubble is in the layer");
    // the layer over the picture is the flat render
    let mut worst = 0u8;
    for (i, (f, l)) in flat
        .as_chunks::<4>()
        .0
        .iter()
        .zip(layer.as_chunks::<4>().0)
        .enumerate()
    {
        let a = f32::from(l[3]) / 255.0;
        for c in 0..3 {
            let over = f32::from(l[c]) * a + f32::from(picture[i * 4 + c]) * (1.0 - a);
            worst = worst.max(f[c].abs_diff(over.round() as u8));
        }
    }
    assert!(
        worst <= 2,
        "the layer differs from the flat render by {worst}"
    );
    // a picture of another size is refused
    assert!(render_over(w, h, &picture[4..], &mut layer, &list, &FontSet::empty()).is_err());
}

#[test]
fn the_json_form_has_defaults_and_leaves_them_out() {
    let a: Annotation = serde_json::from_value(serde_json::json!({
        "kind": "magnifier", "id": "m",
        "source": {"x": 1, "y": 2, "width": 3, "height": 4}, "center": {"x": 50, "y": 60},
        "stroke": {"color": {"r": 0, "g": 0, "b": 255, "a": 255}, "width": 4}
    }))
    .unwrap();
    let Annotation::Magnifier {
        zoom,
        shape,
        connector,
        pixelated,
        outline,
        ..
    } = &a
    else {
        panic!("not a magnifier");
    };
    assert_eq!(*zoom, DEFAULT_MAGNIFIER_ZOOM);
    assert_eq!(*shape, MagnifierShape::Ellipse);
    assert!(*connector && !*pixelated);
    assert_eq!(*outline, Color::WHITE);
    let json = serde_json::to_value(&a).unwrap();
    assert_eq!(json["kind"], "magnifier");
    assert_eq!(json["shape"], "ellipse");
    assert!(json.get("connector").is_none() && json.get("pixelated").is_none());
    let b: Annotation = serde_json::from_value(serde_json::json!({
        "kind": "magnifier", "id": "m",
        "source": {"x": 1, "y": 2, "width": 3, "height": 4}, "center": {"x": 50, "y": 60}, "zoom": 3.5,
        "shape": "rect", "connector": false, "pixelated": true,
        "stroke": {"color": {"r": 0, "g": 0, "b": 255, "a": 255}, "width": 4}
    }))
    .unwrap();
    let json = serde_json::to_value(&b).unwrap();
    assert_eq!(
        (&json["connector"], &json["pixelated"], &json["zoom"]),
        (
            &serde_json::json!(false),
            &serde_json::json!(true),
            &serde_json::json!(3.5)
        )
    );
}

/// The cases the app checks its own geometry with (`app/src/annotate/magnifier.test.ts`).
#[test]
fn the_geometry_matches_the_cases_shared_with_the_app() {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures/magnifier_geometry.json");
    let cases: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let rect = |v: &serde_json::Value| -> Rect { serde_json::from_value(v.clone()).unwrap() };
    let point = |v: &serde_json::Value| -> Point { serde_json::from_value(v.clone()).unwrap() };
    let pair = |v: &serde_json::Value| p(v[0].as_f64().unwrap(), v[1].as_f64().unwrap());
    let close = |a: f64, b: f64| (a - b).abs() < 1e-5;
    let same = |a: Point, b: Point| close(a.x, b.x) && close(a.y, b.y);
    let lenses = cases["lenses"].as_array().unwrap();
    assert!(lenses.len() >= 10);
    for c in lenses {
        let name = c["name"].as_str().unwrap();
        let shape: MagnifierShape = serde_json::from_value(c["shape"].clone()).unwrap();
        let lens = magnifier_lens(
            &rect(&c["source"]),
            point(&c["center"]),
            c["zoom"].as_f64().unwrap(),
            shape,
        )
        .unwrap()
        .unwrap();
        let (b, e) = (lens.bubble, rect(&c["bubble"]));
        assert!(
            close(b.x, e.x)
                && close(b.y, e.y)
                && close(b.width, e.width)
                && close(b.height, e.height),
            "{name}: {b:?}"
        );
        assert_eq!(lens.zoom, c["drawnZoom"].as_f64().unwrap(), "{name}");
        assert!(
            close(
                lens.corner_radius(&lens.bubble),
                c["bubbleRadius"].as_f64().unwrap()
            ),
            "{name}"
        );
        assert!(
            close(
                lens.corner_radius(&lens.source),
                c["sourceRadius"].as_f64().unwrap()
            ),
            "{name}"
        );
        match (lens.connector(), &c["connector"]) {
            (None, serde_json::Value::Null) => {}
            (Some((from, to)), v) if v.is_array() => {
                assert!(
                    same(from, pair(&v[0])) && same(to, pair(&v[1])),
                    "{name}: {from:?} {to:?}"
                );
            }
            (got, _) => panic!("{name}: {got:?}"),
        }
        for s in c["shows"].as_array().unwrap() {
            assert!(
                same(lens.source_point(pair(&s["at"])), pair(&s["is"])),
                "{name}"
            );
        }
    }
    for c in cases["undrawable"].as_array().unwrap() {
        let got = magnifier_lens(
            &rect(&c["source"]),
            point(&c["center"]),
            c["zoom"].as_f64().unwrap(),
            MagnifierShape::Rect,
        );
        match c["why"].as_str().unwrap() {
            "empty" => assert_eq!(got, Ok(None), "{}", c["name"]),
            _ => assert!(got.is_err(), "{}", c["name"]),
        }
    }
    for z in cases["zooms"].as_array().unwrap() {
        assert_eq!(
            magnifier_zoom(z[0].as_f64().unwrap()),
            z[1].as_f64().unwrap()
        );
    }
    for d in cases["detailWidths"].as_array().unwrap() {
        assert_eq!(
            magnifier_detail_width(d[0].as_f64().unwrap()),
            d[1].as_f64().unwrap()
        );
    }
}

/// Magnifiers a person wrote into a file by hand, with a field missing or wrong: the same cases as the app's
/// (`app/src/annotate/magnifier.test.ts`), read the same way. One of them never refuses the whole list.
#[test]
fn a_magnifier_written_by_hand_is_read_as_the_app_reads_it() {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures/magnifier_geometry.json");
    let cases: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let list = cases["handWritten"].as_array().unwrap();
    assert!(list.len() >= 12);
    let (w, h) = (100, 100);
    for c in list {
        let name = c["name"].as_str().unwrap();
        let a: Annotation = serde_json::from_value(c["magnifier"].clone())
            .unwrap_or_else(|e| panic!("{name}: refused ({e})"));
        // written again and read again, it is drawn (or not) the same way
        let again: Annotation = serde_json::from_value(serde_json::to_value(&a).unwrap()).unwrap();
        let mut first = None;
        for a in [a, again] {
            let mut buf = canvas(w, h);
            let report = run(w, h, &mut buf, std::slice::from_ref(&a));
            let Annotation::Magnifier {
                source,
                center,
                zoom,
                shape,
                ..
            } = &a
            else {
                panic!("{name}: not a magnifier");
            };
            if c["drawn"].as_bool().unwrap() {
                assert_eq!(report.drawn, 1, "{name}: {:?}", report.warnings);
                let lens = magnifier_lens(source, *center, *zoom, *shape)
                    .unwrap()
                    .unwrap();
                assert_eq!(lens.zoom, c["zoom"].as_f64().unwrap(), "{name}");
                let expected: MagnifierShape = serde_json::from_value(c["shape"].clone()).unwrap();
                assert_eq!(lens.shape, expected, "{name}");
                assert_ne!(buf, canvas(w, h), "{name}");
            } else {
                assert_eq!(report.drawn, 0, "{name}");
                assert!(
                    report.warnings.iter().any(|w| w.starts_with("m: skipped")),
                    "{name}: {:?}",
                    report.warnings
                );
                assert_eq!(buf, canvas(w, h), "{name}: nothing is drawn");
            }
            // the same pixels both times
            assert_eq!(first.get_or_insert_with(|| buf.clone()), &buf, "{name}");
        }
    }
}
