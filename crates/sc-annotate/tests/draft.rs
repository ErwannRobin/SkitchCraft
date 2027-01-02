//! The Draft style: the shared geometry fixture, and what the renderer does with it.

use sc_annotate::{
    Annotation, Color, FontSet, Point, Rect, Stroke, draft_arrow, draft_disc, draft_ellipse,
    draft_grain, draft_pill, draft_rect, draft_stroke, draft_triangle, render,
};
use serde_json::{Value, json};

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

fn line(points: &[Point]) -> Value {
    let round = |v: f64| (v * 1e6).round() / 1e6 + 0.0;
    points
        .iter()
        .map(|q| json!([round(q.x), round(q.y)]))
        .collect()
}

/// Every case: its name, its input as the interface test reads it, and the lines of the result (the area first).
fn cases() -> Vec<Value> {
    let mut out = vec![];
    let boxes = [
        ("box", r(20.0, 30.0, 240.0, 130.0), 6.0),
        ("wide", r(-40.5, 12.25, 900.0, 24.0), 4.0),
        ("small", r(5.0, 5.0, 14.0, 11.0), 5.0),
        ("no line", r(0.0, 0.0, 300.0, 300.0), 0.0),
    ];
    for (name, b, width) in boxes {
        for (radius, tight, seed) in [
            (0.0, false, 1),
            (0.0, true, 77),
            (18.0, false, u32::MAX),
            (18.0, true, 0),
        ] {
            let s = draft_rect(&b, radius, width, tight, seed);
            let lines: Vec<_> = std::iter::once(&s.area)
                .chain(&s.strokes)
                .map(|l| line(l))
                .collect();
            out.push(json!({"kind": "rect", "name": name, "bounds": b, "radius": radius, "width": width, "tight": tight, "seed": seed, "lines": lines}));
        }
        for (tight, seed) in [(false, 2_345_678_901), (true, 9)] {
            let s = draft_ellipse(&b, width, tight, seed);
            let lines = [line(&s.area), line(&s.strokes[0])];
            out.push(json!({"kind": "ellipse", "name": name, "bounds": b, "width": width, "tight": tight, "seed": seed, "lines": lines}));
        }
    }
    for (name, b, apex, width, tight, seed) in [
        ("box", r(20.0, 30.0, 240.0, 130.0), 0.5, 6.0, false, 1),
        (
            "right",
            r(-40.5, 12.25, 200.0, 90.0),
            0.0,
            4.0,
            true,
            u32::MAX,
        ),
        ("small", r(5.0, 5.0, 14.0, 11.0), 0.8, 5.0, true, 77),
        ("no line", r(0.0, 0.0, 300.0, 300.0), 0.3, 0.0, false, 9),
    ] {
        let s = draft_triangle(&b, apex, width, tight, seed);
        let lines: Vec<_> = std::iter::once(&s.area)
            .chain(&s.strokes)
            .map(|l| line(l))
            .collect();
        out.push(json!({"kind": "triangle", "name": name, "bounds": b, "apex": apex, "width": width, "tight": tight, "seed": seed, "lines": lines}));
    }
    let arrows = [
        ("straight", p(10.0, 10.0), p(310.0, 90.0), None, None, 18.0),
        (
            "bent",
            p(0.0, 0.0),
            p(200.0, 0.0),
            Some(p(90.0, -70.0)),
            None,
            9.0,
        ),
        (
            "nearly straight",
            p(0.0, 0.0),
            p(200.0, 0.0),
            Some(p(100.0, 0.01)),
            None,
            9.0,
        ),
        (
            "two bends",
            p(0.0, 0.0),
            p(300.0, 20.0),
            Some(p(90.0, -70.0)),
            Some(p(200.0, 80.0)),
            9.0,
        ),
        ("short", p(3.0, 4.0), p(9.0, 1.0), None, None, 12.0),
    ];
    for (name, start, end, via, via2, width) in arrows {
        for (head, seed) in [(true, 42), (false, 3_000_000_000)] {
            let o = draft_arrow(start, end, via, via2, width, head, seed).unwrap();
            out.push(json!({"kind": "arrow", "name": name, "start": start, "end": end, "via": via, "via2": via2, "width": width, "head": head, "seed": seed, "lines": [line(&o)]}));
        }
    }
    let wavy: Vec<Point> = (0..60)
        .map(|i| f64::from(i) * 3.0)
        .map(|x| p(x, 40.0 * (x / 25.0).sin()))
        .collect();
    let strokes = [
        ("wavy", wavy, 6.0),
        (
            "zigzag",
            vec![p(0.0, 0.0), p(80.0, 5.0), p(10.0, 12.0), p(90.0, 90.0)],
            9.0,
        ),
        ("dot", vec![p(7.0, 8.0), p(7.0, 8.0)], 12.0),
        ("tiny", vec![p(7.0, 8.0), p(8.0, 8.5)], 12.0),
    ];
    for (name, points, width) in strokes {
        let lines: Vec<_> = draft_stroke(&points, width, 11)
            .iter()
            .map(|l| line(l))
            .collect();
        out.push(json!({"kind": "pen", "name": name, "points": points, "width": width, "seed": 11, "lines": lines}));
    }
    let disc = draft_disc(p(50.0, 60.0), 25.0, 5);
    out.push(json!({"kind": "disc", "name": "disc", "center": p(50.0, 60.0), "radius": 25.0, "seed": 5, "lines": [line(&disc)]}));
    let b = r(-80.0, 45.0, 130.0, 28.75);
    let pill = draft_pill(&b, 14.375, 25.0, 5);
    out.push(json!({"kind": "pill", "name": "pill", "bounds": b, "corner": 14.375, "radius": 25.0, "seed": 5, "lines": [line(&pill)]}));
    for (width, text, seed) in [
        (3.0, false, 7),
        (18.0, true, 0xabcd_1234_u32),
        (90.0, false, u32::MAX),
    ] {
        let g = draft_grain(p(12.5, -3.0), width, text, seed);
        out.push(json!({"kind": "grain", "name": "grain", "at": g.anchor, "width": width, "text": text, "seed": seed, "scale": g.scale, "shift": [g.shift.0, g.shift.1], "least": g.least, "lines": []}));
    }
    out
}

