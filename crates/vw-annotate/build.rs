//! Generates the table of bundled emoji SVGs from `assets/emoji/manifest.json`.

use std::fmt::Write as _;
use std::path::PathBuf;

fn main() {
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
