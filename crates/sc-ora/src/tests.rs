use std::fs::{self, File};
use std::io::{Cursor, Read, Write};
use std::path::{Path, PathBuf};

use image::{ImageFormat, Rgba, RgbaImage};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use super::*;

fn temp_dir(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("sc-ora-test-{}-{tag}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn solid(w: u32, h: u32, c: [u8; 4]) -> RgbaImage {
    RgbaImage::from_pixel(w, h, Rgba(c))
}

fn noisy(w: u32, h: u32, seed: u32) -> RgbaImage {
    let mut state = seed.wrapping_mul(2654435761).wrapping_add(1);
    RgbaImage::from_fn(w, h, |_, _| {
        let mut next = || {
            state ^= state << 13;
            state ^= state >> 17;
            state ^= state << 5;
            (state >> 8) as u8
        };
        Rgba([next(), next(), next(), next()])
    })
}

fn layer(name: &str, image: RgbaImage) -> Layer {
    Layer {
        name: name.into(),
        x: 0,
        y: 0,
        opacity: 1.0,
        visible: true,
        blend: Blend::Normal,
        foreign_op: None,
        image,
    }
}

fn png_bytes(img: &RgbaImage) -> Vec<u8> {
    let mut buf = Cursor::new(Vec::new());
    img.write_to(&mut buf, ImageFormat::Png).unwrap();
    buf.into_inner()
}

/// Builds an archive from raw entries, `mimetype` first unless `entries` says otherwise.
fn build_zip(path: &Path, entries: &[(&str, Vec<u8>)]) {
    let mut zip = ZipWriter::new(File::create(path).unwrap());
    for (name, bytes) in entries {
        let method = if *name == "mimetype" {
            CompressionMethod::Stored
        } else {
            CompressionMethod::Deflated
        };
        zip.start_file(
            *name,
            SimpleFileOptions::default().compression_method(method),
        )
        .unwrap();
        zip.write_all(bytes).unwrap();
    }
    zip.finish().unwrap();
}

fn build_ora(path: &Path, stack_xml: &str, files: &[(&str, Vec<u8>)]) {
    let mut entries: Vec<(&str, Vec<u8>)> = vec![
        ("mimetype", b"image/openraster".to_vec()),
        ("stack.xml", stack_xml.as_bytes().to_vec()),
    ];
    entries.extend(files.iter().cloned());
    build_zip(path, &entries);
}

fn entry(path: &Path, name: &str) -> Vec<u8> {
    let mut zip = ZipArchive::new(File::open(path).unwrap()).unwrap();
    let mut buf = Vec::new();
    zip.by_name(name).unwrap().read_to_end(&mut buf).unwrap();
    buf
}

fn sample_doc() -> Document {
    let mut a = layer("Base <&> \"q\" 'x'", noisy(12, 9, 1));
    a.x = -3;
    a.y = 2;
    let mut b = layer("Multiply\nlayer", noisy(7, 7, 2));
    b.blend = Blend::Multiply;
    b.opacity = 0.37;
    b.x = 4;
    let mut c = layer("", noisy(5, 6, 3));
    c.blend = Blend::Screen;
    c.visible = false;
    c.opacity = 0.0;
    let mut d = layer("Foreign", noisy(4, 4, 4));
    d.foreign_op = Some("svg:overlay".into());
    Document {
        width: 10,
        height: 8,
        layers: vec![a, b, c, d],
    }
}

#[test]
fn write_then_read_round_trips() {
    let dir = temp_dir("roundtrip");
    let path = dir.join("doc.ora");
    let doc = sample_doc();
    write(&doc, &path).unwrap();
    let result = read(&path, &Limits::default()).unwrap();
    assert_eq!(result.document, doc);
    assert!(result.warnings.iter().any(|w| w.contains("svg:overlay")));
    // Writing the re-read document yields the same document again.
    let path2 = dir.join("doc2.ora");
    write(&result.document, &path2).unwrap();
    assert_eq!(read(&path2, &Limits::default()).unwrap().document, doc);
}

#[test]
fn empty_document_round_trips() {
    let dir = temp_dir("empty");
    let path = dir.join("empty.ora");
    let doc = Document {
        width: 3,
        height: 2,
        layers: vec![],
    };
    write(&doc, &path).unwrap();
    assert_eq!(read(&path, &Limits::default()).unwrap().document, doc);
    assert_eq!(
        read_merged(&path, &Limits::default()).unwrap(),
        RgbaImage::new(3, 2)
    );
}

#[test]
fn mimetype_is_first_stored_entry() {
    let dir = temp_dir("mimetype");
    let path = dir.join("doc.ora");
    write(&sample_doc(), &path).unwrap();
    let mut zip = ZipArchive::new(File::open(&path).unwrap()).unwrap();
    let mut first = zip.by_index(0).unwrap();
    assert_eq!(first.name().unwrap(), "mimetype");
    assert_eq!(first.compression(), CompressionMethod::Stored);
    let mut content = String::new();
    first.read_to_string(&mut content).unwrap();
    assert_eq!(content, "image/openraster");
}

#[test]
fn stack_xml_matches_golden_structure() {
    let dir = temp_dir("golden");
    let path = dir.join("doc.ora");
    let mut top = layer("Top & more", solid(2, 2, [1, 2, 3, 255]));
    top.x = 1;
    top.y = -1;
    top.opacity = 0.5;
    top.blend = Blend::Multiply;
    let mut bottom = layer("Bottom", solid(4, 4, [9, 9, 9, 255]));
    bottom.visible = false;
    let doc = Document {
        width: 4,
        height: 4,
        layers: vec![bottom, top],
    };
    write(&doc, &path).unwrap();
    let xml = String::from_utf8(entry(&path, "stack.xml")).unwrap();
    let expected = r#"<?xml version="1.0" encoding="UTF-8"?>
<image w="4" h="4" version="0.0.5">
 <stack>
  <layer src="data/layer0.png" name="Top &amp; more" x="1" y="-1" opacity="0.5" visibility="visible" composite-op="svg:multiply"/>
  <layer src="data/layer1.png" name="Bottom" x="0" y="0" opacity="1" visibility="hidden" composite-op="svg:src-over"/>
 </stack>
</image>
"#;
    assert_eq!(xml, expected);

    // Well-formed XML.
    let mut reader = quick_xml::Reader::from_str(&xml);
    let mut elements = 0;
    loop {
        match reader.read_event().expect("well-formed") {
            quick_xml::events::Event::Eof => break,
            quick_xml::events::Event::Start(_) | quick_xml::events::Event::Empty(_) => {
                elements += 1
            }
            _ => {}
        }
    }
    assert_eq!(elements, 4);

    let mut zip = ZipArchive::new(File::open(&path).unwrap()).unwrap();
    let names: Vec<String> = (0..zip.len())
        .map(|i| zip.by_index(i).unwrap().name().unwrap().into_owned())
        .collect();
    assert_eq!(
        names,
        [
            "mimetype",
            "stack.xml",
            "data/layer0.png",
            "data/layer1.png",
            "mergedimage.png",
            "Thumbnails/thumbnail.png"
        ]
    );
}

#[test]
fn thumbnail_fits_256_and_never_upscales() {
    let big = noisy(1000, 500, 7);
    let t = thumbnail(&big);
    assert_eq!(t.dimensions(), (256, 128));
    let tall = thumbnail(&noisy(10, 3000, 8));
    assert_eq!(tall.dimensions(), (1, 256));
    let small = noisy(100, 40, 9);
    assert_eq!(thumbnail(&small), small);
    let exact = noisy(256, 256, 10);
    assert_eq!(thumbnail(&exact), exact);

    // Uniform colour stays uniform; transparent pixels do not darken edges.
    let mut img = solid(600, 600, [200, 100, 50, 255]);
    for y in 0..600 {
        for x in 301..600 {
            img.put_pixel(x, y, Rgba([0, 0, 0, 0]));
        }
    }
    let t = thumbnail(&img);
    assert_eq!(t.dimensions(), (256, 256));
    assert_eq!(*t.get_pixel(10, 10), Rgba([200, 100, 50, 255]));
    assert_eq!(t.get_pixel(250, 10)[3], 0);
    let seam = t.get_pixel(128, 10);
    assert!(seam[3] > 0 && seam[3] < 255);
    assert_eq!(&seam.0[..3], &[200, 100, 50]);
}

#[test]
fn archive_thumbnail_is_at_most_256() {
    let dir = temp_dir("thumb");
    let path = dir.join("doc.ora");
    let doc = Document {
        width: 700,
        height: 300,
        layers: vec![layer("L", noisy(700, 300, 5))],
    };
    write(&doc, &path).unwrap();
    let thumb = image::load_from_memory(&entry(&path, "Thumbnails/thumbnail.png")).unwrap();
    assert_eq!((thumb.width(), thumb.height()), (256, 110));
}

#[test]
fn mergedimage_matches_composite() {
    let dir = temp_dir("merged");
    let path = dir.join("doc.ora");
    let doc = sample_doc();
    write(&doc, &path).unwrap();
    let merged = read_merged(&path, &Limits::default()).unwrap();
    let expected = composite(&doc);
    assert_eq!(merged.dimensions(), expected.dimensions());
    for (a, b) in merged.as_raw().iter().zip(expected.as_raw()) {
        assert!(a.abs_diff(*b) <= 1);
    }
    let from_file: RgbaImage = image::load_from_memory(&entry(&path, "mergedimage.png"))
        .unwrap()
        .to_rgba8();
    assert_eq!(from_file, expected);
}

fn two_layer(blend: Blend, opacity: f32, src: [u8; 4], dst: [u8; 4]) -> RgbaImage {
    let base = layer("base", solid(1, 1, dst));
    let mut top = layer("top", solid(1, 1, src));
    top.blend = blend;
    top.opacity = opacity;
    composite(&Document {
        width: 1,
        height: 1,
        layers: vec![base, top],
    })
}

#[test]
fn blend_modes_match_hand_computed_pixels() {
    let dst = [200, 100, 50, 255];
    let src = [100, 200, 150, 255];
    // Normal, full opacity: source replaces backdrop.
    assert_eq!(
        two_layer(Blend::Normal, 1.0, src, dst).get_pixel(0, 0).0,
        src
    );
    // Normal at 50%: exact mid-point.
    assert_eq!(
        two_layer(Blend::Normal, 0.5, src, dst).get_pixel(0, 0).0,
        [150, 150, 100, 255]
    );
    // Multiply: 200*100/255=78.4, 100*200/255=78.4, 50*150/255=29.4.
    assert_eq!(
        two_layer(Blend::Multiply, 1.0, src, dst).get_pixel(0, 0).0,
        [78, 78, 29, 255]
    );
    // Screen: c1+c2-c1*c2 -> 221.6, 221.6, 170.6.
    assert_eq!(
        two_layer(Blend::Screen, 1.0, src, dst).get_pixel(0, 0).0,
        [222, 222, 171, 255]
    );
    // Multiply at 50%: halfway between backdrop and multiplied result (139.2, 89.2, 39.7).
    assert_eq!(
        two_layer(Blend::Multiply, 0.5, src, dst).get_pixel(0, 0).0,
        [139, 89, 40, 255]
    );
    // Source over a transparent backdrop keeps its colour; opacity scales alpha.
    assert_eq!(
        two_layer(Blend::Multiply, 0.5, src, [0, 0, 0, 0])
            .get_pixel(0, 0)
            .0,
        [100, 200, 150, 128]
    );
    // Both half transparent (alpha 0.5 each): ar = 0.75, colour of normal src-over.
    // co' = 0.5*(0.5*cb) + 0.5*cs*... -> straight (0.25*cb + 0.5*cs)/0.75.
    let r = two_layer(Blend::Normal, 1.0, [255, 0, 0, 128], [0, 0, 255, 128]);
    let p = r.get_pixel(0, 0).0;
    assert_eq!(p[3], 192);
    assert!((p[0] as i32 - 170).abs() <= 1 && (p[2] as i32 - 85).abs() <= 1);
    // Multiply of two half-transparent layers: B only contributes where both exist.
    let r = two_layer(Blend::Multiply, 1.0, [255, 0, 0, 128], [255, 255, 255, 128]);
    // Red stays 1. Green: only the backdrop's own share survives, 0.498*0.502/0.752 = 0.332.
    assert_eq!(&r.get_pixel(0, 0).0[..3], &[255, 85, 85]);
}

#[test]
fn layers_are_offset_and_clipped() {
    let mut top = layer("top", solid(2, 2, [255, 0, 0, 255]));
    top.x = -1;
    top.y = -1;
    let out = composite(&Document {
        width: 2,
        height: 2,
        layers: vec![top],
    });
    assert_eq!(out.get_pixel(0, 0).0, [255, 0, 0, 255]);
    assert_eq!(out.get_pixel(1, 0).0, [0, 0, 0, 0]);
    assert_eq!(out.get_pixel(1, 1).0, [0, 0, 0, 0]);
    // Hidden layers do not draw.
    let mut hidden = layer("h", solid(2, 2, [1, 1, 1, 255]));
    hidden.visible = false;
    let out = composite(&Document {
        width: 2,
        height: 2,
        layers: vec![hidden],
    });
    assert_eq!(out, RgbaImage::new(2, 2));
}

fn red() -> Vec<u8> {
    png_bytes(&solid(2, 2, [255, 0, 0, 255]))
}
fn green() -> Vec<u8> {
    png_bytes(&solid(2, 2, [0, 255, 0, 255]))
}
fn blue() -> Vec<u8> {
    png_bytes(&solid(2, 2, [0, 0, 255, 255]))
}

fn files() -> Vec<(&'static str, Vec<u8>)> {
    vec![
        ("data/a.png", red()),
        ("data/b.png", green()),
        ("data/c.png", blue()),
    ]
}

fn names(doc: &Document) -> Vec<&str> {
    doc.layers.iter().map(|l| l.name.as_str()).collect()
}

#[test]
fn nested_group_with_single_child_is_folded() {
    let dir = temp_dir("nest-single");
    let path = dir.join("n.ora");
    let xml = r#"<image w="4" h="4"><stack>
      <layer name="top" src="data/a.png"/>
      <stack name="G" opacity="0.5" x="1" y="2">
        <layer name="inner" src="data/b.png" opacity="0.5" composite-op="svg:multiply" x="1"/>
      </stack>
    </stack></image>"#;
    build_ora(&path, xml, &files());
    let r = read(&path, &Limits::default()).unwrap();
    assert_eq!(names(&r.document), ["inner", "top"]);
    let inner = &r.document.layers[0];
    assert_eq!((inner.x, inner.y), (2, 2));
    assert!((inner.opacity - 0.25).abs() < 1e-6);
    // Group is Normal, so the child's multiply has no backdrop inside the group.
    assert_eq!(inner.blend, Blend::Normal);
}

#[test]
fn nested_hidden_group_hides_children() {
    let dir = temp_dir("nest-hidden");
    let path = dir.join("n.ora");
    let xml = r#"<image w="4" h="4"><stack>
      <stack name="G" visibility="hidden">
        <layer name="p" src="data/a.png"/>
        <layer name="q" src="data/b.png"/>
      </stack>
    </stack></image>"#;
    build_ora(&path, xml, &files());
    let r = read(&path, &Limits::default()).unwrap();
    assert_eq!(names(&r.document), ["q", "p"]);
    assert!(r.document.layers.iter().all(|l| !l.visible));
}

#[test]
fn nested_neutral_group_is_flattened_with_offsets() {
    let dir = temp_dir("nest-flat");
    let path = dir.join("n.ora");
    let xml = r#"<image w="8" h="8"><stack>
      <stack name="G" x="10" y="20">
        <layer name="p" src="data/a.png" x="1"/>
        <stack name="H" x="100"><layer name="q" src="data/b.png"/></stack>
      </stack>
      <layer name="r" src="data/c.png"/>
    </stack></image>"#;
    build_ora(&path, xml, &files());
    let r = read(&path, &Limits::default()).unwrap();
    assert_eq!(names(&r.document), ["r", "q", "p"]);
    let l = &r.document.layers;
    assert_eq!((l[1].x, l[1].y), (110, 20));
    assert_eq!((l[2].x, l[2].y), (11, 20));
    assert!(r.warnings.is_empty(), "{:?}", r.warnings);
}

#[test]
fn nested_group_that_cannot_fold_is_rasterized() {
    let dir = temp_dir("nest-raster");
    let path = dir.join("n.ora");
    let xml = r#"<image w="4" h="4"><stack>
      <stack name="G" opacity="0.5">
        <layer name="p" src="data/a.png" composite-op="svg:multiply"/>
        <layer name="q" src="data/b.png" x="2"/>
      </stack>
    </stack></image>"#;
    build_ora(&path, xml, &files());
    let r = read(&path, &Limits::default()).unwrap();
    assert_eq!(names(&r.document), ["G"]);
    let g = &r.document.layers[0];
    assert!((g.opacity - 0.5).abs() < 1e-6);
    assert_eq!(g.image.dimensions(), (4, 2));
    // q (green) sits above p, which sits at x 0..2.
    assert_eq!(g.image.get_pixel(0, 0).0, [255, 0, 0, 255]);
    assert_eq!(g.image.get_pixel(3, 0).0, [0, 255, 0, 255]);
    assert!(r.warnings.iter().any(|w| w.contains("rasterized")));
}

#[test]
fn unknown_composite_op_round_trips() {
    let dir = temp_dir("foreign");
    let path = dir.join("f.ora");
    let xml = r#"<image w="2" h="2"><stack>
      <layer name="o" src="data/a.png" composite-op="svg:overlay"/>
    </stack></image>"#;
    build_ora(&path, xml, &files());
    let r = read(&path, &Limits::default()).unwrap();
    let l = &r.document.layers[0];
    assert_eq!(l.blend, Blend::Normal);
    assert_eq!(l.foreign_op.as_deref(), Some("svg:overlay"));
    assert!(r.warnings.iter().any(|w| w.contains("svg:overlay")));
    let out = dir.join("out.ora");
    write(&r.document, &out).unwrap();
    let xml = String::from_utf8(entry(&out, "stack.xml")).unwrap();
    assert!(xml.contains("composite-op=\"svg:overlay\""));
    let again = read(&out, &Limits::default()).unwrap();
    assert_eq!(again.document, r.document);
}

#[test]
fn unknown_elements_and_non_png_sources_warn() {
    let dir = temp_dir("unknown");
    let path = dir.join("u.ora");
    let xml = r#"<image w="2" h="2"><stack>
      <text name="t"><span/></text>
      <layer name="jpg" src="data/x.jpg"/>
      <layer name="fake" src="data/fake.png"/>
      <layer name="gone" src="data/missing.png"/>
      <layer name="ok" src="data/a.png" colorlabel="3"/>
    </stack></image>"#;
    let mut f = files();
    f.push(("data/x.jpg", vec![1, 2, 3]));
    f.push(("data/fake.png", b"not a png at all".to_vec()));
    build_ora(&path, xml, &f);
    let r = read(&path, &Limits::default()).unwrap();
    assert_eq!(names(&r.document), ["ok"]);
    let w = r.warnings.join("\n");
    for needle in ["<text>", "x.jpg", "fake.png", "missing.png", "colorlabel"] {
        assert!(w.contains(needle), "{needle} not in {w}");
    }
}

#[test]
fn zip_slip_paths_are_rejected() {
    let dir = temp_dir("slip");
    for (i, src) in [
        "../evil.png",
        "/etc/evil.png",
        "a/../../evil.png",
        "C:\\evil.png",
        "..\\evil.png",
    ]
    .iter()
    .enumerate()
    {
        let path = dir.join(format!("s{i}.ora"));
        let xml = format!(
            r#"<image w="2" h="2"><stack><layer name="e" src="{}"/></stack></image>"#,
            src
        );
        build_ora(&path, &xml, &[("../evil.png", red()), ("evil.png", red())]);
        match read(&path, &Limits::default()) {
            Err(OraError::UnsafePath(p)) => assert_eq!(p, *src),
            other => panic!("{src}: {other:?}"),
        }
    }
    // Hostile entry names that stack.xml does not reference are never touched.
    let path = dir.join("ok.ora");
    let xml = r#"<image w="2" h="2"><stack><layer name="a" src="data/a.png"/></stack></image>"#;
    let mut f = files();
    f.push(("../escape.png", red()));
    f.push(("/abs.png", red()));
    build_ora(&path, xml, &f);
    assert_eq!(
        read(&path, &Limits::default())
            .unwrap()
            .document
            .layers
            .len(),
        1
    );
    assert!(!dir.join("../escape.png").exists());
}

fn crc32(data: &[u8]) -> u32 {
    let mut crc = !0u32;
    for &b in data {
        crc ^= b as u32;
        for _ in 0..8 {
            crc = if crc & 1 != 0 {
                (crc >> 1) ^ 0xEDB8_8320
            } else {
                crc >> 1
            };
        }
    }
    !crc
}

/// A 1x1 PNG whose IHDR claims `w` x `h`.
fn forged_png(w: u32, h: u32) -> Vec<u8> {
    let mut png = png_bytes(&solid(1, 1, [0, 0, 0, 255]));
    png[16..20].copy_from_slice(&w.to_be_bytes());
    png[20..24].copy_from_slice(&h.to_be_bytes());
    let crc = crc32(&png[12..29]);
    png[29..33].copy_from_slice(&crc.to_be_bytes());
    png
}

#[test]
fn oversized_layer_is_rejected_before_decoding() {
    let dir = temp_dir("oversize");
    let path = dir.join("o.ora");
    let xml = r#"<image w="2" h="2"><stack><layer name="big" src="data/big.png"/></stack></image>"#;
    build_ora(
        &path,
        xml,
        &[("data/big.png", forged_png(100_000, 100_000))],
    );
    assert!(matches!(
        read(&path, &Limits::default()),
        Err(OraError::LimitExceeded(_))
    ));
    // A genuine layer over the pixel limit is rejected too.
    let path = dir.join("o2.ora");
    let limits = Limits {
        max_canvas_pixels: 100,
        ..Limits::default()
    };
    build_ora(
        &path,
        xml,
        &[("data/big.png", png_bytes(&solid(20, 20, [0; 4])))],
    );
    assert!(matches!(
        read(&path, &limits),
        Err(OraError::LimitExceeded(_))
    ));
}

#[test]
fn canvas_layer_count_and_inflate_limits() {
    let dir = temp_dir("limits");
    let path = dir.join("l.ora");
    let xml = r#"<image w="2" h="2"><stack>
      <layer name="a" src="data/a.png"/><layer name="b" src="data/b.png"/>
    </stack></image>"#;
    build_ora(&path, xml, &files());
    let ok = read(&path, &Limits::default()).unwrap();
    assert_eq!(ok.document.layers.len(), 2);

    let few = Limits {
        max_layers: 1,
        ..Limits::default()
    };
    assert!(matches!(read(&path, &few), Err(OraError::LimitExceeded(_))));
    let small = Limits {
        max_canvas_pixels: 3,
        ..Limits::default()
    };
    assert!(matches!(
        read(&path, &small),
        Err(OraError::LimitExceeded(_))
    ));
    let tight = Limits {
        max_uncompressed_bytes: 100,
        ..Limits::default()
    };
    assert!(matches!(
        read(&path, &tight),
        Err(OraError::LimitExceeded(_))
    ));
}

#[test]
fn inflate_bomb_is_bounded() {
    let dir = temp_dir("bomb");
    let path = dir.join("b.ora");
    // 20 MiB of zeros deflates to ~20 KiB.
    let mut stack = b"<image w=\"2\" h=\"2\"><stack/></image>".to_vec();
    stack.extend(std::iter::repeat_n(b' ', 20 << 20));
    build_ora(&path, std::str::from_utf8(&stack).unwrap(), &[]);
    let limits = Limits {
        max_uncompressed_bytes: 1 << 20,
        ..Limits::default()
    };
    assert!(matches!(
        read(&path, &limits),
        Err(OraError::LimitExceeded(_))
    ));
    assert!(read(&path, &Limits::default()).is_ok());
}

#[test]
fn missing_mergedimage_falls_back_to_composite() {
    let dir = temp_dir("nomerged");
    let path = dir.join("m.ora");
    let xml = r#"<image w="4" h="4"><stack>
      <layer name="top" src="data/a.png" x="2" y="2"/>
      <layer name="bottom" src="data/b.png"/>
    </stack></image>"#;
    build_ora(&path, xml, &files());
    let img = read_merged(&path, &Limits::default()).unwrap();
    assert_eq!(img.dimensions(), (4, 4));
    assert_eq!(img.get_pixel(0, 0).0, [0, 255, 0, 255]);
    assert_eq!(img.get_pixel(3, 3).0, [255, 0, 0, 255]);
    assert_eq!(img.get_pixel(3, 0).0, [0, 0, 0, 0]);
}

#[test]
fn damaged_mergedimage_falls_back_to_composite() {
    let dir = temp_dir("badmerged");
    let path = dir.join("m.ora");
    let doc = sample_doc();
    write(&doc, &path).unwrap();
    let expected = composite(&doc);
    let (start, len) = {
        let mut zip = ZipArchive::new(File::open(&path).unwrap()).unwrap();
        let f = zip.by_name("mergedimage.png").unwrap();
        (f.data_start().unwrap(), f.compressed_size())
    };
    let mut bytes = fs::read(&path).unwrap();
    for b in &mut bytes[(start + len / 2) as usize..][..4] {
        *b ^= 0xFF;
    }
    fs::write(&path, bytes).unwrap();
    let mut zip = ZipArchive::new(File::open(&path).unwrap()).unwrap();
    let mut sink = Vec::new();
    let damaged = zip
        .by_name("mergedimage.png")
        .and_then(|mut f| f.read_to_end(&mut sink).map_err(Into::into));
    assert!(damaged.is_err(), "the entry must be unreadable");
    let img = read_merged(&path, &Limits::default()).unwrap();
    assert_eq!(img, expected);
    // Limits still propagate.
    let tiny = Limits {
        max_canvas_pixels: 1,
        ..Limits::default()
    };
    assert!(read_merged(&path, &tiny).is_err());
}

#[test]
fn canvas_size_reads_stack_xml_only() {
    let dir = temp_dir("canvas");
    let path = dir.join("c.ora");
    build_ora(&path, r#"<image w="30" h="20"><stack/></image>"#, &[]);
    assert_eq!(canvas_size(&path), Some((30, 20)));
    assert_eq!(canvas_size(&dir.join("missing.ora")), None);
    fs::write(dir.join("junk.ora"), b"junk").unwrap();
    assert_eq!(canvas_size(&dir.join("junk.ora")), None);
}

#[test]
fn missing_or_wrong_mimetype_is_only_a_warning() {
    let dir = temp_dir("mime");
    let xml = r#"<image w="2" h="2"><stack><layer name="a" src="data/a.png"/></stack></image>"#;
    let path = dir.join("none.ora");
    build_zip(
        &path,
        &[
            ("stack.xml", xml.as_bytes().to_vec()),
            ("data/a.png", red()),
        ],
    );
    let r = read(&path, &Limits::default()).unwrap();
    assert!(r.warnings.iter().any(|w| w.contains("mimetype")));
    let path = dir.join("wrong.ora");
    build_zip(
        &path,
        &[
            ("mimetype", b"application/zip".to_vec()),
            ("stack.xml", xml.as_bytes().to_vec()),
            ("data/a.png", red()),
        ],
    );
    let r = read(&path, &Limits::default()).unwrap();
    assert!(r.warnings.iter().any(|w| w.contains("mimetype")));
    assert_eq!(r.document.layers.len(), 1);
}

#[test]
fn malformed_input_is_an_error() {
    let dir = temp_dir("bad");
    let junk = dir.join("junk.ora");
    fs::write(&junk, b"this is not a zip").unwrap();
    assert!(matches!(
        read(&junk, &Limits::default()),
        Err(OraError::Zip(_))
    ));

    let no_stack = dir.join("nostack.ora");
    build_zip(&no_stack, &[("mimetype", b"image/openraster".to_vec())]);
    assert!(matches!(
        read(&no_stack, &Limits::default()),
        Err(OraError::Invalid(_))
    ));

    for (i, xml) in [
        "<image w=\"2\" h=\"2\"><stack>",
        "<image w=\"0\" h=\"2\"><stack/></image>",
        "<image><stack/></image>",
        "<image w=\"2\" h=\"2\"/>",
    ]
    .iter()
    .enumerate()
    {
        let p = dir.join(format!("x{i}.ora"));
        build_ora(&p, xml, &[]);
        assert!(read(&p, &Limits::default()).is_err(), "{xml}");
    }

    let missing = dir.join("does-not-exist.ora");
    assert!(matches!(
        read(&missing, &Limits::default()),
        Err(OraError::Io(_))
    ));
}

#[test]
fn write_is_atomic_and_leaves_no_temp_files() {
    let dir = temp_dir("atomic");
    let path = dir.join("doc.ora");
    fs::write(&path, b"old contents").unwrap();
    write(&sample_doc(), &path).unwrap();
    assert!(read(&path, &Limits::default()).is_ok());
    let leftovers: Vec<_> = fs::read_dir(&dir)
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    assert_eq!(leftovers, ["doc.ora"]);

    // A failing write leaves the old file untouched and no temp file.
    let bad = Document {
        width: 2,
        height: 2,
        layers: vec![layer("empty", RgbaImage::new(0, 0))],
    };
    let before = fs::read(&path).unwrap();
    assert!(matches!(write(&bad, &path), Err(OraError::Invalid(_))));
    assert_eq!(fs::read(&path).unwrap(), before);
    assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
    assert!(write(&sample_doc(), &dir.join("no/such/dir/x.ora")).is_err());
}

#[test]
fn decoded_pixel_budget_is_enforced() {
    let dir = temp_dir("decoded");
    let path = dir.join("d.ora");
    let xml = r#"<image w="400" h="400"><stack><layer name="a" src="data/a.png"/></stack></image>"#;
    let data = png_bytes(&solid(400, 400, [5, 5, 5, 255]));
    assert!(data.len() < 20_000);
    build_ora(&path, xml, &[("data/a.png", data)]);
    let tight = Limits {
        max_uncompressed_bytes: 100_000,
        ..Limits::default()
    };
    assert!(matches!(
        read(&path, &tight),
        Err(OraError::LimitExceeded(_))
    ));
    assert!(read(&path, &Limits::default()).is_ok());
}

#[test]
fn extra_entries_round_trip_and_stay_openraster() {
    let dir = temp_dir("extras");
    let path = dir.join("doc.ora");
    let doc = Document {
        width: 4,
        height: 3,
        layers: vec![layer("Background", solid(4, 3, [9, 8, 7, 255]))],
    };
    let extras = vec![("app/data.json".to_string(), b"{\"a\":1}".to_vec())];
    write_with_extras(&doc, &path, &extras).unwrap();
    assert_eq!(
        read_extra(&path, "app/data.json", 100).unwrap().unwrap(),
        b"{\"a\":1}"
    );
    assert!(read_extra(&path, "app/missing", 100).unwrap().is_none());
    assert!(read_extra(&path, "app/data.json", 3).is_err(), "size limit");
    // still a plain OpenRaster file for everyone else
    assert_eq!(read(&path, &Limits::default()).unwrap().document.width, 4);
    assert!(write_with_extras(&doc, &path, &[("stack.xml".into(), vec![])]).is_err());
}
