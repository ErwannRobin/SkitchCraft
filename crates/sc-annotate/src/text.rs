//! Font loading, glyph layout and glyph outlines (as tiny-skia paths).

use crate::AnnotateError;
use ab_glyph::{
    Font, FontArc, FontRef, FontVec, GlyphId, OutlineCurve, PxScale, ScaleFont, VariableFont,
};
use std::sync::LazyLock;
use tiny_skia as sk;

/// Community Sans (assets/fonts, SIL Open Font License 1.1): the writing of the Draft style. The interface has the same
/// version of it (app/src/CommunitySans.woff2).
static HAND: &[u8] = include_bytes!("../../../assets/fonts/CommunitySans.ttf");

struct Hand {
    font: FontArc,
    kerning: ttf_parser::Face<'static>,
}

static HAND_FONT: LazyLock<Option<Hand>> = LazyLock::new(|| {
    let mut font = FontRef::try_from_slice(HAND).ok()?;
    // bold, as the text of every annotation
    font.set_variation(b"wght", 700.0);
    Some(Hand {
        font: FontArc::new(font),
        kerning: ttf_parser::Face::parse(HAND, 0).ok()?,
    })
});

impl Hand {
    /// What a browser moves `right` by after `left`, in font units (ab_glyph reads only the old `kern` table).
    fn kern(&self, left: GlyphId, right: GlyphId) -> f32 {
        use ttf_parser::gpos::{PairAdjustment, PositioningSubtable};
        let (l, r) = (ttf_parser::GlyphId(left.0), ttf_parser::GlyphId(right.0));
        let Some(gpos) = self.kerning.tables().gpos else {
            return 0.0;
        };
        let pairs = gpos.lookups.into_iter().flat_map(|lookup| {
            lookup
                .subtables
                .into_iter::<PositioningSubtable>()
                .filter_map(|table| match table {
                    PositioningSubtable::Pair(pair) => Some(pair),
                    _ => None,
                })
        });
        for pair in pairs {
            let Some(at) = pair.coverage().get(l) else {
                continue;
            };
            let values = match pair {
                PairAdjustment::Format1 { sets, .. } => sets.get(at).and_then(|set| set.get(r)),
                PairAdjustment::Format2 {
                    classes, matrix, ..
                } => matrix.get((classes.0.get(l), classes.1.get(r))),
            };
            if let Some((first, _)) = values {
                return f32::from(first.x_advance);
            }
        }
        0.0
    }
}

/// What a line is written with.
#[derive(Clone, Copy)]
pub(crate) struct Typeface<'a> {
    /// The handwriting of the Draft style; the letters it does not have are written with `base`.
    hand: Option<&'static Hand>,
    base: Option<&'a FontArc>,
}

impl Typeface<'_> {
    /// Calls `each` with every glyph of `line`, its font and where it starts; returns the width of the line.
    fn lay_out(self, size: f32, line: &str, mut each: impl FnMut(&FontArc, GlyphId, f32)) -> f32 {
        let mut x = 0.0;
        let mut prev: Option<(GlyphId, bool)> = None;
        for ch in line.chars().filter(|c| *c != '\r') {
            let hand = self
                .hand
                .filter(|h| self.base.is_none() || h.font.glyph_id(ch).0 != 0);
            let Some(font) = hand.map(|h| &h.font).or(self.base) else {
                continue;
            };
            let scaled = font.as_scaled(px_scale(font, size));
            let id = font.glyph_id(ch);
            if let Some((p, _)) = prev.filter(|(_, by_hand)| *by_hand == hand.is_some()) {
                x += match hand {
                    Some(h) => h.kern(p, id) * size / units_per_em(font),
                    None => scaled.kern(p, id),
                };
            }
            each(font, id, x);
            x += scaled.h_advance(id);
            prev = Some((id, hand.is_some()));
        }
        x
    }
}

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

    /// What an annotation is written with, by hand in the Draft style; None when there is no font for it.
    pub(crate) fn typeface(&self, draft: bool) -> Option<Typeface<'_>> {
        let hand = HAND_FONT.as_ref().filter(|_| draft);
        let base = self.bold_or_regular();
        (hand.is_some() || base.is_some()).then_some(Typeface { hand, base })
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
pub(crate) fn line_width(face: Typeface, size: f32, line: &str) -> f32 {
    face.lay_out(size, line, |_, _, _| {})
}

/// Appends the outlines of one line to `pb` (font curves become path segments).
pub(crate) fn add_line_outline(
    pb: &mut sk::PathBuilder,
    face: Typeface,
    size: f32,
    x0: f32,
    baseline: f32,
    line: &str,
) {
    face.lay_out(size, line, |font, id, x| {
        let (k, x) = (size / units_per_em(font), x0 + x);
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
    });
}
