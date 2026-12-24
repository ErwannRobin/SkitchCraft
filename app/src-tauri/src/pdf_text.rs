//! Edited lines of a PDF page's own text, as the app sends them with a page to save (see `sc_pdf::LineEdit`).

use sc_annotate::{Annotation, Color, Point, Rect};
use serde::{Deserialize, Serialize};

/// One edited line (picture pixels of the page's rendered picture).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfLineEdit {
    pub text: String,
    pub original: String,
    #[serde(rename = "box")]
    pub bbox: Rect,
    pub baseline: f64,
    pub x: f64,
    pub size: f64,
    pub color: Color,
    pub paper: Color,
    #[serde(default)]
    pub bold: bool,
    #[serde(default)]
    pub italic: bool,
    /// Letter spacing, in font sizes.
    #[serde(default)]
    pub tracking: f64,
}

impl PdfLineEdit {
    /// The line as the PDF writer takes it.
    pub fn line_edit(&self) -> sc_pdf::LineEdit {
        sc_pdf::LineEdit {
            text: self.text.clone(),
            original: self.original.clone(),
            bbox: [self.bbox.x, self.bbox.y, self.bbox.width, self.bbox.height],
            baseline: self.baseline,
            x: self.x,
            size: self.size,
            color: [self.color.r, self.color.g, self.color.b],
            paper: [self.paper.r, self.paper.g, self.paper.b],
            bold: self.bold,
            italic: self.italic,
            tracking: self.tracking,
        }
    }

    /// The line as plain objects, for a page that is saved as a picture: paper over the old text, the new text over it.
    pub fn baked(&self, n: usize) -> Vec<Annotation> {
        let mut out = vec![Annotation::Rect {
            id: format!("pdf-line-{n}-paper"),
            bounds: self.bbox,
            stroke: None,
            fill: Some(Color {
                a: 255,
                ..self.paper
            }),
            corner_radius: 0.0,
            rotation: 0.0,
            outline: Color {
                r: 255,
                g: 255,
                b: 255,
                a: 0,
            },
        }];
        if !self.text.trim().is_empty() {
            out.push(Annotation::Text {
                id: format!("pdf-line-{n}-text"),
                position: Point {
                    x: self.x,
                    y: self.baseline - 0.8 * self.size,
                },
                content: self.text.clone(),
                color: Color {
                    a: 255,
                    ..self.color
                },
                size: self.size,
                background: None,
                rotation: 0.0,
                outline: Color {
                    r: 0,
                    g: 0,
                    b: 0,
                    a: 0,
                },
            });
        }
        out
    }
}

/// The objects of a page that is saved as a picture: the edited lines (`edits`) as plain objects, then
/// `annotations`. The lines are the page's own content: they come first, under everything drawn on the page, so
/// the spotlights' dim layer darkens them and a magnifier shows them (not the old text of the page) wherever those
/// are in the list. The same as on a page that keeps its text, where they are written under the layer of
/// annotations, and as on screen (`pageTextFirst`, `app/src/annotate/spotlight.ts`).
pub fn with_baked_edits(annotations: &[Annotation], edits: &[PdfLineEdit]) -> Vec<Annotation> {
    edits
        .iter()
        .enumerate()
        .flat_map(|(n, e)| e.baked(n))
        .chain(annotations.iter().cloned())
        .collect()
}

/// What a save could not do exactly for edited lines (shown to the user as a note; the save itself went through).
#[derive(Debug, Default, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfSaveNotes {
    /// Lines written in a standard font because the page's font lacks some letters.
    pub standard_font: usize,
    /// Lines whose old text could not be removed from the page, so it is covered instead.
    pub covered: usize,
    /// Pages saved as a picture (their text is no longer text).
    pub flattened_pages: usize,
    /// Characters no font could write.
    pub lost_chars: usize,
}

