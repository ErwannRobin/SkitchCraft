//! Behavioural tests on small synthetic images.

use std::sync::atomic::AtomicBool;

use image::{Rgba, RgbaImage};
use sc_edit::{
    EditError, EditOp, EditOutput, FlipAxis, Point, Progress, Quad, Rect, RedEye,
    RemoveBackgroundMethod, apply, detect_document,
};

const BIG: u64 = 1 << 30;

fn run(img: &RgbaImage, op: &EditOp) -> Result<EditOutput, EditError> {
    run_limited(img, op, BIG)
}

fn run_limited(img: &RgbaImage, op: &EditOp, max_pixels: u64) -> Result<EditOutput, EditError> {
    let cancel = AtomicBool::new(false);
    let report = |_: f32, _: &str| {};
    apply(
        img,
        op,
        max_pixels,
        &Progress {
            report: &report,
            cancel: &cancel,
        },
    )
}

fn image_of(w: u32, h: u32, f: impl Fn(u32, u32) -> [u8; 4]) -> RgbaImage {
    RgbaImage::from_fn(w, h, |x, y| Rgba(f(x, y)))
}

/// Every pixel distinct so that any misplacement shows.
fn unique(w: u32, h: u32) -> RgbaImage {
    image_of(w, h, |x, y| [x as u8, y as u8, (x * 7 + y * 13) as u8, 255])
}

fn mean_abs_diff(a: &RgbaImage, b: &RgbaImage) -> f64 {
    assert_eq!(a.dimensions(), b.dimensions());
    let sum: u64 = a
        .as_raw()
        .iter()
        .zip(b.as_raw())
        .map(|(&p, &q)| u64::from(p.abs_diff(q)))
        .sum();
    sum as f64 / a.as_raw().len() as f64
}

fn rotate(img: &RgbaImage, q: u8) -> RgbaImage {
    run(img, &EditOp::Rotate { quarter_turns: q })
        .unwrap()
        .image
}

#[test]
fn rotate_is_exact_clockwise() {
    let img = unique(5, 3);
    let r = rotate(&img, 1);
    assert_eq!(r.dimensions(), (3, 5));
    // Clockwise: the top-left pixel ends up top-right, the bottom-left pixel top-left.
    assert_eq!(r.get_pixel(2, 0), img.get_pixel(0, 0));
    assert_eq!(r.get_pixel(0, 0), img.get_pixel(0, 2));
    assert_eq!(r.get_pixel(0, 4), img.get_pixel(4, 2));
    let r3 = rotate(&img, 3);
    assert_eq!(r3.get_pixel(0, 4), img.get_pixel(0, 0));
    assert_eq!(r3.get_pixel(2, 0), img.get_pixel(4, 2));
    assert_eq!(r3.get_pixel(0, 0), img.get_pixel(4, 0));
    let r2 = rotate(&img, 2);
    assert_eq!(r2.get_pixel(0, 0), img.get_pixel(4, 2));
}

#[test]
fn rotate_round_trips() {
    let img = unique(37, 21);
    assert!(rotate(&rotate(&img, 1), 3) == img);
    assert!(rotate(&rotate(&img, 2), 2) == img);
    let mut r = img.clone();
    for _ in 0..4 {
        r = rotate(&r, 1);
    }
    assert!(r == img);
    assert!(matches!(
        run(&img, &EditOp::Rotate { quarter_turns: 0 }),
        Err(EditError::Invalid(_))
    ));
}

#[test]
fn flip_is_exact_and_involutive() {
    let img = unique(9, 4);
    let h = run(
        &img,
        &EditOp::Flip {
            axis: FlipAxis::Horizontal,
        },
    )
    .unwrap()
    .image;
    assert_eq!(h.get_pixel(0, 1), img.get_pixel(8, 1));
    let v = run(
        &img,
        &EditOp::Flip {
            axis: FlipAxis::Vertical,
        },
    )
    .unwrap()
    .image;
    assert_eq!(v.get_pixel(3, 0), img.get_pixel(3, 3));
    for axis in [FlipAxis::Horizontal, FlipAxis::Vertical] {
        let twice = run(
            &run(&img, &EditOp::Flip { axis }).unwrap().image,
            &EditOp::Flip { axis },
        )
        .unwrap()
        .image;
        assert!(twice == img);
    }
}

