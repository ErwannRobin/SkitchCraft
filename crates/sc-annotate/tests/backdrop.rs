//! The backdrop: geometry shared with the TypeScript side, and the pixels of the result.

use sc_annotate::{
    Backdrop, BackdropFill, BackdropGeometry, Color, PictureBox, apply_backdrop,
    apply_backdrop_around, backdrop_layer, backdrop_layer_around, round_corners, round_corners_in,
};

const WHITE: Color = Color {
    r: 255,
    g: 255,
    b: 255,
    a: 255,
};
const BLUE: Color = Color {
    r: 20,
    g: 40,
    b: 200,
    a: 255,
};

fn solid(color: Color, padding: f64, radius: f64, shadow: f64) -> Backdrop {
    Backdrop {
        fill: BackdropFill::Color { color },
        padding,
        radius,
        shadow,
    }
}

/// A picture of one colour.
fn picture(w: u32, h: u32, c: [u8; 4]) -> Vec<u8> {
    c.repeat((w * h) as usize)
}

fn px(b: &[u8], w: u32, x: u32, y: u32) -> [u8; 4] {
    let i = ((y * w + x) * 4) as usize;
    [b[i], b[i + 1], b[i + 2], b[i + 3]]
}

#[derive(serde::Deserialize)]
struct Case {
    backdrop: Backdrop,
    width: u32,
    height: u32,
    geometry: BackdropGeometry,
    /// The transparent margins annotations grew around the picture, and the layout expected with them.
    margins: Option<Margins>,
    layout: Option<Placed>,
}

