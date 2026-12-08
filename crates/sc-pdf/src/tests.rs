use super::*;
use image::Rgba;

/// A two-page PDF with some text on each page; page 2 is turned a quarter and has a link.
fn sample(path: &Path) {
    let mut doc = Document::with_version("1.5");
    let pages_id = doc.new_object_id();
    let font = doc.add_object(
        dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica" },
    );
    let mut kids = Vec::new();
    for (i, text) in ["SECRET-ONE", "SECRET-TWO"].iter().enumerate() {
        let content = format!("BT /F1 24 Tf 72 700 Td ({text}) Tj ET");
        let c = doc.add_object(Stream::new(lopdf::Dictionary::new(), content.into_bytes()));
        let mut page = dictionary! {
            "Type" => "Page", "Parent" => pages_id, "Contents" => c,
            "Resources" => dictionary! { "Font" => dictionary! { "F1" => font } },
        };
        if i == 1 {
            page.set("Rotate", 90);
            page.set("Annots", vec![
                Object::Dictionary(dictionary! { "Type" => "Annot", "Subtype" => "Link", "Rect" => vec![0.into(), 0.into(), 10.into(), 10.into()] }),
                Object::Dictionary(dictionary! { "Type" => "Annot", "Subtype" => "Text", "Rect" => vec![20.into(), 20.into(), 30.into(), 30.into()] }),
            ]);
        }
        kids.push(Object::Reference(doc.add_object(page)));
    }
    doc.objects.insert(pages_id, Object::Dictionary(dictionary! {
        "Type" => "Pages", "Kids" => kids, "Count" => 2, "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
    }));
    let catalog = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages_id });
    doc.trailer.set("Root", catalog);
    doc.save(path).unwrap();
}

fn text_of(doc: &Document, i: usize) -> String {
    let id = *doc.get_pages().values().nth(i).unwrap();
    String::from_utf8_lossy(&doc.get_page_content(id)).into_owned()
}

