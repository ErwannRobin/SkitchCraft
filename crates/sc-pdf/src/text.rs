//! Editing lines of a page's own text in place.
//!
//! The app sends each edited line with where the original sat (picture pixels of the rendered page) and the text it
//! held. Here the page's content stream is read, the text-showing operators that make up the original line are found
//! (same baseline, inside the line's box, text inside the original) and emptied, and the new text is drawn after the
//! page as real PDF text: in the page's own font when it has every letter, else in the standard font that looks most
//! like it. What cannot be done is reported, never fatal: a line whose old text could not be found in the page's
//! content (it lives in a form, or the font cannot be read) is covered with its paper colour instead.

use std::collections::{HashMap, HashSet};

use lopdf::content::{Content, Operation};
use lopdf::{Dictionary, Document, Encoding, Object, ObjectId, StringFormat, dictionary};

/// One edited line of a page (picture pixels, from the top left, of the picture the page was rendered as).
#[derive(Debug, Clone)]
pub struct LineEdit {
    /// What the line says now; empty deletes the line.
    pub text: String,
    /// What it said (the runs of the line as the app read them).
    pub original: String,
    /// The original line's box: x, y, width, height.
    pub bbox: [f64; 4],
    /// The original baseline and the left edge the new text starts at.
    pub baseline: f64,
    pub x: f64,
    /// Font size in picture pixels.
    pub size: f64,
    /// Ink and paper, 0-255.
    pub color: [u8; 3],
    pub paper: [u8; 3],
    pub bold: bool,
    pub italic: bool,
    /// Letter spacing in font sizes (what the page added after each letter of the original; 0: none).
    pub tracking: f64,
}

/// What happened to the edited lines of a save.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct EditReport {
    /// Edited lines written.
    pub lines: usize,
    /// Lines whose old text was removed from the page's content.
    pub removed: usize,
    /// Lines whose old text could not be found or fully matched: covered with paper instead.
    pub covered: usize,
    /// Lines written in a standard font because the page's font lacks some of the letters.
    pub standard_font: usize,
    /// Characters no available font could write (written as `?`).
    pub lost_chars: usize,
}

impl EditReport {
    pub fn add(&mut self, o: &EditReport) {
        self.lines += o.lines;
        self.removed += o.removed;
        self.covered += o.covered;
        self.standard_font += o.standard_font;
        self.lost_chars += o.lost_chars;
    }
}

/// The picture of a page: the matrix mapping its unit square (x right, y up) onto the page's visible box, and its size.
pub(crate) struct Frame {
    pub m: [f64; 6],
    pub pw: f64,
    pub ph: f64,
}

impl Frame {
    pub(crate) fn to_page(&self, x: f64, y: f64) -> (f64, f64) {
        let (u, v) = (x / self.pw, 1.0 - y / self.ph);
        (
            self.m[0] * u + self.m[2] * v + self.m[4],
            self.m[1] * u + self.m[3] * v + self.m[5],
        )
    }
    pub(crate) fn to_picture(&self, x: f64, y: f64) -> (f64, f64) {
        let m = &self.m;
        let det = m[0] * m[3] - m[1] * m[2];
        if det.abs() < 1e-12 {
            return (f64::NAN, f64::NAN);
        }
        let (dx, dy) = (x - m[4], y - m[5]);
        let u = (m[3] * dx - m[2] * dy) / det;
        let v = (-m[1] * dx + m[0] * dy) / det;
        (u * self.pw, (1.0 - v) * self.ph)
    }
    /// Page units per picture pixel.
    fn scale(&self) -> f64 {
        (self.m[0] / self.pw).hypot(self.m[1] / self.pw)
    }
}

type Matrix = [f64; 6];
const IDENTITY: Matrix = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];

/// `a` applied first, then `b`.
fn mul(a: &Matrix, b: &Matrix) -> Matrix {
    [
        a[0] * b[0] + a[1] * b[2],
        a[0] * b[1] + a[1] * b[3],
        a[2] * b[0] + a[3] * b[2],
        a[2] * b[1] + a[3] * b[3],
        a[4] * b[0] + a[5] * b[2] + b[4],
        a[4] * b[1] + a[5] * b[3] + b[5],
    ]
}

