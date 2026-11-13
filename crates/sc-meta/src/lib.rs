//! Read-only image metadata (EXIF) for the inspector panel.
//!
//! EXIF is read from JPEG, TIFF, PNG (`eXIf`), WebP and HEIF/AVIF containers
//! through `kamadak-exif`. Malformed or truncated data never panics: whatever
//! could be parsed is returned, and only real I/O failures surface as errors.

use std::fs::File;
use std::io::{self, BufRead, BufReader, Cursor, Seek};
use std::path::Path;

use exif::{Context, Exif, Field, In, Reader, Tag, Value};
use serde::Serialize;

/// Values longer than this are summarized as "(n bytes)".
const MAX_VALUE_CHARS: usize = 256;

#[derive(Debug, thiserror::Error)]
pub enum MetaError {
    #[error("i/o error: {0}")]
    Io(#[from] io::Error),
}

/// One readable tag for the "All metadata" disclosure.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    /// "Image", "Thumbnail", "Photo", "GPS" or "Interop".
    pub group: String,
    pub tag: String,
    pub value: String,
}

/// Decimal degrees; south and west are negative.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Gps {
    pub latitude: f64,
    pub longitude: f64,
    /// Meters above sea level (negative below).
    pub altitude_m: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Metadata {
    pub camera_make: Option<String>,
    pub camera_model: Option<String>,
    pub lens: Option<String>,
    /// "1/125 s"
    pub exposure_time: Option<String>,
    pub f_number: Option<f32>,
    pub iso: Option<u32>,
    pub focal_length_mm: Option<f32>,
    pub focal_length_35mm: Option<u32>,
    pub exposure_bias_ev: Option<f32>,
    pub flash: Option<String>,
    pub white_balance: Option<String>,
    /// ISO 8601 local time, with the offset when `OffsetTimeOriginal` exists.
    pub date_taken: Option<String>,
    pub orientation: Option<u16>,
    pub gps: Option<Gps>,
    pub software: Option<String>,
    pub artist: Option<String>,
    pub copyright: Option<String>,
    pub description: Option<String>,
    /// Dots per inch (x, y).
    pub dpi: Option<(f32, f32)>,
    pub entries: Vec<Entry>,
}

/// Reads the metadata of a file. Returns the default value when it has none.
pub fn read_file(path: &Path) -> Result<Metadata, MetaError> {
    let file = File::open(path)?;
    read_container(&mut BufReader::new(file))
}

/// Reads the metadata of an in-memory image.
pub fn read_bytes(bytes: &[u8]) -> Result<Metadata, MetaError> {
    read_container(&mut Cursor::new(bytes))
}

fn read_container<R: BufRead + Seek>(reader: &mut R) -> Result<Metadata, MetaError> {
    let result = Reader::new()
        .continue_on_error(true)
        .read_from_container(reader);
    let exif = match result {
        Ok(exif) => exif,
        Err(err) => match err.distill_partial_result(|_| {}) {
            Ok(exif) => exif,
            // A truncated file reads as end-of-file; that is malformed data, not an I/O failure.
            Err(exif::Error::Io(e)) if e.kind() != io::ErrorKind::UnexpectedEof => {
                return Err(MetaError::Io(e));
            }
            Err(_) => return Ok(Metadata::default()),
        },
    };
    Ok(from_exif(&exif))
}

fn from_exif(exif: &Exif) -> Metadata {
    let get = |tag: Tag| exif.get_field(tag, In::PRIMARY).map(|f| &f.value);
    let ascii = |tag: Tag| get(tag).and_then(ascii_value);
    let rational = |tag: Tag| get(tag).and_then(first_rational);

    let iso = get(Tag::PhotographicSensitivity)
        .or_else(|| get(Tag::ISOSpeed))
        .and_then(first_uint);

    Metadata {
        camera_make: ascii(Tag::Make),
        camera_model: ascii(Tag::Model),
        lens: ascii(Tag::LensModel),
        exposure_time: rational_pair(get(Tag::ExposureTime))
            .and_then(|(n, d)| format_exposure(n, d)),
        f_number: rational(Tag::FNumber).map(|v| v as f32),
        iso,
        focal_length_mm: rational(Tag::FocalLength).map(|v| v as f32),
        focal_length_35mm: get(Tag::FocalLengthIn35mmFilm)
            .and_then(first_uint)
            .filter(|&v| v > 0),
        exposure_bias_ev: get(Tag::ExposureBiasValue)
            .and_then(first_signed_rational)
            .map(|v| v as f32),
        flash: get(Tag::Flash)
            .and_then(first_uint)
            .map(|v| flash_text(v as u16)),
        white_balance: get(Tag::WhiteBalance)
            .and_then(first_uint)
            .and_then(white_balance_text),
        date_taken: date_taken(exif),
        orientation: get(Tag::Orientation)
            .and_then(first_uint)
            .and_then(|v| u16::try_from(v).ok())
            .filter(|v| (1..=8).contains(v)),
        gps: gps(exif),
        software: ascii(Tag::Software),
        artist: ascii(Tag::Artist),
        copyright: ascii(Tag::Copyright),
        description: ascii(Tag::ImageDescription),
        dpi: dpi(exif),
        entries: exif.fields().map(entry).collect(),
    }
}

