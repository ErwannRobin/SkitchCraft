//! Apple Vision bindings (macOS 14+): foreground instance mask for background removal.
//! On other platforms (and older macOS) `available()` is false and `foreground_mask` fails with `Unavailable`.

#[cfg(target_os = "macos")]
pub use macos::{available, foreground_mask};

#[cfg(not(target_os = "macos"))]
pub use fallback::{available, foreground_mask};

#[cfg(not(target_os = "macos"))]
mod fallback {
    use crate::{EditError, Progress, RgbaImage};

    /// True when Apple Vision's foreground instance mask can run on this machine.
    pub fn available() -> bool {
        false
    }

    /// Foreground probability per pixel (0..=1, row-major, `width * height` values) at full resolution.
    pub fn foreground_mask(img: &RgbaImage, progress: &Progress) -> Result<Vec<f32>, EditError> {
        let _ = (img, progress);
        Err(EditError::Unavailable(
            "Apple Vision background removal is not available".into(),
        ))
    }
}

#[cfg(target_os = "macos")]
mod macos {
    use std::ffi::c_void;

    use objc2::rc::{Retained, autoreleasepool};
    use objc2::runtime::AnyObject;
    use objc2::{AllocAnyThread, available as os_available};
    use objc2_core_foundation::{CFData, CFRetained};
    use objc2_core_graphics::{
        CGBitmapInfo, CGColorRenderingIntent, CGColorSpace, CGDataProvider, CGImage,
        CGImageAlphaInfo, kCGColorSpaceSRGB,
    };
    use objc2_core_video::{
        CVPixelBuffer, CVPixelBufferGetBaseAddress, CVPixelBufferGetBytesPerRow,
        CVPixelBufferGetHeight, CVPixelBufferGetPixelFormatType, CVPixelBufferGetWidth,
        CVPixelBufferLockBaseAddress, CVPixelBufferLockFlags, CVPixelBufferUnlockBaseAddress,
        kCVPixelFormatType_OneComponent32Float,
    };
    use objc2_foundation::{NSArray, NSDictionary, NSError};
    use objc2_vision::{
        VNGenerateForegroundInstanceMaskRequest, VNImageOption, VNImageRequestHandler,
        VNInstanceMaskObservation, VNRequest,
    };

    use crate::{EditError, Progress, RgbaImage};

    /// True when Apple Vision's foreground instance mask can run on this machine (macOS 14+).
    pub fn available() -> bool {
        os_available!(macos = 14.0)
    }

    /// Foreground probability per pixel (0..=1, row-major, `width * height` values) at full resolution.
    pub fn foreground_mask(img: &RgbaImage, progress: &Progress) -> Result<Vec<f32>, EditError> {
        if !available() {
            return Err(EditError::Unavailable(
                "Apple Vision background removal needs macOS 14 or later".into(),
            ));
        }
        let (w, h) = img.dimensions();
        if w == 0 || h == 0 {
            return Err(EditError::Invalid("image is empty".into()));
        }
        progress.check()?;
        progress.report(0.1, "Detecting subject");
        let mask = autoreleasepool(|_| run(img, progress))?;
        progress.check()?;
        progress.report(0.9, "Detecting subject");
        Ok(mask)
    }

    fn failed(e: &NSError) -> EditError {
        EditError::Failed(e.localizedDescription().to_string())
    }

    /// Premultiplied RGBA copy: CoreGraphics bitmaps are premultiplied while the input has straight alpha.
    fn premultiplied(img: &RgbaImage) -> Vec<u8> {
        let mut out = img.as_raw().clone();
        for p in out.as_chunks_mut::<4>().0.iter_mut() {
            let a = u32::from(p[3]);
            if a != 255 {
                for c in &mut p[..3] {
                    *c = ((u32::from(*c) * a + 127) / 255) as u8;
                }
            }
        }
        out
    }

    fn cg_image(img: &RgbaImage) -> Result<CFRetained<CGImage>, EditError> {
        let (w, h) = img.dimensions();
        let data = CFData::from_bytes(&premultiplied(img));
        let provider = CGDataProvider::with_cf_data(Some(&data))
            .ok_or_else(|| EditError::Failed("could not wrap the pixels".into()))?;
        // SAFETY: kCGColorSpaceSRGB is a valid constant name.
        let space = CGColorSpace::with_name(Some(unsafe { kCGColorSpaceSRGB }))
            .ok_or_else(|| EditError::Failed("sRGB colour space unavailable".into()))?;
        // SAFETY: the provider holds `w * h * 4` bytes matching the declared geometry; `decode` is null.
        unsafe {
            CGImage::new(
                w as usize,
                h as usize,
                8,
                32,
                w as usize * 4,
                Some(&space),
                CGBitmapInfo(CGImageAlphaInfo::PremultipliedLast.0),
                Some(&provider),
                std::ptr::null(),
                false,
                CGColorRenderingIntent::RenderingIntentDefault,
            )
        }
        .ok_or_else(|| EditError::Failed("could not create the image".into()))
    }