fn number(o: &Object) -> Option<f64> {
    match o {
        Object::Integer(i) => Some(*i as f64),
        Object::Real(r) => Some(f64::from(*r)),
        _ => None,
    }
}

fn numbers(ops: &[Object]) -> Vec<f64> {
    ops.iter().filter_map(number).collect()
}

/// A font of the page, as far as editing needs.
#[derive(Default)]
struct FontInfo {
    base: String,
    composite: bool,
    subset: bool,
    flags: i64,
    first: i64,
    widths: Vec<f64>,
    missing: f64,
    /// Every character the font's encoding defines, with its code (simple fonts).
    table: HashMap<char, Vec<u8>>,
    /// The characters the page shows in this font, with the codes it uses.
    used: HashMap<char, Vec<u8>>,
}

impl FontInfo {
    fn code_len(&self) -> usize {
        if self.composite { 2 } else { 1 }
    }
    /// Width of a code in 1/1000 of the font size (an estimate where the font does not say).
    fn width(&self, code: u32) -> f64 {
        if self.composite {
            return self.missing;
        }
        let i = i64::from(code) - self.first;
        if i >= 0
            && let Some(w) = self.widths.get(i as usize)
        {
            return *w;
        }
        self.missing
    }
}

/// A text-showing operator of the page: where its text starts (page space) and what it says.
struct Run {
    op: usize,
    at: (f64, f64),
    font: Vec<u8>,
    text: String,
}

fn font_info(doc: &Document, dict: &Dictionary) -> FontInfo {
    let name = |o: &Object| {
        o.as_name()
            .map(|n| String::from_utf8_lossy(n).into_owned())
            .unwrap_or_default()
    };
    let mut f = FontInfo {
        base: dict.get(b"BaseFont").map(name).unwrap_or_default(),
        composite: dict.get(b"Subtype").is_ok_and(|s| name(s) == "Type0"),
        ..FontInfo::default()
    };
    f.subset = f.base.len() > 7
        && f.base.as_bytes()[6] == b'+'
        && f.base[..6].bytes().all(|b| b.is_ascii_uppercase());
    let descriptor = |d: &Dictionary| {
        d.get_deref(b"FontDescriptor", doc)
            .and_then(Object::as_dict)
            .ok()
            .cloned()
    };
    let desc = if f.composite {
        dict.get_deref(b"DescendantFonts", doc)
            .and_then(Object::as_array)
            .ok()
            .and_then(|a| a.first())
            .and_then(|d| doc.dereference(d).ok().map(|x| x.1.clone()))
            .and_then(|d| d.as_dict().ok().cloned())
    } else {
        Some(dict.clone())
    };
    if let Some(d) = &desc {
        if let Some(fd) = descriptor(d) {
            f.flags = fd.get(b"Flags").ok().and_then(number).unwrap_or(0.0) as i64;
            if !f.composite {
                f.missing = fd.get(b"MissingWidth").ok().and_then(number).unwrap_or(0.0);
            }
        }
        if f.composite {
            f.missing = d.get(b"DW").ok().and_then(number).unwrap_or(1000.0);
        }
    }
    if !f.composite {
        f.first = dict.get(b"FirstChar").ok().and_then(number).unwrap_or(0.0) as i64;
        if let Ok(Object::Array(w)) = dict.get_deref(b"Widths", doc) {
            f.widths = w
                .iter()
                .map(|o| {
                    doc.dereference(o)
                        .ok()
                        .and_then(|x| number(x.1))
                        .unwrap_or(0.0)
                })
                .collect();
        }
        if f.widths.is_empty() && f.missing == 0.0 {
            let l = f.base.to_ascii_lowercase();
            f.missing = if l.contains("courier") || l.contains("mono") {
                600.0
            } else {
                500.0
            };
        }
        if let Ok(enc) = dict.get_font_encoding(doc) {
            for code in 0u16..=255 {
                let b = [code as u8];
                if let Ok(s) = enc.bytes_to_string(&b) {
                    let mut it = s.chars();
                    if let (Some(c), None) = (it.next(), it.next()) {
                        f.table.entry(c).or_insert_with(|| b.to_vec());
                    }
                }
            }
        }
    }
    f
}

