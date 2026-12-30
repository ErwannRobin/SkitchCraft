//! Apple Vision bindings: foreground instance mask for background removal (macOS 14+), text recognition and faces.
//! On other platforms (and older macOS) `available()` is false and `foreground_mask` fails with `Unavailable`.

#[cfg(target_os = "macos")]
pub use macos::{available, detect_faces, foreground_mask, recognize_text};

#[cfg(not(target_os = "macos"))]
pub use fallback::{available, detect_faces, foreground_mask, recognize_text};

/// A word of recognized text: pixels of the image, top-left origin.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct TextWord {
    pub text: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// A line of recognized text with its words.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct TextLine {
    pub text: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub words: Vec<TextWord>,
}

/// A face in a picture: pixels of the image, top-left origin.
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize)]
pub struct FaceBox {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// Parts of a large picture are searched for faces one by one, at least this many pixels wide and tall.
#[cfg(any(target_os = "macos", test))]
const FACE_TILE: u32 = 1600;

/// The parts of a picture to search for faces, as (x, y, w, h): all of it, then, when it is large, overlapping tiles
/// (a detector works on a reduced copy, where the small faces of a large picture are lost). A bounded number of them,
/// whatever the size.
#[cfg(any(target_os = "macos", test))]
fn face_tiles(w: u32, h: u32) -> Vec<(u32, u32, u32, u32)> {
    let mut out = vec![(0, 0, w, h)];
    let side = FACE_TILE.max(w.max(h).div_ceil(4));
    if w.max(h) <= side {
        return out;
    }
    // starts 3/4 of a tile apart, the last one against the far edge
    let starts = |len: u32| -> Vec<u32> {
        if len <= side {
            return vec![0];
        }
        let n = (len - side).div_ceil(side * 3 / 4);
        (0..=n)
            .map(|i| (i * (side * 3 / 4)).min(len - side))
            .collect()
    };
    for y in starts(h) {
        for x in starts(w) {
            out.push((x, y, side.min(w), side.min(h)));
        }
    }
    out
}

/// One box per face: a face found in several parts gets the box around all of its finds.
#[cfg(any(target_os = "macos", test))]
fn merge_faces(found: Vec<FaceBox>) -> Vec<FaceBox> {
    let mut out: Vec<FaceBox> = Vec::new();
    for mut f in found {
        // the grown box can reach another one: start again until it stands alone
        while let Some(i) = out.iter().position(|o| {
            let w = (f.x + f.w).min(o.x + o.w) - f.x.max(o.x);
            let h = (f.y + f.h).min(o.y + o.h) - f.y.max(o.y);
            w > 0.0 && h > 0.0 && w * h > 0.5 * (f.w * f.h).min(o.w * o.h)
        }) {
            let o = out.swap_remove(i);
            let (x, y) = (f.x.min(o.x), f.y.min(o.y));
            f = FaceBox {
                x,
                y,
                w: (f.x + f.w).max(o.x + o.w) - x,
                h: (f.y + f.h).max(o.y + o.h) - y,
            };
        }
        out.push(f);
    }
    out.sort_by(|a, b| a.y.total_cmp(&b.y).then(a.x.total_cmp(&b.x)));
    out
}

#[cfg(test)]
mod face_tests {
    use super::*;

    #[test]
    fn tiles_cover_the_picture_and_stay_few() {
        assert_eq!(face_tiles(1600, 900), vec![(0, 0, 1600, 900)]);
        for (w, h) in [(1601, 900), (3840, 2160), (900, 20_000), (20_000, 15_000)] {
            let tiles = face_tiles(w, h);
            assert_eq!(tiles[0], (0, 0, w, h));
            assert!((3..=40).contains(&tiles.len()), "{w}x{h}: {}", tiles.len());
            assert!(
                tiles
                    .iter()
                    .all(|t| t.2 > 0 && t.3 > 0 && t.0 + t.2 <= w && t.1 + t.3 <= h)
            );
            for (x, y) in [(0, 0), (w - 1, h - 1), (w / 2, h / 2), (w / 3, h - 1)] {
                assert!(
                    tiles[1..]
                        .iter()
                        .any(|t| x >= t.0 && x < t.0 + t.2 && y >= t.1 && y < t.1 + t.3),
                    "{w}x{h}: ({x}, {y})"
                );
            }
        }
    }