    fn run(img: &RgbaImage, progress: &Progress) -> Result<Vec<f32>, EditError> {
        let cg = cg_image(img)?;
        let options: Retained<NSDictionary<VNImageOption, AnyObject>> = NSDictionary::new();
        // SAFETY: standard Vision usage; all objects outlive the calls.
        let (handler, observation) = unsafe {
            let handler = VNImageRequestHandler::initWithCGImage_options(
                VNImageRequestHandler::alloc(),
                &cg,
                &options,
            );
            let request = VNGenerateForegroundInstanceMaskRequest::new();
            let as_request: &VNRequest = &request;
            handler
                .performRequests_error(&NSArray::from_slice(&[as_request]))
                .map_err(|e| failed(&e))?;
            let observation = request
                .results()
                .and_then(|r| r.firstObject())
                .ok_or_else(no_subject)?;
            (handler, observation)
        };
        progress.check()?;
        read_mask(&handler, &observation, img.dimensions())
    }

    fn no_subject() -> EditError {
        EditError::Failed("No foreground subject found".into())
    }

    fn read_mask(
        handler: &VNImageRequestHandler,
        observation: &VNInstanceMaskObservation,
        (w, h): (u32, u32),
    ) -> Result<Vec<f32>, EditError> {
        // SAFETY: the observation and handler come from a request that just succeeded.
        let buffer = unsafe {
            let instances = observation.allInstances();
            if instances.count() == 0 {
                return Err(no_subject());
            }
            observation
                .generateScaledMaskForImageForInstances_fromRequestHandler_error(
                    &instances, handler,
                )
                .map_err(|e| failed(&e))?
        };
        copy_mask(&buffer, w as usize, h as usize)
    }

    fn copy_mask(buffer: &CVPixelBuffer, w: usize, h: usize) -> Result<Vec<f32>, EditError> {
        if CVPixelBufferGetPixelFormatType(buffer) != kCVPixelFormatType_OneComponent32Float
            || CVPixelBufferGetWidth(buffer) != w
            || CVPixelBufferGetHeight(buffer) != h
        {
            return Err(EditError::Failed("unexpected mask format".into()));
        }
        // SAFETY: the buffer is locked for the duration of the reads; rows are `bytes_per_row` apart
        // and hold `w` f32 values each (alignment is checked with read_unaligned).
        unsafe {
            if CVPixelBufferLockBaseAddress(buffer, CVPixelBufferLockFlags::ReadOnly) != 0 {
                return Err(EditError::Failed("could not lock the mask".into()));
            }
            let base: *const u8 = CVPixelBufferGetBaseAddress(buffer).cast::<c_void>().cast();
            let stride = CVPixelBufferGetBytesPerRow(buffer);
            let mut out = Vec::with_capacity(w * h);
            if !base.is_null() {
                for y in 0..h {
                    let row = base.add(y * stride).cast::<f32>();
                    out.extend((0..w).map(|x| row.add(x).read_unaligned().clamp(0.0, 1.0)));
                }
            }
            CVPixelBufferUnlockBaseAddress(buffer, CVPixelBufferLockFlags::ReadOnly);
            if out.len() == w * h {
                Ok(out)
            } else {
                Err(EditError::Failed("mask has no data".into()))
            }
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use std::sync::atomic::AtomicBool;

        fn disc_scene(size: u32) -> RgbaImage {
            let c = size as f32 / 2.0;
            let r = size as f32 * 0.3;
            RgbaImage::from_fn(size, size, |x, y| {
                let (dx, dy) = (x as f32 - c, y as f32 - c);
                let d = (dx * dx + dy * dy).sqrt();
                if d < r {
                    let shade = 1.0 - 0.5 * (d / r) + 0.15 * (dx / r);
                    image::Rgba([
                        (220.0 * shade) as u8,
                        (70.0 * shade) as u8,
                        (50.0 * shade) as u8,
                        255,
                    ])
                } else {
                    let g = 200 + ((x * 7 + y * 3) % 5) as u8;
                    image::Rgba([g, g, g - 5, 255])
                }
            })
        }

        #[test]
        fn subject_has_higher_mask_than_background() {
            if !available() {
                return;
            }
            let img = disc_scene(512);
            let cancel = AtomicBool::new(false);
            let report = |_: f32, _: &str| {};
            let p = Progress {
                report: &report,
                cancel: &cancel,
            };
            let mask = match foreground_mask(&img, &p) {
                Ok(m) => m,
                Err(e) => panic!("{e}"),
            };
            assert_eq!(mask.len(), 512 * 512);
            let (mut inside, mut outside, mut ni, mut no) = (0.0f64, 0.0f64, 0u32, 0u32);
            for (i, v) in mask.iter().enumerate() {
                let (x, y) = ((i % 512) as f32 - 256.0, (i / 512) as f32 - 256.0);
                if (x * x + y * y).sqrt() < 100.0 {
                    inside += f64::from(*v);
                    ni += 1;
                } else if (x * x + y * y).sqrt() > 200.0 {
                    outside += f64::from(*v);
                    no += 1;
                }
            }
            assert!(inside / f64::from(ni) > outside / f64::from(no) + 0.3);
        }

        #[test]
        fn cancelled_before_start() {
            if !available() {
                return;
            }
            let cancel = AtomicBool::new(true);
            let report = |_: f32, _: &str| {};
            let p = Progress {
                report: &report,
                cancel: &cancel,
            };
            assert!(matches!(
                foreground_mask(&disc_scene(32), &p),
                Err(EditError::Cancelled)
            ));
        }
    }
}
