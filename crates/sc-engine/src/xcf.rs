//! GIMP's XCF: the layers are read and stacked into one flat picture, since the file keeps no flattened copy.
//!
//! Layout from GIMP's `devel-docs/xcf.txt`. Supported: every XCF version (32- and 64-bit offsets), RGB, grey and
//! indexed images, all precisions (8/16/32-bit integer, half, float, double; linear or perceptual), no / RLE / zlib
//! tiles, layer masks, groups (pass-through included), opacity, visibility and most layer modes. Approximations: the
//! layers are stacked in linear light for GIMP 2.10's modes and in sRGB for the legacy ones (GIMP's own blend and
//! composite spaces differ per mode), the HSV / LCH modes use the W3C
//! hue / saturation / color / luminosity formulas, and Dissolve is a fixed pattern. The erase-like modes (Erase,
//! Color Erase, Merge, Split) are refused.

use crate::error::EngineError;
use crate::formats::{Pixels, too_large};
use image::RgbaImage;
use rayon::prelude::*;
use std::io::Read;

const TILE: u32 = 64;
/// The most layer pixels kept in memory (after cropping each layer to the canvas): 4 GiB of RGBA8.
const MAX_LAYER_PIXELS: u64 = 1 << 30;

fn bad(msg: impl std::fmt::Display) -> EngineError {
    EngineError::Decode(format!("xcf: {msg}"))
}

/// True when the bytes start like an XCF file.
pub(crate) fn is_xcf(b: &[u8]) -> bool {
    b.starts_with(b"gimp xcf ")
}

// Property types.
const PROP_END: u32 = 0;
const PROP_COLORMAP: u32 = 1;
const PROP_FLOATING_SELECTION: u32 = 5;
const PROP_OPACITY: u32 = 6;
const PROP_MODE: u32 = 7;
const PROP_VISIBLE: u32 = 8;
const PROP_APPLY_MASK: u32 = 11;
const PROP_OFFSETS: u32 = 15;
const PROP_COMPRESSION: u32 = 17;
const PROP_PARASITES: u32 = 21;
const PROP_GROUP_ITEM: u32 = 29;
const PROP_ITEM_PATH: u32 = 30;
const PROP_FLOAT_OPACITY: u32 = 33;

#[derive(Clone, Copy)]
enum Compression {
    None,
    Rle,
    Zlib,
}

#[derive(Clone, Copy, PartialEq)]
enum Sample {
    Int,
    Half,
    Float,
}

/// How a colour component is stored.
#[derive(Clone, Copy)]
struct Precision {
    /// Bytes per component: 1, 2, 4 or 8.
    bytes: usize,
    sample: Sample,
    linear: bool,
}

impl Precision {
    fn from_code(code: u32) -> Result<Self, EngineError> {
        let p = |bytes, sample, linear| Precision {
            bytes,
            sample,
            linear,
        };
        Ok(match code {
            // XCF 4 to 6
            0 => p(1, Sample::Int, false),
            1 => p(2, Sample::Int, false),
            2 => p(4, Sample::Int, true),
            3 => p(2, Sample::Half, true),
            4 => p(4, Sample::Float, true),
            // XCF 7 and later
            100 => p(1, Sample::Int, true),
            150 => p(1, Sample::Int, false),
            200 => p(2, Sample::Int, true),
            250 => p(2, Sample::Int, false),
            300 => p(4, Sample::Int, true),
            350 => p(4, Sample::Int, false),
            500 => p(2, Sample::Half, true),
            550 => p(2, Sample::Half, false),
            600 => p(4, Sample::Float, true),
            650 => p(4, Sample::Float, false),
            700 => p(8, Sample::Float, true),
            750 => p(8, Sample::Float, false),
            n => return Err(EngineError::Unsupported(format!("XCF precision {n}"))),
        })
    }

    fn bits(&self) -> u8 {
        (self.bytes * 8) as u8
    }

    /// The component at the start of `p`, as 0..=1 (floats are clamped).
    fn value(&self, p: &[u8]) -> f32 {
        let v = match (self.sample, self.bytes) {
            (Sample::Int, 1) => return f32::from(p[0]) / 255.0,
            (Sample::Int, 2) => f32::from(u16::from_be_bytes([p[0], p[1]])) / 65535.0,
            (Sample::Int, _) => {
                (f64::from(u32::from_be_bytes([p[0], p[1], p[2], p[3]])) / f64::from(u32::MAX))
                    as f32
            }
            (Sample::Half, _) => half_to_f32(u16::from_be_bytes([p[0], p[1]])),
            (Sample::Float, 4) => f32::from_be_bytes([p[0], p[1], p[2], p[3]]),
            (Sample::Float, _) => {
                f64::from_be_bytes([p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7]]) as f32
            }
        };
        if v.is_nan() { 0.0 } else { v.clamp(0.0, 1.0) }
    }

    /// A colour component as 8-bit sRGB.
    fn color(&self, p: &[u8]) -> u8 {
        if self.bytes == 1 && !self.linear {
            return p[0];
        }
        let v = self.value(p);
        to_u8(if self.linear { linear_to_srgb(v) } else { v })
    }

    /// An alpha or mask component as 8-bit (never curved).
    fn plain(&self, p: &[u8]) -> u8 {
        if self.bytes == 1 {
            p[0]
        } else {
            to_u8(self.value(p))
        }
    }
}

fn to_u8(v: f32) -> u8 {
    (v * 255.0).round() as u8
}

fn srgb_to_linear(v: f32) -> f32 {
    if v <= 0.040_45 {
        v / 12.92
    } else {
        ((v + 0.055) / 1.055).powf(2.4)
    }
}

/// 8-bit sRGB to linear light.
static TO_LINEAR: std::sync::LazyLock<[f32; 256]> =
    std::sync::LazyLock::new(|| std::array::from_fn(|i| srgb_to_linear(i as f32 / 255.0)));