#[derive(serde::Deserialize)]
struct Margins {
    left: u32,
    top: u32,
    right: u32,
    bottom: u32,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct Placed {
    width: u32,
    height: u32,
    picture_x: u32,
    picture_y: u32,
}

#[test]
fn geometry_matches_the_shared_fixture() {
    // the same file is read by app/src/backdrop/backdrop.test.ts
    let cases: Vec<Case> =
        serde_json::from_str(include_str!("fixtures/backdrop_geometry.json")).unwrap();
    assert!(cases.len() >= 6);
    let mut grown = 0;
    for c in cases {
        let g = c.backdrop.geometry(c.width, c.height);
        let e = c.geometry;
        assert_eq!(
            (g.pad, g.width, g.height),
            (e.pad, e.width, e.height),
            "{:?} on {}x{}",
            c.backdrop,
            c.width,
            c.height
        );
        for (got, want) in [
            (g.radius, e.radius),
            (g.shadow_blur, e.shadow_blur),
            (g.shadow_offset_y, e.shadow_offset_y),
            (g.shadow_opacity, e.shadow_opacity),
        ] {
            assert!((got - want).abs() < 1e-9, "{g:?} is not {e:?}");
        }
        // a canvas grown by annotations: the lengths stay the picture's, the padding goes around the grown canvas
        if let (Some(m), Some(want)) = (c.margins, c.layout) {
            grown += 1;
            let l = c.backdrop.layout(
                c.width + m.left + m.right,
                c.height + m.top + m.bottom,
                PictureBox {
                    x: m.left,
                    y: m.top,
                    width: c.width,
                    height: c.height,
                },
            );
            assert_eq!(l.geometry, g);
            assert_eq!(
                (l.width, l.height, l.picture.x, l.picture.y),
                (want.width, want.height, want.picture_x, want.picture_y)
            );
            assert_eq!((l.picture.width, l.picture.height), (c.width, c.height));
        } else {
            let l = c
                .backdrop
                .layout(c.width, c.height, PictureBox::whole(c.width, c.height));
            assert_eq!(
                (l.width, l.height, l.picture.x, l.picture.y),
                (g.width, g.height, g.pad, g.pad)
            );
        }
    }
    assert!(grown >= 3);
}

#[test]
fn annotations_past_the_picture_lie_on_the_backdrop_and_the_corners_stay_the_pictures() {
    // a 60 x 40 picture in a raster grown by 30 px on the right, where an annotation (green) passes the edge
    let (pw, ph, grow) = (60u32, 40u32, 30u32);
    let (w, h) = (pw + grow, ph);
    let (red, green) = ([200u8, 10, 10, 255], [0u8, 200, 0, 255]);
    let mut raster = vec![0u8; (w * h * 4) as usize];
    for y in 0..h {
        for x in 0..w {
            let c = if (10..20).contains(&y) && x >= 50 {
                green
            } else if x < pw {
                red
            } else {
                [0; 4]
            };
            raster[((y * w + x) * 4) as usize..][..4].copy_from_slice(&c);
        }
    }
    // the corner of the grown raster is covered too: the annotation there must not be cut
    for x in pw..w {
        raster[(x * 4) as usize..][..4].copy_from_slice(&green);
    }
    let picture = PictureBox {
        x: 0,
        y: 0,
        width: pw,
        height: ph,
    };
    let b = solid(BLUE, 25.0, 25.0, 0.0);
    let g = b.geometry(pw, ph);
    assert_eq!((g.pad, g.radius), (10, 10.0));
    let (ow, oh, out) = apply_backdrop_around(&b, w, h, &raster, picture).unwrap();
    assert_eq!((ow, oh), (w + 20, h + 20));
    let blue = [20, 40, 200, 255];
    // the picture's four corners are rounded, though the right ones are inside the raster
    for (x, y) in [(0, 0), (pw - 1, 0), (0, ph - 1), (pw - 1, ph - 1)] {
        assert_eq!(px(&out, ow, 10 + x, 10 + y), blue, "corner {x},{y}");
    }
    assert_eq!(px(&out, ow, 10 + pw / 2, 10), red);
    // the annotation: on the picture, across its edge and on the backdrop, to the raster's last column and corner
    for x in [55, pw - 1, pw, w - 1] {
        assert_eq!(px(&out, ow, 10 + x, 10 + 15), green, "annotation at {x}");
    }
    assert_eq!(px(&out, ow, 10 + w - 1, 10), green, "the raster's corner");
    assert_eq!(px(&out, ow, 10 + w, 10 + 15), blue);
    assert_eq!(px(&out, ow, 10 + pw + 5, 10 + 30), blue, "empty margin");

    // the shadow follows the picture: right under it, not under the empty margin
    let shade = solid(WHITE, 25.0, 0.0, 100.0);
    let (ow, _, out) = apply_backdrop_around(&shade, w, h, &raster, picture).unwrap();
    assert!(px(&out, ow, 10 + pw / 2, 10 + ph + 1)[0] < 200);
    assert_eq!(px(&out, ow, 10 + w - 3, 10 + ph + 1), [255; 4]);
    // and it lies under the annotation, which is drawn over it
    assert!(px(&out, ow, 10 + pw, 10 + 30)[0] < 250);
    assert_eq!(px(&out, ow, 10 + pw, 10 + 15), green);

    // the layers of a layered export: the same cut, and they flatten to the flat result
    let look = solid(BLUE, 25.0, 25.0, 80.0);
    let (ow, oh, flat) = apply_backdrop_around(&look, w, h, &raster, picture).unwrap();
    let (lw, lh, mut under) = backdrop_layer_around(&look, w, h, picture).unwrap();
    assert_eq!((lw, lh), (ow, oh));
    let mut top = raster.clone();
    round_corners_in(&look, w, h, &mut top, picture).unwrap();
    assert_eq!(px(&top, w, pw - 1, 0)[3], 0, "the picture's corner is cut");
    assert_eq!(px(&top, w, w - 1, 0), green, "the raster's is not");
    for y in 0..h {
        for x in 0..w {
            let s = px(&top, w, x, y);
            let i = (((y + 10) * ow + x + 10) * 4) as usize;
            let a = f64::from(s[3]) / 255.0;
            for c in 0..3 {
                under[i + c] =
                    (f64::from(s[c]) * a + f64::from(under[i + c]) * (1.0 - a)).round() as u8;
            }
        }
    }
    for (i, (a, b)) in flat.iter().zip(&under).enumerate() {
        assert!(
            (i32::from(*a) - i32::from(*b)).abs() <= 2,
            "byte {i}: {a} / {b}"
        );
    }
    // a box that is not in the raster counts as the whole raster
    let off = PictureBox {
        x: w,
        y: 0,
        width: 5,
        height: 5,
    };
    assert_eq!(
        apply_backdrop_around(&b, w, h, &raster, off).unwrap(),
        apply_backdrop(&b, w, h, &raster).unwrap()
    );
}

#[test]
fn tiny_pictures_get_a_backdrop_too() {
    let red = [200u8, 10, 10, 255];
    // one pixel, everything at its maximum: 1 px of padding (half the side, rounded), the pixel kept
    let most = solid(BLUE, 50.0, 50.0, 100.0);
    let (ow, oh, out) = apply_backdrop(&most, 1, 1, &red).unwrap();
    assert_eq!((ow, oh), (3, 3));
    assert_eq!(px(&out, ow, 1, 1), red);
    assert_eq!(px(&out, ow, 0, 0), [20, 40, 200, 255]);
    let (lw, lh, layer) = backdrop_layer(&most, 1, 1).unwrap();
    assert_eq!((lw, lh, layer.len()), (3, 3, 36));
    let mut one = red;
    round_corners(&most, 1, 1, &mut one).unwrap();
    assert_eq!(one, red);
    // a few pixels, every size and look: the right size, and no pixel of the backdrop is left unpainted
    for (w, h) in [(1u32, 1u32), (2, 1), (1, 2), (2, 2), (3, 2), (2, 5), (4, 4)] {
        for b in [
            most,
            solid(BLUE, 0.0, 50.0, 100.0),
            solid(BLUE, 30.0, 0.0, 0.0),
            solid(BLUE, 12.5, 25.0, 40.0),
        ] {
            let g = b.geometry(w, h);
            let (ow, oh, out) = apply_backdrop(&b, w, h, &picture(w, h, red)).unwrap();
            assert_eq!((ow, oh), (w + 2 * g.pad, h + 2 * g.pad), "{w}x{h}");
            assert_eq!(out.len(), (ow * oh * 4) as usize);
            assert!(
                out.as_chunks::<4>().0.iter().all(|p| p[3] == 255),
                "{w}x{h} {b:?}: an opaque picture on an opaque backdrop is opaque"
            );
        }
    }
}

#[test]
fn a_shadow_without_padding_shows_only_in_the_rounded_corners() {
    let (w, h) = (80u32, 60u32);
    let pic = picture(w, h, [250, 250, 250, 255]);
    // square corners: the shadow has nowhere to show, the result is the picture
    let (ow, oh, out) = apply_backdrop(&solid(WHITE, 0.0, 0.0, 100.0), w, h, &pic).unwrap();
    assert_eq!((ow, oh), (w, h));
    assert_eq!(out, pic);
    // rounded corners: the size is the picture's, the backdrop in the corners is darkened by the shadow, more at the
    // bottom (the shadow is moved down)
    let b = solid(WHITE, 0.0, 20.0, 100.0);
    let (ow, oh, out) = apply_backdrop(&b, w, h, &pic).unwrap();
    assert_eq!((ow, oh), (w, h));
    assert_eq!(px(&out, ow, w / 2, h / 2), [250, 250, 250, 255]);
    assert_eq!(px(&out, ow, w / 2, 0), [250, 250, 250, 255]);
    let (top, bottom) = (px(&out, ow, 0, 0), px(&out, ow, 0, h - 1));
    assert!(top[0] < 255 && bottom[0] < top[0], "{top:?} / {bottom:?}");
    assert_eq!((top[3], bottom[3]), (255, 255));
}

#[test]
fn the_largest_radius_makes_a_disc_or_a_pill() {
    let yellow = [250u8, 250, 0, 255];
    let blue = [20u8, 40, 200, 255];
    // a square: a disc
    let b = solid(BLUE, 0.0, 50.0, 0.0);
    let (ow, _, out) = apply_backdrop(&b, 100, 100, &picture(100, 100, yellow)).unwrap();
    for (x, y) in [(50, 1), (1, 50), (98, 50), (50, 98), (50, 50), (20, 20)] {
        assert_eq!(px(&out, ow, x, y), yellow, "in the disc: {x},{y}");
    }
    for (x, y) in [(0, 0), (99, 0), (0, 99), (99, 99), (10, 10), (13, 13)] {
        assert_eq!(px(&out, ow, x, y), blue, "outside the disc: {x},{y}");
    }
    // a radius past the maximum is the maximum
    let (_, _, same) = apply_backdrop(
        &solid(BLUE, 0.0, 400.0, 0.0),
        100,
        100,
        &picture(100, 100, yellow),
    )
    .unwrap();
    assert_eq!(same, out);
    // wider than tall: a pill, its radius half the height
    let (ow, _, out) = apply_backdrop(&b, 200, 40, &picture(200, 40, yellow)).unwrap();
    assert_eq!(px(&out, ow, 0, 0), blue);
    assert_eq!(px(&out, ow, 4, 4), blue);
    assert_eq!(px(&out, ow, 1, 20), yellow);
    assert_eq!(px(&out, ow, 21, 0), yellow);
    assert_eq!(px(&out, ow, 199, 39), blue);
    // the layer cut alone gives the same disc
    let mut layer = picture(100, 100, yellow);
    round_corners(&b, 100, 100, &mut layer).unwrap();
    assert_eq!(px(&layer, 100, 0, 0)[3], 0);
    assert_eq!(px(&layer, 100, 13, 13)[3], 0);
    assert_eq!(px(&layer, 100, 20, 20)[3], 255);
    assert_eq!(px(&layer, 100, 50, 1)[3], 255);
}

#[test]
fn a_very_long_picture_is_sized_on_its_shorter_side() {
    let red = [200u8, 10, 10, 255];
    for (w, h) in [(2000u32, 3u32), (3, 2000), (5000, 1)] {
        let b = solid(BLUE, 50.0, 50.0, 100.0);
        let g = b.geometry(w, h);
        let side = w.min(h);
        // half the shorter side, rounded half up: 2 px for 3, 1 px for 1
        assert_eq!(g.pad, side.div_ceil(2), "{w}x{h}");
        assert!(g.shadow_blur <= 0.12 * f64::from(side) + 1e-9);
        let (ow, oh, out) = apply_backdrop(&b, w, h, &picture(w, h, red)).unwrap();
        assert_eq!((ow, oh), (w + 2 * g.pad, h + 2 * g.pad));
        assert_eq!(px(&out, ow, ow / 2, oh / 2), red);
        assert_eq!(px(&out, ow, 0, 0), [20, 40, 200, 255]);
        assert_eq!(px(&out, ow, ow - 1, oh - 1), [20, 40, 200, 255]);
        // the long sides keep the picture's pixels up to the edge, away from the rounded ends
        if w > h {
            assert_eq!(px(&out, ow, ow / 2, g.pad), red);
            assert_eq!(px(&out, ow, ow / 2, g.pad + h - 1), red);
        } else {
            assert_eq!(px(&out, ow, g.pad, oh / 2), red);
            assert_eq!(px(&out, ow, g.pad + w - 1, oh / 2), red);
        }
    }
}

#[test]
fn a_retina_capture_gets_twice_the_pixels_of_the_same_picture_at_1x() {
    let b = solid(WHITE, 8.0, 2.0, 50.0);
    let (one, two) = (b.geometry(1440, 900), b.geometry(2880, 1800));
    assert_eq!(two.pad, 2 * one.pad);
    assert_eq!(two.radius, 2.0 * one.radius);
    assert_eq!(two.shadow_blur, 2.0 * one.shadow_blur);
    assert_eq!(two.shadow_offset_y, 2.0 * one.shadow_offset_y);
    assert_eq!(two.shadow_opacity, one.shadow_opacity);
}

#[test]
fn the_result_is_the_picture_plus_the_padding_on_every_side() {
    let (w, h) = (60u32, 40u32);
    let b = solid(BLUE, 25.0, 0.0, 0.0);
    let (ow, oh, out) = apply_backdrop(&b, w, h, &picture(w, h, [200, 10, 10, 255])).unwrap();
    // 25 % of the shorter side (40) = 10 px
    assert_eq!((ow, oh), (w + 20, h + 20));
    assert_eq!(out.len(), (ow * oh * 4) as usize);
    // the four corners are the backdrop colour
    for (x, y) in [(0, 0), (ow - 1, 0), (0, oh - 1), (ow - 1, oh - 1)] {
        assert_eq!(px(&out, ow, x, y), [20, 40, 200, 255], "corner {x},{y}");
    }
    // the picture starts at (10, 10) and ends at (69, 49), untouched (no radius: its corners too)
    for (x, y) in [(10, 10), (69, 10), (10, 49), (69, 49), (40, 30)] {
        assert_eq!(px(&out, ow, x, y), [200, 10, 10, 255], "picture {x},{y}");
    }
    for (x, y) in [(9, 10), (10, 9), (70, 49), (69, 50)] {
        assert_eq!(
            px(&out, ow, x, y),
            [20, 40, 200, 255],
            "just outside {x},{y}"
        );
    }
}

#[test]
fn the_picture_is_copied_pixel_for_pixel() {
    let (w, h) = (50u32, 30u32);
    let mut pic = vec![0u8; (w * h * 4) as usize];
    for y in 0..h {
        for x in 0..w {
            let i = ((y * w + x) * 4) as usize;
            pic[i..i + 4].copy_from_slice(&[(x * 5) as u8, (y * 8) as u8, 77, 255]);
        }
    }
    let b = solid(WHITE, 20.0, 10.0, 60.0);
    let g = b.geometry(w, h);
    let (ow, _, out) = apply_backdrop(&b, w, h, &pic).unwrap();
    let r = g.radius.ceil() as u32 + 1;
    for y in 0..h {
        for x in 0..w {
            let corner = (x < r || x >= w - r) && (y < r || y >= h - r);
            if !corner {
                assert_eq!(
                    px(&out, ow, x + g.pad, y + g.pad),
                    px(&pic, w, x, y),
                    "{x},{y}"
                );
            }
        }
    }
}

#[test]
fn rounded_corners_show_the_backdrop() {
    let (w, h) = (100u32, 100u32);
    let b = solid(BLUE, 10.0, 20.0, 0.0);
    let g = b.geometry(w, h);
    assert_eq!((g.pad, g.radius), (10, 20.0));
    let (ow, oh, out) = apply_backdrop(&b, w, h, &picture(w, h, [250, 250, 0, 255])).unwrap();
    // the very corner pixels of the picture's box are outside the rounded shape: backdrop colour
    for (x, y) in [
        (10, 10),
        (ow - 11, 10),
        (10, oh - 11),
        (ow - 11, oh - 11),
        (12, 11),
    ] {
        assert_eq!(px(&out, ow, x, y), [20, 40, 200, 255], "corner {x},{y}");
    }
    // on the arc the two colours mix; past the radius the picture is whole
    let edge = px(&out, ow, 10 + 5, 10 + 6);
    assert!(
        edge != [20, 40, 200, 255] && edge != [250, 250, 0, 255],
        "{edge:?}"
    );
    assert_eq!(px(&out, ow, 10 + 20, 10), [250, 250, 0, 255]);
    assert_eq!(px(&out, ow, 10, 10 + 20), [250, 250, 0, 255]);
    assert_eq!(px(&out, ow, 10 + 8, 10 + 8), [250, 250, 0, 255]);
    // a radius above half the side is the half side: a 100 px circle
    let round = solid(BLUE, 10.0, 50.0, 0.0);
    let (ow, _, out) = apply_backdrop(&round, w, h, &picture(w, h, [250, 250, 0, 255])).unwrap();
    assert_eq!(px(&out, ow, 10 + 10, 10 + 10), [20, 40, 200, 255]);
    assert_eq!(px(&out, ow, 10 + 50, 10 + 1), [250, 250, 0, 255]);
}

#[test]
fn the_shadow_darkens_the_backdrop_below_the_picture_more_than_above() {
    let (w, h) = (200u32, 120u32);
    let b = solid(WHITE, 30.0, 0.0, 100.0);
    let g = b.geometry(w, h);
    assert_eq!(g.pad, 36);
    assert!((g.shadow_offset_y - 4.8).abs() < 1e-9 && (g.shadow_opacity - 0.6).abs() < 1e-9);
    let (ow, oh, out) = apply_backdrop(&b, w, h, &picture(w, h, [0, 160, 0, 255])).unwrap();
    let mid = ow / 2;
    let below = px(&out, ow, mid, g.pad + h + 1);
    let above = px(&out, ow, mid, g.pad - 2);
    assert!(
        below[0] < 200 && below[0] == below[1] && below[1] == below[2],
        "{below:?}"
    );
    assert_eq!(below[3], 255);
    assert!(
        above[0] > below[0],
        "the shadow falls down: {above:?} / {below:?}"
    );
    // it fades with the distance and never reaches the far corner
    let further = px(&out, ow, mid, g.pad + h + 12);
    assert!(further[0] > below[0], "{further:?} / {below:?}");
    assert_eq!(px(&out, ow, 0, 0), [255, 255, 255, 255]);
    assert_eq!(oh, h + 72);
    // the picture itself is never darkened
    assert_eq!(px(&out, ow, mid, g.pad + h - 1), [0, 160, 0, 255]);
    // without a shadow the same pixel is the backdrop colour
    let none = solid(WHITE, 30.0, 0.0, 0.0);
    let (_, _, flat) = apply_backdrop(&none, w, h, &picture(w, h, [0, 160, 0, 255])).unwrap();
    assert_eq!(px(&flat, ow, mid, g.pad + h + 1), [255, 255, 255, 255]);
}

#[test]
fn the_shadow_is_a_gaussian_of_half_the_blur() {
    // far from the corners, the shadow under the bottom edge follows the Gaussian's cumulative curve
    let (w, h) = (600u32, 400u32);
    let b = solid(WHITE, 40.0, 0.0, 50.0);
    let g = b.geometry(w, h);
    let sigma = g.shadow_blur / 2.0;
    let (ow, _, out) = apply_backdrop(&b, w, h, &picture(w, h, [0, 0, 0, 255])).unwrap();
    let edge = f64::from(g.pad + h) + g.shadow_offset_y;
    for d in [-10.0f64, 0.0, 8.0, 20.0] {
        let y = (edge + d).floor();
        if y < f64::from(g.pad + h) {
            continue; // hidden by the picture
        }
        let centre = y + 0.5 - edge;
        // 1 - Φ(centre / sigma), with a short series for erf
        let z = centre / (sigma * std::f64::consts::SQRT_2);
        let t = 1.0 / (1.0 + 0.3275911 * z.abs());
        let erf = 1.0
            - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t
                + 0.254829592)
                * t
                * (-z * z).exp();
        let expected = 0.5 * (1.0 - erf.copysign(z)) * g.shadow_opacity;
        let got = 1.0 - f64::from(px(&out, ow, ow / 2, y as u32)[0]) / 255.0;
        assert!(
            (got - expected).abs() < 0.02,
            "at {d}: {got} instead of {expected}"
        );
    }
}

