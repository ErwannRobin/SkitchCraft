//! Stamps with a bundled icon (Fluent UI System Icons, Filled, 24 px) instead of a built-in symbol.

use sc_annotate::{Annotation, Color, FontSet, Point, StampSymbol, icon_ids, render};

const W: u32 = 120;
const BLUE: Color = Color {
    r: 10,
    g: 132,
    b: 255,
    a: 255,
};
const INK: [u8; 4] = [255, 255, 255, 255];
const DISC: [u8; 4] = [10, 132, 255, 255];

/// A stamp of radius 50 centered in a 120 px picture: the icon's 24 px grid covers (30, 30)..(90, 90), 2.5 px a unit.
fn stamp(symbol: StampSymbol, icon: Option<&str>) -> Annotation {
    Annotation::Stamp {
        draft: None,
        id: "s".into(),
        position: Point { x: 60.0, y: 60.0 },
        symbol,
        icon: icon.map(String::from),
        color: BLUE,
        radius: 50.0,
        label: None,
        rotation: 0.0,
        outline: Color::WHITE,
    }
}

fn draw(a: &Annotation) -> (Vec<u8>, Vec<String>) {
    let mut b = vec![40u8; (W * W * 4) as usize];
    for p in b.as_chunks_mut::<4>().0 {
        p[3] = 255;
    }
    let report = render(W, W, &mut b, std::slice::from_ref(a), &FontSet::empty()).unwrap();
    assert_eq!(report.drawn, 1);
    (b, report.warnings)
}

fn px(b: &[u8], x: u32, y: u32) -> [u8; 4] {
    let i = ((y * W + x) * 4) as usize;
    [b[i], b[i + 1], b[i + 2], b[i + 3]]
}

/// The picture pixel under the icon grid point `(gx, gy)`.
fn at(b: &[u8], gx: f32, gy: f32) -> [u8; 4] {
    px(b, (30.0 + gx * 2.5) as u32, (30.0 + gy * 2.5) as u32)
}

#[test]
fn an_icon_replaces_the_symbol() {
    let (fallback, w0) = draw(&stamp(StampSymbol::Check, None));
    let (rocket, w1) = draw(&stamp(StampSymbol::Check, Some("rocket")));
    let (star, _) = draw(&stamp(StampSymbol::Check, Some("star")));
    assert!(w0.is_empty() && w1.is_empty(), "{w0:?} {w1:?}");
    assert_ne!(rocket, fallback);
    assert_ne!(rocket, star);
    // the disc is still there around the icon, in the stamp's color
    assert_eq!(px(&rocket, 60, 14), DISC);
    assert_eq!(px(&rocket, 14, 60), DISC);
    // the star's center is ink, and nothing is drawn outside the icon's box
    assert_eq!(at(&star, 12.0, 12.0), INK);
    assert_eq!(px(&star, 60, 24), DISC);
}

#[test]
fn the_symbol_is_only_a_fallback() {
    // with a known icon the built-in symbol does not matter
    let (a, _) = draw(&stamp(StampSymbol::Check, Some("rocket")));
    let (b, _) = draw(&stamp(StampSymbol::Pause, Some("rocket")));
    assert_eq!(a, b);
}

#[test]
fn an_unknown_icon_falls_back_to_the_symbol_with_a_warning() {
    let (fallback, _) = draw(&stamp(StampSymbol::Heart, None));
    let long = "x".repeat(100_000);
    for name in [
        "no_such_icon",
        "Rocket",
        "rocket ",
        "../../etc/passwd",
        "rocket\tM0 0L24 24",
        "a|b",
        "\u{0}",
        "🚀",
        long.as_str(),
    ] {
        let (b, warnings) = draw(&stamp(StampSymbol::Heart, Some(name)));
        assert_eq!(
            b,
            fallback,
            "{:?} did not draw the symbol",
            &name[..name.len().min(20)]
        );
        assert_eq!(warnings.len(), 1, "{warnings:?}");
        assert!(warnings[0].starts_with("s: unknown icon "), "{warnings:?}");
        assert!(warnings[0].len() < 120, "warning echoes a long name");
    }
    let (_, warnings) = draw(&stamp(StampSymbol::Heart, Some("no_such_icon")));
    assert_eq!(
        warnings,
        ["s: unknown icon no_such_icon, built-in symbol drawn"]
    );
    // an empty name is no icon at all
    let (b, warnings) = draw(&stamp(StampSymbol::Heart, Some("")));
    assert_eq!(b, fallback);
    assert!(warnings.is_empty());
}

#[test]
fn an_icon_keeps_its_holes() {
    // "add_circle": a disc (radius 10 on the grid) with a plus cut out of it. Upstream has no even-odd fill in this
    // set: holes are contours wound the other way, kept by the non-zero rule.
    let (b, w) = draw(&stamp(StampSymbol::Check, Some("add_circle")));
    assert!(w.is_empty(), "{w:?}");
    assert_eq!(at(&b, 12.0, 12.0), DISC, "the plus is filled in");
    assert_eq!(at(&b, 9.0, 12.0), DISC, "the plus is filled in");
    assert_eq!(at(&b, 12.0, 15.0), DISC, "the plus is filled in");
    assert_eq!(at(&b, 12.0, 4.5), INK);
    assert_eq!(at(&b, 5.0, 12.0), INK);
    assert_eq!(at(&b, 16.0, 16.0), INK);
    // outside the icon's disc, inside the stamp's
    assert_eq!(at(&b, 12.0, 0.8), DISC);
    // the plain disc has no hole
    let (full, _) = draw(&stamp(StampSymbol::Check, Some("circle")));
    assert_eq!(at(&full, 12.0, 12.0), INK);
    assert_ne!(full, b);
}