fn linear_to_srgb(v: f32) -> f32 {
    if v <= 0.003_130_8 {
        v * 12.92
    } else {
        1.055 * v.powf(1.0 / 2.4) - 0.055
    }
}

fn half_to_f32(h: u16) -> f32 {
    let sign = if h & 0x8000 != 0 { -1.0 } else { 1.0 };
    let exp = i32::from((h >> 10) & 0x1f);
    let frac = f32::from(h & 0x3ff);
    match exp {
        0 => sign * frac * 2f32.powi(-24),
        31 if frac == 0.0 => sign * f32::INFINITY,
        31 => f32::NAN,
        e => sign * (1.0 + frac / 1024.0) * 2f32.powi(e - 15),
    }
}

/// Big-endian reads with bounds checks.
struct Cursor<'a> {
    b: &'a [u8],
    pos: usize,
    /// 64-bit offsets (XCF 11 and later).
    wide: bool,
}

impl<'a> Cursor<'a> {
    fn at(&self, pos: usize) -> Cursor<'a> {
        Cursor {
            b: self.b,
            pos,
            wide: self.wide,
        }
    }
    fn take(&mut self, n: usize) -> Result<&'a [u8], EngineError> {
        let end = self
            .pos
            .checked_add(n)
            .filter(|&e| e <= self.b.len())
            .ok_or_else(|| bad("the file is cut short"))?;
        let s = &self.b[self.pos..end];
        self.pos = end;
        Ok(s)
    }
    fn u8(&mut self) -> Result<u8, EngineError> {
        Ok(self.take(1)?[0])
    }
    fn u16(&mut self) -> Result<u16, EngineError> {
        let s = self.take(2)?;
        Ok(u16::from_be_bytes([s[0], s[1]]))
    }
    fn u32(&mut self) -> Result<u32, EngineError> {
        let s = self.take(4)?;
        Ok(u32::from_be_bytes([s[0], s[1], s[2], s[3]]))
    }
    /// An offset into the file (0 ends a list).
    fn ptr(&mut self) -> Result<usize, EngineError> {
        let v = if self.wide {
            let s = self.take(8)?;
            u64::from_be_bytes(s.try_into().unwrap())
        } else {
            u64::from(self.u32()?)
        };
        if v as usize >= self.b.len() && v != 0 {
            return Err(bad("an offset points past the end of the file"));
        }
        Ok(v as usize)
    }
    fn string(&mut self) -> Result<(), EngineError> {
        let n = self.u32()? as usize;
        self.take(n)?;
        Ok(())
    }
    /// A property list, up to PROP_END: (type, payload).
    fn props(&mut self) -> Result<Vec<(u32, &'a [u8])>, EngineError> {
        let mut out = Vec::new();
        loop {
            let kind = self.u32()?;
            let len = self.u32()? as usize;
            if kind == PROP_END {
                return Ok(out);
            }
            // Old files wrote a wrong length for the colour map: its size follows from its count.
            let len = if kind == PROP_COLORMAP {
                let n = self.at(self.pos).u32()? as usize;
                n.checked_mul(3)
                    .and_then(|v| v.checked_add(4))
                    .ok_or_else(|| bad("bad colour map"))?
            } else {
                len
            };
            out.push((kind, self.take(len)?));
        }
    }
}

fn be32(p: &[u8]) -> Option<u32> {
    Some(u32::from_be_bytes(p.get(..4)?.try_into().ok()?))
}

/// Layer modes, by GIMP's numbers (0..=22 are the legacy ones of GIMP 2.8 and earlier).
#[derive(Clone, Copy, PartialEq, Debug)]
enum Mode {
    Normal,
    Dissolve,
    Behind,
    Multiply,
    Screen,
    Overlay,
    Difference,
    Addition,
    Subtract,
    Darken,
    Lighten,
    Hue,
    Saturation,
    Color,
    Luminosity,
    Divide,
    Dodge,
    Burn,
    HardLight,
    SoftLight,
    GrainExtract,
    GrainMerge,
    VividLight,
    PinLight,
    LinearLight,
    HardMix,
    Exclusion,
    LinearBurn,
    LumaDarken,
    LumaLighten,
    PassThrough,
}

fn mode_of(n: u32) -> Result<Mode, EngineError> {
    use Mode::*;
    Ok(match n {
        0 | 28 => Normal,
        1 => Dissolve,
        2 | 29 => Behind,
        3 | 30 => Multiply,
        4 | 31 => Screen,
        // GIMP 2.8's "Overlay" gave the same result as its Soft light.
        5 | 19 | 45 => SoftLight,
        23 => Overlay,
        6 | 32 => Difference,
        7 | 33 => Addition,
        8 | 34 => Subtract,
        9 | 35 => Darken,
        10 | 36 => Lighten,
        11 | 24 | 37 => Hue,
        12 | 25 | 38 => Saturation,
        13 | 26 | 39 => Color,
        14 | 27 | 40 | 56 => Luminosity,
        15 | 41 => Divide,
        16 | 42 => Dodge,
        17 | 43 => Burn,
        18 | 44 => HardLight,
        20 | 46 => GrainExtract,
        21 | 47 => GrainMerge,
        48 => VividLight,
        49 => PinLight,
        50 => LinearLight,
        51 => HardMix,
        52 => Exclusion,
        53 => LinearBurn,
        54 => LumaDarken,
        55 => LumaLighten,
        61 => PassThrough,
        22 | 57 => {
            return Err(EngineError::Unsupported(
                "the Color erase layer mode".into(),
            ));
        }
        58 => return Err(EngineError::Unsupported("the Erase layer mode".into())),
        59 => return Err(EngineError::Unsupported("the Merge layer mode".into())),
        60 => return Err(EngineError::Unsupported("the Split layer mode".into())),
        n => return Err(EngineError::Unsupported(format!("layer mode {n}"))),
    })
}