#[test]
fn crop_snaps_outward_and_clips() {
    let img = unique(10, 8);
    let rect = |x, y, width, height| EditOp::Crop {
        rect: Rect {
            x,
            y,
            width,
            height,
        },
    };
    let c = run(&img, &rect(1.2, 0.5, 2.1, 1.0)).unwrap().image;
    assert_eq!(c.dimensions(), (3, 2)); // x 1..4, y 0..2
    assert_eq!(c.get_pixel(0, 0), img.get_pixel(1, 0));
    let clipped = run(&img, &rect(-5.0, 6.0, 100.0, 100.0)).unwrap().image;
    assert_eq!(clipped.dimensions(), (10, 2));
    assert_eq!(clipped.get_pixel(3, 1), img.get_pixel(3, 7));
    for empty in [
        rect(20.0, 0.0, 5.0, 5.0),
        rect(2.0, 2.0, 0.0, 3.0),
        rect(f64::NAN, 0.0, 1.0, 1.0),
    ] {
        assert!(matches!(run(&img, &empty), Err(EditError::Invalid(_))));
    }
}

/// Maps the unit square to the quad (TL, TR, BR, BL); mirrors the contract's homography.
fn unit_to_quad(q: &Quad, u: f64, v: f64) -> (f64, f64) {
    let [p0, p1, p2, p3] = *q;
    let sx = p0.x - p1.x + p2.x - p3.x;
    let sy = p0.y - p1.y + p2.y - p3.y;
    let (dx1, dy1, dx2, dy2) = (p1.x - p2.x, p1.y - p2.y, p3.x - p2.x, p3.y - p2.y);
    let den = dx1 * dy2 - dx2 * dy1;
    let g = (sx * dy2 - dx2 * sy) / den;
    let h = (dx1 * sy - sx * dy1) / den;
    let w = g * u + h * v + 1.0;
    (
        ((p1.x - p0.x + g * p1.x) * u + (p3.x - p0.x + h * p3.x) * v + p0.x) / w,
        ((p1.y - p0.y + g * p1.y) * u + (p3.y - p0.y + h * p3.y) * v + p0.y) / w,
    )
}

fn pt(x: f64, y: f64) -> Point {
    Point { x, y }
}

#[test]
fn perspective_unwarps_a_checkerboard() {
    let quad: Quad = [
        pt(60.0, 40.0),
        pt(330.0, 70.0),
        pt(350.0, 300.0),
        pt(40.0, 330.0),
    ];
    let (ow, oh) = (240u32, 200u32);
    let cell = |u: f64, v: f64| {
        let on = ((u * f64::from(ow) / 20.0) as u32 + (v * f64::from(oh) / 20.0) as u32)
            .is_multiple_of(2);
        if on {
            [230, 230, 230, 255]
        } else {
            [40, 40, 40, 255]
        }
    };
    // Render the warped photo by splatting an oversampled checkerboard through the homography.
    let mut photo = image_of(400, 380, |_, _| [128, 128, 128, 255]);
    let n = 1400;
    for j in 0..n {
        for i in 0..n {
            let (u, v) = (
                (f64::from(i) + 0.5) / f64::from(n),
                (f64::from(j) + 0.5) / f64::from(n),
            );
            let (x, y) = unit_to_quad(&quad, u, v);
            photo.put_pixel(x as u32, y as u32, Rgba(cell(u, v)));
        }
    }
    // The quad's own edge lengths decide the output size; build the expectation from that.
    let out = run(&photo, &EditOp::Perspective { quad }).unwrap().image;
    let (w, h) = out.dimensions();
    let expected = image_of(w, h, |x, y| {
        cell(
            (f64::from(x) + 0.5) / f64::from(w),
            (f64::from(y) + 0.5) / f64::from(h),
        )
    });
    // Ignore a 3 px frame (photo rasterisation) and compare luminance.
    let mut sum = 0u64;
    let mut count = 0u64;
    for y in 3..h - 3 {
        for x in 3..w - 3 {
            sum += u64::from(out.get_pixel(x, y)[0].abs_diff(expected.get_pixel(x, y)[0]));
            count += 1;
        }
    }
    let error = sum as f64 / count as f64;
    assert!(error < 14.0, "mean error {error}");
}