// ---- value helpers ---------------------------------------------------------

fn ascii_value(value: &Value) -> Option<String> {
    match value {
        Value::Ascii(parts) => {
            let text = parts
                .iter()
                .map(|p| clean_text(p))
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join(", ");
            (!text.is_empty()).then_some(text)
        }
        _ => None,
    }
}

fn clean_text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes)
        .trim_matches(|c: char| c.is_whitespace() || c == '\0')
        .to_string()
}

fn first_uint(value: &Value) -> Option<u32> {
    match value {
        Value::Short(v) => v.first().map(|&x| u32::from(x)),
        Value::Long(v) => v.first().copied(),
        Value::Byte(v) => v.first().map(|&x| u32::from(x)),
        _ => None,
    }
}

fn rational_pair(value: Option<&Value>) -> Option<(u32, u32)> {
    match value? {
        Value::Rational(v) => v.first().map(|r| (r.num, r.denom)),
        _ => None,
    }
}

/// First unsigned rational as a finite f64 (None for a zero denominator).
fn first_rational(value: &Value) -> Option<f64> {
    let (n, d) = rational_pair(Some(value))?;
    (d != 0).then(|| f64::from(n) / f64::from(d))
}

fn first_signed_rational(value: &Value) -> Option<f64> {
    match value {
        Value::SRational(v) => v
            .first()
            .filter(|r| r.denom != 0)
            .map(|r| f64::from(r.num) / f64::from(r.denom)),
        _ => None,
    }
}

// ---- curated formatting ----------------------------------------------------

fn format_exposure(num: u32, denom: u32) -> Option<String> {
    if denom == 0 || num == 0 {
        return None;
    }
    let secs = f64::from(num) / f64::from(denom);
    if secs < 1.0 {
        let d = (1.0 / secs).round() as u64;
        Some(format!("1/{d} s"))
    } else {
        let text = format!("{secs:.1}");
        Some(format!(
            "{} s",
            text.trim_end_matches('0').trim_end_matches('.')
        ))
    }
}

fn flash_text(flash: u16) -> String {
    if flash & 0x20 != 0 {
        return "No flash function".to_string();
    }
    let fired = flash & 1 != 0;
    let mut text = if fired { "Fired" } else { "Did not fire" }.to_string();
    match (flash >> 3) & 3 {
        1 => text.push_str(", compulsory"),
        2 => text.push_str(", suppressed"),
        3 => text.push_str(", auto"),
        _ => {}
    }
    if fired && flash & 0x40 != 0 {
        text.push_str(", red-eye reduction");
    }
    text
}

fn white_balance_text(v: u32) -> Option<String> {
    match v {
        0 => Some("Auto".to_string()),
        1 => Some("Manual".to_string()),
        _ => None,
    }
}

fn date_taken(exif: &Exif) -> Option<String> {
    let get = |tag: Tag| {
        exif.get_field(tag, In::PRIMARY)
            .and_then(|f| ascii_value(&f.value))
    };
    let (raw, offset) = match get(Tag::DateTimeOriginal) {
        Some(d) => (d, get(Tag::OffsetTimeOriginal)),
        None => match get(Tag::DateTimeDigitized) {
            Some(d) => (d, get(Tag::OffsetTimeDigitized)),
            None => (get(Tag::DateTime)?, get(Tag::OffsetTime)),
        },
    };
    let mut iso = parse_exif_date(&raw)?;
    if let Some(off) = offset.as_deref().and_then(valid_offset) {
        iso.push_str(off);
    }
    Some(iso)
}

/// "YYYY:MM:DD HH:MM:SS" to "YYYY-MM-DDTHH:MM:SS".
fn parse_exif_date(raw: &str) -> Option<String> {
    let b = raw.as_bytes();
    if b.len() < 19 {
        return None;
    }
    let digits = |r: std::ops::Range<usize>| b[r].iter().all(u8::is_ascii_digit);
    let num = |r: std::ops::Range<usize>| raw[r].parse::<u32>().ok();
    let shape_ok = digits(0..4)
        && digits(5..7)
        && digits(8..10)
        && digits(11..13)
        && digits(14..16)
        && digits(17..19)
        && matches!(b[4], b':' | b'-')
        && matches!(b[7], b':' | b'-')
        && matches!(b[10], b' ' | b'T')
        && b[13] == b':'
        && b[16] == b':';
    if !shape_ok {
        return None;
    }
    let (month, day, hour, min, sec) = (
        num(5..7)?,
        num(8..10)?,
        num(11..13)?,
        num(14..16)?,
        num(17..19)?,
    );
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) || hour > 23 || min > 59 || sec > 60 {
        return None;
    }
    Some(format!(
        "{}-{}-{}T{}:{}:{}",
        &raw[0..4],
        &raw[5..7],
        &raw[8..10],
        &raw[11..13],
        &raw[14..16],
        &raw[17..19]
    ))
}