/// A rectangle in canvas pixels.
#[derive(Clone, Copy, Debug)]
struct Rect {
    x: i64,
    y: i64,
    w: u32,
    h: u32,
}

impl Rect {
    fn crop(self, cw: u32, ch: u32) -> Rect {
        let x0 = self.x.clamp(0, i64::from(cw));
        let y0 = self.y.clamp(0, i64::from(ch));
        let x1 = (self.x + i64::from(self.w)).clamp(0, i64::from(cw));
        let y1 = (self.y + i64::from(self.h)).clamp(0, i64::from(ch));
        Rect {
            x: x0,
            y: y0,
            w: (x1 - x0) as u32,
            h: (y1 - y0) as u32,
        }
    }
    fn pixels(&self) -> u64 {
        u64::from(self.w) * u64::from(self.h)
    }
}

/// A layer or group, cropped to the canvas.
struct Node {
    /// The part of the layer on the canvas; pixels and mask cover it.
    area: Rect,
    /// Straight-alpha sRGB, `area`-sized (leaves only).
    image: Option<RgbaImage>,
    /// `area`-sized mask, when applied.
    mask: Option<Vec<u8>>,
    opacity: f32,
    mode: Mode,
    /// Blended in linear light (GIMP 2.10's modes), else in sRGB (the legacy modes).
    linear: bool,
    /// Bottom first.
    children: Vec<Node>,
}

/// Colour model of a layer's pixels.
#[derive(Clone, Copy, PartialEq)]
enum Channels {
    Rgb,
    Grey,
    Indexed,
}

struct Ctx<'a> {
    file: Cursor<'a>,
    compression: Compression,
    precision: Precision,
    colormap: Vec<[u8; 3]>,
    canvas: (u32, u32),
    /// Layer pixels decoded so far.
    budget: u64,
}

/// One layer entry in file order, before the tree is built.
struct Entry {
    depth: usize,
    visible: bool,
    node: Node,
}

pub(crate) fn decode_xcf(bytes: &[u8], max_pixels: u64) -> Result<Pixels, EngineError> {
    if !is_xcf(bytes) || bytes.len() < 14 || bytes[13] != 0 {
        return Err(bad("not a GIMP file"));
    }
    let version = match &bytes[9..13] {
        b"file" => 0,
        [b'v', d @ ..] if d.iter().all(u8::is_ascii_digit) => {
            d.iter().fold(0u32, |n, c| n * 10 + u32::from(c - b'0'))
        }
        _ => return Err(bad("unknown version")),
    };
    let mut cur = Cursor {
        b: bytes,
        pos: 14,
        wide: version >= 11,
    };
    let (w, h) = (cur.u32()?, cur.u32()?);
    too_large(w, h, max_pixels)?;
    let base = cur.u32()?;
    let precision = Precision::from_code(if version >= 4 { cur.u32()? } else { 150 })?;
    let mut ctx = Ctx {
        file: cur.at(0),
        compression: Compression::Rle,
        precision,
        colormap: Vec::new(),
        canvas: (w, h),
        budget: 0,
    };
    let mut icc = None;
    for (kind, data) in cur.props()? {
        match kind {
            PROP_COMPRESSION => {
                ctx.compression = match data.first() {
                    Some(0) => Compression::None,
                    Some(1) => Compression::Rle,
                    Some(2) => Compression::Zlib,
                    _ => return Err(EngineError::Unsupported("this XCF compression".into())),
                }
            }
            PROP_COLORMAP => {
                ctx.colormap = data[4..]
                    .as_chunks::<3>()
                    .0
                    .iter()
                    .map(|c| [c[0], c[1], c[2]])
                    .collect()
            }
            PROP_PARASITES => icc = parasite(data, b"icc-profile"),
            _ => {}
        }
    }
    if base > 2 {
        return Err(EngineError::Unsupported(format!("XCF image type {base}")));
    }
    let mut layers = Vec::new();
    loop {
        let p = cur.ptr()?;
        if p == 0 {
            break;
        }
        layers.push(p);
    }
    // Top first in the file: read them all, then build the tree.
    let mut entries = Vec::with_capacity(layers.len());
    for p in layers {
        if let Some(e) = read_layer(&mut ctx, p)? {
            entries.push(e);
        }
    }
    let mut it = entries.into_iter().peekable();
    let roots = build(&mut it, 1);

    let image = render(&roots, w, h);
    let has_alpha = image.pixels().any(|p| p[3] < 255);
    Ok(Pixels {
        image,
        orientation: 1,
        // A linear image's pixels were curved to sRGB here; its profile would describe linear values.
        icc: icc.filter(|_| !precision.linear),
        color_converted: false,
        bit_depth: precision.bits(),
        has_alpha,
    })
}

/// The data of the parasite named `name` in a PROP_PARASITES payload.
fn parasite(data: &[u8], name: &[u8]) -> Option<Vec<u8>> {
    let mut c = Cursor {
        b: data,
        pos: 0,
        wide: false,
    };
    while c.pos < data.len() {
        let n = c.u32().ok()? as usize;
        let this = c.take(n).ok()?;
        c.u32().ok()?; // flags
        let size = c.u32().ok()? as usize;
        let payload = c.take(size).ok()?;
        if this.strip_suffix(&[0]).unwrap_or(this) == name {
            return Some(payload.to_vec());
        }
    }
    None
}

/// Groups the file-order entries (top first) into a tree; each level is returned bottom first.
fn build(it: &mut std::iter::Peekable<std::vec::IntoIter<Entry>>, depth: usize) -> Vec<Node> {
    let mut level = Vec::new();
    while let Some(e) = it.next_if(|e| e.depth >= depth) {
        let mut e = e;
        if e.depth > depth {
            // A child without its group (a damaged path): keep it at this level.
            e.depth = depth;
        }
        let group = e.node.image.is_none();
        if group {
            e.node.children = build(it, depth + 1);
        }
        if e.visible {
            level.push(e.node);
        }
    }
    level.reverse();
    level
}