/// Written with `UPDATE_FIXTURES=1`; the interface is tested on the same file (`app/src/annotate/draft.test.ts`).
#[test]
fn draft_shapes_match_fixture() {
    let path =
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/draft_shapes.json");
    let got = cases();
    if std::env::var_os("UPDATE_FIXTURES").is_some_and(|v| v == "1") {
        let rows: Vec<_> = got.iter().map(Value::to_string).collect();
        std::fs::write(&path, format!("[\n{}\n]\n", rows.join(",\n"))).unwrap();
        return;
    }
    let want: Vec<Value> =
        serde_json::from_str(&std::fs::read_to_string(&path).expect("fixture missing")).unwrap();
    assert_eq!(want.len(), got.len());
    for (w, g) in want.iter().zip(&got) {
        let label = format!("{} {} {}", g["kind"], g["name"], g["seed"]);
        for key in ["scale", "shift", "least"] {
            assert_eq!(w[key], g[key], "{label}");
        }
        let read = |v: &Value| -> Vec<Vec<[f64; 2]>> { serde_json::from_value(v.clone()).unwrap() };
        let (wl, gl) = (read(&w["lines"]), read(&g["lines"]));
        assert_eq!(wl.len(), gl.len(), "{label}");
        for (a, b) in wl.iter().zip(&gl) {
            assert_eq!(a.len(), b.len(), "{label}");
            for (a, b) in a.iter().zip(b) {
                let d = (a[0] - b[0]).abs().max((a[1] - b[1]).abs());
                assert!(d <= 2e-6, "{label} differs by {d}");
            }
        }
    }
}

const RED: Color = Color {
    r: 255,
    g: 0,
    b: 0,
    a: 255,
};

fn drawn(json: Value) -> Vec<u8> {
    let list: Vec<Annotation> = serde_json::from_value(json!([json])).unwrap();
    let mut px = vec![255; 400 * 300 * 4];
    let fonts = FontSet::system();
    let report = render(400, 300, &mut px, &list, &fonts).unwrap();
    assert_eq!(report.drawn, 1, "{:?}", report.warnings);
    px
}

fn all_kinds() -> Vec<Value> {
    let stroke = Stroke {
        color: RED,
        width: 6.0,
    };
    let b = r(60.0, 50.0, 260.0, 180.0);
    vec![
        json!({"kind": "arrow", "id": "a", "start": p(40.0, 40.0), "end": p(350.0, 240.0), "stroke": stroke}),
        json!({"kind": "arrow", "id": "a", "start": p(40.0, 40.0), "end": p(350.0, 240.0), "stroke": stroke, "head": false}),
        json!({"kind": "rect", "id": "a", "bounds": b, "stroke": stroke, "fill": null, "cornerRadius": 0}),
        json!({"kind": "rect", "id": "a", "bounds": b, "stroke": stroke, "fill": RED, "cornerRadius": 24}),
        json!({"kind": "ellipse", "id": "a", "bounds": b, "stroke": null, "fill": RED}),
        json!({"kind": "triangle", "id": "a", "bounds": b, "stroke": stroke, "fill": null, "apex": 0.3}),
        json!({"kind": "pen", "id": "a", "points": [p(40.0, 40.0), p(200.0, 60.0), p(120.0, 200.0), p(350.0, 240.0)], "stroke": stroke}),
        json!({"kind": "marker", "id": "a", "position": p(200.0, 150.0), "number": 3, "color": RED, "radius": 60}),
        json!({"kind": "stamp", "id": "a", "position": p(250.0, 150.0), "symbol": "check", "color": RED, "radius": 60, "label": "Yes"}),
    ]
}