impl PdfSaveNotes {
    pub fn from_report(r: &sc_pdf::EditReport) -> Self {
        Self {
            standard_font: r.standard_font,
            covered: r.covered,
            flattened_pages: 0,
            lost_chars: r.lost_chars,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const JSON: &str = r#"{"text":"New","original":"Old","box":{"x":10,"y":20,"width":100,"height":20},"baseline":36,
        "x":10,"size":20,"color":{"r":1,"g":2,"b":3,"a":255},"paper":{"r":250,"g":250,"b":250,"a":255},"bold":false,"italic":true}"#;

    #[test]
    fn reads_what_the_app_sends_and_hands_it_to_the_writer() {
        let e: PdfLineEdit = serde_json::from_str(JSON).unwrap();
        let l = e.line_edit();
        assert_eq!((l.text.as_str(), l.original.as_str()), ("New", "Old"));
        assert_eq!(l.bbox, [10.0, 20.0, 100.0, 20.0]);
        assert_eq!((l.baseline, l.x, l.size), (36.0, 10.0, 20.0));
        assert_eq!(
            (l.color, l.paper, l.bold, l.italic),
            ([1, 2, 3], [250, 250, 250], false, true)
        );
    }

    #[test]
    fn a_page_saved_as_a_picture_gets_paper_and_text_objects() {
        let e: PdfLineEdit = serde_json::from_str(JSON).unwrap();
        let a = e.baked(0);
        assert_eq!(a.len(), 2);
        assert!(matches!(&a[0], Annotation::Rect { fill: Some(c), .. } if c.r == 250));
        assert!(
            matches!(&a[1], Annotation::Text { position, content, .. } if position.y == 20.0 && content == "New")
        );
        let mut gone = e;
        gone.text.clear();
        assert_eq!(
            gone.baked(0).len(),
            1,
            "a deleted line leaves only its paper"
        );
    }

    fn spotlight(id: &str, x: f64, width: f64) -> Annotation {
        serde_json::from_value(serde_json::json!({"kind": "spotlight", "id": id,
            "bounds": {"x": x, "y": 0, "width": width, "height": 10}, "dim": 0.5}))
        .unwrap()
    }
    fn label(id: &str) -> Annotation {
        serde_json::from_value(serde_json::json!({"kind": "rect", "id": id,
            "bounds": {"x": 30, "y": 0, "width": 4, "height": 4}, "stroke": null,
            "fill": {"r": 255, "g": 0, "b": 0, "a": 255}, "cornerRadius": 0}))
        .unwrap()
    }
    fn ids(list: &[Annotation]) -> Vec<String> {
        list.iter()
            .map(|a| {
                serde_json::to_value(a).unwrap()["id"]
                    .as_str()
                    .unwrap()
                    .to_owned()
            })
            .collect()
    }

    #[test]
    fn baked_lines_go_under_everything_drawn_on_the_page() {
        let e: PdfLineEdit = serde_json::from_str(JSON).unwrap();
        let edits = [e.clone(), e];
        // the lines are the page: first, so under the dim layer of the spotlights wherever it is drawn
        let list = [
            label("r"),
            spotlight("bad", 0.0, -5.0),
            label("q"),
            spotlight("a", 0.0, 10.0),
            label("top"),
            spotlight("b", 50.0, 10.0),
        ];
        assert_eq!(
            ids(&with_baked_edits(&list, &edits)),
            [
                "pdf-line-0-paper",
                "pdf-line-0-text",
                "pdf-line-1-paper",
                "pdf-line-1-text",
                "r",
                "bad",
                "q",
                "a",
                "top",
                "b"
            ]
        );
        // no dim layer: first all the same
        let plain = [label("r"), spotlight("bad", 0.0, -5.0)];
        assert_eq!(
            ids(&with_baked_edits(&plain, &edits[..1])),
            ["pdf-line-0-paper", "pdf-line-0-text", "r", "bad"]
        );
        assert_eq!(ids(&with_baked_edits(&[], &edits[..1])).len(), 2);
        assert!(with_baked_edits(&plain, &[]).len() == 2);
    }

    #[test]
    fn a_magnifier_on_a_page_saved_as_a_picture_shows_the_edited_line_not_the_old_text() {
        // a redaction makes the page a picture; the magnifier comes before it in the list, and has no dim layer
        // to put the line under: its bubble must show the line as edited (its paper, 250), not the page (200)
        let mut e: PdfLineEdit = serde_json::from_str(JSON).unwrap();
        e.text.clear();
        let (w, h) = (160u32, 120u32);
        let ann = |v: serde_json::Value| -> Annotation { serde_json::from_value(v).unwrap() };
        // the source (20, 24) 10 x 10 lies in the line's box; the bubble is (90, 80) 20 x 20
        let magnifier = ann(serde_json::json!({"kind": "magnifier", "id": "m",
            "source": {"x": 20, "y": 24, "width": 10, "height": 10}, "center": {"x": 100, "y": 90},
            "zoom": 2, "shape": "rect", "pixelated": true, "connector": false,
            "stroke": {"color": {"r": 0, "g": 0, "b": 255, "a": 255}, "width": 0}}));
        let redaction = ann(serde_json::json!({"kind": "redaction", "id": "x",
            "bounds": {"x": 140, "y": 4, "width": 10, "height": 10}, "method": "solid"}));
        for list in [
            vec![magnifier.clone(), redaction.clone()],
            vec![redaction, label("top"), magnifier],
        ] {
            let mut pixels = [200u8, 200, 200, 255].repeat((w * h) as usize);
            let list = with_baked_edits(&list, std::slice::from_ref(&e));
            let report =
                sc_annotate::render(w, h, &mut pixels, &list, &sc_annotate::FontSet::empty())
                    .unwrap();
            assert!(report.redactions_verified);
            let px = |x: u32, y: u32| {
                let i = ((y * w + x) * 4) as usize;
                [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]]
            };
            assert_eq!(px(25, 29), [250, 250, 250, 255], "the edited line");
            assert_eq!(px(100, 90), [250, 250, 250, 255], "the line, enlarged");
            assert_eq!(px(95, 85), [250, 250, 250, 255], "the line, enlarged");
            assert_eq!(
                px(80, 70),
                [200, 200, 200, 255],
                "the page beside the bubble"
            );
            assert_eq!(px(145, 9), [0, 0, 0, 255], "the redaction");
        }
    }

    #[test]
    fn an_edited_line_of_a_page_saved_as_a_picture_is_dimmed_like_the_page() {
        // the paper of the line (250) lies outside the spotlight: darkened like the page around it, not left bright
        let mut e: PdfLineEdit = serde_json::from_str(JSON).unwrap();
        e.text.clear();
        let (w, h) = (120u32, 50u32);
        let mut pixels = [200u8, 200, 200, 255].repeat((w * h) as usize);
        let list = with_baked_edits(&[spotlight("a", 0.0, 8.0)], &[e]);
        sc_annotate::render(w, h, &mut pixels, &list, &sc_annotate::FontSet::empty()).unwrap();
        let px = |x: u32, y: u32| {
            let i = ((y * w + x) * 4) as usize;
            [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]]
        };
        assert_eq!(px(4, 4), [200, 200, 200, 255], "inside the spotlight");
        assert_eq!(px(60, 45), [100, 100, 100, 255], "the page");
        assert_eq!(px(60, 30), [125, 125, 125, 255], "the edited line");
    }
}
