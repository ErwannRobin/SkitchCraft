//! ImageIO: HEIC / HEIF and the RAW formats Apple supports (the same list as Preview and Photos).

use crate::{OsCodecError, OsImage, oriented, unpremultiply};
use objc2_core_foundation::{
    CFDictionary, CFNumber, CFRetained, CFString, CFType, CFURL, CGPoint, CGRect, CGSize,
};
use objc2_core_graphics::{
    CGBitmapContextCreate, CGColorSpace, CGContext, CGImage, CGImageAlphaInfo, kCGColorSpaceSRGB,
};
use objc2_image_io::{
    CGImageSource, kCGImagePropertyOrientation, kCGImagePropertyPixelHeight,
    kCGImagePropertyPixelWidth,
};
use std::path::Path;

fn source(path: &Path) -> Result<CFRetained<CGImageSource>, OsCodecError> {
    let url = CFURL::from_file_path(path)
        .ok_or_else(|| OsCodecError::Decode("invalid file path".into()))?;
    // SAFETY: a valid file URL and no options.
    let src = unsafe { CGImageSource::with_url(&url, None) }
        .ok_or_else(|| OsCodecError::Unavailable("macOS cannot read this file".into()))?;
    // SAFETY: `src` is a valid image source.
    if unsafe { src.count() } == 0 {
        return Err(OsCodecError::Unavailable(
            "macOS has no decoder for this file".into(),
        ));
    }
    Ok(src)
}

/// Width, height and EXIF orientation of picture 0, from its properties (no pixels decoded).
fn properties(src: &CGImageSource) -> Option<(u32, u32, u8)> {
    // SAFETY: index 0 exists (checked by `source`), no options.
    let props = unsafe { src.properties_at_index(0, None) }?;
    // SAFETY: ImageIO property dictionaries have CFString keys.
    let props: CFRetained<CFDictionary<CFString, CFType>> =
        unsafe { CFRetained::cast_unchecked(props) };
    let number =
        |key: &CFString| -> Option<i64> { props.get(key)?.downcast::<CFNumber>().ok()?.as_i64() };
    // SAFETY: the keys are ImageIO constants.
    let (w, h, o) = unsafe {
        (
            number(kCGImagePropertyPixelWidth)?,
            number(kCGImagePropertyPixelHeight)?,
            number(kCGImagePropertyOrientation).unwrap_or(1),
        )
    };
    let o = if (1..=8).contains(&o) { o as u8 } else { 1 };
    Some((u32::try_from(w).ok()?, u32::try_from(h).ok()?, o))
}

pub(crate) fn dimensions(path: &Path) -> Option<(u32, u32)> {
    let src = source(path).ok()?;
    let (w, h, o) = properties(&src)?;
    (w > 0 && h > 0).then(|| oriented(w, h, o))
}

pub(crate) fn decode(path: &Path, max_pixels: u64) -> Result<OsImage, OsCodecError> {
    let src = source(path)?;
    let (pw, ph, orientation) = properties(&src).unwrap_or((0, 0, 1));
    if u64::from(pw) * u64::from(ph) > max_pixels {
        return Err(OsCodecError::TooLarge {
            width: pw,
            height: ph,
        });
    }
    // SAFETY: index 0 exists, no options.
    let image = unsafe { src.image_at_index(0, None) }
        .ok_or_else(|| OsCodecError::Decode("macOS could not decode this file".into()))?;
    let width = CGImage::width(Some(&image));
    let height = CGImage::height(Some(&image));
    let (w, h) = (
        u32::try_from(width).map_err(|_| OsCodecError::Decode("bad width".into()))?,
        u32::try_from(height).map_err(|_| OsCodecError::Decode("bad height".into()))?,
    );
    if w == 0 || h == 0 || u64::from(w) * u64::from(h) > max_pixels {
        return Err(OsCodecError::TooLarge {
            width: w,
            height: h,
        });
    }
    let has_alpha = !matches!(
        CGImage::alpha_info(Some(&image)),
        CGImageAlphaInfo::None | CGImageAlphaInfo::NoneSkipLast | CGImageAlphaInfo::NoneSkipFirst
    );

    // Drawing into an sRGB bitmap context makes Quartz convert the colours (ICC, wide gamut, HDR headroom clipped).
    let mut pixels = vec![0u8; width * height * 4];
    // SAFETY: a constant of CoreGraphics.
    let srgb = CGColorSpace::with_name(Some(unsafe { kCGColorSpaceSRGB }))
        .ok_or_else(|| OsCodecError::Decode("no sRGB colour space".into()))?;
    // SAFETY: `pixels` holds `height` rows of `width * 4` bytes and outlives the context.
    let ctx = unsafe {
        CGBitmapContextCreate(
            pixels.as_mut_ptr().cast(),
            width,
            height,
            8,
            width * 4,
            Some(&srgb),
            CGImageAlphaInfo::PremultipliedLast.0,
        )
    }
    .ok_or_else(|| OsCodecError::Decode("could not create a bitmap context".into()))?;
    let rect = CGRect::new(CGPoint::ZERO, CGSize::new(width as f64, height as f64));
    CGContext::draw_image(Some(&ctx), rect, Some(&image));
    drop(ctx);
    unpremultiply(&mut pixels);

    Ok(OsImage {
        width: w,
        height: h,
        pixels,
        orientation,
        icc: None,
        color_converted: true,
        has_alpha,
    })
}