#[test]
fn the_seed_alone_makes_the_wobble() {
    for clean in all_kinds() {
        let with = |id: &str, draft: Value| {
            let mut a = clean.clone();
            a["id"] = json!(id);
            a["draft"] = draft;
            drawn(a)
        };
        let plain = drawn(clean.clone());
        let seven = with("a", json!(7));
        assert!(plain != seven, "{clean}");
        assert!(seven == with("another id", json!(7)), "{clean}");
        assert!(seven != with("a", json!(8)), "{clean}");
        // what is no seed is a clean annotation, never an error
        for odd in [json!(null), json!(true), json!(-1), json!(1.5), json!("7")] {
            assert!(plain == with("a", odd.clone()), "{odd} {clean}");
        }
    }
}

/// The pieces of a stroke are filled as one: no hole where it turns back on itself, and it stays where it was drawn.
#[test]
fn a_draft_stroke_has_no_holes_and_follows_the_pointer() {
    let points: Vec<Point> = (0..400)
        .map(|i| f64::from(i) / 12.0)
        .map(|t| {
            p(
                200.0 + 7.0 * t * t.cos() * 0.5,
                150.0 + 6.0 * t * (1.7 * t).sin() * 0.5,
            )
        })
        .collect();
    let inside = |q: &Point, line: &[Point]| {
        // every outline is convex, and they all turn the same way
        (0..line.len()).all(|i| {
            let (a, b) = (line[i], line[(i + 1) % line.len()]);
            (b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x) >= -1e-9
        })
    };
    for seed in 0..20 {
        let lines = draft_stroke(&points, 10.0, seed);
        for q in &points {
            assert!(lines.iter().any(|l| inside(q, l)), "seed {seed}");
        }
        for q in lines.iter().flatten() {
            let near = |e: &[Point]| {
                let (a, dx, dy) = (e[0], e[1].x - e[0].x, e[1].y - e[0].y);
                let t = ((q.x - a.x) * dx + (q.y - a.y) * dy) / (dx * dx + dy * dy);
                let t = t.clamp(0.0, 1.0);
                (a.x + t * dx - q.x).hypot(a.y + t * dy - q.y)
            };
            let d = points.windows(2).map(near).fold(f64::INFINITY, f64::min);
            assert!(d < 0.57 * 10.0 + 0.5, "seed {seed}: {d}");
        }
    }
}

/// Draft text, numbers and labels are in the bundled handwriting: the seed changes nothing in a text, and it needs no
/// system font, but for the letters the handwriting lacks.
#[test]
fn draft_text_is_handwritten() {
    let text = |content: &str, draft: Value| json!({"kind": "text", "id": "a", "position": p(20.0, 20.0), "content": content, "color": RED, "size": 60, "background": null, "draft": draft});
    let with = |a: &Value, fonts: &FontSet| {
        let list: Vec<Annotation> = serde_json::from_value(json!([a])).unwrap();
        let mut px = vec![255; 400 * 300 * 4];
        let report = render(400, 300, &mut px, &list, fonts).unwrap();
        (px, report.drawn, report.warnings.len())
    };
    let (none, system) = (FontSet::empty(), FontSet::system());
    let hand = with(&text("AVA Été", json!(7)), &none);
    assert_eq!((hand.1, hand.2), (1, 0));
    assert!(hand.0.chunks(4).any(|c| c[1] < 128));
    assert!(hand == with(&text("AVA Été", json!(8)), &none));
    assert!(hand == with(&text("AVA Été", json!(7)), &system));
    // a clean text has no font here
    assert_eq!(with(&text("AVA", json!(null)), &none).1, 0);
    if system.is_empty() {
        return;
    }
    assert!(hand.0 != with(&text("AVA Été", json!(null)), &system).0);
    // not in the handwriting: as in a clean text
    assert!(with(&text("Жя", json!(7)), &system) == with(&text("Жя", json!(null)), &system));
    assert!(with(&text("aЖ", json!(7)), &system).0 != with(&text("aЖ", json!(null)), &system).0);
}

#[test]
fn the_highlighter_stays_clean() {
    let mut a = json!({"kind": "pen", "id": "a", "points": [p(40.0, 40.0), p(350.0, 240.0)], "stroke": {"color": RED, "width": 30}, "highlighter": true});
    let clean = drawn(a.clone());
    a["draft"] = json!(7);
    assert!(clean == drawn(a));
}