/// The text a string shows in `font` (one entry per code: its character and the bytes of the code).
fn decode(enc: Option<&Encoding>, font: &FontInfo, bytes: &[u8]) -> Vec<(char, Vec<u8>, u32)> {
    let n = font.code_len();
    bytes
        .chunks(n)
        .filter_map(|code| {
            let s = enc?.bytes_to_string(code).ok()?;
            let mut it = s.chars();
            let c = it.next()?;
            let v = code.iter().fold(0u32, |a, b| (a << 8) | u32::from(*b));
            Some((c, code.to_vec(), v))
        })
        .collect()
}

fn text_ligatures(s: &str) -> String {
    s.chars()
        .filter(|c| !c.is_whitespace())
        .flat_map(|c| match c {
            'ﬁ' => "fi".chars().collect::<Vec<_>>(),
            'ﬂ' => "fl".chars().collect(),
            'ﬀ' => "ff".chars().collect(),
            'ﬃ' => "ffi".chars().collect(),
            'ﬄ' => "ffl".chars().collect(),
            other => vec![other],
        })
        .collect()
}

fn operand_bytes(o: &Object) -> Option<&[u8]> {
    match o {
        Object::String(b, _) => Some(b),
        _ => None,
    }
}

/// Reads the page's text-showing operators with their positions.
fn scan(
    doc: &Document,
    page: ObjectId,
    ops: &[Operation],
    fonts: &mut HashMap<Vec<u8>, FontInfo>,
) -> Vec<Run> {
    let dicts = doc.get_page_fonts(page).unwrap_or_default();
    let mut encodings: HashMap<Vec<u8>, Encoding> = HashMap::new();
    for (name, d) in &dicts {
        fonts.insert(name.clone(), font_info(doc, d));
        if let Ok(e) = d.get_font_encoding(doc) {
            encodings.insert(name.clone(), e);
        }
    }
    let empty = FontInfo::default();
    let mut runs = Vec::new();
    let (mut ctm, mut stack) = (IDENTITY, Vec::<Matrix>::new());
    let (mut tm, mut tlm) = (IDENTITY, IDENTITY);
    let (mut font, mut fs, mut tc, mut tw, mut th, mut tl, mut rise) =
        (Vec::<u8>::new(), 0.0, 0.0, 0.0, 1.0, 0.0, 0.0);
    for (i, op) in ops.iter().enumerate() {
        let n = numbers(&op.operands);
        match op.operator.as_str() {
            "q" => stack.push(ctm),
            "Q" => ctm = stack.pop().unwrap_or(ctm),
            "cm" if n.len() == 6 => ctm = mul(&[n[0], n[1], n[2], n[3], n[4], n[5]], &ctm),
            "BT" => {
                tm = IDENTITY;
                tlm = IDENTITY;
            }
            "Tf" => {
                if let Some(Object::Name(nm)) = op.operands.first() {
                    font = nm.clone();
                }
                fs = n.first().copied().unwrap_or(fs);
            }
            "Tc" => tc = n.first().copied().unwrap_or(0.0),
            "Tw" => tw = n.first().copied().unwrap_or(0.0),
            "Tz" => th = n.first().copied().unwrap_or(100.0) / 100.0,
            "TL" => tl = n.first().copied().unwrap_or(0.0),
            "Ts" => rise = n.first().copied().unwrap_or(0.0),
            "Td" | "TD" if n.len() == 2 => {
                if op.operator == "TD" {
                    tl = -n[1];
                }
                tlm = mul(&[1.0, 0.0, 0.0, 1.0, n[0], n[1]], &tlm);
                tm = tlm;
            }
            "Tm" if n.len() == 6 => {
                tm = [n[0], n[1], n[2], n[3], n[4], n[5]];
                tlm = tm;
            }
            "T*" => {
                tlm = mul(&[1.0, 0.0, 0.0, 1.0, 0.0, -tl], &tlm);
                tm = tlm;
            }
            "Tj" | "TJ" | "'" | "\"" => {
                if op.operator == "'" || op.operator == "\"" {
                    if op.operator == "\"" && n.len() == 2 {
                        tw = n[0];
                        tc = n[1];
                    }
                    tlm = mul(&[1.0, 0.0, 0.0, 1.0, 0.0, -tl], &tlm);
                    tm = tlm;
                }
                let info = fonts.get(&font).unwrap_or(&empty);
                let enc = encodings.get(&font);
                let m = mul(&tm, &ctm);
                let at = (m[2] * rise + m[4], m[3] * rise + m[5]);
                let mut text = String::new();
                let mut used = Vec::new();
                let mut shows: Vec<&[u8]> = Vec::new();
                let mut adjust = 0.0;
                match op.operands.last() {
                    Some(Object::Array(a)) => {
                        for e in a {
                            if let Some(b) = operand_bytes(e) {
                                shows.push(b);
                            } else if let Some(v) = number(e) {
                                adjust += v;
                            }
                        }
                    }
                    Some(o) => {
                        if let Some(b) = operand_bytes(o) {
                            shows.push(b);
                        }
                    }
                    None => {}
                }
                let mut advance = -adjust / 1000.0 * fs * th;
                for b in shows {
                    for (c, code, v) in decode(enc, info, b) {
                        text.push(c);
                        advance += (info.width(v) / 1000.0 * fs
                            + tc
                            + if v == 32 && code.len() == 1 { tw } else { 0.0 })
                            * th;
                        used.push((c, code));
                    }
                }
                if let Some(f) = fonts.get_mut(&font) {
                    for (c, code) in used {
                        f.used.entry(c).or_insert(code);
                    }
                }
                runs.push(Run {
                    op: i,
                    at,
                    font: font.clone(),
                    text,
                });
                tm = mul(&[1.0, 0.0, 0.0, 1.0, advance, 0.0], &tm);
            }
            _ => {}
        }
    }
    runs
}