#[test]
fn a_gradient_runs_like_a_css_linear_gradient() {
    let from = Color {
        r: 0,
        g: 0,
        b: 0,
        a: 255,
    };
    let to = WHITE;
    let at = |angle: f64, x: u32, y: u32| {
        let b = Backdrop {
            fill: BackdropFill::Gradient { from, to, angle },
            padding: 50.0,
            radius: 0.0,
            shadow: 0.0,
        };
        let (ow, _, out) = backdrop_layer(&b, 100, 100).unwrap();
        assert_eq!(ow, 200);
        px(&out, ow, x, y)[0]
    };
    // 90 degrees: to the right
    assert!(at(90.0, 0, 100) < 2 && at(90.0, 199, 100) > 253);
    assert!((i32::from(at(90.0, 100, 7)) - 128).abs() <= 1);
    // 180 degrees: to the bottom; 0: to the top
    assert!(at(180.0, 100, 0) < 2 && at(180.0, 100, 199) > 253);
    assert!(at(0.0, 100, 0) > 253 && at(0.0, 100, 199) < 2);
    // 135 degrees: to the bottom right, the corners are the two ends
    assert!(at(135.0, 0, 0) < 2 && at(135.0, 199, 199) > 253);
    assert!((i32::from(at(135.0, 199, 0)) - 128).abs() <= 1);
}