#[test]
fn overlay_keeps_the_page_and_replace_drops_it() {
    let dir = std::env::temp_dir().join(format!("sc-pdf-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let src = dir.join("in.pdf");
    let out = dir.join("out.pdf");
    sample(&src);
    assert_eq!(page_count(&src).unwrap(), 2);
    let overlay = RgbaImage::from_pixel(612, 792, Rgba([255, 0, 0, 128]));
    // the bytes are embedded as they are; the writer does not decode them
    let jpeg = vec![0xFF, 0xD8, 0xFF, 0xD9];
    write_edited(
        &src,
        &[
            PageEdit {
                index: 0,
                change: PageChange::Overlay {
                    overlay,
                    crop: Some([0.0, 0.0, 306.0, 396.0]),
                    text: vec![],
                },
                links: None,
            },
            PageEdit {
                index: 1,
                change: PageChange::Replace {
                    jpeg,
                    width: 1584,
                    height: 1224,
                    render_width: 1584,
                },
                links: None,
            },
        ],
        &out,
    )
    .unwrap();

    let doc = Document::load(&out).unwrap();
    assert_eq!(doc.get_pages().len(), 2);
    // page 1: its text is still there, the drawing is on top, the crop is the top-left quarter
    let t1 = text_of(&doc, 0);
    assert!(t1.contains("SECRET-ONE") && t1.contains("SkcAnnot"));
    let p1 = *doc.get_pages().values().next().unwrap();
    let crop = rect(
        doc.get_dictionary(p1)
            .unwrap()
            .get(b"CropBox")
            .ok()
            .cloned(),
    )
    .unwrap();
    assert!(
        (crop[0] - 0.0).abs() < 0.01
            && (crop[1] - 396.0).abs() < 0.01
            && (crop[2] - 306.0).abs() < 0.01
            && (crop[3] - 792.0).abs() < 0.01,
        "{crop:?}"
    );
    // page 2: replaced by the picture, its text and link gone, upright, the turned page's size (792 x 612 points)
    let t2 = text_of(&doc, 1);
    assert!(!t2.contains("SECRET-TWO") && t2.contains("SkcPage"));
    let p2 = *doc.get_pages().values().nth(1).unwrap();
    let d2 = doc.get_dictionary(p2).unwrap();
    assert!(d2.get(b"Annots").is_err());
    let mb = rect(d2.get(b"MediaBox").ok().cloned()).unwrap();
    assert!(
        (mb[2] - 792.0).abs() < 0.5 && (mb[3] - 612.0).abs() < 0.5,
        "{mb:?}"
    );
    let all = std::fs::read(&out).unwrap();
    assert!(
        !all.windows(10).any(|w| w == b"SECRET-TWO"),
        "the replaced page's text left the file"
    );
}

#[test]
fn turned_pages_map_the_picture_onto_the_box() {
    let b = [0.0, 0.0, 600.0, 800.0];
    // a quarter turn: the picture's bottom left is the box's bottom right, its right edge runs up the box
    let m = picture_matrix(b, 1);
    assert_eq!(apply(&m, 0.0, 0.0), (600.0, 0.0));
    assert_eq!(apply(&m, 1.0, 0.0), (600.0, 800.0));
    assert_eq!(apply(&m, 0.0, 1.0), (0.0, 0.0));
}

fn temp(name: &str) -> (std::path::PathBuf, std::path::PathBuf) {
    let dir = std::env::temp_dir().join(format!("sc-pdf-links-{name}-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let src = dir.join("in.pdf");
    sample(&src);
    (src, dir.join("out.pdf"))
}

fn blank_overlay(w: u32, h: u32) -> PageChange {
    PageChange::Overlay {
        overlay: RgbaImage::from_pixel(w, h, Rgba([0, 0, 0, 0])),
        crop: None,
        text: vec![],
    }
}

/// The annotations of a page of the saved file, as dictionaries.
fn annots(doc: &Document, i: usize) -> Vec<lopdf::Dictionary> {
    let id = *doc.get_pages().values().nth(i).unwrap();
    let Ok(a) = doc.get_dictionary(id).unwrap().get(b"Annots") else {
        return vec![];
    };
    let a = match a {
        Object::Reference(r) => doc.get_object(*r).unwrap(),
        o => o,
    };
    a.as_array()
        .unwrap()
        .iter()
        .map(|e| match e {
            Object::Reference(r) => doc.get_dictionary(*r).unwrap().clone(),
            Object::Dictionary(d) => d.clone(),
            _ => panic!("odd annotation"),
        })
        .collect()
}

fn subtype(d: &lopdf::Dictionary) -> &[u8] {
    d.get(b"Subtype").unwrap().as_name().unwrap()
}

fn rect_of(d: &lopdf::Dictionary) -> [f64; 4] {
    rect(d.get(b"Rect").ok().cloned()).unwrap()
}

fn close(a: [f64; 4], b: [f64; 4]) -> bool {
    a.iter().zip(b).all(|(x, y)| (x - y).abs() < 0.05)
}

fn url_link(rect: [f64; 4], url: &str) -> LinkOut {
    LinkOut {
        rect,
        target: LinkTarget::Url(url.into()),
    }
}

#[test]
fn overlay_page_gets_exactly_the_given_links() {
    let (src, out) = temp("some");
    // page 2 is turned a quarter: shown 792 wide, 612 high
    write_edited(
        &src,
        &[PageEdit {
            index: 1,
            change: blank_overlay(792, 612),
            links: Some(vec![
                url_link([100.0, 50.0, 200.0, 20.0], "https://example.org/a"),
                LinkOut {
                    rect: [0.0, 0.0, 792.0, 612.0],
                    target: LinkTarget::Page(0),
                },
            ]),
        }],
        &out,
    )
    .unwrap();
    let doc = Document::load(&out).unwrap();
    let a = annots(&doc, 1);
    assert_eq!(a.len(), 3, "the note and the two new links");
    assert_eq!(subtype(&a[0]), b"Text");
    assert!(a[1..].iter().all(|d| subtype(d) == b"Link"));
    let uri = a[1].get(b"A").unwrap().as_dict().unwrap();
    assert_eq!(
        uri.get(b"URI").unwrap().as_str().unwrap(),
        b"https://example.org/a"
    );
    // a quarter turn: picture (x, y) is page (y, x) on a 612 x 792 box
    assert!(
        close(rect_of(&a[1]), [50.0, 100.0, 70.0, 300.0]),
        "{:?}",
        rect_of(&a[1])
    );
    let page0 = *doc.get_pages().values().next().unwrap();
    let dest = a[2].get(b"Dest").unwrap().as_array().unwrap();
    assert_eq!(dest[0].as_reference().unwrap(), page0);
    assert!(
        close(rect_of(&a[2]), [0.0, 0.0, 612.0, 792.0]),
        "{:?}",
        rect_of(&a[2])
    );
}

#[test]
fn no_links_removes_only_the_links() {
    let (src, out) = temp("none");
    write_edited(
        &src,
        &[PageEdit {
            index: 1,
            change: blank_overlay(792, 612),
            links: Some(vec![]),
        }],
        &out,
    )
    .unwrap();
    let a = annots(&Document::load(&out).unwrap(), 1);
    assert_eq!(a.len(), 1);
    assert_eq!(subtype(&a[0]), b"Text");
}

#[test]
fn links_left_alone_stay() {
    let (src, out) = temp("alone");
    write_edited(
        &src,
        &[PageEdit {
            index: 1,
            change: blank_overlay(792, 612),
            links: None,
        }],
        &out,
    )
    .unwrap();
    let a = annots(&Document::load(&out).unwrap(), 1);
    assert_eq!(a.len(), 2);
    assert!(a.iter().any(|d| subtype(d) == b"Link"));
}

#[test]
fn a_flattened_page_keeps_the_links_it_is_given() {
    let (src, out) = temp("flat");
    let replace = || PageChange::Replace {
        jpeg: vec![0xFF, 0xD8, 0xFF, 0xD9],
        width: 1584,
        height: 1224,
        render_width: 1584,
    };
    write_edited(
        &src,
        &[PageEdit {
            index: 1,
            change: replace(),
            links: Some(vec![
                url_link([100.0, 100.0, 200.0, 50.0], "mailto:me@example.org"),
                // partly outside: clipped; fully outside: dropped
                url_link([1500.0, 1200.0, 200.0, 100.0], "http://example.org"),
                url_link([2000.0, 10.0, 20.0, 20.0], "http://example.org/out"),
            ]),
        }],
        &out,
    )
    .unwrap();
    let doc = Document::load(&out).unwrap();
    let a = annots(&doc, 1);
    assert_eq!(a.len(), 2);
    // the page is 792 x 612 points for 1584 x 1224 pixels: half a point per pixel, y up from the bottom
    assert!(
        close(rect_of(&a[0]), [50.0, 612.0 - 75.0, 150.0, 612.0 - 50.0]),
        "{:?}",
        rect_of(&a[0])
    );
    assert!(
        close(rect_of(&a[1]), [750.0, 0.0, 792.0, 12.0]),
        "{:?}",
        rect_of(&a[1])
    );
    assert!(a.iter().all(|d| subtype(d) == b"Link"));
    // nothing given: no annotations, as before
    write_edited(
        &src,
        &[PageEdit {
            index: 1,
            change: replace(),
            links: None,
        }],
        &out,
    )
    .unwrap();
    assert!(annots(&Document::load(&out).unwrap(), 1).is_empty());
}

#[test]
fn links_that_cannot_be_written_are_skipped() {
    let (src, out) = temp("bad");
    write_edited(
        &src,
        &[PageEdit {
            index: 1,
            change: blank_overlay(792, 612),
            links: Some(vec![
                url_link([0.0, 0.0, 10.0, 10.0], "file:///etc/passwd"),
                url_link([0.0, 0.0, 10.0, 10.0], "https://exämple.org"),
                url_link([0.0, 0.0, 10.0, 10.0], "https://a.b/\u{7}"),
                LinkOut {
                    rect: [0.0, 0.0, 10.0, 10.0],
                    target: LinkTarget::Page(999),
                },
                url_link([0.0, 0.0, 10.0, 10.0], "https://ok.org"),
            ]),
        }],
        &out,
    )
    .unwrap();
    let a = annots(&Document::load(&out).unwrap(), 1);
    assert_eq!(a.len(), 2, "the note and the one good link");
}