#[test]
fn perspective_rejects_bad_quads() {
    let img = unique(50, 50);
    let bowtie: Quad = [pt(0.0, 0.0), pt(40.0, 40.0), pt(40.0, 0.0), pt(0.0, 40.0)];
    let concave: Quad = [pt(0.0, 0.0), pt(40.0, 0.0), pt(10.0, 10.0), pt(0.0, 40.0)];
    let line: Quad = [pt(0.0, 0.0), pt(10.0, 0.0), pt(20.0, 0.0), pt(30.0, 0.0)];
    let nan: Quad = [
        pt(0.0, 0.0),
        pt(f64::NAN, 0.0),
        pt(40.0, 40.0),
        pt(0.0, 40.0),
    ];
    for quad in [bowtie, concave, line, nan] {
        assert!(matches!(
            run(&img, &EditOp::Perspective { quad }),
            Err(EditError::Invalid(_))
        ));
    }
}

fn quad_image(w: u32, h: u32, quad: &[(f64, f64); 4]) -> RgbaImage {
    let inside = |x: f64, y: f64| {
        let signs: Vec<bool> = (0..4)
            .map(|i| {
                let (a, b) = (quad[i], quad[(i + 1) % 4]);
                (b.0 - a.0) * (y - a.1) - (b.1 - a.1) * (x - a.0) >= 0.0
            })
            .collect();
        signs.iter().all(|&s| s) || signs.iter().all(|&s| !s)
    };
    image_of(w, h, |x, y| {
        if inside(f64::from(x) + 0.5, f64::from(y) + 0.5) {
            [225, 222, 215, 255]
        } else {
            [35, 38, 40, 255]
        }
    })
}

#[test]
fn detect_document_finds_a_bright_quad() {
    for (w, h, scale) in [(640u32, 480u32, 1.0), (3200, 2400, 5.0)] {
        let corners = [
            (100.0, 80.0),
            (520.0, 110.0),
            (490.0, 400.0),
            (130.0, 380.0),
        ]
        .map(|(x, y)| (x * scale, y * scale));
        let img = quad_image(w, h, &corners);
        let (quad, confidence) = detect_document(&img).expect("document found");
        let tolerance = 0.02 * f64::from(w.max(h));
        for (found, expected) in quad.iter().zip(corners) {
            assert!(
                (found.x - expected.0).abs() < tolerance
                    && (found.y - expected.1).abs() < tolerance,
                "{found:?} vs {expected:?}"
            );
        }
        assert!(confidence > 0.6, "confidence {confidence}");
    }
}

#[test]
fn detect_document_ignores_flat_and_small_things() {
    assert!(detect_document(&image_of(300, 200, |_, _| [90, 90, 90, 255])).is_none());
    let small = quad_image(
        400,
        400,
        &[(10.0, 10.0), (60.0, 10.0), (60.0, 60.0), (10.0, 60.0)],
    );
    assert!(detect_document(&small).is_none());
}