#[test]
fn a_transparent_picture_shows_the_backdrop_and_a_transparent_backdrop_keeps_only_the_shadow() {
    let (w, h) = (40u32, 40u32);
    let b = solid(BLUE, 25.0, 0.0, 0.0);
    let (ow, _, out) = apply_backdrop(&b, w, h, &picture(w, h, [0, 0, 0, 0])).unwrap();
    assert_eq!(px(&out, ow, 30, 30), [20, 40, 200, 255]);
    let half = picture(w, h, [255, 255, 255, 128]);
    let (_, _, out) = apply_backdrop(&b, w, h, &half).unwrap();
    let p = px(&out, ow, 30, 30);
    assert!(
        p[3] == 255 && (i32::from(p[0]) - 138).abs() <= 1,
        "half white over the backdrop: {p:?}"
    );
    let clear = solid(
        Color {
            r: 0,
            g: 0,
            b: 0,
            a: 0,
        },
        25.0,
        0.0,
        100.0,
    );
    let (ow, oh, out) = apply_backdrop(&clear, w, h, &picture(w, h, [9, 9, 9, 255])).unwrap();
    assert_eq!(px(&out, ow, 0, 0)[3], 0, "nothing in the far corner");
    let below = px(&out, ow, ow / 2, oh - 9);
    assert!(
        below[3] > 0 && below[..3] == [0, 0, 0],
        "a black, translucent shadow: {below:?}"
    );
}

