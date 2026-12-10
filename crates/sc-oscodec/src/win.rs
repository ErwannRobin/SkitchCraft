//! WIC: HEIC / HEIF (Microsoft's "HEIF Image Extensions", which needs the "HEVC Video Extensions") and camera RAW
//! (Microsoft's "Raw Image Extension"). Without those extensions WIC finds no decoder and the file is reported as
//! unavailable.

use crate::{OsCodecError, OsImage, oriented};
use std::os::windows::ffi::OsStrExt;
use std::path::Path;
use windows::Win32::Foundation::{GENERIC_READ, RPC_E_CHANGED_MODE};
use windows::Win32::Graphics::Imaging::{
    CLSID_WICImagingFactory, GUID_WICPixelFormat32bppRGBA, IWICBitmapFrameDecode, IWICColorContext,
    IWICImagingFactory, WICBitmapDitherTypeNone, WICBitmapPaletteTypeCustom,
    WICColorContextProfile, WICDecodeMetadataCacheOnDemand,
};
use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
use windows::Win32::System::Com::{
    CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoUninitialize,
};
use windows::core::{PCWSTR, w};

/// WIC's "component not found": no decoder for this file (the extension is not installed).
const WINCODEC_ERR_COMPONENTNOTFOUND: i32 = 0x8898_2F50_u32 as i32;

/// COM for the current thread, released on drop when this call started it.
struct Com(bool);

impl Com {
    fn init() -> Self {
        // SAFETY: plain COM initialisation; a thread already in apartment mode answers RPC_E_CHANGED_MODE.
        let hr = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        Com(hr.is_ok() && hr != RPC_E_CHANGED_MODE)
    }
}

impl Drop for Com {
    fn drop(&mut self) {
        if self.0 {
            // SAFETY: balances the successful CoInitializeEx of `init`.
            unsafe { CoUninitialize() };
        }
    }
}

fn err(e: windows::core::Error) -> OsCodecError {
    if e.code().0 == WINCODEC_ERR_COMPONENTNOTFOUND {
        OsCodecError::Unavailable(
            "Windows has no decoder for this file: install the HEIF / HEVC or Raw Image extension from the Microsoft Store"
                .into(),
        )
    } else {
        OsCodecError::Decode(format!("Windows could not decode this file: {e}"))
    }
}

fn open(path: &Path) -> Result<(IWICImagingFactory, IWICBitmapFrameDecode), OsCodecError> {
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    // SAFETY: COM is initialised by the caller; `wide` is NUL-terminated and outlives the call.
    unsafe {
        let factory: IWICImagingFactory =
            CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER).map_err(err)?;
        let decoder = factory
            .CreateDecoderFromFilename(
                PCWSTR(wide.as_ptr()),
                None,
                GENERIC_READ,
                WICDecodeMetadataCacheOnDemand,
            )
            .map_err(err)?;
        let frame = decoder.GetFrame(0).map_err(err)?;
        Ok((factory, frame))
    }
}

fn size(frame: &IWICBitmapFrameDecode) -> Result<(u32, u32), OsCodecError> {
    let (mut w, mut h) = (0u32, 0u32);
    // SAFETY: two valid out pointers.
    unsafe { frame.GetSize(&mut w, &mut h) }.map_err(err)?;
    Ok((w, h))
}

/// EXIF orientation from the frame's metadata (1 when absent).
fn orientation(frame: &IWICBitmapFrameDecode) -> u8 {
    // SAFETY: a valid frame; the PROPVARIANT is owned and cleared on drop.
    let o = unsafe {
        frame.GetMetadataQueryReader().ok().and_then(|reader| {
            let mut value = PROPVARIANT::default();
            reader
                .GetMetadataByName(w!("System.Photo.Orientation"), &mut value)
                .ok()?;
            u16::try_from(&value).ok()
        })
    };
    match o {
        Some(o @ 1..=8) => o as u8,
        _ => 1,
    }
}

/// The frame's embedded ICC profile, if any.
fn icc(factory: &IWICImagingFactory, frame: &IWICBitmapFrameDecode) -> Option<Vec<u8>> {
    // SAFETY: valid COM objects; buffers sized from WIC's own answers.
    unsafe {
        let mut count = 0u32;
        frame.GetColorContexts(&mut [], &mut count).ok()?;
        if count == 0 {
            return None;
        }
        let mut contexts: Vec<Option<IWICColorContext>> = (0..count)
            .map(|_| factory.CreateColorContext().ok())
            .collect();
        if contexts.iter().any(Option::is_none) {
            return None;
        }
        frame.GetColorContexts(&mut contexts, &mut count).ok()?;
        for c in contexts.iter().flatten() {
            if c.GetType().ok()? != WICColorContextProfile {
                continue;
            }
            let mut len = 0u32;
            c.GetProfileBytes(&mut [], &mut len).ok()?;
            let mut bytes = vec![0u8; len as usize];
            c.GetProfileBytes(&mut bytes, &mut len).ok()?;
            bytes.truncate(len as usize);
            if !bytes.is_empty() {
                return Some(bytes);
            }
        }
        None
    }
}

pub(crate) fn dimensions(path: &Path) -> Option<(u32, u32)> {
    let _com = Com::init();
    let (_, frame) = open(path).ok()?;
    let (w, h) = size(&frame).ok()?;
    (w > 0 && h > 0).then(|| oriented(w, h, orientation(&frame)))
}

pub(crate) fn decode(path: &Path, max_pixels: u64) -> Result<OsImage, OsCodecError> {
    let _com = Com::init();
    let (factory, frame) = open(path)?;
    let (w, h) = size(&frame)?;
    if w == 0 || h == 0 || u64::from(w) * u64::from(h) > max_pixels {
        return Err(OsCodecError::TooLarge {
            width: w,
            height: h,
        });
    }
    let orientation = orientation(&frame);
    let icc = icc(&factory, &frame);
    // SAFETY: a valid frame.
    let has_alpha = unsafe { frame.GetPixelFormat() }
        .ok()
        .is_some_and(|f| pixel_format_has_alpha(&factory, &f));

    let stride = w as usize * 4;
    let mut pixels = vec![0u8; stride * h as usize];
    // SAFETY: the converter reads the frame and writes `h` rows of `stride` bytes into `pixels`.
    unsafe {
        let converter = factory.CreateFormatConverter().map_err(err)?;
        converter
            .Initialize(
                &frame,
                &GUID_WICPixelFormat32bppRGBA,
                WICBitmapDitherTypeNone,
                None,
                0.0,
                WICBitmapPaletteTypeCustom,
            )
            .map_err(err)?;
        converter
            .CopyPixels(std::ptr::null(), stride as u32, &mut pixels)
            .map_err(err)?;
    }
    Ok(OsImage {
        width: w,
        height: h,
        pixels,
        orientation,
        icc,
        color_converted: false,
        has_alpha,
    })
}

/// Whether WIC's pixel format `f` carries alpha.
fn pixel_format_has_alpha(factory: &IWICImagingFactory, f: &windows::core::GUID) -> bool {
    use windows::Win32::Graphics::Imaging::IWICPixelFormatInfo2;
    use windows::core::Interface;
    // SAFETY: valid COM objects.
    unsafe {
        factory
            .CreateComponentInfo(f)
            .ok()
            .and_then(|i| i.cast::<IWICPixelFormatInfo2>().ok())
            .and_then(|i| i.SupportsTransparency().ok())
            .is_some_and(|b| b.as_bool())
    }
}
