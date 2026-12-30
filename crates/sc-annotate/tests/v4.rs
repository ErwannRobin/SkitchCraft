//! UI v4: round pixelation, new stamp symbols, smooth arc arrows.

use sc_annotate::{
    Annotation, Color, FontSet, Point, Rect, RedactionMethod, RedactionShape, StampSymbol,
    arrow_outline, render,
};

fn gradient(w: u32, h: u32) -> Vec<u8> {
    let mut b = vec![0u8; (w * h * 4) as usize];
    for y in 0..h {
        for x in 0..w {
            let i = ((y * w + x) * 4) as usize;
            b[i..i + 4].copy_from_slice(&[(x * 3) as u8, (y * 3) as u8, 90, 255]);
        }
    }
    b
}

fn px(b: &[u8], w: u32, x: u32, y: u32) -> [u8; 4] {
    let i = ((y * w + x) * 4) as usize;
    [b[i], b[i + 1], b[i + 2], b[i + 3]]
}

#[test]
fn round_pixelate_leaves_the_corners_alone() {
    let (w, h) = (80u32, 80u32);
    let orig = gradient(w, h);
    let mut b = orig.clone();
    let a = [Annotation::Redaction {
        id: "r".into(),
        bounds: Rect {
            x: 0.0,
            y: 0.0,
            width: 80.0,
            height: 80.0,
        },
        method: RedactionMethod::Pixelate,
        shape: RedactionShape::Ellipse,
    }];
    let report = render(w, h, &mut b, &a, &FontSet::empty()).unwrap();
    assert!(report.redactions_verified);
    // corners are outside the inscribed ellipse
    for (x, y) in [(0, 0), (79, 0), (0, 79), (79, 79)] {
        assert_eq!(px(&b, w, x, y), px(&orig, w, x, y), "corner {x},{y}");
    }
    // inside, whole blocks share one color
    assert_eq!(px(&b, w, 40, 40), px(&b, w, 41, 41));
    assert_ne!(b, orig);
}

#[test]
fn blur_is_smooth_and_holds_no_more_than_the_blocks() {
    // black and white stripes, one pixel each: every block has the same mean, so nothing of them is left
    let (w, h) = (96u32, 48u32);
    let stripes: Vec<u8> = (0..w * h)
        .flat_map(|i| [[0, 0, 0, 255], [255, 255, 255, 255]][(i % w % 2) as usize])
        .collect();
    let blur = |src: &[u8], shape| {
        let mut b = src.to_vec();
        let a = [Annotation::Redaction {
            id: "b".into(),
            bounds: Rect {
                x: 0.0,
                y: 0.0,
                width: w as f64,
                height: h as f64,
            },
            method: RedactionMethod::Blur,
            shape,
        }];
        render(w, h, &mut b, &a, &FontSet::empty()).unwrap();
        b
    };
    let b = blur(&stripes, RedactionShape::Rect);
    assert!(b.chunks(4).all(|p| p == [128, 128, 128, 255]));
    // a hard edge in the middle becomes a ramp: no step larger than a few levels, from one color to the other
    let edge: Vec<u8> = (0..w * h)
        .flat_map(|i| {
            [if i % w < w / 2 { 0 } else { 240 }; 3]
                .into_iter()
                .chain([255])
        })
        .collect();
    let b = blur(&edge, RedactionShape::Rect);
    let row: Vec<i32> = (0..w).map(|x| px(&b, w, x, 20)[0] as i32).collect();
    assert_eq!((row[0], row[95]), (0, 240));
    assert!(
        row.windows(2).all(|p| (0..=24).contains(&(p[1] - p[0]))),
        "{row:?}"
    );
    // the values app/src/annotate/pixelate.test.ts expects too
    assert_eq!(
        [row[36], row[44], row[47], row[48], row[51], row[59]],
        [0, 48, 109, 131, 192, 240]
    );
    // round: the corners stay
    let b = blur(&edge, RedactionShape::Ellipse);
    assert_eq!(px(&b, w, 95, 0), px(&edge, w, 95, 0));
    assert_eq!(px(&b, w, 47, 24)[0] as i32, row[47]);
}

#[test]
fn new_stamp_symbols_draw() {
    for symbol in [
        StampSymbol::Flag,
        StampSymbol::Lock,
        StampSymbol::Pause,
        StampSymbol::Info,
    ] {
        let (w, h) = (60u32, 60u32);
        let mut b = vec![255u8; (w * h * 4) as usize];
        let a = [Annotation::Stamp {
            draft: None,
            id: "s".into(),
            position: Point { x: 30.0, y: 30.0 },
            symbol,
            icon: None,
            color: Color {
                r: 10,
                g: 132,
                b: 255,
                a: 255,
            },
            radius: 20.0,
            label: None,
            rotation: 0.0,
            outline: Color {
                r: 255,
                g: 255,
                b: 255,
                a: 255,
            },
        }];
        render(w, h, &mut b, &a, &FontSet::empty()).unwrap();
        assert_ne!(
            px(&b, w, 30, 12),
            [255, 255, 255, 255],
            "{symbol:?} disc missing"
        );
    }
}

#[test]
fn extreme_bends_stay_smooth() {
    // A far bend point: consecutive outline edges never turn by more than ~100 degrees along the shaft.
    let o = arrow_outline(
        Point { x: 0.0, y: 0.0 },
        Point { x: 100.0, y: 0.0 },
        Some(Point { x: 50.0, y: 400.0 }),
        None,
        6.0,
    )
    .unwrap();
    for k in 1..32 {
        let (a, b, c) = (o[k - 1], o[k], o[k + 1]);
        let (u, v) = ((b.x - a.x, b.y - a.y), (c.x - b.x, c.y - b.y));
        let cos = (u.0 * v.0 + u.1 * v.1) / (u.0.hypot(u.1) * v.0.hypot(v.1));
        assert!(cos > 0.9, "kink at {k}: cos {cos}");
    }
}

