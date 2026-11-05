//! Font loading and glyph layout.

use crate::AnnotateError;
use ab_glyph::{Font, FontArc, FontVec, PxScale, ScaleFont, point};

/// Fonts used for text and marker numbers. May be empty.
#[derive(Clone, Default)]
pub struct FontSet {
    regular: Option<FontArc>,
    bold: Option<FontArc>,
    /// Name of the picked family (for diagnostics).
    family: Option<String>,
}

const PREFERRED: [&str; 5] = [
    "Arial",
    "Helvetica",
    "Segoe UI",
    "DejaVu Sans",
    "Liberation Sans",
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

    /// Loads system fonts, preferring Arial, Helvetica, Segoe UI, DejaVu Sans,
    /// Liberation Sans, then any sans-serif. Empty if nothing usable is found.
    pub fn system() -> FontSet {
        let mut db = fontdb::Database::new();
        db.load_system_fonts();
        let mut candidates: Vec<fontdb::Family> =
            PREFERRED.iter().map(|n| fontdb::Family::Name(n)).collect();
        candidates.push(fontdb::Family::SansSerif);
        for fam in candidates {
            let fams = [fam];
            let q = |weight| fontdb::Query {
                families: &fams,
                weight,
                stretch: fontdb::Stretch::Normal,
                style: fontdb::Style::Normal,
            };
            let Some(id) = db.query(&q(fontdb::Weight::NORMAL)) else {
                continue;
            };
            let Some(regular) = load_face(&db, id) else {
                continue;
            };
            let bold = db
                .query(&q(fontdb::Weight::BOLD))
                .filter(|b| db.face(*b).is_some_and(|f| f.weight.0 >= 600))
                .and_then(|b| load_face(&db, b));
            let family = db
                .face(id)
                .and_then(|f| f.families.first().map(|(n, _)| n.clone()));
            return FontSet {
                regular: Some(regular),
                bold,
                family,
            };
        }
        FontSet::default()
    }

    /// Builds a set from raw TTF/OTF bytes.
    pub fn from_bytes(regular: Vec<u8>, bold: Option<Vec<u8>>) -> Result<FontSet, AnnotateError> {
        let parse = |v: Vec<u8>| {
            FontVec::try_from_vec(v)
                .map(FontArc::new)
                .map_err(|e| AnnotateError::Font(e.to_string()))
        };
        Ok(FontSet {
            regular: Some(parse(regular)?),
            bold: bold.map(parse).transpose()?,
            family: None,
        })
    }

    /// True when no font is available.
    pub fn is_empty(&self) -> bool {
        self.regular.is_none()
    }

    /// Family name of the loaded system font, if known.
    pub fn family(&self) -> Option<&str> {
        self.family.as_deref()
    }

    pub(crate) fn regular(&self) -> Option<&FontArc> {
        self.regular.as_ref()
    }

    pub(crate) fn bold_or_regular(&self) -> Option<&FontArc> {
        self.bold.as_ref().or(self.regular.as_ref())
    }
}

fn px_scale(font: &FontArc, size: f32) -> PxScale {
    // ab_glyph scales by line height; convert from em size.
    let h = font.height_unscaled();
    let upem = font.units_per_em().unwrap_or(h);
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

/// Rasterizes one line, calling `plot(x, y, coverage)` per covered pixel.
pub(crate) fn draw_line(
    font: &FontArc,
    size: f32,
    x0: f32,
    baseline: f32,
    line: &str,
    plot: &mut dyn FnMut(i32, i32, f32),
) {
    let scale = px_scale(font, size);
    let scaled = font.as_scaled(scale);
    let mut x = x0;
    let mut prev = None;
    for ch in line.chars().filter(|c| *c != '\r') {
        let id = font.glyph_id(ch);
        if let Some(p) = prev {
            x += scaled.kern(p, id);
        }
        let glyph = id.with_scale_and_position(scale, point(x, baseline));
        x += scaled.h_advance(id);
        prev = Some(id);
        if let Some(og) = font.outline_glyph(glyph) {
            let b = og.px_bounds();
            let (bx, by) = (b.min.x.floor() as i32, b.min.y.floor() as i32);
            og.draw(|gx, gy, c| plot(bx + gx as i32, by + gy as i32, c));
        }
    }
}