#[test]
fn red_eye_fixes_the_disc_and_nothing_else() {
    let skin = [205, 150, 130, 255];
    let red = [215, 30, 25, 255];
    let img = image_of(80, 60, |x, y| {
        let (dx, dy) = (f64::from(x) - 40.0, f64::from(y) - 30.0);
        let in_disc = dx * dx + dy * dy <= 49.0;
        let in_patch = (4..16).contains(&x) && (4..16).contains(&y);
        if in_disc || in_patch { red } else { skin }
    });
    let eye = RedEye {
        x: 40.0,
        y: 30.0,
        radius: 14.0,
    };
    let out = run(&img, &EditOp::RedEye { eyes: vec![eye] }).unwrap();
    assert!(out.notes.is_empty());
    let fixed = out.image.get_pixel(40, 30);
    assert!(
        i32::from(fixed[0]) - i32::from(fixed[1]).max(i32::from(fixed[2])) < 25,
        "{fixed:?}"
    );
    for (x, y, p) in img.enumerate_pixels() {
        let (dx, dy) = (f64::from(x) + 0.5 - 40.0, f64::from(y) + 0.5 - 30.0);
        if dx * dx + dy * dy > 14.0 * 14.0 {
            assert_eq!(
                out.image.get_pixel(x, y),
                p,
                "pixel {x},{y} outside the circle changed"
            );
        }
    }
    assert_eq!(out.image.get_pixel(8, 8), &Rgba(red));
}

#[test]
fn red_eye_reports_when_nothing_is_red() {
    let img = image_of(40, 40, |_, _| [205, 150, 130, 255]);
    let eye = RedEye {
        x: 20.0,
        y: 20.0,
        radius: 8.0,
    };
    let out = run(&img, &EditOp::RedEye { eyes: vec![eye] }).unwrap();
    assert!(out.image == img, "image changed");
    assert_eq!(out.notes, vec!["no red-eye found".to_string()]);
    assert!(matches!(
        run(
            &img,
            &EditOp::RedEye {
                eyes: vec![RedEye {
                    x: 1.0,
                    y: 1.0,
                    radius: -2.0
                }]
            }
        ),
        Err(EditError::Invalid(_))
    ));
}

#[test]
fn flat_background_removal_keeps_the_logo() {
    let img = image_of(100, 80, |x, y| {
        if (30..70).contains(&x) && (20..60).contains(&y) {
            [25, 30, 40, 255]
        } else {
            [252, 252, 252, 255]
        }
    });
    let op = EditOp::RemoveBackground {
        method: RemoveBackgroundMethod::Flat,
    };
    let out = run(&img, &op).unwrap();
    assert_eq!(out.image.get_pixel(2, 2)[3], 0);
    assert_eq!(out.image.get_pixel(50, 40)[3], 255);
    assert_eq!(out.image.get_pixel(97, 77)[3], 0);
    assert!(out.notes[0].contains("flat"), "{:?}", out.notes);
    assert!(out.notes.len() == 1, "no caveat expected: {:?}", out.notes);
    // RGB is untouched.
    assert_eq!(out.image.get_pixel(50, 40).0[..3], [25, 30, 40]);
}

#[test]
fn flat_removal_warns_about_odd_results() {
    let all_background = image_of(50, 50, |_, _| [250, 250, 250, 255]);
    let op = EditOp::RemoveBackground {
        method: RemoveBackgroundMethod::Flat,
    };
    let out = run(&all_background, &op).unwrap();
    assert!(
        out.notes.iter().any(|n| n.contains("Caveat")),
        "{:?}",
        out.notes
    );
    let gradient = image_of(60, 60, |x, y| [(x * 4) as u8, (y * 4) as u8, 128, 255]);
    let out = run(&gradient, &op).unwrap();
    assert!(
        out.notes.iter().any(|n| n.contains("not uniform")),
        "{:?}",
        out.notes
    );
}

#[test]
fn extend_of_a_solid_colour_keeps_the_colour() {
    let colour = [10, 200, 90, 255];
    let img = image_of(40, 30, |_, _| colour);
    let out = run(
        &img,
        &EditOp::Extend {
            left: 20,
            top: 10,
            right: 30,
            bottom: 5,
        },
    )
    .unwrap();
    assert_eq!(out.image.dimensions(), (90, 45));
    assert!(out.image.pixels().all(|p| p.0 == colour));
    assert!(out.notes[0].contains("content-aware") && out.notes[0].contains("not generative"));
}

