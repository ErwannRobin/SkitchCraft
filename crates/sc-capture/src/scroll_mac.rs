//! macOS side of the scrolling capture ([`crate::scroll`]): a ScreenCaptureKit stream of the area (macOS 12.3+), up to
//! 60 frames a second, while the user scrolls it.
//!
//! A fast source matters: the grabs must overlap, so the content may not move more than the area's height between
//! two of them. `screencapture -R` takes a few tenths of a second per grab, too slow for a hand scroll.

use std::ffi::c_void;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use dispatch2::{DispatchQueue, DispatchRetained};
use image::RgbaImage;
use objc2::rc::{Retained, autoreleasepool};
use objc2::runtime::ProtocolObject;
use objc2::{AnyThread, DefinedClass, define_class, msg_send};
use objc2_core_foundation::{CFString, CGPoint, CGRect, CGSize};
use objc2_core_media::{CMSampleBuffer, CMTime};
use objc2_foundation::{
    NSArray, NSObject, NSObjectProtocol, NSOperatingSystemVersion, NSProcessInfo,
};
use objc2_screen_capture_kit::{
    SCContentFilter, SCStream, SCStreamConfiguration, SCStreamOutput, SCStreamOutputType, SCWindow,
};

use crate::macos::permission;
use crate::record::Rect;
use crate::scroll::{MAX_HEIGHT, ScrollShot, Step, Stitcher};
use crate::sound_mac::{shareable_content, wait};
use crate::{CaptureError, Permission};

/// Frames per second at most (the stream only sends a frame when the area changes).
const FPS: i32 = 60;
/// Longest wait for the first frame.
const FIRST: Duration = Duration::from_secs(3);
/// Wait between two looks for a new frame.
const POLL: Duration = Duration::from_millis(4);
/// Frames in a row that do not line up before the user is told the capture lost track.
const LOST_AFTER: u32 = 6;
/// Width on the right left out of the matching, in points (an overlay scroll bar shows there while scrolling).
const SCROLL_BAR: f64 = 16.0;
/// `kCVPixelFormatType_32BGRA`.
const BGRA: u32 = u32::from_be_bytes(*b"BGRA");
/// `kCVPixelBufferLock_ReadOnly`.
const READ_ONLY: u64 = 1;

unsafe extern "C" {
    /// CoreMedia (linked through objc2-core-media): the frame of a sample buffer, null for a status-only buffer.
    fn CMSampleBufferGetImageBuffer(sbuf: &CMSampleBuffer) -> *const c_void;
}

#[link(name = "CoreVideo", kind = "framework")]
unsafe extern "C" {
    fn CVPixelBufferLockBaseAddress(buffer: *const c_void, flags: u64) -> i32;
    fn CVPixelBufferUnlockBaseAddress(buffer: *const c_void, flags: u64) -> i32;
    fn CVPixelBufferGetBaseAddress(buffer: *const c_void) -> *const u8;
    fn CVPixelBufferGetBytesPerRow(buffer: *const c_void) -> usize;
    fn CVPixelBufferGetWidth(buffer: *const c_void) -> usize;
    fn CVPixelBufferGetHeight(buffer: *const c_void) -> usize;
}

#[link(name = "CoreGraphics", kind = "framework")]
unsafe extern "C" {
    fn CGDisplayCopyDisplayMode(display: u32) -> *mut c_void;
    fn CGDisplayModeGetWidth(mode: *mut c_void) -> usize;
    fn CGDisplayModeGetPixelWidth(mode: *mut c_void) -> usize;
    fn CGDisplayModeRelease(mode: *mut c_void);
}

/// True on macOS 12.3 and later (ScreenCaptureKit).
pub(crate) fn available() -> bool {
    NSProcessInfo::processInfo().isOperatingSystemAtLeastVersion(NSOperatingSystemVersion {
        majorVersion: 12,
        minorVersion: 3,
        patchVersion: 0,
    })
}

/// The newest frame, waiting to be taken by the capture loop (older ones are dropped).
type Latest = Arc<Mutex<Option<RgbaImage>>>;

struct Ivars {
    latest: Latest,
}