#[test]
fn the_layers_of_a_layered_export_flatten_to_the_flat_result() {
    let (w, h) = (64u32, 48u32);
    let b = Backdrop {
        fill: BackdropFill::Gradient {
            from: BLUE,
            to: WHITE,
            angle: 135.0,
        },
        padding: 20.0,
        radius: 12.0,
        shadow: 70.0,
    };
    let pic = picture(w, h, [240, 30, 30, 255]);
    let (ow, oh, flat) = apply_backdrop(&b, w, h, &pic).unwrap();
    let (lw, lh, mut under) = backdrop_layer(&b, w, h).unwrap();
    assert_eq!((lw, lh), (ow, oh));
    let mut top = pic.clone();
    round_corners(&b, w, h, &mut top).unwrap();
    assert_eq!(px(&top, w, 0, 0)[3], 0);
    assert_eq!(px(&top, w, w / 2, 0)[3], 255);
    let pad = b.geometry(w, h).pad;
    for y in 0..h {
        for x in 0..w {
            let s = px(&top, w, x, y);
            let i = (((y + pad) * ow + x + pad) * 4) as usize;
            let a = f64::from(s[3]) / 255.0;
            for c in 0..3 {
                under[i + c] =
                    (f64::from(s[c]) * a + f64::from(under[i + c]) * (1.0 - a)).round() as u8;
            }
        }
    }
    for (i, (a, b)) in flat.iter().zip(&under).enumerate() {
        assert!(
            (i32::from(*a) - i32::from(*b)).abs() <= 2,
            "byte {i}: {a} / {b}"
        );
    }
}