#[test]
fn extend_keeps_original_pixels_and_is_deterministic() {
    let img = image_of(48, 40, |x, y| {
        [(x * 5) as u8, (y * 6) as u8, ((x ^ y) * 4) as u8, 255]
    });
    let op = EditOp::Extend {
        left: 12,
        top: 9,
        right: 7,
        bottom: 15,
    };
    let a = run(&img, &op).unwrap().image;
    assert!(a == run(&img, &op).unwrap().image);
    for (x, y, p) in img.enumerate_pixels() {
        assert_eq!(a.get_pixel(x + 12, y + 9), p);
    }
}

#[test]
fn extend_handles_transparency() {
    let img = image_of(32, 32, |x, _| {
        if x < 16 {
            [200, 40, 40, 255]
        } else {
            [0, 0, 0, 0]
        }
    });
    let out = run(
        &img,
        &EditOp::Extend {
            left: 8,
            top: 0,
            right: 8,
            bottom: 0,
        },
    )
    .unwrap()
    .image;
    assert_eq!(out.dimensions(), (48, 32));
    assert_eq!(out.get_pixel(8, 5), img.get_pixel(0, 5));
    assert_eq!(out.get_pixel(40, 5), img.get_pixel(32 - 1, 5));
}

#[test]
fn extend_continues_horizontal_stripes() {
    let stripe = |y: u32| {
        if (y / 4).is_multiple_of(2) {
            [220, 220, 220, 255]
        } else {
            [40, 40, 40, 255]
        }
    };
    let truth = image_of(96, 144, |_, y| stripe(y));
    let input = image_of(96, 64, |_, y| stripe(y + 40));
    let out = run(
        &input,
        &EditOp::Extend {
            left: 0,
            top: 40,
            right: 0,
            bottom: 40,
        },
    )
    .unwrap()
    .image;
    let error = mean_abs_diff(&out, &truth);
    assert!(error < 12.0, "mean error {error}");
    // Stripes also continue sideways.
    let side_truth = image_of(160, 64, |_, y| stripe(y));
    let side_in = image_of(96, 64, |_, y| stripe(y));
    let side = run(
        &side_in,
        &EditOp::Extend {
            left: 32,
            top: 0,
            right: 32,
            bottom: 0,
        },
    )
    .unwrap()
    .image;
    assert!(mean_abs_diff(&side, &side_truth) < 8.0);
}

#[test]
fn extend_validates_margins_and_limits() {
    let img = unique(20, 10);
    assert!(matches!(
        run(
            &img,
            &EditOp::Extend {
                left: 41,
                top: 0,
                right: 0,
                bottom: 0
            }
        ),
        Err(EditError::Invalid(_))
    ));
    assert!(matches!(
        run(
            &img,
            &EditOp::Extend {
                left: 0,
                top: 21,
                right: 0,
                bottom: 0
            }
        ),
        Err(EditError::Invalid(_))
    ));
    assert!(
        run(
            &img,
            &EditOp::Extend {
                left: 40,
                top: 20,
                right: 40,
                bottom: 20
            }
        )
        .is_ok()
    );
    assert!(matches!(
        run_limited(
            &img,
            &EditOp::Extend {
                left: 10,
                top: 0,
                right: 0,
                bottom: 0
            },
            299
        ),
        Err(EditError::TooLarge {
            width: 30,
            height: 10,
            max_pixels: 299
        })
    ));
}

#[test]
fn upscale_dimensions_and_mean_colour() {
    let img = image_of(24, 16, |x, y| [(x * 10) as u8, (y * 15) as u8, 100, 255]);
    let mean = |i: &RgbaImage| {
        let n = f64::from(i.width() * i.height());
        (0..3)
            .map(|c| i.pixels().map(|p| f64::from(p[c])).sum::<f64>() / n)
            .collect::<Vec<_>>()
    };
    for factor in [2u32, 4] {
        let out = run(&img, &EditOp::Upscale { factor }).unwrap();
        assert_eq!(out.image.dimensions(), (24 * factor, 16 * factor));
        assert!(out.notes[0].contains("Lanczos (not ML)"));
        for (a, b) in mean(&img).iter().zip(mean(&out.image)) {
            assert!((a - b).abs() < 3.0, "{a} vs {b}");
        }
        assert!(out.image.pixels().all(|p| p[3] == 255));
    }
    assert!(matches!(
        run(&img, &EditOp::Upscale { factor: 3 }),
        Err(EditError::Invalid(_))
    ));
}