fn read_layer(ctx: &mut Ctx, at: usize) -> Result<Option<Entry>, EngineError> {
    let mut c = ctx.file.at(at);
    let (lw, lh, kind) = (c.u32()?, c.u32()?, c.u32()?);
    c.string()?;
    let mut x = 0i64;
    let mut y = 0i64;
    let mut opacity = 1.0f32;
    let mut visible = true;
    let mut mode = 0u32;
    let mut apply_mask = true;
    let mut group = false;
    let mut depth = 1usize;
    let mut floating = false;
    for (k, d) in c.props()? {
        match k {
            PROP_OPACITY => opacity = be32(d).map_or(255, |v| v.min(255)) as f32 / 255.0,
            PROP_FLOAT_OPACITY => {
                if let Some(v) = be32(d).map(f32::from_bits).filter(|v| v.is_finite()) {
                    opacity = v.clamp(0.0, 1.0);
                }
            }
            PROP_VISIBLE => visible = be32(d).is_some_and(|v| v != 0),
            PROP_MODE => mode = be32(d).unwrap_or(0),
            PROP_APPLY_MASK => apply_mask = be32(d).is_some_and(|v| v != 0),
            PROP_OFFSETS => {
                x = i64::from(be32(d).unwrap_or(0) as i32);
                y = i64::from(d.get(4..).and_then(be32).unwrap_or(0) as i32);
            }
            PROP_GROUP_ITEM => group = true,
            PROP_ITEM_PATH => depth = (d.len() / 4).max(1),
            PROP_FLOATING_SELECTION => floating = true,
            _ => {}
        }
    }
    if floating {
        return Ok(None);
    }
    let hierarchy = c.ptr()?;
    let mask_at = c.ptr()?;
    let area = Rect { x, y, w: lw, h: lh };
    let crop = area.crop(ctx.canvas.0, ctx.canvas.1);
    let mut node = Node {
        area: crop,
        image: None,
        mask: None,
        opacity,
        mode: mode_of(mode)?,
        linear: mode >= 23,
        children: Vec::new(),
    };
    if visible {
        if !group {
            let (channels, alpha) = match kind {
                0 => (Channels::Rgb, false),
                1 => (Channels::Rgb, true),
                2 => (Channels::Grey, false),
                3 => (Channels::Grey, true),
                4 => (Channels::Indexed, false),
                5 => (Channels::Indexed, true),
                n => return Err(EngineError::Unsupported(format!("XCF layer type {n}"))),
            };
            node.image = Some(read_pixels(ctx, hierarchy, area, crop, channels, alpha)?);
        }
        if mask_at != 0 && apply_mask {
            node.mask = Some(read_mask(ctx, mask_at, area, crop)?);
        }
    }
    Ok(Some(Entry {
        depth,
        visible,
        node,
    }))
}

fn charge(ctx: &mut Ctx, r: Rect) -> Result<(), EngineError> {
    ctx.budget += r.pixels();
    if ctx.budget > MAX_LAYER_PIXELS {
        return Err(EngineError::Unsupported(
            "XCF files with this many layer pixels".into(),
        ));
    }
    Ok(())
}

fn read_pixels(
    ctx: &mut Ctx,
    hierarchy: usize,
    area: Rect,
    crop: Rect,
    channels: Channels,
    alpha: bool,
) -> Result<RgbaImage, EngineError> {
    charge(ctx, crop)?;
    let p = ctx.precision;
    // Indexed pixels are always one byte.
    let comp = if channels == Channels::Indexed {
        1
    } else {
        p.bytes
    };
    let n = match channels {
        Channels::Rgb => 3,
        _ => 1,
    } + usize::from(alpha);
    let mut out = RgbaImage::new(crop.w, crop.h);
    let colormap = &ctx.colormap;
    read_tiles(
        ctx,
        hierarchy,
        area,
        crop,
        n * comp,
        out.as_mut(),
        |tile, dst| {
            for (s, d) in tile
                .chunks_exact(n * comp)
                .zip(dst.as_chunks_mut::<4>().0.iter_mut())
            {
                let a = if alpha {
                    p.plain(&s[(n - 1) * comp..])
                } else {
                    255
                };
                let rgb = match channels {
                    Channels::Rgb => [p.color(s), p.color(&s[comp..]), p.color(&s[2 * comp..])],
                    Channels::Grey => [p.color(s); 3],
                    Channels::Indexed => colormap.get(usize::from(s[0])).copied().unwrap_or([0; 3]),
                };
                d.copy_from_slice(&[rgb[0], rgb[1], rgb[2], a]);
            }
        },
    )?;
    Ok(out)
}

fn read_mask(ctx: &mut Ctx, at: usize, area: Rect, crop: Rect) -> Result<Vec<u8>, EngineError> {
    let mut c = ctx.file.at(at);
    let (mw, mh) = (c.u32()?, c.u32()?);
    if (mw, mh) != (area.w, area.h) {
        return Err(bad("a layer mask differs in size from its layer"));
    }
    c.string()?;
    c.props()?;
    let hierarchy = c.ptr()?;
    // A mask byte is a quarter of a pixel.
    charge(
        ctx,
        Rect {
            w: crop.w.div_ceil(4),
            ..crop
        },
    )?;
    let p = ctx.precision;
    let mut out = vec![0u8; crop.pixels() as usize];
    read_tiles(
        ctx,
        hierarchy,
        area,
        crop,
        p.bytes,
        &mut out,
        |tile, dst| {
            for (s, d) in tile.chunks_exact(p.bytes).zip(dst.iter_mut()) {
                *d = p.plain(s);
            }
        },
    )?;
    Ok(out)
}