#[test]
fn an_icon_made_of_several_parts_draws_them_all() {
    // "chat_off" is two upstream paths: the bubble, and the bar across it
    let (b, w) = draw(&stamp(StampSymbol::Check, Some("chat_off")));
    assert!(w.is_empty(), "{w:?}");
    let ink = b.as_chunks::<4>().0.iter().filter(|p| **p == INK).count();
    assert!(ink > 800, "only {ink} ink pixels");
}

#[test]
fn rotation_and_size_apply_to_the_icon() {
    let (upright, _) = draw(&stamp(StampSymbol::Check, Some("rocket")));
    let mut turned = stamp(StampSymbol::Check, Some("rocket"));
    if let Annotation::Stamp { rotation, .. } = &mut turned {
        *rotation = 90.0;
    }
    assert_ne!(draw(&turned).0, upright);
    let mut small = stamp(StampSymbol::Check, Some("rocket"));
    if let Annotation::Stamp { radius, .. } = &mut small {
        *radius = 20.0;
    }
    let (b, _) = draw(&small);
    // nothing of the icon outside the smaller disc
    assert_eq!(px(&b, 60, 30), [40, 40, 40, 255]);
    assert!(b.as_chunks::<4>().0.contains(&INK));
}

#[test]
fn bad_geometry_never_panics_with_an_icon() {
    for radius in [0.0, -5.0, f64::NAN, f64::INFINITY, 1.0e-9, 1.0e12] {
        let mut a = stamp(StampSymbol::Check, Some("rocket"));
        if let Annotation::Stamp { radius: r, .. } = &mut a {
            *r = radius;
        }
        let mut b = vec![255u8; (W * W * 4) as usize];
        render(W, W, &mut b, &[a], &FontSet::empty()).unwrap();
    }
}

#[test]
fn every_bundled_icon_draws_in_a_stamp() {
    let ids: Vec<&str> = icon_ids().collect();
    assert!(ids.len() > 2000);
    assert!(ids.contains(&"rocket") && ids.contains(&"add_circle"));
    let (blank, _) = draw(&stamp(StampSymbol::Check, Some("no_such_icon")));
    for id in ids {
        let (b, w) = draw(&stamp(StampSymbol::Check, Some(id)));
        assert!(w.is_empty(), "{id}: {w:?}");
        assert_ne!(b, blank, "{id} drew the fallback");
        // the icon stays inside the stamp's disc: the halo ring around it is untouched
        assert_eq!(px(&b, 60, 8), px(&blank, 60, 8), "{id}");
        assert_eq!(px(&b, 22, 22), px(&blank, 22, 22), "{id}");
    }
}

#[test]
fn the_icon_field_is_optional_in_json() {
    let old = r##"{"kind":"stamp","id":"s","position":{"x":1,"y":2},"symbol":"check","color":{"r":1,"g":2,"b":3,"a":255},"radius":10}"##;
    let a: Annotation = serde_json::from_str(old).unwrap();
    assert!(matches!(
        &a,
        Annotation::Stamp {
            icon: None,
            symbol: StampSymbol::Check,
            ..
        }
    ));
    // a stamp without an icon is written as before
    assert!(!serde_json::to_string(&a).unwrap().contains("icon"));
    let new = old.replace("\"radius\"", "\"icon\":\"rocket\",\"radius\"");
    let a: Annotation = serde_json::from_str(&new).unwrap();
    assert!(
        matches!(&a, Annotation::Stamp { icon: Some(i), symbol: StampSymbol::Check, .. } if i == "rocket")
    );
    assert_eq!(serde_json::to_value(&a).unwrap()["icon"], "rocket");
    // what an older build does with a newer document: a field it does not know is ignored
    let newer = old.replace("\"radius\"", "\"iconSet\":\"sf-symbols\",\"radius\"");
    assert!(serde_json::from_str::<Annotation>(&newer).is_ok());
}

#[test]
fn an_icon_that_is_not_a_name_is_no_icon() {
    // a file edited by hand: the interface reads anything but a string as "no icon"; so does this side, instead
    // of refusing the whole annotation list at save or export
    let plain = r##"{"kind":"stamp","id":"s","position":{"x":1,"y":2},"symbol":"check","color":{"r":1,"g":2,"b":3,"a":255},"radius":10}"##;
    for bad in [
        "7",
        "1.5",
        "true",
        "null",
        "[]",
        r#"["rocket"]"#,
        "{}",
        r#"{"name":"rocket"}"#,
    ] {
        let json = plain.replace("\"radius\"", &format!("\"icon\":{bad},\"radius\""));
        let list: Vec<Annotation> = serde_json::from_str(&format!("[{json},{plain}]"))
            .unwrap_or_else(|e| panic!("icon {bad}: {e}"));
        assert_eq!(list.len(), 2);
        assert!(
            matches!(
                &list[0],
                Annotation::Stamp {
                    icon: None,
                    symbol: StampSymbol::Check,
                    ..
                }
            ),
            "icon {bad}"
        );
        // it is written back as a stamp without an icon
        assert!(!serde_json::to_string(&list[0]).unwrap().contains("icon"));
    }
    // a name is still a name, and the other fields are still checked
    let named = plain.replace("\"radius\"", "\"icon\":\"rocket\",\"radius\"");
    assert!(
        matches!(serde_json::from_str::<Annotation>(&named).unwrap(), Annotation::Stamp { icon: Some(i), .. } if i == "rocket")
    );
    let broken = plain.replace("\"radius\":10", "\"icon\":7,\"radius\":\"wide\"");
    assert!(serde_json::from_str::<Annotation>(&broken).is_err());
}