#[test]
fn upscale_does_not_bleed_colour_from_transparent_pixels() {
    let img = image_of(8, 8, |x, _| {
        if x < 4 {
            [255, 0, 0, 255]
        } else {
            [0, 255, 0, 0]
        }
    });
    let out = run(&img, &EditOp::Upscale { factor: 2 }).unwrap().image;
    for p in out.pixels().filter(|p| p[3] > 0) {
        assert!(p[1] < 12, "green leaked into a visible pixel: {p:?}");
    }
}

#[test]
fn cancelled_before_start() {
    let img = unique(30, 30);
    let cancel = AtomicBool::new(true);
    let report = |_: f32, _: &str| {};
    let progress = Progress {
        report: &report,
        cancel: &cancel,
    };
    for op in [
        EditOp::Upscale { factor: 2 },
        EditOp::Extend {
            left: 10,
            top: 10,
            right: 10,
            bottom: 10,
        },
        EditOp::RemoveBackground {
            method: RemoveBackgroundMethod::Flat,
        },
        EditOp::Rotate { quarter_turns: 1 },
    ] {
        assert!(
            matches!(apply(&img, &op, BIG, &progress), Err(EditError::Cancelled)),
            "{op:?}"
        );
    }
}

#[test]
fn cancelled_during_extend() {
    let img = unique(200, 200);
    let cancel = AtomicBool::new(false);
    let report = |_: f32, _: &str| cancel.store(true, std::sync::atomic::Ordering::Relaxed);
    let progress = Progress {
        report: &report,
        cancel: &cancel,
    };
    let op = EditOp::Extend {
        left: 200,
        top: 200,
        right: 200,
        bottom: 200,
    };
    assert!(matches!(
        apply(&img, &op, BIG, &progress),
        Err(EditError::Cancelled)
    ));
}

#[test]
fn too_large_is_reported_before_allocating() {
    let img = unique(30, 30);
    let ops = [
        EditOp::Upscale { factor: 2 },
        EditOp::Rotate { quarter_turns: 1 },
        EditOp::Flip {
            axis: FlipAxis::Vertical,
        },
        EditOp::Crop {
            rect: Rect {
                x: 0.0,
                y: 0.0,
                width: 30.0,
                height: 30.0,
            },
        },
        EditOp::Perspective {
            quad: [pt(0.0, 0.0), pt(29.0, 0.0), pt(29.0, 29.0), pt(0.0, 29.0)],
        },
        EditOp::RemoveBackground {
            method: RemoveBackgroundMethod::Flat,
        },
    ];
    for op in ops {
        assert!(
            matches!(run_limited(&img, &op, 100), Err(EditError::TooLarge { .. })),
            "{op:?}"
        );
    }
    // A quad with absurd edge lengths must not overflow either.
    let huge = EditOp::Perspective {
        quad: [pt(0.0, 0.0), pt(1e15, 0.0), pt(1e15, 1e15), pt(0.0, 1e15)],
    };
    assert!(matches!(run(&img, &huge), Err(EditError::TooLarge { .. })));
}