/// The standard font (and its name) closest to the original font and the edit's weight and slant.
fn standard_font(original: Option<&FontInfo>, e: &LineEdit) -> &'static str {
    let name = original
        .map(|f| f.base.to_ascii_lowercase())
        .unwrap_or_default();
    let flags = original.map_or(0, |f| f.flags);
    let any = |ws: &[&str]| ws.iter().any(|w| name.contains(w));
    let mono = flags & 1 != 0 || any(&["courier", "mono", "consolas", "menlo", "typewriter"]);
    let serif = !mono
        && !any(&["sans", "arial", "helvetica", "calibri", "verdana"])
        && (flags & 2 != 0
            || any(&[
                "times", "serif", "georgia", "garamond", "palatino", "minion", "cambria",
                "century", "roman", "book",
            ]));
    let bold = e.bold || any(&["bold", "black", "heavy", "demi"]);
    let italic = e.italic || flags & 64 != 0 || any(&["italic", "oblique"]);
    match (mono, serif, bold, italic) {
        (true, _, false, false) => "Courier",
        (true, _, true, false) => "Courier-Bold",
        (true, _, false, true) => "Courier-Oblique",
        (true, _, true, true) => "Courier-BoldOblique",
        (_, true, false, false) => "Times-Roman",
        (_, true, true, false) => "Times-Bold",
        (_, true, false, true) => "Times-Italic",
        (_, true, true, true) => "Times-BoldItalic",
        (_, _, false, false) => "Helvetica",
        (_, _, true, false) => "Helvetica-Bold",
        (_, _, false, true) => "Helvetica-Oblique",
        _ => "Helvetica-BoldOblique",
    }
}

