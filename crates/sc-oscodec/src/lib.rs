//! Still images decoded by the operating system's own codecs: HEIC / HEIF and camera RAW files.
//!
//! These formats are not decoded by code we ship. HEIC needs an HEVC decoder (patents, see PRD §5) and the Rust RAW
//! decoders are LGPL. The system already has decoders: ImageIO on macOS, WIC on Windows (HEIF and RAW come from
//! Microsoft's "HEIF Image Extensions" and "Raw Image Extension"). Linux has none we can rely on: every call returns
//! [`OsCodecError::Unavailable`].

use std::path::Path;

#[cfg(target_os = "macos")]
mod mac;
#[cfg(windows)]
mod win;

/// A decoded picture: RGBA8, straight alpha, tightly packed, *not yet* oriented.
#[derive(Debug, Clone)]
pub struct OsImage {
    /// Width in pixels, before orientation.
    pub width: u32,
    /// Height in pixels, before orientation.
    pub height: u32,
    /// `width * height * 4` bytes.
    pub pixels: Vec<u8>,
    /// EXIF orientation 1..=8 that still has to be applied (1 when absent).
    pub orientation: u8,
    /// ICC profile of `pixels`, when they are not sRGB yet. `None`: the pixels are sRGB.
    pub icc: Option<Vec<u8>>,
    /// True when the system converted the colours to sRGB.
    pub color_converted: bool,
    /// Whether the source has an alpha channel.
    pub has_alpha: bool,
}

/// Why the system could not decode a file.
#[derive(Debug, thiserror::Error)]
pub enum OsCodecError {
    /// This system has no decoder for the file.
    #[error("{0}")]
    Unavailable(String),
    /// The system decoder failed on this file.
    #[error("{0}")]
    Decode(String),
    /// The picture is larger than the pixel cap.
    #[error("image too large: {width}x{height}")]
    TooLarge {
        /// Width in pixels.
        width: u32,
        /// Height in pixels.
        height: u32,
    },
}

/// Decodes the first picture of `path` with the system codecs. `max_pixels` is checked before the pixels are decoded.
pub fn decode(path: &Path, max_pixels: u64) -> Result<OsImage, OsCodecError> {
    #[cfg(target_os = "macos")]
    return mac::decode(path, max_pixels);
    #[cfg(windows)]
    return win::decode(path, max_pixels);
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let _ = (path, max_pixels);
        Err(OsCodecError::Unavailable(
            "this system has no decoder for this format".into(),
        ))
    }
}

/// Pixel size of the first picture, orientation applied; `None` when the system cannot read it.
pub fn dimensions(path: &Path) -> Option<(u32, u32)> {
    #[cfg(target_os = "macos")]
    return mac::dimensions(path);
    #[cfg(windows)]
    return win::dimensions(path);
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let _ = path;
        None
    }
}

/// `(w, h)` as seen after EXIF orientation `o` (5..=8 swap the axes).
#[cfg(any(target_os = "macos", windows))]
fn oriented(w: u32, h: u32, o: u8) -> (u32, u32) {
    if (5..=8).contains(&o) { (h, w) } else { (w, h) }
}

/// Turns premultiplied RGBA8 into straight RGBA8, in place.
#[cfg(target_os = "macos")]
fn unpremultiply(px: &mut [u8]) {
    for p in px.as_chunks_mut::<4>().0 {
        let a = u32::from(p[3]);
        if a != 0 && a != 255 {
            for c in &mut p[..3] {
                *c = ((u32::from(*c) * 255 + a / 2) / a).min(255) as u8;
            }
        }
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    #[test]
    fn unpremultiply_restores_colour() {
        let mut px = [64, 32, 0, 128, 10, 20, 30, 255, 5, 5, 5, 0];
        super::unpremultiply(&mut px);
        assert_eq!(px, [128, 64, 0, 128, 10, 20, 30, 255, 5, 5, 5, 0]);
    }
}