/// Decodes the tiles of a hierarchy that meet `crop` (canvas coordinates; the drawable covers `area`) and hands each
/// row of each tile, as stored (`bpp` bytes a pixel), to `convert` with its destination row in `out` (`crop`-sized).
fn read_tiles(
    ctx: &Ctx,
    hierarchy: usize,
    area: Rect,
    crop: Rect,
    bpp: usize,
    out: &mut [u8],
    mut convert: impl FnMut(&[u8], &mut [u8]),
) -> Result<(), EngineError> {
    let mut c = ctx.file.at(hierarchy);
    let (hw, hh, hbpp) = (c.u32()?, c.u32()?, c.u32()? as usize);
    if (hw, hh) != (area.w, area.h) || hbpp != bpp {
        return Err(bad("a layer's pixel data does not match the layer"));
    }
    if crop.w == 0 || crop.h == 0 {
        return Ok(());
    }
    let out_bpp = out.len() / crop.pixels() as usize;
    let level = c.ptr()?;
    let mut c = ctx.file.at(level);
    let (lw, lh) = (c.u32()?, c.u32()?);
    if (lw, lh) != (hw, hh) {
        return Err(bad("a layer's pixel data does not match the layer"));
    }
    let (cols, rows) = (lw.div_ceil(TILE), lh.div_ceil(TILE));
    let mut tile = Vec::with_capacity((TILE * TILE) as usize * bpp);
    // Crop in the layer's own coordinates.
    let (cx0, cy0) = ((crop.x - area.x) as u32, (crop.y - area.y) as u32);
    let (cx1, cy1) = (cx0 + crop.w, cy0 + crop.h);
    for ty in 0..rows {
        for tx in 0..cols {
            let at = c.ptr()?;
            if at == 0 {
                return Err(bad("missing tiles"));
            }
            let (x0, y0) = (tx * TILE, ty * TILE);
            let (tw, th) = ((lw - x0).min(TILE), (lh - y0).min(TILE));
            if x0 + tw <= cx0 || x0 >= cx1 || y0 + th <= cy0 || y0 >= cy1 {
                continue;
            }
            decode_tile(ctx, at, tw as usize * th as usize, bpp, &mut tile)?;
            let (sx0, sx1) = (x0.max(cx0), (x0 + tw).min(cx1));
            for y in y0.max(cy0)..(y0 + th).min(cy1) {
                let src = &tile[((y - y0) * tw + (sx0 - x0)) as usize * bpp..]
                    [..(sx1 - sx0) as usize * bpp];
                let d = ((y - cy0) * crop.w + (sx0 - cx0)) as usize * out_bpp;
                convert(src, &mut out[d..d + (sx1 - sx0) as usize * out_bpp]);
            }
        }
    }
    Ok(())
}

/// One tile's pixels, interleaved, into `out`.
fn decode_tile(
    ctx: &Ctx,
    at: usize,
    pixels: usize,
    bpp: usize,
    out: &mut Vec<u8>,
) -> Result<(), EngineError> {
    let size = pixels * bpp;
    out.clear();
    out.resize(size, 0);
    let mut c = ctx.file.at(at);
    match ctx.compression {
        Compression::None => out.copy_from_slice(c.take(size)?),
        Compression::Zlib => {
            flate2::read::ZlibDecoder::new(&ctx.file.b[at..])
                .read_exact(out)
                .map_err(|_| bad("damaged compressed tile"))?;
        }
        Compression::Rle => {
            // One byte plane after another.
            for plane in 0..bpp {
                let mut i = 0;
                while i < pixels {
                    let op = c.u8()?;
                    let (run, repeat) = match op {
                        0..=126 => (usize::from(op) + 1, true),
                        127 => (usize::from(c.u16()?), true),
                        128 => (usize::from(c.u16()?), false),
                        _ => (256 - usize::from(op), false),
                    };
                    if run > pixels - i {
                        return Err(bad("damaged tile"));
                    }
                    if repeat {
                        let v = c.u8()?;
                        for k in i..i + run {
                            out[k * bpp + plane] = v;
                        }
                    } else {
                        for (k, &v) in (i..i + run).zip(c.take(run)?) {
                            out[k * bpp + plane] = v;
                        }
                    }
                    i += run;
                }
            }
        }
    }
    Ok(())
}

/// Stacks the tree onto a transparent canvas, row by row.
fn render(roots: &[Node], w: u32, h: u32) -> RgbaImage {
    let mut out = RgbaImage::new(w, h);
    out.as_mut()
        .par_chunks_mut(w as usize * 4)
        .enumerate()
        .for_each(|(y, row)| {
            let mut acc = vec![[0f32; 4]; w as usize];
            for n in roots {
                draw(n, y as i64, &mut acc);
            }
            for (px, a) in row.as_chunks_mut::<4>().0.iter_mut().zip(&acc) {
                px.copy_from_slice(&to_straight(*a));
            }
        });
    out
}

/// A premultiplied linear pixel as straight 8-bit sRGB.
fn to_straight(p: [f32; 4]) -> [u8; 4] {
    let a = p[3];
    if a <= 0.0 {
        return [0; 4];
    }
    let c = |v: f32| to_u8(linear_to_srgb((v / a).clamp(0.0, 1.0)));
    [c(p[0]), c(p[1]), c(p[2]), to_u8(a.clamp(0.0, 1.0))]
}

/// The node's mask at canvas `(x, y)` as 0..=1 (1 without a mask; 0 outside a group's mask).
fn mask_at(n: &Node, x: i64, y: i64) -> f32 {
    let Some(m) = &n.mask else { return 1.0 };
    let (mx, my) = (x - n.area.x, y - n.area.y);
    if mx < 0 || my < 0 || mx >= i64::from(n.area.w) || my >= i64::from(n.area.h) {
        return 0.0;
    }
    f32::from(m[my as usize * n.area.w as usize + mx as usize]) / 255.0
}

