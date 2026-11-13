//! Editing lines of a page's own text: the old line must leave the content stream, the new one must be real text, the
//! other lines must be untouched.

use super::*;
use crate::text::{Frame, LineEdit};
use image::Rgba;

const PAGE_W: f64 = 612.0;
const PAGE_H: f64 = 792.0;

fn temp(name: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!("vw-pdf-text-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    dir.join(name)
}

/// A one-page PDF: Helvetica lines, a Times line shown with a TJ array, and a line made of two separate runs.
/// `font_extra` goes into the F1 font dictionary (e.g. a subset name).
fn sample(path: &Path, base_font: &str) {
    let mut doc = Document::with_version("1.5");
    let pages_id = doc.new_object_id();
    let f1 = doc.add_object(dictionary! {
        "Type" => "Font", "Subtype" => "Type1", "BaseFont" => base_font, "Encoding" => "WinAnsiEncoding",
    });
    let f2 = doc.add_object(
        dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Times-Roman" },
    );
    let content = "\
BT /F1 12 Tf 72 740 Td (First line of the page) Tj ET\n\
BT /F1 12 Tf 72 720 Td (Second line to edit) Tj ET\n\
BT /F2 10 Tf 72 700 Td [(Third) -250 (line in ) 30 (Times)] TJ ET\n\
BT /F1 12 Tf 72 680 Td (Name:) Tj 60 0 Td (Value here) Tj ET\n\
BT /F1 12 Tf 72 660 Td (Last line stays) Tj ET\n";
    let c = doc.add_object(Stream::new(
        lopdf::Dictionary::new(),
        content.as_bytes().to_vec(),
    ));
    let page = doc.add_object(dictionary! {
        "Type" => "Page", "Parent" => pages_id, "Contents" => c,
        "Resources" => dictionary! { "Font" => dictionary! { "F1" => f1, "F2" => f2 } },
    });
    doc.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages", "Kids" => vec![Object::Reference(page)], "Count" => 1,
            "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
        }),
    );
    let catalog = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages_id });
    doc.trailer.set("Root", catalog);
    doc.save(path).unwrap();
}

/// A line the user edited: the original sat at baseline `y` (points from the bottom) from x = 72, at 1 px per point.
fn edit(original: &str, text: &str, y_from_bottom: f64, size: f64, width: f64) -> LineEdit {
    LineEdit {
        text: text.into(),
        original: original.into(),
        bbox: [72.0, PAGE_H - y_from_bottom - size * 0.8, width, size],
        baseline: PAGE_H - y_from_bottom,
        x: 72.0,
        size,
        color: [0, 0, 0],
        paper: [255, 255, 255],
        bold: false,
        italic: false,
    }
}

fn save(src: &Path, name: &str, lines: Vec<LineEdit>) -> (Document, EditReport, String) {
    let out = temp(name);
    // nothing drawn over the page: only text is edited
    let overlay = RgbaImage::from_pixel(PAGE_W as u32, PAGE_H as u32, Rgba([0, 0, 0, 0]));
    let report = write_edited(
        src,
        &[PageEdit {
            index: 0,
            change: PageChange::Overlay {
                overlay,
                crop: None,
                text: lines,
            },
        }],
        &out,
    )
    .unwrap();
    let doc = Document::load(&out).unwrap();
    let content =
        String::from_utf8_lossy(&doc.get_page_content(*doc.get_pages().values().next().unwrap()))
            .into_owned();
    (doc, report, content)
}

fn text(doc: &Document) -> String {
    doc.extract_text(&[1]).unwrap()
}

#[test]
fn an_edited_line_is_replaced_in_the_content_and_the_others_are_untouched() {
    let src = temp("a.pdf");
    sample(&src, "Helvetica");
    let (doc, report, content) = save(
        &src,
        "a-out.pdf",
        vec![edit(
            "Second line to edit",
            "Second line, now changed",
            720.0,
            12.0,
            100.0,
        )],
    );
    let t = text(&doc);
    assert!(
        !t.contains("Second line to edit"),
        "old line still extractable: {t}"
    );
    assert!(
        !content.contains("Second line to edit"),
        "old text still in the content stream"
    );
    assert!(
        t.contains("Second line, now changed"),
        "new line is not text: {t}"
    );
    for keep in [
        "First line of the page",
        "Third",
        "Times",
        "Name:",
        "Value here",
        "Last line stays",
    ] {
        assert!(t.contains(keep), "{keep:?} was lost: {t}");
    }
    // the new text is real text (Tj in a BT block) in the page's own font (WinAnsi Helvetica has every letter)
    assert!(
        content.contains("(Second line, now changed) Tj"),
        "{content}"
    );
    assert!(content.contains("/F1 12.0 Tf"), "{content}");
    assert_eq!(
        report,
        EditReport {
            lines: 1,
            removed: 1,
            covered: 0,
            standard_font: 0,
            lost_chars: 0
        }
    );
    // no page-sized picture was added for an untouched overlay
    assert!(!content.contains("SkcAnnot"));
}

