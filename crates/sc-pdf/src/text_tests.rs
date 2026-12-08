//! Editing lines of a page's own text: the old line must leave the content stream, the new one must be real text, the
//! other lines must be untouched.

use super::*;
use crate::text::{Frame, LineEdit};
use image::Rgba;

const PAGE_W: f64 = 612.0;
const PAGE_H: f64 = 792.0;

fn temp(name: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!("sc-pdf-text-{}", std::process::id()));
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
        tracking: 0.0,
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
            links: None,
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
fn the_letter_spacing_of_the_original_is_written_with_the_new_text() {
    let src = temp("tc.pdf");
    sample(&src, "Helvetica");
    let spaced = LineEdit {
        tracking: -0.02,
        ..edit(
            "Second line to edit",
            "Second line, now changed",
            720.0,
            12.0,
            100.0,
        )
    };
    let (doc, _, content) = save(&src, "tc-out.pdf", vec![spaced]);
    assert!(text(&doc).contains("Second line, now changed"));
    // -0.02 of a 12 point font, set between the font and the text, inside the q..Q of the line (it does not leak)
    let tc = content.find(" Tc").expect("no character spacing written");
    let value: f64 = content[..tc]
        .rsplit(|c: char| c.is_whitespace())
        .next()
        .unwrap()
        .parse()
        .unwrap();
    assert!((value + 0.24).abs() < 1e-3, "Tc is {value}");
    assert!(
        content[..tc]
            .rfind("Tf")
            .is_some_and(|tf| tf > content[..tc].rfind("BT").unwrap())
    );
    assert!(content[tc..].find("Tj").unwrap() < content[tc..].find('Q').unwrap());

    // no spacing: no operator at all
    let (_, _, plain) = save(
        &src,
        "tc-none.pdf",
        vec![edit(
            "Second line to edit",
            "Second line, now changed",
            720.0,
            12.0,
            100.0,
        )],
    );
    assert!(!plain.contains(" Tc"));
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

/// Real PDFs with embedded subset fonts (made by other software), from this machine. Not part of the normal run: they
/// are not in the repository and may not exist. `SC_REAL_PDFS` (paths separated by `:`) replaces the default list.
/// Run: `cargo test -p sc-pdf real_pdf -- --ignored --nocapture`.
fn real_pdfs() -> Vec<std::path::PathBuf> {
    let list = std::env::var("SC_REAL_PDFS").unwrap_or_else(|_| {
        [
            "/System/Library/ProductDocuments/ProductGuides/ENERGY STAR.pdf",
            "/Applications/iMovie.app/Contents/Resources/Acknowledgements.pdf",
            "/Applications/GarageBand.app/Contents/Resources/GarageBand License Agreement.pdf",
        ]
        .join(":")
    });
    list.split(':')
        .map(std::path::PathBuf::from)
        .filter(|p| p.exists())
        .collect()
}

/// A line of one text run that is unique on its page, with where it sits (picture pixels at 1 px per point).
fn pick_line(doc: &Document) -> Option<(usize, String, (f64, f64), Frame)> {
    for (n, (_, page)) in doc.get_pages().into_iter().enumerate() {
        let (b, quarter) = page_view(doc, page);
        if quarter != 0 {
            continue;
        }
        let m = picture_matrix(b, quarter);
        let frame = Frame {
            m,
            pw: b[2] - b[0],
            ph: b[3] - b[1],
        };
        let runs = crate::text::page_runs(doc, page, &page_content(doc, page));
        let texts: Vec<&String> = runs.iter().map(|(_, t)| t).collect();
        // text that extraction reads back as it is: ASCII words, long enough to be a line, said once on the page
        let best = runs.iter().find(|(_, t)| {
            let t = t.trim();
            t.len() >= 14
                && t.split(' ').count() >= 3
                && t.chars().all(|c| c.is_ascii_alphabetic() || c == ' ')
                && texts.iter().filter(|o| o.trim() == t).count() == 1
        })?;
        return Some((
            n,
            best.1.clone(),
            frame.to_picture(best.0.0, best.0.1),
            frame,
        ));
    }
    None
}

fn lines_of(doc: &Document, page: u32) -> Vec<String> {
    let t = doc.extract_text(&[page]).unwrap_or_default();
    t.lines()
        .map(|l| l.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|l| !l.is_empty())
        .collect()
}

#[test]
#[ignore = "needs real PDFs on this machine (see real_pdfs)"]
fn real_pdfs_with_subset_fonts_keep_the_rest_and_swap_the_line() {
    let pdfs = real_pdfs();
    assert!(!pdfs.is_empty(), "none of the real PDFs exist here");
    for src in pdfs {
        let name = src.file_name().unwrap().to_string_lossy().into_owned();
        let before = Document::load(&src).unwrap();
        let (n, original, (px, py), frame) =
            pick_line(&before).unwrap_or_else(|| panic!("{name}: no plain line found to edit"));
        let page_no = n as u32 + 1;
        let old_lines = lines_of(&before, page_no);
        let original = original.trim().to_owned();
        let words: Vec<&str> = original.split(' ').collect();
        let variants = [
            // letters the page's subset font already has
            (
                "reordered",
                words.iter().rev().cloned().collect::<Vec<_>>().join(" "),
            ),
            // letters it may not have: the writer may fall back to a standard font, never fail
            ("new letters", format!("{original} Zqx 123")),
        ];
        for (kind, new) in variants {
            // `SC_REAL_OUT`: a directory to keep the saved files in (to look at them with another reader)
            let out = match std::env::var("SC_REAL_OUT") {
                Ok(d) => std::path::Path::new(&d).join(format!("{kind}-{name}")),
                Err(_) => temp(&format!("real-{kind}-{name}")),
            };
            let overlay =
                RgbaImage::from_pixel(frame.pw as u32, frame.ph as u32, Rgba([0, 0, 0, 0]));
            let size = 10.0;
            let report = write_edited(
                &src,
                &[PageEdit {
                    index: n,
                    change: PageChange::Overlay {
                        overlay,
                        crop: None,
                        text: vec![LineEdit {
                            text: new.clone(),
                            original: original.clone(),
                            bbox: [px, py - size * 0.8, 200.0, size],
                            baseline: py,
                            x: px,
                            size,
                            color: [0, 0, 0],
                            paper: [255, 255, 255],
                            bold: false,
                            italic: false,
                            tracking: 0.0,
                        }],
                    },
                    links: None,
                }],
                &out,
            )
            .unwrap_or_else(|e| panic!("{name} [{kind}]: save failed: {e}"));
            let after = Document::load(&out).unwrap();
            let new_lines = lines_of(&after, page_no);
            println!("{name} [{kind}]: {report:?}");
            assert_eq!(
                after.get_pages().len(),
                before.get_pages().len(),
                "{name}: page count"
            );
            let joined = new_lines.join("\n");
            // the old line is gone (the new one may contain it, then it is there once, as the new line)
            assert_eq!(
                joined.matches(&original).count(),
                new.matches(&original).count(),
                "{name} [{kind}]: old line still there"
            );
            assert!(
                joined.contains(new.trim()),
                "{name} [{kind}]: new line missing:\n{joined}"
            );
            assert_eq!(
                report.removed, 1,
                "{name} [{kind}]: old text not removed: {report:?}"
            );
            for l in old_lines
                .iter()
                .filter(|l| !l.contains(&original) && !original.contains(l.as_str()))
            {
                assert!(
                    joined.contains(l.as_str()),
                    "{name} [{kind}]: line lost: {l}"
                );
            }
            // other pages are untouched
            for p in 1..=before.get_pages().len() as u32 {
                if p != page_no {
                    assert_eq!(
                        lines_of(&before, p),
                        lines_of(&after, p),
                        "{name}: page {p} changed"
                    );
                }
            }
        }
    }
}