/// A character in WinAnsi (the encoding of the standard fonts written here), if it has one.
fn win_ansi(c: char) -> Option<u8> {
    let u = c as u32;
    Some(match c {
        '\u{20}'..='\u{7e}' | '\u{a0}'..='\u{ff}' => u as u8,
        '€' => 0x80,
        '‚' => 0x82,
        'ƒ' => 0x83,
        '„' => 0x84,
        '…' => 0x85,
        '†' => 0x86,
        '‡' => 0x87,
        'ˆ' => 0x88,
        '‰' => 0x89,
        'Š' => 0x8a,
        '‹' => 0x8b,
        'Œ' => 0x8c,
        'Ž' => 0x8e,
        '‘' => 0x91,
        '’' => 0x92,
        '“' => 0x93,
        '”' => 0x94,
        '•' => 0x95,
        '–' => 0x96,
        '—' => 0x97,
        '˜' => 0x98,
        '™' => 0x99,
        'š' => 0x9a,
        '›' => 0x9b,
        'œ' => 0x9c,
        'ž' => 0x9e,
        'Ÿ' => 0x9f,
        '\t' => 0x20,
        _ => return None,
    })
}

/// The new text in the page's own font, if that font has every letter (the encoding of a full font, the letters the
/// page already shows in a subset one).
fn in_page_font(f: &FontInfo, text: &str) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    for c in text.chars() {
        let code = if f.subset || f.composite {
            f.used.get(&c)
        } else {
            f.table.get(&c).or_else(|| f.used.get(&c))
        };
        out.extend_from_slice(code?);
    }
    Some(out)
}

pub(crate) struct Applied {
    /// The page's content with the old lines emptied.
    pub body: Vec<u8>,
    /// What to draw after it: covers and the new text.
    pub extra: Vec<u8>,
    /// Standard fonts the new text uses: resource name and font object.
    pub fonts: Vec<(String, ObjectId)>,
}

fn rgb(c: [u8; 3]) -> Vec<Object> {
    c.iter()
        .map(|v| Object::Real(f32::from(*v) / 255.0))
        .collect()
}