/// A highlight is the clean area alone, in the color of its line; what it keeps for when it is an outline is not drawn.
#[test]
fn a_highlight_is_a_clean_translucent_area() {
    let b = r(60.0, 50.0, 260.0, 180.0);
    for (kind, corner) in [
        ("rect", 255),
        ("ellipse", 255),
        ("triangle", 255),
        ("square", 140),
    ] {
        let mut a = json!({"kind": if kind == "square" { "rect" } else { kind }, "id": "a", "bounds": b, "stroke": {"color": RED, "width": 20},
            "fill": null, "cornerRadius": if kind == "rect" { 60 } else { 0 }, "outline": {"r": 0, "g": 0, "b": 0, "a": 255}, "highlight": true});
        let px = drawn(a.clone());
        let green = |x: usize, y: usize| px[(y * 400 + x) * 4 + 1];
        assert_eq!(green(190, 140), 140, "{kind}");
        assert_eq!(green(62, 52), corner, "{kind}");
        assert_eq!((green(190, 45), green(55, 140)), (255, 255), "{kind}");
        a["draft"] = json!(7);
        assert!(px == drawn(a), "{kind}");
    }
}

/// Chalk: the picture shows through gaps in a shape, but what is written on a marker keeps its ground.
#[test]
fn a_draft_shape_is_drawn_in_chalk() {
    let b = r(60.0, 50.0, 260.0, 180.0);
    // green of the pixels well inside the shape: 0 in red ink, 255 on the white picture
    let greens = |a: Value, x: std::ops::Range<usize>, y: std::ops::Range<usize>| -> Vec<u8> {
        let px = drawn(a);
        y.flat_map(|y| x.clone().map(move |x| (y * 400 + x) * 4 + 1))
            .map(|i| px[i])
            .collect()
    };
    let rect = json!({"kind": "rect", "id": "a", "bounds": b, "stroke": null, "fill": RED, "cornerRadius": 0});
    let inside = |a: &Value| greens(a.clone(), 90..290, 80..200);
    assert!(inside(&rect).iter().all(|g| *g == 0));
    for seed in [0, 7, u32::MAX] {
        let mut a = rect.clone();
        a["draft"] = json!(seed);
        let got = inside(&a);
        let share =
            |f: fn(&u8) -> bool| got.iter().filter(|g| f(g)).count() as f64 / got.len() as f64;
        assert!((0.5..0.9).contains(&share(|g| *g < 30)), "seed {seed}");
        assert!((0.02..0.3).contains(&share(|g| *g > 225)), "seed {seed}");
    }
    let marker = json!({"kind": "marker", "id": "a", "position": p(200.0, 150.0), "number": 1, "color": RED, "radius": 60, "draft": 7});
    // left of the number
    let ground = greens(marker, 155..170, 135..165);
    assert!(ground.iter().any(|g| *g > 40) && ground.iter().all(|g| *g < 100));
}

#[test]
fn a_clean_annotation_is_saved_without_the_field() {
    for clean in all_kinds() {
        let a: Annotation = serde_json::from_value(clean.clone()).unwrap();
        assert!(serde_json::to_value(&a).unwrap().get("draft").is_none());
        let mut json = clean;
        json["draft"] = json!(4_000_000_000_u32);
        let a: Annotation = serde_json::from_value(json).unwrap();
        assert_eq!(
            serde_json::to_value(&a).unwrap()["draft"],
            json!(4_000_000_000_u32)
        );
    }
}

/// The hole of a spotlight and the picture of a magnifier stop at the clean edge: the draft line must cover it.
#[test]
fn a_tight_line_covers_the_clean_edge() {
    let b = r(0.0, 0.0, 300.0, 200.0);
    for seed in 0..200 {
        for q in draft_ellipse(&b, 6.0, true, seed).area {
            let (nx, ny) = ((q.x - 150.0) / 150.0, (q.y - 100.0) / 100.0);
            // distance to the ellipse, to first order
            let g = 2.0 * (nx / 150.0).hypot(ny / 100.0);
            assert!((nx * nx + ny * ny - 1.0).abs() / g < 3.0, "seed {seed}");
        }
        for apex in [0.0, 0.3, 0.5, 1.0] {
            let corners = [p(300.0 * apex, 0.0), p(300.0, 200.0), p(0.0, 200.0)];
            let area = draft_triangle(&b, apex, 6.0, true, seed).area;
            for (i, q) in area.iter().enumerate() {
                let (a, c) = (corners[i / 24], corners[(i / 24 + 1) % 3]);
                let (dx, dy) = (c.x - a.x, c.y - a.y);
                let d = ((q.x - a.x) * dy - (q.y - a.y) * dx).abs() / dx.hypot(dy);
                assert!(d < 3.0, "seed {seed}: {d}");
            }
        }
    }
}
