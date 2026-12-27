//! Bundled stamp icons (Fluent UI System Icons, Filled, 24 px): a compressed table made by `build.rs` from
//! `assets/icons/fluent-filled-24.json`, unpacked the first time an icon is drawn.

use std::io::Read as _;
use std::sync::OnceLock;
use tiny_skia as sk;

static PACKED: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/icons.bin"));
include!(concat!(env!("OUT_DIR"), "/icons_len.rs"));

/// Side of the grid the icons are drawn on.
const GRID: f32 = 24.0;
/// Side of the square the grid is mapped to, in stamp radii, centered on the disc. Fluent icons keep about 2 px of
/// margin in their 24 px grid, so the drawing is about one radius wide, like the built-in symbols.
/// Keep in step with `STAMP_ICON_BOX` in `app/src/annotate/geometry.ts`.
const BOX: f32 = 1.2;

/// `(id, path data)` sorted by id. The unpacked text lives for the rest of the process (about 2.3 MB, once).
fn table() -> &'static [(&'static str, &'static str)] {
    static TABLE: OnceLock<Vec<(&'static str, &'static str)>> = OnceLock::new();
    TABLE.get_or_init(|| {
        let mut text = String::with_capacity(ICON_TABLE_LEN);
        // our own data, made by build.rs: `take` only bounds the allocation should it ever be wrong
        let read = flate2::read::DeflateDecoder::new(PACKED)
            .take(ICON_TABLE_LEN as u64 + 1)
            .read_to_string(&mut text);
        if read.ok() != Some(ICON_TABLE_LEN) {
            return Vec::new();
        }
        let text: &'static str = Box::leak(text.into_boxed_str());
        text.lines().filter_map(|l| l.split_once('\t')).collect()
    })
}

/// Names of the bundled stamp icons (such as `rocket`), sorted.
pub fn icon_ids() -> impl Iterator<Item = &'static str> {
    table().iter().map(|(id, _)| *id)
}

fn data(name: &str) -> Option<&'static str> {
    let t = table();
    t.binary_search_by(|(id, _)| (*id).cmp(name))
        .ok()
        .map(|i| t[i].1)
}

/// The parts of icon `name` for a stamp of radius `r` centered at `(cx, cy)`; each part is filled on its own with the
/// non-zero rule. `None` for an unknown name (or data that does not parse: nothing is drawn by halves).
pub(crate) fn paths(name: &str, cx: f32, cy: f32, r: f32) -> Option<Vec<sk::Path>> {
    let k = BOX * r / GRID;
    let (ox, oy) = (cx - BOX * r / 2.0, cy - BOX * r / 2.0);
    data(name)?
        .split('|')
        .map(|part| parse(part, |x, y| (ox + x * k, oy + y * k)))
        .collect()
}

/// Reads one number (`-`? digits? (`.` digits)?) at the start of `s`, after optional spaces.
fn number(s: &mut &[u8]) -> Option<f32> {
    while let [b' ', rest @ ..] = *s {
        *s = rest;
    }
    let all = *s;
    let mut n = usize::from(all.first() == Some(&b'-'));
    let mut digits = 0;
    while all.get(n).is_some_and(u8::is_ascii_digit) {
        n += 1;
        digits += 1;
    }
    if all.get(n) == Some(&b'.') {
        n += 1;
        while all.get(n).is_some_and(u8::is_ascii_digit) {
            n += 1;
            digits += 1;
        }
    }
    if digits == 0 {
        return None;
    }
    let v: f32 = std::str::from_utf8(&all[..n]).ok()?.parse().ok()?;
    *s = &all[n..];
    v.is_finite().then_some(v)
}