/// Applies `edits` to the page's `content`.
pub(crate) fn apply(
    doc: &mut Document,
    page: ObjectId,
    content: &[u8],
    frame: &Frame,
    edits: &[LineEdit],
    report: &mut EditReport,
) -> Applied {
    let mut ops = Content::decode(content).ok().map(|c| c.operations);
    let mut fonts = HashMap::new();
    let runs = ops
        .as_deref()
        .map(|o| scan(doc, page, o, &mut fonts))
        .unwrap_or_default();
    let mut claimed = HashSet::new();
    let mut extra = Vec::new();
    let mut made: HashMap<&'static str, (String, ObjectId)> = HashMap::new();
    let s = frame.scale();
    for e in edits {
        report.lines += 1;
        let tol = 0.3 * e.size;
        let [bx, _, bw, _] = e.bbox;
        // the runs of the original line: on its baseline, starting inside its box, saying part of what it said
        let want = text_ligatures(&e.original);
        let picked: Vec<&Run> = runs
            .iter()
            .filter(|r| !claimed.contains(&r.op) && !r.text.trim().is_empty())
            .filter(|r| {
                let (px, py) = frame.to_picture(r.at.0, r.at.1);
                (py - e.baseline).abs() <= tol
                    && px >= bx - 0.6 * e.size
                    && px <= bx + bw + 0.6 * e.size
                    && want.contains(&text_ligatures(&r.text))
            })
            .collect();
        let found: String = picked.iter().map(|r| text_ligatures(&r.text)).collect();
        let exact = !picked.is_empty() && found == want;
        for r in &picked {
            claimed.insert(r.op);
        }
        let mut cover = !exact;
        if let Some(ops) = ops.as_mut() {
            let set: HashSet<usize> = picked.iter().map(|r| r.op).collect();
            for i in set {
                let op = &mut ops[i];
                for o in &mut op.operands {
                    match o {
                        Object::String(b, _) => b.clear(),
                        Object::Array(a) => a.retain(|x| !matches!(x, Object::String(..))),
                        _ => {}
                    }
                }
            }
        } else {
            cover = true;
        }
        if cover {
            report.covered += 1;
            let q = [
                (bx, e.bbox[1]),
                (bx + bw, e.bbox[1]),
                (bx + bw, e.bbox[1] + e.bbox[3]),
                (bx, e.bbox[1] + e.bbox[3]),
            ]
            .map(|(x, y)| frame.to_page(x, y));
            let mut o = vec![
                Operation::new("q", vec![]),
                Operation::new("rg", rgb(e.paper)),
            ];
            o.push(Operation::new(
                "m",
                vec![Object::Real(q[0].0 as f32), Object::Real(q[0].1 as f32)],
            ));
            for p in &q[1..] {
                o.push(Operation::new(
                    "l",
                    vec![Object::Real(p.0 as f32), Object::Real(p.1 as f32)],
                ));
            }
            o.extend([Operation::new("f", vec![]), Operation::new("Q", vec![])]);
            extra.extend(o);
        } else {
            report.removed += 1;
        }
        if e.text.trim().is_empty() {
            continue;
        }
        // the new text: the page's font when it has every letter, else the nearest standard font
        let orig_font = picked
            .first()
            .and_then(|r| fonts.get(&r.font).map(|f| (r.font.clone(), f)));
        let (name, bytes, hex) = match orig_font
            .as_ref()
            .and_then(|(n, f)| in_page_font(f, &e.text).map(|b| (n.clone(), b, f.composite)))
        {
            Some((n, b, hex)) => (n, b, hex),
            None => {
                report.standard_font += 1;
                let base = standard_font(orig_font.as_ref().map(|x| x.1), e);
                let next = made.len() + 1;
                let entry = made.entry(base).or_insert_with(|| {
                    let id = doc.add_object(dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => base, "Encoding" => "WinAnsiEncoding" });
                    (format!("SkcF{next}"), id)
                });
                let mut bytes = Vec::new();
                for c in e.text.chars() {
                    match win_ansi(c) {
                        Some(b) => bytes.push(b),
                        None => {
                            bytes.push(b'?');
                            report.lost_chars += 1;
                        }
                    }
                }
                (entry.0.clone().into_bytes(), bytes, false)
            }
        };
        let (ox, oy) = frame.to_page(e.x, e.baseline);
        let (m, sc) = (&frame.m, s.max(1e-9));
        let tm = [
            m[0] / frame.pw / sc,
            m[1] / frame.pw / sc,
            m[2] / frame.ph / sc,
            m[3] / frame.ph / sc,
            ox,
            oy,
        ];
        // the character spacing is in the units of the font size (it is added after each glyph, before the text matrix)
        let tc = if e.tracking.is_finite() && e.tracking.abs() > 1e-6 {
            Some(Operation::new(
                "Tc",
                vec![Object::Real((e.tracking * e.size * sc) as f32)],
            ))
        } else {
            None
        };
        extra.extend([
            Operation::new("q", vec![]),
            Operation::new("rg", rgb(e.color)),
            Operation::new("BT", vec![]),
            Operation::new(
                "Tf",
                vec![Object::Name(name), Object::Real((e.size * sc) as f32)],
            ),
        ]);
        extra.extend(tc);
        extra.extend([
            Operation::new("Tm", tm.iter().map(|v| Object::Real(*v as f32)).collect()),
            Operation::new(
                "Tj",
                vec![Object::String(
                    bytes,
                    if hex {
                        StringFormat::Hexadecimal
                    } else {
                        StringFormat::Literal
                    },
                )],
            ),
            Operation::new("ET", vec![]),
            Operation::new("Q", vec![]),
        ]);
    }
    let body = match &ops {
        Some(o) => Content {
            operations: o.clone(),
        }
        .encode()
        .unwrap_or_else(|_| content.to_vec()),
        None => content.to_vec(),
    };
    let extra = Content { operations: extra }.encode().unwrap_or_default();
    Applied {
        body,
        extra,
        fonts: made.into_values().collect(),
    }
}

/// The text-showing operators of a page as (start in page space, decoded text): for tests on real PDFs.
#[cfg(test)]
pub(crate) fn page_runs(
    doc: &Document,
    page: ObjectId,
    content: &[u8],
) -> Vec<((f64, f64), String)> {
    let Some(ops) = Content::decode(content).ok().map(|c| c.operations) else {
        return Vec::new();
    };
    scan(doc, page, &ops, &mut HashMap::new())
        .into_iter()
        .map(|r| (r.at, r.text))
        .collect()
}