define_class!(
    // SAFETY: NSObject has no subclassing requirements; Output does not implement Drop.
    #[unsafe(super(NSObject))]
    #[name = "SkitchCraftScrollGrabber"]
    #[ivars = Ivars]
    struct Output;

    unsafe impl NSObjectProtocol for Output {}

    unsafe impl SCStreamOutput for Output {
        #[unsafe(method(stream:didOutputSampleBuffer:ofType:))]
        fn did_output(
            &self,
            _stream: &SCStream,
            buffer: &CMSampleBuffer,
            kind: SCStreamOutputType,
        ) {
            if kind != SCStreamOutputType::Screen {
                return;
            }
            // SAFETY: the buffer and its frame are valid for this call.
            let frame = unsafe { rgba(buffer) };
            if let Some(frame) = frame
                && let Ok(mut latest) = self.ivars().latest.lock()
            {
                *latest = Some(frame);
            }
        }
    }
);

impl Output {
    fn new(latest: Latest) -> Retained<Self> {
        let this = Self::alloc().set_ivars(Ivars { latest });
        // SAFETY: NSObject's init.
        unsafe { msg_send![super(this), init] }
    }
}

/// The frame of a sample buffer (BGRA) as RGBA; `None` for a buffer that only says nothing changed.
///
/// # Safety
/// `buffer` must be a valid sample buffer of a stream set to [`BGRA`].
unsafe fn rgba(buffer: &CMSampleBuffer) -> Option<RgbaImage> {
    // SAFETY: as the caller says; the base address is read between lock and unlock only.
    unsafe {
        if !buffer.is_valid() || buffer.num_samples() == 0 {
            return None;
        }
        let px = CMSampleBufferGetImageBuffer(buffer);
        if px.is_null() || CVPixelBufferLockBaseAddress(px, READ_ONLY) != 0 {
            return None;
        }
        let (w, h) = (CVPixelBufferGetWidth(px), CVPixelBufferGetHeight(px));
        let stride = CVPixelBufferGetBytesPerRow(px);
        let base = CVPixelBufferGetBaseAddress(px);
        let mut out = None;
        if !base.is_null() && w > 0 && h > 0 && stride >= w * 4 {
            let src = std::slice::from_raw_parts(base, stride * (h - 1) + w * 4);
            let mut img = Vec::with_capacity(w * h * 4);
            for y in 0..h {
                for p in src[y * stride..y * stride + w * 4].as_chunks::<4>().0 {
                    img.extend_from_slice(&[p[2], p[1], p[0], 255]);
                }
            }
            out = RgbaImage::from_raw(w as u32, h as u32, img);
        }
        CVPixelBufferUnlockBaseAddress(px, READ_ONLY);
        out
    }
}

/// Pixels per point of a display (2 on a Retina display).
fn display_scale(id: u32) -> f64 {
    // SAFETY: plain CoreGraphics calls; the mode is released once read.
    unsafe {
        let mode = CGDisplayCopyDisplayMode(id);
        if mode.is_null() {
            return 1.0;
        }
        let (points, pixels) = (
            CGDisplayModeGetWidth(mode),
            CGDisplayModeGetPixelWidth(mode),
        );
        CGDisplayModeRelease(mode);
        if points == 0 {
            1.0
        } else {
            (pixels as f64 / points as f64).max(1.0)
        }
    }
}

/// The running stream of the area, stopped when dropped.
struct Grabber {
    stream: Retained<SCStream>,
    _output: Retained<Output>,
    _queue: DispatchRetained<DispatchQueue>,
    latest: Latest,
    /// Pixels per point.
    scale: f64,
}