/// Draws one node's row `y` onto `acc` (premultiplied linear light, canvas-wide).
fn draw(n: &Node, y: i64, acc: &mut [[f32; 4]]) {
    if n.opacity <= 0.0 {
        return;
    }
    if let Some(img) = &n.image {
        let row = y - n.area.y;
        if row < 0 || row >= i64::from(n.area.h) {
            return;
        }
        let w = n.area.w as usize;
        let src = &img.as_raw()[row as usize * w * 4..][..w * 4];
        for (i, p) in src.as_chunks::<4>().0.iter().enumerate() {
            let x = n.area.x + i as i64;
            let a = f32::from(p[3]) / 255.0 * n.opacity * mask_at(n, x, y);
            let cs = [p[0], p[1], p[2]].map(|v| {
                if n.linear {
                    TO_LINEAR[usize::from(v)]
                } else {
                    f32::from(v) / 255.0
                }
            });
            blend(&mut acc[x as usize], cs, a, n, x, y);
        }
        return;
    }
    if n.children.is_empty() {
        return;
    }
    if n.mode == Mode::PassThrough {
        // The children go straight onto the backdrop; opacity and mask fade the result in.
        let mut copy = acc.to_vec();
        for c in &n.children {
            draw(c, y, &mut copy);
        }
        for (x, (b, c)) in acc.iter_mut().zip(copy).enumerate() {
            let k = n.opacity * mask_at(n, x as i64, y);
            for i in 0..4 {
                b[i] += (c[i] - b[i]) * k;
            }
        }
        return;
    }
    let mut group = vec![[0f32; 4]; acc.len()];
    for c in &n.children {
        draw(c, y, &mut group);
    }
    for (x, g) in group.into_iter().enumerate() {
        if g[3] <= 0.0 {
            continue;
        }
        let cs = [0, 1, 2].map(|i| {
            let v = (g[i] / g[3]).clamp(0.0, 1.0);
            if n.linear { v } else { linear_to_srgb(v) }
        });
        let a = g[3].min(1.0) * n.opacity * mask_at(n, x as i64, y);
        blend(&mut acc[x], cs, a, n, x as i64, y);
    }
}

/// Composites a straight colour `cs` with alpha `a_s` onto the premultiplied linear backdrop `b` (W3C compositing),
/// in linear light or in sRGB as the node says (`cs` is in that space).
fn blend(b: &mut [f32; 4], cs: [f32; 3], a_s: f32, n: &Node, x: i64, y: i64) {
    let mut a_s = a_s;
    if n.mode == Mode::Dissolve {
        a_s = if noise(x, y) < a_s { 1.0 } else { 0.0 };
    }
    if a_s <= 0.0 {
        return;
    }
    let a_b = b[3];
    // The backdrop, straight, in the node's space.
    let cb = [0, 1, 2].map(|i| {
        let v = if a_b > 0.0 {
            (b[i] / a_b).clamp(0.0, 1.0)
        } else {
            0.0
        };
        if n.linear { v } else { linear_to_srgb(v) }
    });
    let a = a_s + a_b * (1.0 - a_s);
    let out: [f32; 3] = if n.mode == Mode::Behind {
        [0, 1, 2].map(|i| cb[i] * a_b + cs[i] * a_s * (1.0 - a_b))
    } else {
        let mixed = mix(n.mode, cb, cs);
        [0, 1, 2].map(|i| {
            (1.0 - a_s) * a_b * cb[i]
                + a_s * (1.0 - a_b) * cs[i]
                + a_s * a_b * mixed[i].clamp(0.0, 1.0)
        })
    };
    for i in 0..3 {
        let v = (out[i] / a).clamp(0.0, 1.0);
        b[i] = if n.linear { v } else { srgb_to_linear(v) } * a;
    }
    b[3] = a;
}

/// A fixed pattern in 0..1 for Dissolve.
fn noise(x: i64, y: i64) -> f32 {
    let mut h = (x as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15)
        ^ (y as u64).wrapping_mul(0xC2B2_AE3D_27D4_EB4F);
    h ^= h >> 31;
    h = h.wrapping_mul(0xBF58_476D_1CE4_E5B9);
    h ^= h >> 29;
    (h >> 40) as f32 / (1u64 << 24) as f32
}

fn lum(c: [f32; 3]) -> f32 {
    0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]
}

fn clip_color(c: [f32; 3]) -> [f32; 3] {
    let l = lum(c);
    let n = c[0].min(c[1]).min(c[2]);
    let x = c[0].max(c[1]).max(c[2]);
    let mut c = c;
    if n < 0.0 && l - n > 0.0 {
        c = c.map(|v| l + (v - l) * l / (l - n));
    }
    if x > 1.0 && x - l > 0.0 {
        c = c.map(|v| l + (v - l) * (1.0 - l) / (x - l));
    }
    c
}

fn set_lum(c: [f32; 3], l: f32) -> [f32; 3] {
    let d = l - lum(c);
    clip_color(c.map(|v| v + d))
}

fn sat(c: [f32; 3]) -> f32 {
    c[0].max(c[1]).max(c[2]) - c[0].min(c[1]).min(c[2])
}

fn set_sat(c: [f32; 3], s: f32) -> [f32; 3] {
    let (mn, mx) = (c[0].min(c[1]).min(c[2]), c[0].max(c[1]).max(c[2]));
    if mx - mn <= 0.0 {
        return [0.0; 3];
    }
    c.map(|v| (v - mn) * s / (mx - mn))
}

