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
            page.set("Annots", vec![Object::Dictionary(dictionary! { "Type" => "Annot", "Subtype" => "Link", "Rect" => vec![0.into(), 0.into(), 10.into(), 10.into()] })]);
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
    let dir = std::env::temp_dir().join(format!("vw-pdf-{}", std::process::id()));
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
            },
            PageEdit {
                index: 1,
                change: PageChange::Replace {
                    jpeg,
                    width: 1584,
                    height: 1224,
                    render_width: 1584,
                },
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