impl Grabber {
    fn start(area: Rect) -> Result<Self, String> {
        autoreleasepool(|_| {
            // SAFETY: plain ScreenCaptureKit calls on retained objects.
            unsafe {
                let content = shareable_content()?;
                let (cx, cy) = (area.x + area.w / 2.0, area.y + area.h / 2.0);
                let display = content
                    .displays()
                    .to_vec()
                    .into_iter()
                    .find(|d| {
                        let f = d.frame();
                        cx >= f.origin.x
                            && cx < f.origin.x + f.size.width
                            && cy >= f.origin.y
                            && cy < f.origin.y + f.size.height
                    })
                    .ok_or("no display under the area")?;
                // this app's windows (the frame around the area, the panel) stay out of the picture
                let pid = std::process::id() as i32;
                let own: Vec<Retained<SCWindow>> = content
                    .windows()
                    .to_vec()
                    .into_iter()
                    .filter(|w| w.owningApplication().is_some_and(|a| a.processID() == pid))
                    .collect();
                let own: Vec<&SCWindow> = own.iter().map(|w| &**w).collect();
                let filter = SCContentFilter::initWithDisplay_excludingWindows(
                    SCContentFilter::alloc(),
                    &display,
                    &NSArray::from_slice(&own),
                );
                let scale = display_scale(display.displayID());
                let f = display.frame();
                // the area on its display, in points, inside the display
                let x = (area.x - f.origin.x).round().max(0.0);
                let y = (area.y - f.origin.y).round().max(0.0);
                let w = area.w.round().min(f.size.width - x).max(1.0);
                let h = area.h.round().min(f.size.height - y).max(1.0);

                let config = SCStreamConfiguration::new();
                config.setSourceRect(CGRect::new(CGPoint::new(x, y), CGSize::new(w, h)));
                config.setWidth((w * scale).round() as usize);
                config.setHeight((h * scale).round() as usize);
                config.setPixelFormat(BGRA);
                config.setColorSpaceName(&CFString::from_static_str("kCGColorSpaceSRGB"));
                config.setShowsCursor(false);
                config.setMinimumFrameInterval(CMTime::new(1, FPS));
                config.setQueueDepth(5);

                let latest: Latest = Arc::default();
                let output = Output::new(latest.clone());
                let queue = DispatchQueue::new("com.skitchcraft.scroll-grabber", None);
                let stream = SCStream::initWithFilter_configuration_delegate(
                    SCStream::alloc(),
                    &filter,
                    &config,
                    None,
                );
                stream
                    .addStreamOutput_type_sampleHandlerQueue_error(
                        ProtocolObject::from_ref(&*output),
                        SCStreamOutputType::Screen,
                        Some(&queue),
                    )
                    .map_err(|e| crate::sound_mac::err_text(&e))?;
                wait(|done| stream.startCaptureWithCompletionHandler(Some(done)))?;
                Ok(Self {
                    stream,
                    _output: output,
                    _queue: queue,
                    latest,
                    scale,
                })
            }
        })
    }

    /// The newest frame since the last call, if any.
    fn take(&self) -> Option<RgbaImage> {
        self.latest.lock().ok().and_then(|mut l| l.take())
    }
}

impl Drop for Grabber {
    fn drop(&mut self) {
        autoreleasepool(|_| {
            // SAFETY: as in `start`.
            let _ =
                wait(|done| unsafe { self.stream.stopCaptureWithCompletionHandler(Some(done)) });
        });
    }
}

pub(crate) fn capture(
    area: Rect,
    done: &AtomicBool,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(&Stitcher, bool),
) -> Result<Option<ScrollShot>, CaptureError> {
    if permission() != Permission::Granted {
        return Err(CaptureError::PermissionDenied);
    }
    if !available() {
        return Err(CaptureError::Unavailable(
            "scrolling capture needs macOS 12.3 or later".into(),
        ));
    }
    if area.w < 8.0 || area.h < 8.0 {
        return Err(CaptureError::Failed("the area is too small".into()));
    }
    let grabber = Grabber::start(area).map_err(CaptureError::Failed)?;
    let start = Instant::now();
    let first = loop {
        if cancel.load(Ordering::SeqCst) {
            return Ok(None);
        }
        if let Some(frame) = grabber.take() {
            break frame;
        }
        if start.elapsed() > FIRST {
            return Err(CaptureError::Failed(
                "no picture of the area arrived".into(),
            ));
        }
        std::thread::sleep(POLL);
    };
    let mut stitcher = Stitcher::new(first, (SCROLL_BAR * grabber.scale).round() as u32);
    progress(&stitcher, false);
    let (mut misses, mut complete) = (0u32, true);
    loop {
        if cancel.load(Ordering::SeqCst) {
            return Ok(None);
        }
        if done.load(Ordering::SeqCst) {
            break;
        }
        let Some(frame) = grabber.take() else {
            std::thread::sleep(POLL);
            continue;
        };
        match stitcher.push(frame, None) {
            Step::Moved(_) => {
                // the new picture also clears the panel's lost hint
                misses = 0;
                progress(&stitcher, false);
            }
            // scrolled back up, or nothing moved: wait for the content to come back where the picture ends
            Step::Still | Step::Backwards(_) => {}
            Step::Lost => {
                misses += 1;
                if misses == LOST_AFTER {
                    progress(&stitcher, true);
                }
            }
        }
        if stitcher.height() >= MAX_HEIGHT {
            complete = false;
            break;
        }
    }
    drop(grabber);
    if cancel.load(Ordering::SeqCst) {
        return Ok(None);
    }
    Ok(Some(ScrollShot {
        image: stitcher.finish(MAX_HEIGHT),
        complete,
    }))
}