fn erase(bounds: Rect, round: bool) -> Annotation {
    Annotation::Redaction {
        id: "e".into(),
        bounds,
        method: RedactionMethod::Erase,
        shape: if round {
            RedactionShape::Ellipse
        } else {
            RedactionShape::Rect
        },
    }
}

#[test]
fn erase_blends_the_surroundings_and_hides_the_content() {
    // left half red, right half blue, a white "secret" in the middle
    let (w, h) = (60u32, 40u32);
    let mut b = vec![0u8; (w * h * 4) as usize];
    for y in 0..h {
        for x in 0..w {
            let i = ((y * w + x) * 4) as usize;
            let c = if (20..40).contains(&x) && (10..30).contains(&y) {
                [255, 255, 255, 255]
            } else if x < 30 {
                [200, 0, 0, 255]
            } else {
                [0, 0, 200, 255]
            };
            b[i..i + 4].copy_from_slice(&c);
        }
    }
    let bounds = Rect {
        x: 20.0,
        y: 10.0,
        width: 20.0,
        height: 20.0,
    };
    render(w, h, &mut b, &[erase(bounds, false)], &FontSet::empty()).unwrap();
    for y in 10..30 {
        for x in 20..40 {
            assert_ne!(
                px(&b, w, x, y),
                [255, 255, 255, 255],
                "secret left at {x},{y}"
            );
        }
    }
    // a gradient: reddish on the left of the area, bluish on the right
    let (l, r) = (px(&b, w, 21, 20), px(&b, w, 38, 20));
    assert!(l[0] > l[2] && r[2] > r[0], "{l:?} {r:?}");
}

#[test]
fn erase_at_the_image_edge_never_reads_the_hidden_pixels() {
    let (w, h) = (30u32, 30u32);
    let mut b = vec![0u8; (w * h * 4) as usize];
    for y in 0..h {
        for x in 0..w {
            let i = ((y * w + x) * 4) as usize;
            // the content is the disc the round area covers (pixel centers in the ellipse); its box corners stay visible
            let (dx, dy) = ((x as f64 + 0.5 - 5.0) / 5.0, (y as f64 + 0.5 - 5.0) / 5.0);
            b[i..i + 4].copy_from_slice(if dx * dx + dy * dy <= 1.0 {
                &[255, 255, 255, 255]
            } else {
                &[0, 120, 0, 255]
            });
        }
    }
    render(
        w,
        h,
        &mut b,
        &[erase(
            Rect {
                x: 0.0,
                y: 0.0,
                width: 10.0,
                height: 10.0,
            },
            true,
        )],
        &FontSet::empty(),
    )
    .unwrap();
    // center of the round area takes the green around it, not the white inside
    assert_eq!(px(&b, w, 5, 5)[0], 0);
}

#[test]
fn erase_has_no_edge() {
    // a horizontal ramp: every pixel just inside the area matches the one just outside it
    let (w, h) = (80u32, 60u32);
    let mut b = vec![0u8; (w * h * 4) as usize];
    for y in 0..h {
        for x in 0..w {
            let i = ((y * w + x) * 4) as usize;
            let v = (x * 3) as u8;
            b[i..i + 4].copy_from_slice(&[v, 100, 255 - v, 255]);
        }
    }
    let before = b.clone();
    let bounds = Rect {
        x: 20.0,
        y: 15.0,
        width: 40.0,
        height: 30.0,
    };
    render(w, h, &mut b, &[erase(bounds, false)], &FontSet::empty()).unwrap();
    let close = |a: [u8; 4], c: [u8; 4]| (0..4).all(|k| (a[k] as i32 - c[k] as i32).abs() <= 6);
    for y in 15..45 {
        assert!(
            close(px(&b, w, 20, y), px(&before, w, 19, y)),
            "left edge at {y}"
        );
        assert!(
            close(px(&b, w, 59, y), px(&before, w, 60, y)),
            "right edge at {y}"
        );
    }
    for x in 20..60 {
        assert!(
            close(px(&b, w, x, 15), px(&before, w, x, 14)),
            "top edge at {x}"
        );
        assert!(
            close(px(&b, w, x, 44), px(&before, w, x, 45)),
            "bottom edge at {x}"
        );
    }
}

#[test]
fn round_erase_blends_from_its_edge_to_the_center() {
    // red above, blue below: the round area goes from red at its top to blue at its bottom, their mean in the middle
    let (w, h) = (60u32, 60u32);
    let mut b = vec![0u8; (w * h * 4) as usize];
    for y in 0..h {
        for x in 0..w {
            let i = ((y * w + x) * 4) as usize;
            b[i..i + 4].copy_from_slice(if y < 30 {
                &[200, 0, 0, 255]
            } else {
                &[0, 0, 200, 255]
            });
        }
    }
    let bounds = Rect {
        x: 10.0,
        y: 10.0,
        width: 40.0,
        height: 40.0,
    };
    render(w, h, &mut b, &[erase(bounds, true)], &FontSet::empty()).unwrap();
    let (top, mid, bottom) = (px(&b, w, 30, 11), px(&b, w, 30, 30), px(&b, w, 30, 48));
    assert!(top[0] > 180 && top[2] < 20, "{top:?}");
    assert!(bottom[2] > 180 && bottom[0] < 20, "{bottom:?}");
    assert!((mid[0] as i32 - mid[2] as i32).abs() < 30, "{mid:?}");
    // outside the ellipse (a corner of its box) nothing changes
    assert_eq!(px(&b, w, 11, 11), [200, 0, 0, 255]);
}