/// Accepts "+02:00" style offsets only.
fn valid_offset(s: &str) -> Option<&str> {
    let b = s.as_bytes();
    let ok = b.len() == 6
        && matches!(b[0], b'+' | b'-')
        && b[1].is_ascii_digit()
        && b[2].is_ascii_digit()
        && b[3] == b':'
        && b[4].is_ascii_digit()
        && b[5].is_ascii_digit();
    ok.then_some(s)
}

fn gps(exif: &Exif) -> Option<Gps> {
    let get = |tag: Tag| exif.get_field(tag, In::PRIMARY).map(|f| &f.value);
    let coord = |tag: Tag, ref_tag: Tag, neg: u8, limit: f64| -> Option<f64> {
        let Value::Rational(parts) = get(tag)? else {
            return None;
        };
        let part = |i: usize| -> Option<f64> {
            let r = parts.get(i)?;
            (r.denom != 0).then(|| f64::from(r.num) / f64::from(r.denom))
        };
        let deg = part(0)? + part(1).unwrap_or(0.0) / 60.0 + part(2).unwrap_or(0.0) / 3600.0;
        let hemisphere = get(ref_tag).and_then(ascii_value);
        let negative = hemisphere
            .and_then(|s| s.bytes().next())
            .is_some_and(|c| c.to_ascii_uppercase() == neg);
        let value = if negative { -deg } else { deg };
        (value.is_finite() && value.abs() <= limit).then_some(value)
    };
    let latitude = coord(Tag::GPSLatitude, Tag::GPSLatitudeRef, b'S', 90.0)?;
    let longitude = coord(Tag::GPSLongitude, Tag::GPSLongitudeRef, b'W', 180.0)?;
    let altitude_m = get(Tag::GPSAltitude).and_then(first_rational).map(|a| {
        let below = get(Tag::GPSAltitudeRef).and_then(first_uint) == Some(1);
        if below { -a } else { a }
    });
    Some(Gps {
        latitude,
        longitude,
        altitude_m,
    })
}

fn dpi(exif: &Exif) -> Option<(f32, f32)> {
    let get = |tag: Tag| {
        exif.get_field(tag, In::PRIMARY)
            .and_then(|f| first_rational(&f.value))
    };
    let (x, y) = (get(Tag::XResolution)?, get(Tag::YResolution)?);
    let unit = exif
        .get_field(Tag::ResolutionUnit, In::PRIMARY)
        .and_then(|f| first_uint(&f.value))
        .unwrap_or(2);
    let scale = match unit {
        2 => 1.0,
        3 => 2.54,
        _ => return None,
    };
    let (x, y) = ((x * scale) as f32, (y * scale) as f32);
    (x.is_finite() && y.is_finite() && x > 0.0 && y > 0.0).then_some((x, y))
}

// ---- entries ---------------------------------------------------------------

fn entry(field: &Field) -> Entry {
    let group = match (field.tag.context(), field.ifd_num) {
        (Context::Tiff, In::THUMBNAIL) => "Thumbnail",
        (Context::Tiff, _) => "Image",
        (Context::Exif, _) => "Photo",
        (Context::Gps, _) => "GPS",
        (Context::Interop, _) => "Interop",
        _ => "Other",
    };
    Entry {
        group: group.to_string(),
        tag: field.tag.to_string(),
        value: display_value(field),
    }
}

fn display_value(field: &Field) -> String {
    let binary_len = match &field.value {
        Value::Undefined(b, _) if matches!(field.tag, Tag::MakerNote | Tag::UserComment) => {
            Some(b.len())
        }
        Value::Unknown(..) => Some(0),
        _ => None,
    };
    if let Some(n) = binary_len {
        return format!("({n} bytes)");
    }
    let text = match &field.value {
        Value::Ascii(parts) => parts
            .iter()
            .map(|p| clean_text(p))
            .collect::<Vec<_>>()
            .join(", "),
        _ => field.display_value().to_string(),
    };
    let text = text.trim().to_string();
    if text.chars().count() > MAX_VALUE_CHARS {
        format!("({} bytes)", value_byte_len(&field.value))
    } else {
        text
    }
}

fn value_byte_len(value: &Value) -> usize {
    match value {
        Value::Byte(v) => v.len(),
        Value::Ascii(v) => v.iter().map(|p| p.len() + 1).sum(),
        Value::Short(v) => v.len() * 2,
        Value::Long(v) => v.len() * 4,
        Value::Rational(v) => v.len() * 8,
        Value::SByte(v) => v.len(),
        Value::Undefined(v, _) => v.len(),
        Value::SShort(v) => v.len() * 2,
        Value::SLong(v) => v.len() * 4,
        Value::SRational(v) => v.len() * 8,
        Value::Float(v) => v.len() * 4,
        Value::Double(v) => v.len() * 8,
        Value::Unknown(..) => 0,
    }
}

#[cfg(test)]
mod tests;