#[test]
fn edit_op_json_matches_the_typescript_shape() {
    let json = |op: &EditOp| serde_json::to_value(op).unwrap();
    assert_eq!(
        json(&EditOp::Rotate { quarter_turns: 1 }),
        serde_json::json!({"op": "rotate", "quarterTurns": 1})
    );
    assert_eq!(
        json(&EditOp::RemoveBackground {
            method: RemoveBackgroundMethod::Auto
        }),
        serde_json::json!({"op": "removeBackground", "method": "auto"})
    );
    assert_eq!(
        json(&EditOp::RedEye {
            eyes: vec![RedEye {
                x: 1.0,
                y: 2.0,
                radius: 3.0
            }]
        }),
        serde_json::json!({"op": "redEye", "eyes": [{"x": 1.0, "y": 2.0, "radius": 3.0}]})
    );
    assert_eq!(
        json(&EditOp::Flip {
            axis: FlipAxis::Horizontal
        }),
        serde_json::json!({"op": "flip", "axis": "horizontal"})
    );
    let parsed: EditOp =
        serde_json::from_str(r#"{"op":"extend","left":1,"top":2,"right":3,"bottom":4}"#).unwrap();
    assert_eq!(
        parsed,
        EditOp::Extend {
            left: 1,
            top: 2,
            right: 3,
            bottom: 4
        }
    );
    let quad: EditOp = serde_json::from_str(
        r#"{"op":"perspective","quad":[{"x":0,"y":0},{"x":1,"y":0},{"x":1,"y":1},{"x":0,"y":1}]}"#,
    )
    .unwrap();
    assert!(matches!(quad, EditOp::Perspective { .. }));
}

#[test]
fn red_eye_caps_circle_count_and_survives_huge_values() {
    let img = image_of(40, 40, |_, _| [205, 150, 130, 255]);
    let eye = |x, y, radius| RedEye { x, y, radius };
    let many = vec![eye(5.0, 5.0, 3.0); 65];
    assert!(matches!(
        run(&img, &EditOp::RedEye { eyes: many }),
        Err(EditError::Invalid(_))
    ));
    let ok = vec![eye(5.0, 5.0, 3.0); 64];
    assert!(run(&img, &EditOp::RedEye { eyes: ok }).is_ok());
    for probe in [
        eye(1e300, 1e300, 1e300),
        eye(-1e300, 5.0, 3.0),
        eye(20.0, 20.0, 1e300),
        eye(f64::MAX, f64::MAX, f64::MAX),
    ] {
        let out = run(&img, &EditOp::RedEye { eyes: vec![probe] }).unwrap();
        assert!(out.image == img);
    }
    // A giant circle still fixes the red inside the image.
    let red = image_of(40, 40, |x, _| {
        if x < 20 {
            [215, 30, 25, 255]
        } else {
            [205, 150, 130, 255]
        }
    });
    let out = run(
        &red,
        &EditOp::RedEye {
            eyes: vec![eye(10.0, 20.0, 1e300)],
        },
    )
    .unwrap();
    assert!(out.image.get_pixel(10, 20)[0] < 100);
}

#[test]
fn crop_normalises_negative_extents() {
    let img = unique(10, 8);
    let crop = |x, y, width, height| {
        run(
            &img,
            &EditOp::Crop {
                rect: Rect {
                    x,
                    y,
                    width,
                    height,
                },
            },
        )
    };
    let forward = crop(2.2, 1.0, 3.0, 2.5).unwrap().image;
    let backward = crop(5.2, 3.5, -3.0, -2.5).unwrap().image;
    assert!(forward == backward);
    assert!(matches!(
        crop(5.0, 5.0, -0.0, 3.0),
        Err(EditError::Invalid(_))
    ));
}

#[test]
fn extend_has_its_own_output_cap() {
    let img = image_of(4000, 4000, |_, _| [1, 2, 3, 255]);
    let op = EditOp::Extend {
        left: 8000,
        top: 0,
        right: 8000,
        bottom: 0,
    };
    assert!(matches!(
        run(&img, &op),
        Err(EditError::TooLarge {
            max_pixels: 64_000_000,
            ..
        })
    ));
}

#[test]
fn upscale_rejects_extreme_aspect_ratios() {
    let img = image_of(40_000, 1, |_, _| [9, 9, 9, 255]);
    assert!(matches!(
        run(&img, &EditOp::Upscale { factor: 2 }),
        Err(EditError::TooLarge {
            width: 80_000,
            height: 2,
            ..
        })
    ));
}
