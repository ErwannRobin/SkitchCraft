//! Font loading, glyph layout and glyph outlines (as tiny-skia paths).

use crate::AnnotateError;
use ab_glyph::{Font, FontArc, FontVec, OutlineCurve, PxScale, ScaleFont};
use tiny_skia as sk;

/// Fonts used for text and marker numbers. May be empty.
#[derive(Clone, Default)]
pub struct FontSet {
    regular: Option<FontArc>,
    bold: Option<FontArc>,
    /// Name of the picked family (for diagnostics).
    family: Option<String>,
    /// True when the picked face is a real bold face.
    is_bold: bool,
}

/// Family preference order; the last fallback is "any bold sans-serif".
const PREFERRED: [&str; 5] = [
    "Arial Rounded MT Bold",
    "Helvetica Neue",
    "Segoe UI",
    "Arial",
    "DejaVu Sans",
];

fn load_face(db: &fontdb::Database, id: fontdb::ID) -> Option<FontArc> {
    db.with_face_data(id, |data, index| {
        FontVec::try_from_vec_and_index(data.to_vec(), index).ok()
    })
    .flatten()
    .map(FontArc::new)
}

impl FontSet {
    /// An empty set; text and marker numbers are skipped with a warning.
    pub fn empty() -> FontSet {
        FontSet::default()
    }

    /// Loads system fonts. Picks the first family of Arial Rounded MT Bold,
    /// Helvetica Neue, Segoe UI, Arial, DejaVu Sans, then any sans-serif that
    /// has a bold face. Falls back to a regular face only if none has one.
    pub fn system() -> FontSet {
        let mut db = fontdb::Database::new();
        db.load_system_fonts();
        let mut candidates: Vec<fontdb::Family> =
            PREFERRED.iter().map(|n| fontdb::Family::Name(n)).collect();
        candidates.push(fontdb::Family::SansSerif);
        let query = |fam: &[fontdb::Family], weight| {
            db.query(&fontdb::Query {
                families: fam,
                weight,
                stretch: fontdb::Stretch::Normal,
                style: fontdb::Style::Normal,
            })
        };
        let name_of = |id| {
            db.face(id).map(|f| {
                let fam = f.families.first().map(|(n, _)| n.as_str()).unwrap_or("?");
                format!("{fam} (weight {})", f.weight.0)
            })
        };
        let mut regular_fallback: Option<FontSet> = None;
        for (i, fam) in candidates.iter().enumerate() {
            let fams = [*fam];
            // The "Arial Rounded MT Bold" family is bold by design even when its weight is 400.
            let inherently_bold = i == 0;
            if let Some(id) = query(&fams, fontdb::Weight::BOLD) {
                let weight_ok = db.face(id).is_some_and(|f| f.weight.0 >= 600);
                if (weight_ok || inherently_bold)
                    && let Some(face) = load_face(&db, id)
                {
                    return FontSet {
                        regular: Some(face.clone()),
                        bold: Some(face),
                        family: name_of(id),
                        is_bold: true,
                    };
                }
            }
            if regular_fallback.is_none()
                && let Some(id) = query(&fams, fontdb::Weight::NORMAL)
                && let Some(face) = load_face(&db, id)
            {
                regular_fallback = Some(FontSet {
                    regular: Some(face),
                    bold: None,
                    family: name_of(id),
                    is_bold: false,
                });
            }
        }
        regular_fallback.unwrap_or_default()
    }

    /// Builds a set from raw TTF/OTF bytes.
    pub fn from_bytes(regular: Vec<u8>, bold: Option<Vec<u8>>) -> Result<FontSet, AnnotateError> {
        let parse = |v: Vec<u8>| {
            FontVec::try_from_vec(v)
                .map(FontArc::new)
                .map_err(|e| AnnotateError::Font(e.to_string()))
        };
        let bold = bold.map(parse).transpose()?;
        Ok(FontSet {
            regular: Some(parse(regular)?),
            is_bold: bold.is_some(),
            bold,
            family: None,
        })
    }

    /// True when no font is available.
    pub fn is_empty(&self) -> bool {
        self.regular.is_none()
    }

    /// Family (and weight) of the loaded system font, if known.
    pub fn family(&self) -> Option<&str> {
        self.family.as_deref()
    }

    /// True when the face used for text is a real bold face.
    pub fn is_bold(&self) -> bool {
        self.is_bold
    }

    pub(crate) fn bold_or_regular(&self) -> Option<&FontArc> {
        self.bold.as_ref().or(self.regular.as_ref())
    }
}

fn units_per_em(font: &FontArc) -> f32 {
    let h = font.height_unscaled();
    font.units_per_em().filter(|u| *u > 0.0).unwrap_or(h)
}

fn px_scale(font: &FontArc, size: f32) -> PxScale {
    // ab_glyph scales by line height; convert from em size.
    let h = font.height_unscaled();
    let upem = units_per_em(font);
    PxScale::from(if upem > 0.0 { size * h / upem } else { size })
}

/// Width in pixels of one line at em size `size`.
pub(crate) fn line_width(font: &FontArc, size: f32, line: &str) -> f32 {
    let scaled = font.as_scaled(px_scale(font, size));
    let mut x = 0.0;
    let mut prev = None;
    for ch in line.chars().filter(|c| *c != '\r') {
        let id = font.glyph_id(ch);
        if let Some(p) = prev {
            x += scaled.kern(p, id);
        }
        x += scaled.h_advance(id);
        prev = Some(id);
    }
    x
}

/// Appends the outlines of one line to `pb` (font curves become path segments).
pub(crate) fn add_line_outline(
    pb: &mut sk::PathBuilder,
    font: &FontArc,
    size: f32,
    x0: f32,
    baseline: f32,
    line: &str,
) {
    let scaled = font.as_scaled(px_scale(font, size));
    let k = size / units_per_em(font);
    let mut x = x0;
    let mut prev = None;
    for ch in line.chars().filter(|c| *c != '\r') {
        let id = font.glyph_id(ch);
        if let Some(p) = prev {
            x += scaled.kern(p, id);
        }
        if let Some(outline) = font.outline(id) {
            let tp = |p: ab_glyph::Point| (x + p.x * k, baseline - p.y * k);
            let mut end: Option<(f32, f32)> = None;
            let mut open = false;
            for curve in &outline.curves {
                let start = match curve {
                    OutlineCurve::Line(a, _)
                    | OutlineCurve::Quad(a, _, _)
                    | OutlineCurve::Cubic(a, _, _, _) => tp(*a),
                };
                let continues = end
                    .is_some_and(|e| (e.0 - start.0).abs() < 1e-3 && (e.1 - start.1).abs() < 1e-3);
                if !continues {
                    if open {
                        pb.close();
                    }
                    pb.move_to(start.0, start.1);
                    open = true;
                }
                end = Some(match curve {
                    OutlineCurve::Line(_, b) => {
                        let b = tp(*b);
                        pb.line_to(b.0, b.1);
                        b
                    }
                    OutlineCurve::Quad(_, b, c) => {
                        let (b, c) = (tp(*b), tp(*c));
                        pb.quad_to(b.0, b.1, c.0, c.1);
                        c
                    }
                    OutlineCurve::Cubic(_, b, c, d) => {
                        let (b, c, d) = (tp(*b), tp(*c), tp(*d));
                        pb.cubic_to(b.0, b.1, c.0, c.1, d.0, d.1);
                        d
                    }
                });
            }
            if open {
                pb.close();
            }
        }
        x += scaled.h_advance(id);
        prev = Some(id);
    }
}