    #[test]
    fn a_face_found_twice_is_one_and_neighbors_stay_apart() {
        let f = |x: f64, y: f64, s: f64| FaceBox { x, y, w: s, h: s };
        let merged = merge_faces(vec![
            f(100.0, 100.0, 50.0),
            f(160.0, 100.0, 50.0),
            f(98.0, 102.0, 50.0),
            f(110.0, 110.0, 20.0),
        ]);
        assert_eq!(
            merged,
            vec![
                FaceBox {
                    x: 98.0,
                    y: 100.0,
                    w: 52.0,
                    h: 52.0
                },
                f(160.0, 100.0, 50.0)
            ]
        );
        assert!(merge_faces(Vec::new()).is_empty());
    }
}

#[cfg(not(target_os = "macos"))]
mod fallback {
    use crate::{EditError, Progress, RgbaImage};

    /// True when Apple Vision's foreground instance mask can run on this machine.
    pub fn available() -> bool {
        false
    }

    /// Text recognition needs Apple Vision.
    pub fn recognize_text(img: &RgbaImage) -> Result<Vec<super::TextLine>, EditError> {
        let _ = img;
        Err(EditError::Unavailable(
            "text recognition needs macOS".into(),
        ))
    }

    /// Finding faces needs Apple Vision.
    pub fn detect_faces(img: &RgbaImage) -> Result<Vec<super::FaceBox>, EditError> {
        let _ = img;
        Err(EditError::Unavailable("finding faces needs macOS".into()))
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
            .ok_or_else(|| EditError::Failed("sRGB color space unavailable".into()))?;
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

    /// Recognizes the text of the image (on device, Apple Vision): lines with their words, in reading order.
    pub fn recognize_text(img: &RgbaImage) -> Result<Vec<super::TextLine>, EditError> {
        let (w, h) = img.dimensions();
        if w == 0 || h == 0 {
            return Ok(Vec::new());
        }
        autoreleasepool(|_| recognize(img))
    }

    fn recognize(img: &RgbaImage) -> Result<Vec<super::TextLine>, EditError> {
        use objc2_foundation::NSRange;
        use objc2_vision::{VNRecognizeTextRequest, VNRequestTextRecognitionLevel};
        let cg = cg_image(img)?;
        let (iw, ih) = (f64::from(img.width()), f64::from(img.height()));
        // Vision boxes are normalized with the origin at the bottom left
        let to_px = |b: objc2_core_foundation::CGRect| -> (f64, f64, f64, f64) {
            let (x, y, bw, bh) = (b.origin.x, b.origin.y, b.size.width, b.size.height);
            (x * iw, (1.0 - y - bh) * ih, bw * iw, bh * ih)
        };
        let options: Retained<NSDictionary<VNImageOption, AnyObject>> = NSDictionary::new();
        let mut lines = Vec::new();
        // SAFETY: standard Vision usage; all objects outlive the calls.
        unsafe {
            let handler = VNImageRequestHandler::initWithCGImage_options(
                VNImageRequestHandler::alloc(),
                &cg,
                &options,
            );
            let request = VNRecognizeTextRequest::new();
            request.setRecognitionLevel(VNRequestTextRecognitionLevel::Accurate);
            request.setUsesLanguageCorrection(true);
            if os_available!(macos = 13.0) {
                request.setAutomaticallyDetectsLanguage(true);
            }
            let as_request: &VNRequest = &request;
            handler
                .performRequests_error(&NSArray::from_slice(&[as_request]))
                .map_err(|e| failed(&e))?;
            let Some(results) = request.results() else {
                return Ok(lines);
            };
            for obs in results.iter() {
                let Some(best) = obs.topCandidates(1).firstObject() else {
                    continue;
                };
                let text = best.string().to_string();
                if text.trim().is_empty() {
                    continue;
                }
                let (x, y, bw, bh) = to_px(obs.boundingBox());
                // words: their own boxes, located by UTF-16 range in the line
                let mut words = Vec::new();
                let utf16: Vec<u16> = text.encode_utf16().collect();
                let mut i = 0;
                while i < utf16.len() {
                    while i < utf16.len()
                        && char::from_u32(u32::from(utf16[i])).is_some_and(char::is_whitespace)
                    {
                        i += 1;
                    }
                    let start = i;
                    while i < utf16.len()
                        && !char::from_u32(u32::from(utf16[i])).is_some_and(char::is_whitespace)
                    {
                        i += 1;
                    }
                    if i > start {
                        let word = String::from_utf16_lossy(&utf16[start..i]);
                        let range = NSRange::new(start, i - start);
                        if let Ok(r) = best.boundingBoxForRange_error(range) {
                            let (wx, wy, ww, wh) = to_px(r.boundingBox());
                            words.push(super::TextWord {
                                text: word,
                                x: wx,
                                y: wy,
                                w: ww,
                                h: wh,
                            });
                        }
                    }
                }
                lines.push(super::TextLine {
                    text,
                    x,
                    y,
                    w: bw,
                    h: bh,
                    words,
                });
            }
        }
        // reading order: top to bottom, then left to right on a line
        lines.sort_by(|a, b| {
            let same_row = (a.y - b.y).abs() < a.h.min(b.h) * 0.5;
            if same_row {
                a.x.total_cmp(&b.x)
            } else {
                a.y.total_cmp(&b.y)
            }
        });
        Ok(lines)
    }

    /// Finds the faces of the image (on device, Apple Vision), top to bottom.
    pub fn detect_faces(img: &RgbaImage) -> Result<Vec<super::FaceBox>, EditError> {
        let (w, h) = img.dimensions();
        if w == 0 || h == 0 {
            return Ok(Vec::new());
        }
        let mut found = Vec::new();
        for (x, y, tw, th) in super::face_tiles(w, h) {
            let faces = if (tw, th) == (w, h) {
                autoreleasepool(|_| faces_in(img))?
            } else {
                let tile = image::imageops::crop_imm(img, x, y, tw, th).to_image();
                autoreleasepool(|_| faces_in(&tile))?
            };
            found.extend(faces.into_iter().map(|f| super::FaceBox {
                x: f.x + f64::from(x),
                y: f.y + f64::from(y),
                ..f
            }));
        }
        Ok(super::merge_faces(found))
    }

    fn faces_in(img: &RgbaImage) -> Result<Vec<super::FaceBox>, EditError> {
        use objc2_vision::VNDetectFaceRectanglesRequest;
        let cg = cg_image(img)?;
        let (iw, ih) = (f64::from(img.width()), f64::from(img.height()));
        let options: Retained<NSDictionary<VNImageOption, AnyObject>> = NSDictionary::new();
        // SAFETY: standard Vision usage; all objects outlive the calls.
        unsafe {
            let handler = VNImageRequestHandler::initWithCGImage_options(
                VNImageRequestHandler::alloc(),
                &cg,
                &options,
            );
            let request = VNDetectFaceRectanglesRequest::new();
            let as_request: &VNRequest = &request;
            handler
                .performRequests_error(&NSArray::from_slice(&[as_request]))
                .map_err(|e| failed(&e))?;
            let Some(results) = request.results() else {
                return Ok(Vec::new());
            };
            // Vision boxes are normalized with the origin at the bottom left
            Ok(results
                .iter()
                .map(|face| {
                    let b = face.boundingBox();
                    super::FaceBox {
                        x: b.origin.x * iw,
                        y: (1.0 - b.origin.y - b.size.height) * ih,
                        w: b.size.width * iw,
                        h: b.size.height * ih,
                    }
                })
                .collect())
        }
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
        fn no_face_in_a_plain_picture() {
            let img = RgbaImage::from_pixel(2400, 1200, image::Rgba([200, 210, 220, 255]));
            assert_eq!(detect_faces(&img).unwrap(), Vec::new());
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