/// Parses the path data written by `scripts/icons/build.py`: absolute `M L H V C Z` only, a repeated command may
/// drop its letter (after `M`, the implicit command is `L`). `None` for anything else.
fn parse(d: &str, map: impl Fn(f32, f32) -> (f32, f32)) -> Option<sk::Path> {
    let mut s = d.as_bytes();
    let mut pb = sk::PathBuilder::new();
    let (mut cmd, mut cur, mut start) = (0u8, (0.0f32, 0.0f32), (0.0f32, 0.0f32));
    // after Z the next segment starts a new contour at the closed contour's first point
    let (mut closed, mut started) = (false, false);
    loop {
        while let [b' ', rest @ ..] = s {
            s = rest;
        }
        let Some(&c) = s.first() else { break };
        if c.is_ascii_alphabetic() {
            cmd = c;
            s = &s[1..];
            if cmd == b'Z' {
                if closed || !started {
                    return None;
                }
                pb.close();
                cur = start;
                closed = true;
                continue;
            }
        } else if cmd == 0 || cmd == b'Z' {
            return None;
        }
        if cmd != b'M' && !started {
            return None;
        }
        if cmd != b'M' && closed {
            let (x, y) = map(start.0, start.1);
            pb.move_to(x, y);
        }
        match cmd {
            b'M' => {
                cur = (number(&mut s)?, number(&mut s)?);
                start = cur;
                let (x, y) = map(cur.0, cur.1);
                pb.move_to(x, y);
                started = true;
                cmd = b'L';
            }
            b'L' | b'H' | b'V' => {
                cur = match cmd {
                    b'L' => (number(&mut s)?, number(&mut s)?),
                    b'H' => (number(&mut s)?, cur.1),
                    _ => (cur.0, number(&mut s)?),
                };
                let (x, y) = map(cur.0, cur.1);
                pb.line_to(x, y);
            }
            b'C' => {
                let a = (number(&mut s)?, number(&mut s)?);
                let b = (number(&mut s)?, number(&mut s)?);
                cur = (number(&mut s)?, number(&mut s)?);
                let (a, b, e) = (map(a.0, a.1), map(b.0, b.1), map(cur.0, cur.1));
                pb.cubic_to(a.0, a.1, b.0, b.1, e.0, e.1);
            }
            _ => return None,
        }
        closed = false;
    }
    pb.finish()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plain(d: &str) -> Option<sk::Path> {
        parse(d, |x, y| (x, y))
    }

    #[test]
    fn every_bundled_icon_parses_inside_its_grid() {
        let t = table();
        assert!(t.len() > 2000, "only {} icons unpacked", t.len());
        assert!(t.windows(2).all(|w| w[0].0 < w[1].0), "ids are not sorted");
        for (id, d) in t {
            for part in d.split('|') {
                let p = plain(part).unwrap_or_else(|| panic!("icon {id} does not parse: {part}"));
                let b = p.bounds();
                assert!(
                    b.left() >= -1.0 && b.top() >= -1.0 && b.right() <= 25.0 && b.bottom() <= 25.0,
                    "icon {id} leaves its grid: {b:?}"
                );
                assert!(b.width() > 0.0 || b.height() > 0.0, "icon {id} is empty");
            }
            // what a stamp draws: every part, scaled
            assert!(paths(id, 100.0, 100.0, 40.0).is_some_and(|v| !v.is_empty()));
        }
    }

    #[test]
    fn the_table_matches_the_asset_file() {
        let json = include_str!("../../../assets/icons/fluent-filled-24.json");
        let file: serde_json::Value = serde_json::from_str(json).unwrap();
        let rows = file["icons"].as_array().unwrap();
        assert_eq!(rows.len(), table().len());
        for row in rows {
            let (id, d) = (row[0].as_str().unwrap(), row[3].as_str().unwrap());
            assert_eq!(data(id), Some(d), "icon {id}");
        }
    }

    #[test]
    fn unknown_names_have_no_path() {
        assert!(paths("", 0.0, 0.0, 10.0).is_none());
        assert!(paths("no_such_icon", 0.0, 0.0, 10.0).is_none());
        assert!(paths("Rocket", 0.0, 0.0, 10.0).is_none());
        assert!(paths("rocket\tM0 0", 0.0, 0.0, 10.0).is_none());
    }

    #[test]
    fn parser_reads_the_compact_form() {
        // implicit L after M, repeated commands without their letter, numbers glued by their sign or point
        let p = plain("M1 2 3 4H5V6C7 8-9.5-.25 .5 1ZM2 2L3 3Z").unwrap();
        assert_eq!(p.len(), 9);
        let pts = p.points();
        assert_eq!((pts[0].x, pts[0].y), (1.0, 2.0));
        assert_eq!((pts[1].x, pts[1].y), (3.0, 4.0));
        assert_eq!((pts[2].x, pts[2].y), (5.0, 4.0));
        assert_eq!((pts[3].x, pts[3].y), (5.0, 6.0));
        assert_eq!((pts[5].x, pts[5].y), (-9.5, -0.25));
        assert_eq!((pts[6].x, pts[6].y), (0.5, 1.0));
    }

    #[test]
    fn parser_refuses_what_the_build_script_never_writes() {
        for bad in [
            "",
            "L1 2",
            "1 2",
            "M1",
            "M1 2L3",
            "M1 2ZZ",
            "M1 2Z3 4",
            "m1 2l3 4",
            "M1 2Q3 4 5 6",
            "M1 2A3 3 0 0 1 5 6",
            "M1e3 2L3 4",
            "M1 2L3 4x",
            "M1 2L+3 4",
            "M. 2L3 4",
            "M1 2Linf 4",
        ] {
            assert!(plain(bad).is_none(), "{bad:?} was accepted");
        }
    }
}