#[test]
fn a_line_made_of_several_runs_and_a_tj_array_is_replaced_whole() {
    let src = temp("b.pdf");
    sample(&src, "Helvetica");
    let (doc, report, _) = save(
        &src,
        "b-out.pdf",
        vec![
            edit("Name: Value here", "Name: Changed", 680.0, 12.0, 140.0),
            edit(
                "Third line in Times",
                "Third line, edited",
                700.0,
                10.0,
                90.0,
            ),
        ],
    );
    let t = text(&doc);
    assert!(
        !t.contains("Value here") && !t.contains("Third line in") && !t.contains("Times"),
        "{t}"
    );
    assert!(
        t.contains("Name: Changed") && t.contains("Third line, edited"),
        "{t}"
    );
    assert!(
        t.contains("First line of the page")
            && t.contains("Second line to edit")
            && t.contains("Last line stays"),
        "{t}"
    );
    assert_eq!((report.lines, report.removed, report.covered), (2, 2, 0));
}

#[test]
fn a_deleted_line_leaves_nothing_behind() {
    let src = temp("c.pdf");
    sample(&src, "Helvetica");
    let (doc, report, _) = save(
        &src,
        "c-out.pdf",
        vec![edit("Last line stays", "", 660.0, 12.0, 90.0)],
    );
    let t = text(&doc);
    assert!(
        !t.contains("Last line stays") && t.contains("Second line to edit"),
        "{t}"
    );
    assert_eq!((report.removed, report.covered), (1, 0));
}

#[test]
fn letters_the_page_font_lacks_fall_back_to_a_standard_font_without_failing() {
    let src = temp("d.pdf");
    // a subset font: only the letters the page already shows are known to be in it
    sample(&src, "ABCDEF+Helvetica");
    let (doc, report, content) = save(
        &src,
        "d-out.pdf",
        vec![edit("Last line stays", "Zzz wholly new", 660.0, 12.0, 90.0)],
    );
    let t = text(&doc);
    assert!(
        t.contains("Zzz wholly new") && !t.contains("Last line stays"),
        "{t}"
    );
    assert_eq!(
        (report.standard_font, report.removed, report.covered),
        (1, 1, 0)
    );
    assert!(content.contains("/SkcF1 12.0 Tf"), "{content}");
    // the standard font is a resource of the page
    let page = *doc.get_pages().values().next().unwrap();
    assert!(
        doc.get_page_fonts(page)
            .unwrap()
            .contains_key(b"SkcF1".as_slice())
    );
    // …but letters the subset does show are written in the page's own font
    let (_, report, content) = save(
        &src,
        "d2-out.pdf",
        vec![edit(
            "Last line stays",
            "Last stays line",
            660.0,
            12.0,
            90.0,
        )],
    );
    assert_eq!(report.standard_font, 0, "{content}");
    assert!(
        content.contains("/F1 12.0 Tf") && content.contains("(Last stays line) Tj"),
        "{content}"
    );
}

#[test]
fn characters_no_font_can_write_are_counted_not_fatal() {
    let src = temp("e.pdf");
    sample(&src, "ABCDEF+Helvetica");
    let (doc, report, _) = save(
        &src,
        "e-out.pdf",
        vec![edit("Last line stays", "Zzz 日本", 660.0, 12.0, 90.0)],
    );
    assert_eq!(report.lost_chars, 2);
    assert!(text(&doc).contains("Zzz ??"));
}

#[test]
fn text_that_cannot_be_found_is_covered_and_nothing_else_is_removed() {
    let src = temp("f.pdf");
    sample(&src, "Helvetica");
    let (doc, report, content) = save(
        &src,
        "f-out.pdf",
        vec![edit(
            "Not on this page at all",
            "Something",
            500.0,
            12.0,
            90.0,
        )],
    );
    assert_eq!((report.covered, report.removed), (1, 0));
    let t = text(&doc);
    for keep in [
        "First line of the page",
        "Second line to edit",
        "Name:",
        "Last line stays",
        "Something",
    ] {
        assert!(t.contains(keep), "{keep:?}: {t}");
    }
    // the paper colour is painted over the line's box
    assert!(content.contains("1.0 1.0 1.0 rg"), "{content}");
}

#[test]
fn a_page_without_edits_keeps_its_content_bytes() {
    let src = temp("g.pdf");
    sample(&src, "Helvetica");
    let (doc, report, content) = save(&src, "g-out.pdf", vec![]);
    assert_eq!(report, EditReport::default());
    assert!(content.contains("(Second line to edit) Tj") && !content.contains("SkcAnnot"));
    assert!(text(&doc).contains("Last line stays"));
}

#[test]
fn the_picture_maps_onto_the_page_and_back_for_every_quarter_turn() {
    let b = [0.0, 0.0, 600.0, 800.0];
    for quarter in 0..4 {
        let (pw, ph) = if quarter % 2 == 1 {
            (800.0, 600.0)
        } else {
            (600.0, 800.0)
        };
        let f = Frame {
            m: picture_matrix(b, quarter),
            pw,
            ph,
        };
        for (x, y) in [(10.0, 20.0), (pw - 5.0, ph - 7.0), (pw / 2.0, ph / 3.0)] {
            let (px, py) = f.to_page(x, y);
            let (bx, by) = f.to_picture(px, py);
            assert!(
                (bx - x).abs() < 1e-6 && (by - y).abs() < 1e-6,
                "quarter {quarter}: ({x}, {y}) -> ({bx}, {by})"
            );
        }
    }
}