#[test]
fn wrong_buffers_are_refused() {
    let b = solid(WHITE, 10.0, 0.0, 0.0);
    assert!(apply_backdrop(&b, 4, 4, &[0u8; 12]).is_err());
    assert!(apply_backdrop(&b, 0, 4, &[]).is_err());
    assert!(round_corners(&b, 4, 4, &mut [0u8; 3]).is_err());
}

#[test]
fn backdrops_are_read_from_and_written_to_the_documents_json() {
    let json = serde_json::json!({
        "fill": {"kind": "gradient", "from": {"r": 1, "g": 2, "b": 3, "a": 255}, "to": {"r": 4, "g": 5, "b": 6, "a": 255}, "angle": 135},
        "padding": 8, "radius": 2.5, "shadow": 50
    });
    let b: Backdrop = serde_json::from_value(json.clone()).unwrap();
    assert_eq!((b.padding, b.radius, b.shadow), (8.0, 2.5, 50.0));
    assert_eq!(serde_json::to_value(b).unwrap(), {
        let mut j = json;
        j["fill"]["angle"] = 135.0.into();
        j["padding"] = 8.0.into();
        j["shadow"] = 50.0.into();
        j
    });
    let plain: Backdrop = serde_json::from_value(serde_json::json!({
        "fill": {"kind": "color", "color": {"r": 0, "g": 0, "b": 0, "a": 255}}
    }))
    .unwrap();
    assert_eq!(
        plain,
        solid(
            Color {
                r: 0,
                g: 0,
                b: 0,
                a: 255
            },
            0.0,
            0.0,
            0.0
        )
    );
    assert!(
        serde_json::from_value::<Backdrop>(serde_json::json!({"fill": {"kind": "picture"}}))
            .is_err()
    );
}