fn mix(mode: Mode, cb: [f32; 3], cs: [f32; 3]) -> [f32; 3] {
    use Mode::*;
    let sep = |f: fn(f32, f32) -> f32| [f(cb[0], cs[0]), f(cb[1], cs[1]), f(cb[2], cs[2])];
    let dodge = |b: f32, s: f32| {
        if b <= 0.0 {
            0.0
        } else if s >= 1.0 {
            1.0
        } else {
            (b / (1.0 - s)).min(1.0)
        }
    };
    let burn = |b: f32, s: f32| {
        if b >= 1.0 {
            1.0
        } else if s <= 0.0 {
            0.0
        } else {
            1.0 - ((1.0 - b) / s).min(1.0)
        }
    };
    let hard = |b: f32, s: f32| {
        if s <= 0.5 {
            b * 2.0 * s
        } else {
            1.0 - (1.0 - b) * (1.0 - (2.0 * s - 1.0))
        }
    };
    match mode {
        Normal | Dissolve | Behind | PassThrough => cs,
        Multiply => sep(|b, s| b * s),
        Screen => sep(|b, s| b + s - b * s),
        Overlay => sep(|b, s| {
            if b <= 0.5 {
                2.0 * b * s
            } else {
                1.0 - 2.0 * (1.0 - b) * (1.0 - s)
            }
        }),
        Difference => sep(|b, s| (b - s).abs()),
        Addition => sep(|b, s| b + s),
        Subtract => sep(|b, s| b - s),
        Darken => sep(f32::min),
        Lighten => sep(f32::max),
        Divide => sep(|b, s| {
            if s <= 0.0 {
                if b > 0.0 { 1.0 } else { 0.0 }
            } else {
                b / s
            }
        }),
        Dodge => [
            dodge(cb[0], cs[0]),
            dodge(cb[1], cs[1]),
            dodge(cb[2], cs[2]),
        ],
        Burn => [burn(cb[0], cs[0]), burn(cb[1], cs[1]), burn(cb[2], cs[2])],
        HardLight => [hard(cb[0], cs[0]), hard(cb[1], cs[1]), hard(cb[2], cs[2])],
        // GIMP's soft light: multiply and screen mixed by the backdrop.
        SoftLight => sep(|b, s| (1.0 - b) * b * s + b * (1.0 - (1.0 - b) * (1.0 - s))),
        GrainExtract => sep(|b, s| b - s + 0.5),
        GrainMerge => sep(|b, s| b + s - 0.5),
        VividLight => [0, 1, 2].map(|i| {
            let (b, s) = (cb[i], cs[i]);
            if s <= 0.5 {
                burn(b, 2.0 * s)
            } else {
                dodge(b, 2.0 * (s - 0.5))
            }
        }),
        PinLight => sep(|b, s| {
            if s > 0.5 {
                b.max(2.0 * s - 1.0)
            } else {
                b.min(2.0 * s)
            }
        }),
        LinearLight => sep(|b, s| b + 2.0 * s - 1.0),
        HardMix => sep(|b, s| if b + s >= 1.0 { 1.0 } else { 0.0 }),
        Exclusion => sep(|b, s| b + s - 2.0 * b * s),
        LinearBurn => sep(|b, s| b + s - 1.0),
        LumaDarken => {
            if lum(cs) < lum(cb) {
                cs
            } else {
                cb
            }
        }
        LumaLighten => {
            if lum(cs) > lum(cb) {
                cs
            } else {
                cb
            }
        }
        Hue => set_lum(set_sat(cs, sat(cb)), lum(cb)),
        Saturation => set_lum(set_sat(cb, sat(cs)), lum(cb)),
        Color => set_lum(cs, lum(cb)),
        Luminosity => set_lum(cb, lum(cs)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    /// A layer for the test writer: RGBA8 pixels.
    struct L {
        w: u32,
        h: u32,
        x: i32,
        y: i32,
        px: Vec<[u8; 4]>,
        mode: u32,
        opacity: u32,
        visible: bool,
    }

    fn layer(w: u32, h: u32, c: [u8; 4]) -> L {
        L {
            w,
            h,
            x: 0,
            y: 0,
            px: vec![c; (w * h) as usize],
            mode: 28,
            opacity: 255,
            visible: true,
        }
    }

    /// A small XCF writer: `version` 0 writes "file" (32-bit offsets, no precision), else "v0NN".
    fn write(version: u32, compression: u8, w: u32, h: u32, layers: &[L]) -> Vec<u8> {
        let wide = version >= 11;
        let mut b = Vec::new();
        b.extend_from_slice(b"gimp xcf ");
        if version == 0 {
            b.extend_from_slice(b"file");
        } else {
            b.extend_from_slice(format!("v{version:03}").as_bytes());
        }
        b.push(0);
        let u32s = |b: &mut Vec<u8>, v: &[u32]| {
            v.iter().for_each(|v| b.extend_from_slice(&v.to_be_bytes()))
        };
        u32s(&mut b, &[w, h, 0]);
        if version >= 4 {
            u32s(&mut b, &[150]);
        }
        u32s(&mut b, &[PROP_COMPRESSION, 1]);
        b.push(compression);
        u32s(&mut b, &[0, 0]);
        let ptr_size = if wide { 8 } else { 4 };
        let ptr = |b: &mut Vec<u8>, at: usize, v: usize| {
            if wide {
                b[at..at + 8].copy_from_slice(&(v as u64).to_be_bytes());
            } else {
                b[at..at + 4].copy_from_slice(&(v as u32).to_be_bytes());
            }
        };
        let table = b.len();
        b.resize(table + ptr_size * (layers.len() + 2), 0);
        for (i, l) in layers.iter().enumerate() {
            let at = b.len();
            ptr(&mut b, table + i * ptr_size, at);
            u32s(&mut b, &[l.w, l.h, 1, 2]);
            b.extend_from_slice(b"L\0");
            u32s(&mut b, &[PROP_OFFSETS, 8, l.x as u32, l.y as u32]);
            u32s(&mut b, &[PROP_OPACITY, 4, l.opacity, PROP_MODE, 4, l.mode]);
            u32s(&mut b, &[PROP_VISIBLE, 4, u32::from(l.visible), 0, 0]);
            let hp = b.len();
            b.resize(hp + 2 * ptr_size, 0);
            let hier = b.len();
            ptr(&mut b, hp, hier);
            u32s(&mut b, &[l.w, l.h, 4]);
            let lp = b.len();
            b.resize(lp + 2 * ptr_size, 0);
            let level = b.len();
            ptr(&mut b, lp, level);
            u32s(&mut b, &[l.w, l.h]);
            let (cols, rows) = (l.w.div_ceil(TILE), l.h.div_ceil(TILE));
            let tp = b.len();
            b.resize(tp + (cols * rows + 1) as usize * ptr_size, 0);
            for ty in 0..rows {
                for tx in 0..cols {
                    let at = b.len();
                    ptr(&mut b, tp + (ty * cols + tx) as usize * ptr_size, at);
                    let mut raw = Vec::new();
                    for y in ty * TILE..((ty + 1) * TILE).min(l.h) {
                        for x in tx * TILE..((tx + 1) * TILE).min(l.w) {
                            raw.extend_from_slice(&l.px[(y * l.w + x) as usize]);
                        }
                    }
                    match compression {
                        0 => b.extend_from_slice(&raw),
                        2 => {
                            let mut z =
                                flate2::write::ZlibEncoder::new(Vec::new(), Default::default());
                            z.write_all(&raw).unwrap();
                            b.extend_from_slice(&z.finish().unwrap());
                        }
                        _ => {
                            // RLE: one literal run of each plane (long form), to test the 16-bit counts.
                            let n = raw.len() / 4;
                            for plane in 0..4 {
                                b.push(128);
                                b.extend_from_slice(&(n as u16).to_be_bytes());
                                b.extend(raw.iter().skip(plane).step_by(4));
                            }
                        }
                    }
                }
            }
        }
        b
    }

    fn decode(b: &[u8]) -> Result<Pixels, EngineError> {
        decode_xcf(b, 1 << 28)
    }

    fn px(p: &Pixels, x: u32, y: u32) -> [u8; 4] {
        p.image.get_pixel(x, y).0
    }

    #[test]
    fn reads_every_compression_and_offset_size() {
        let mut top = layer(70, 3, [255, 0, 0, 255]);
        top.px[69] = [0, 0, 255, 255];
        let bottom = layer(80, 4, [0, 255, 0, 255]);
        for version in [0, 3, 11] {
            for compression in [0, 1, 2] {
                let what = format!("version {version}, compression {compression}");
                let p = decode(&write(
                    version,
                    compression,
                    80,
                    4,
                    &[copy(&top), copy(&bottom)],
                ))
                .unwrap_or_else(|e| panic!("{what}: {e}"));
                assert_eq!(px(&p, 0, 0), [255, 0, 0, 255], "{what}");
                assert_eq!(px(&p, 69, 0), [0, 0, 255, 255], "{what}");
                assert_eq!(px(&p, 75, 0), [0, 255, 0, 255], "{what}");
                assert_eq!(px(&p, 0, 3), [0, 255, 0, 255], "{what}");
                assert!(!p.has_alpha);
            }
        }
    }

    fn copy(l: &L) -> L {
        L {
            px: l.px.clone(),
            ..*l
        }
    }

    #[test]
    fn crops_offset_layers_and_skips_hidden_ones() {
        let mut moved = layer(10, 10, [255, 255, 255, 255]);
        (moved.x, moved.y) = (-5, 2);
        let mut hidden = layer(20, 20, [9, 9, 9, 255]);
        hidden.visible = false;
        let p = decode(&write(11, 2, 20, 20, &[hidden, moved])).unwrap();
        assert_eq!(px(&p, 4, 2), [255, 255, 255, 255]);
        assert_eq!(px(&p, 5, 2), [0, 0, 0, 0]);
        assert_eq!(px(&p, 0, 1), [0, 0, 0, 0]);
        assert!(p.has_alpha);
    }

    #[test]
    fn blends_in_linear_light_or_in_srgb_for_legacy_modes() {
        let mut half = layer(1, 1, [255, 255, 255, 255]);
        half.opacity = 128;
        let black = layer(1, 1, [0, 0, 0, 255]);
        // 50 % white over black: linear 0.5 is sRGB 188, the legacy mode gives 128.
        let p = decode(&write(11, 1, 1, 1, &[copy(&half), copy(&black)])).unwrap();
        assert_eq!(px(&p, 0, 0)[0], 188);
        half.mode = 0;
        let p = decode(&write(11, 1, 1, 1, &[half, black])).unwrap();
        assert_eq!(px(&p, 0, 0)[0], 128);
    }

    #[test]
    fn refuses_damaged_files_and_erase_modes() {
        let b = write(11, 1, 70, 70, &[layer(70, 70, [1, 2, 3, 255])]);
        for cut in [10, 30, b.len() / 2, b.len() - 1] {
            assert!(decode(&b[..cut]).is_err(), "cut at {cut}");
        }
        let mut erase = layer(2, 2, [0; 4]);
        erase.mode = 58;
        assert!(matches!(
            decode(&write(11, 1, 2, 2, &[erase])),
            Err(EngineError::Unsupported(_))
        ));
        let mut big = write(11, 1, 2, 2, &[]);
        big[14..18].copy_from_slice(&100_000u32.to_be_bytes());
        big[18..22].copy_from_slice(&100_000u32.to_be_bytes());
        assert!(matches!(decode(&big), Err(EngineError::TooLarge { .. })));
    }

    #[test]
    fn reads_half_floats() {
        assert_eq!(half_to_f32(0x3c00), 1.0);
        assert_eq!(half_to_f32(0x3800), 0.5);
        assert_eq!(half_to_f32(0xc000), -2.0);
        assert_eq!(half_to_f32(0x0001), 2f32.powi(-24));
    }
}
