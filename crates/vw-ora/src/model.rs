use image::RgbaImage;

/// Blend modes we can edit and write: `svg:src-over`, `svg:multiply`, `svg:screen`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Blend {
    #[default]
    Normal,
    Multiply,
    Screen,
}

impl Blend {
    pub(crate) fn op(self) -> &'static str {
        match self {
            Blend::Normal => "svg:src-over",
            Blend::Multiply => "svg:multiply",
            Blend::Screen => "svg:screen",
        }
    }

    pub(crate) fn from_op(op: &str) -> Option<Blend> {
        match op {
            "svg:src-over" => Some(Blend::Normal),
            "svg:multiply" => Some(Blend::Multiply),
            "svg:screen" => Some(Blend::Screen),
            _ => None,
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Layer {
    pub name: String,
    pub x: i32,
    pub y: i32,
    /// 0..=1.
    pub opacity: f32,
    pub visible: bool,
    pub blend: Blend,
    /// The original `composite-op` when it was not one of ours. It is displayed
    /// as `Normal` and written back unchanged, so clear it when `image` is
    /// modified.
    pub foreign_op: Option<String>,
    pub image: RgbaImage,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Document {
    pub width: u32,
    pub height: u32,
    /// Bottom first.
    pub layers: Vec<Layer>,
}

#[derive(Clone, Debug)]
pub struct ReadResult {
    pub document: Document,
    pub warnings: Vec<String>,
}

/// Bounds applied while reading untrusted files.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Limits {
    /// Maximum canvas size, and maximum size of any single layer, in pixels.
    pub max_canvas_pixels: u64,
    pub max_layers: usize,
    /// Budget for bytes inflated from the archive, and separately for decoded
    /// RGBA pixel bytes.
    pub max_uncompressed_bytes: u64,
}

impl Default for Limits {
    fn default() -> Self {
        Limits {
            max_canvas_pixels: 100_000_000,
            max_layers: 256,
            max_uncompressed_bytes: 2 * 1024 * 1024 * 1024,
        }
    }
}
