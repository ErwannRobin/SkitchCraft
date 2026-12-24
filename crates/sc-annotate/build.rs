//! Generates the table of bundled emoji SVGs from `assets/emoji/manifest.json` and the compressed table of stamp
//! icons from `assets/icons/fluent-filled-24.json`.

use std::fmt::Write as _;
use std::io::Write as _;
use std::path::PathBuf;

fn main() {
    emoji_table();
    icon_table();
}

/// `icons.bin`: one line per icon, `id<TAB>path data` (parts separated by `|`), sorted by id, deflated. Names and
/// search keywords stay in the JSON: only the UI needs them.
fn icon_table() {
    let file = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").expect("manifest dir"))
        .join("../../assets/icons/fluent-filled-24.json");
    println!("cargo:rerun-if-changed={}", file.display());
    let text = std::fs::read_to_string(&file).expect("read assets/icons/fluent-filled-24.json");
    let data: serde_json::Value =
        serde_json::from_str(&text).expect("parse assets/icons/fluent-filled-24.json");
    let mut rows: Vec<(&str, &str)> = data["icons"]
        .as_array()
        .expect("icons array")
        .iter()
        .map(|row| {
            let id = row[0].as_str().expect("icon id");
            let path = row[3].as_str().expect("icon path");
            assert!(
                !id.is_empty()
                    && id
                        .bytes()
                        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'_'),
                "unsafe icon id {id:?}"
            );
            assert!(
                !path.is_empty()
                    && path
                        .bytes()
                        .all(|c| c.is_ascii_digit() || b"MLHVCZ.-| ".contains(&c)),
                "unexpected path data for icon {id:?}"
            );
            (id, path)
        })
        .collect();
    rows.sort_unstable();
    assert!(
        rows.windows(2).all(|w| w[0].0 != w[1].0),
        "duplicate icon id"
    );
    let mut table = String::new();
    for (id, path) in rows {
        writeln!(table, "{id}\t{path}").expect("write to string");
    }
    let mut encoder = flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::best());
    encoder.write_all(table.as_bytes()).expect("compress icons");
    let packed = encoder.finish().expect("compress icons");
    let out = PathBuf::from(std::env::var("OUT_DIR").expect("out dir"));
    std::fs::write(out.join("icons.bin"), packed).expect("write icon table");
    std::fs::write(
        out.join("icons_len.rs"),
        format!("const ICON_TABLE_LEN: usize = {};\n", table.len()),
    )
    .expect("write icon table length");
}

fn emoji_table() {
    let root = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").expect("manifest dir"))
        .join("../../assets/emoji");
    let manifest = root.join("manifest.json");
    println!("cargo:rerun-if-changed={}", root.display());
    println!("cargo:rerun-if-changed={}", manifest.display());
    let text = std::fs::read_to_string(&manifest).expect("read assets/emoji/manifest.json");
    let entries: Vec<serde_json::Value> =
        serde_json::from_str(&text).expect("parse assets/emoji/manifest.json");
    let mut out = String::from("pub(crate) static EMOJI_SVG: &[(&str, &str)] = &[\n");
    for entry in &entries {
        let id = entry["id"].as_str().expect("emoji id");
        assert!(
            id.chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'),
            "unsafe emoji id {id:?}"
        );
        let svg = root
            .canonicalize()
            .expect("emoji dir")
            .join(format!("{id}.svg"));
        println!("cargo:rerun-if-changed={}", svg.display());
        writeln!(
            out,
            "    ({id:?}, include_str!({:?})),",
            svg.display().to_string()
        )
        .expect("write to string");
    }
    out.push_str("];\n");
    let dest = PathBuf::from(std::env::var("OUT_DIR").expect("out dir")).join("emoji_table.rs");
    std::fs::write(dest, out).expect("write emoji table");
}
