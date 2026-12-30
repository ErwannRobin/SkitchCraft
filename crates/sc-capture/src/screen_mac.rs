//! A screen recorder on macOS 15+: a ScreenCaptureKit stream of one display, written to a `.mov` (H.264, HEVC above
//! 4096 pixels) with the microphone as an AAC track.
//!
//! `screencapture -v` always draws the pointer (`-C` changes nothing in video mode), so a recording that leaves it
//! out uses this instead (`showsCursor` off). So does every recording in the App Sandbox, where the `screencapture`
//! child process does not record. The computer's sound is still captured by `sound_mac` and mixed in when the segment ends,
//! as with screencapture. The studio bar (title [`crate::record::BAR_TITLE`]) is left out of the video.
//!
//! It also records one window ([`Area::Window`](crate::record::Area)): macOS gives the picture of that window alone,
//! wherever it is and whatever covers it, so moving it changes nothing in the video, and fits it into the video's size
//! frame by frame when it is resized. Where the window is in each frame ([`Take::shown`]) comes with the frames.
#![allow(deprecated)] // finishWriting (synchronous) keeps this code simple

use std::cell::{Cell, RefCell};
use std::ffi::c_void;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, SystemTime};

use dispatch2::{DispatchQueue, DispatchRetained};
use objc2::rc::{Retained, autoreleasepool};
use objc2::runtime::{AnyObject, ProtocolObject};
use objc2::{AnyThread, DefinedClass, define_class, msg_send};
use objc2_av_foundation::{
    AVAssetWriter, AVAssetWriterInput, AVAssetWriterStatus, AVFileTypeQuickTimeMovie,
    AVMediaTypeAudio, AVMediaTypeVideo,
};
use objc2_core_media::{
    CMClockGetHostTimeClock, CMClockGetTime, CMSampleBuffer, CMTime, CMTimeGetSeconds, CMTimeMake,
};
use objc2_foundation::{
    NSArray, NSDictionary, NSObject, NSObjectProtocol, NSOperatingSystemVersion, NSProcessInfo,
    NSString,
};
use objc2_screen_capture_kit::{
    SCContentFilter, SCStream, SCStreamConfiguration, SCStreamFrameInfoContentRect, SCStreamOutput,
    SCStreamOutputType, SCWindow,
};

use crate::follow::{WindowNow, rect_of};
use crate::record::{Rect, Take};
use crate::sound_mac::{aac, dict, err_text, file_url, num, shareable_content, wait};

/// Frames per second at most (the stream only sends a frame when the screen changes).
const FPS: i32 = 60;
/// H.264 encoders stop at 4096 pixels; HEVC takes a 5K or 6K display.
const H264_MAX: usize = 4096;

unsafe extern "C" {
    /// CoreMedia (linked through objc2-core-media): the frame of a sample buffer, null for a status-only buffer.
    fn CMSampleBufferGetImageBuffer(sbuf: &CMSampleBuffer) -> *const c_void;
}

fn seconds(t: CMTime) -> f64 {
    // SAFETY: plain value conversion.
    let s = unsafe { CMTimeGetSeconds(t) };
    if s.is_finite() { s } else { 0.0 }
}

/// The part of a frame that the recorded window fills, as ScreenCaptureKit tells it.
///
/// # Safety
/// `buffer` is a valid frame of a ScreenCaptureKit stream.
unsafe fn content_rect(buffer: &CMSampleBuffer) -> Option<Rect> {
    // SAFETY: the attachments are an array of dictionaries, whose value for this key is the dictionary form of a
    // rectangle (checked by the conversion); they live as long as the array, which is held here.
    unsafe {
        let list = buffer.sample_attachments_array(false)?;
        let list: &NSArray<NSDictionary<NSString, AnyObject>> = &*(&raw const *list).cast();
        let info = list.firstObject()?;
        let value = info.objectForKey(SCStreamFrameInfoContentRect)?;
        rect_of((&raw const *value).cast()).filter(|r| r.w >= 1.0 && r.h >= 1.0)
    }
}

/// True on macOS 15 and later (ScreenCaptureKit records the microphone from 15).
pub(crate) fn available() -> bool {
    NSProcessInfo::processInfo().isOperatingSystemAtLeastVersion(NSOperatingSystemVersion {
        majorVersion: 15,
        minorVersion: 0,
        patchVersion: 0,
    })
}

/// What the stream's sample handler writes to (only touched on the stream's queue, and after a barrier on it).
struct Ivars {
    writer: Retained<AVAssetWriter>,
    video: Retained<AVAssetWriterInput>,
    mic: Option<Retained<AVAssetWriterInput>>,
    started: Cell<bool>,
    stopped: AtomicBool,
    /// One window is recorded: the frames tell where it is in them.
    window: bool,
    /// The time of the first frame, on the stream's clock (seconds).
    first: Cell<f64>,
    take: RefCell<Take>,
}

define_class!(
    // SAFETY: NSObject has no subclassing requirements; Output does not implement Drop.
    #[unsafe(super(NSObject))]
    #[name = "SkitchCraftScreenRecorder"]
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
            let iv = self.ivars();
            if iv.stopped.load(Ordering::SeqCst) {
                return;
            }
            // SAFETY: the buffer is valid for this call; the writer and its inputs belong to this stream.
            unsafe {
                if !buffer.is_valid() || buffer.num_samples() == 0 {
                    return;
                }
                if kind == SCStreamOutputType::Screen {
                    // a buffer without a frame only says that the screen did not change
                    if CMSampleBufferGetImageBuffer(buffer).is_null() {
                        return;
                    }
                    let time = buffer.presentation_time_stamp();
                    let at = seconds(time);
                    if !iv.started.get() {
                        iv.writer.startSessionAtSourceTime(time);
                        iv.started.set(true);
                        iv.first.set(at);
                        // the frame is a little old when it comes here
                        let age = seconds(CMClockGetTime(&CMClockGetHostTimeClock())) - at;
                        let age = Duration::from_secs_f64(age.clamp(0.0, 5.0));
                        iv.take.borrow_mut().started = SystemTime::now().checked_sub(age);
                    }
                    if iv.window
                        && let Some(r) = content_rect(buffer)
                    {
                        let mut take = iv.take.borrow_mut();
                        if take.shown.last().is_none_or(|(_, last)| *last != r) {
                            let at = Duration::from_secs_f64((at - iv.first.get()).max(0.0));
                            take.shown.push((at, r));
                        }
                    }
                    if iv.video.isReadyForMoreMediaData() {
                        iv.video.appendSampleBuffer(buffer);
                    }
                } else if kind == SCStreamOutputType::Microphone
                    && iv.started.get()
                    && let Some(mic) = &iv.mic
                    && mic.isReadyForMoreMediaData()
                {
                    mic.appendSampleBuffer(buffer);
                }
            }
        }
    }
);

impl Output {
    fn new(ivars: Ivars) -> Retained<Self> {
        let this = Self::alloc().set_ivars(ivars);
        // SAFETY: NSObject's init.
        unsafe { msg_send![super(this), init] }
    }
}

/// A recording in progress, writing one segment.
pub(crate) struct Screen {
    stream: Option<Retained<SCStream>>,
    output: Retained<Output>,
    queue: DispatchRetained<DispatchQueue>,
    path: PathBuf,
    /// The video's pixels.
    size: (usize, usize),
}

// SAFETY: as `sound_mac::Tap`: used by the thread that owns it and by the stream's queue.
unsafe impl Send for Screen {}

fn video_settings(
    codec: &str,
    w: usize,
    h: usize,
) -> Retained<objc2_foundation::NSDictionary<NSString, AnyObject>> {
    let codec: Retained<AnyObject> =
        Retained::into_super(Retained::into_super(NSString::from_str(codec)));
    dict(&[
        ("AVVideoCodecKey", codec),
        ("AVVideoWidthKey", num(w as i32)),
        ("AVVideoHeightKey", num(h as i32)),
    ])
}

/// Starts recording the display under `r` (points, global; the whole display is recorded) to `path` (a `.mov`),
/// or, with `window`, that window alone (now, or last seen, at `r`), in a video of the given pixels (`None`: its own);
/// `mic`: with the microphone (`device`, a capture device's unique ID, else the default input); `pointer`: with the
/// pointer.
pub(crate) fn start(
    r: Rect,
    window: Option<(u64, Option<(usize, usize)>)>,
    mic: bool,
    device: Option<&str>,
    pointer: bool,
    path: &Path,
) -> Result<Screen, String> {
    if !available() {
        return Err("this recorder needs macOS 15 or later".into());
    }
    autoreleasepool(|_| {
        let url = file_url(path)?;
        let _ = std::fs::remove_file(path);
        // SAFETY: plain AVFoundation and ScreenCaptureKit calls on retained objects; statics are valid once the
        // frameworks are loaded.
        unsafe {
            let content = shareable_content()?;
            let (filter, (pw, ph)) = if let Some((id, _)) = window {
                let target = content
                    .windows()
                    .to_vec()
                    .into_iter()
                    .find(|w| u64::from(w.windowID()) == id)
                    .ok_or("the window is gone")?;
                let r = match crate::follow::now(id) {
                    WindowNow::Shown(now) => now,
                    _ => r,
                };
                let filter = SCContentFilter::initWithDesktopIndependentWindow(
                    SCContentFilter::alloc(),
                    &target,
                );
                (filter, (r.w, r.h))
            } else {
                let (cx, cy) = (r.x + r.w / 2.0, r.y + r.h / 2.0);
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
                    .ok_or("no display under the recorded area")?;
                // the studio bar stays out of the video (content protection alone does not hide it from every macOS)
                let pid = std::process::id() as i32;
                let bar: Vec<Retained<SCWindow>> = content
                    .windows()
                    .to_vec()
                    .into_iter()
                    .filter(|w| {
                        w.owningApplication().is_some_and(|a| a.processID() == pid)
                            && w.title()
                                .is_some_and(|t| t.to_string() == crate::record::BAR_TITLE)
                    })
                    .collect();
                let bar: Vec<&SCWindow> = bar.iter().map(|w| &**w).collect();
                let filter = SCContentFilter::initWithDisplay_excludingWindows(
                    SCContentFilter::alloc(),
                    &display,
                    &NSArray::from_slice(&bar),
                );
                let frame = display.frame();
                (filter, (frame.size.width, frame.size.height))
            };
            let scale = f64::from(filter.pointPixelScale()).max(1.0);
            let even = |points: f64| ((points * scale).round() as usize).max(2) & !1;
            let (w, h) = window
                .and_then(|(_, size)| size)
                .unwrap_or_else(|| (even(pw), even(ph)));

            let ft = AVFileTypeQuickTimeMovie.ok_or("file type missing")?;
            let writer = AVAssetWriter::assetWriterWithURL_fileType_error(&url, ft)
                .map_err(|e| format!("video file: {}", err_text(&e)))?;
            let codec = if w.max(h) > H264_MAX { "hvc1" } else { "avc1" };
            let vmedia = AVMediaTypeVideo.ok_or("AVMediaTypeVideo missing")?;
            let video = AVAssetWriterInput::assetWriterInputWithMediaType_outputSettings(
                vmedia,
                Some(&video_settings(codec, w, h)),
            );
            video.setExpectsMediaDataInRealTime(true);
            if !writer.canAddInput(&video) {
                return Err("the video file rejects the picture".into());
            }
            writer.addInput(&video);
            let mic_in = if mic {
                let amedia = AVMediaTypeAudio.ok_or("AVMediaTypeAudio missing")?;
                let input = AVAssetWriterInput::assetWriterInputWithMediaType_outputSettings(
                    amedia,
                    Some(&aac()),
                );
                input.setExpectsMediaDataInRealTime(true);
                if !writer.canAddInput(&input) {
                    return Err("the video file rejects the microphone".into());
                }
                writer.addInput(&input);
                Some(input)
            } else {
                None
            };
            if !writer.startWriting() {
                let why = writer.error().map(|e| err_text(&e)).unwrap_or_default();
                return Err(format!("video file: {why}"));
            }

            let config = SCStreamConfiguration::new();
            config.setWidth(w);
            config.setHeight(h);
            config.setShowsCursor(pointer);
            config.setMinimumFrameInterval(CMTimeMake(1, FPS));
            config.setQueueDepth(6);
            if window.is_some() {
                // a resized window grows and shrinks in the video's size, without its shadow
                config.setScalesToFit(true);
                config.setPreservesAspectRatio(true);
                config.setIgnoreShadowsSingleWindow(true);
            }
            config.setCaptureMicrophone(mic);
            if mic && let Some(id) = device {
                config.setMicrophoneCaptureDeviceID(Some(&NSString::from_str(id)));
            }

            let output = Output::new(Ivars {
                writer,
                video,
                mic: mic_in,
                started: Cell::new(false),
                stopped: AtomicBool::new(false),
                window: window.is_some(),
                first: Cell::new(0.0),
                take: RefCell::default(),
            });
            let queue = DispatchQueue::new("com.skitchcraft.screen-recorder", None);
            let stream = SCStream::initWithFilter_configuration_delegate(
                SCStream::alloc(),
                &filter,
                &config,
                None,
            );
            let handler = ProtocolObject::from_ref(&*output);
            stream
                .addStreamOutput_type_sampleHandlerQueue_error(
                    handler,
                    SCStreamOutputType::Screen,
                    Some(&queue),
                )
                .map_err(|e| err_text(&e))?;
            if mic {
                stream
                    .addStreamOutput_type_sampleHandlerQueue_error(
                        handler,
                        SCStreamOutputType::Microphone,
                        Some(&queue),
                    )
                    .map_err(|e| err_text(&e))?;
            }
            wait(|done| stream.startCaptureWithCompletionHandler(Some(done)))?;
            Ok(Screen {
                stream: Some(stream),
                output,
                queue,
                path: path.to_path_buf(),
                size: (w, h),
            })
        }
    })
}

impl Screen {
    /// Stops the stream and finishes the file. The video lasts until now, even when the screen did not change at
    /// the end (the last frame stays on).
    pub(crate) fn stop(mut self) -> Result<Take, String> {
        self.end(true)?;
        // no more frames come: nothing else uses it
        Ok(self.output.ivars().take.take())
    }

    /// The video's pixels.
    pub(crate) fn size(&self) -> (usize, usize) {
        self.size
    }

    fn end(&mut self, keep: bool) -> Result<(), String> {
        let Some(stream) = self.stream.take() else {
            return Ok(());
        };
        autoreleasepool(|_| {
            // SAFETY: as in `start`.
            unsafe {
                let end = CMClockGetTime(&CMClockGetHostTimeClock());
                let stopped = wait(|done| stream.stopCaptureWithCompletionHandler(Some(done)));
                // the samples already queued are handled, then no more are taken
                self.queue.exec_sync(|| {});
                let iv = self.output.ivars();
                iv.stopped.store(true, Ordering::SeqCst);
                if !keep || !iv.started.get() {
                    iv.writer.cancelWriting();
                    let _ = std::fs::remove_file(&self.path);
                    stopped?;
                    return if keep {
                        Err("no picture arrived".into())
                    } else {
                        Ok(())
                    };
                }
                iv.video.markAsFinished();
                if let Some(mic) = &iv.mic {
                    mic.markAsFinished();
                }
                iv.writer.endSessionAtSourceTime(end);
                if !iv.writer.finishWriting()
                    || iv.writer.status() != AVAssetWriterStatus::Completed
                {
                    let why = iv.writer.error().map(|e| err_text(&e)).unwrap_or_default();
                    return Err(format!("video file: {why}"));
                }
                Ok(())
            }
        })
    }
}

impl Drop for Screen {
    fn drop(&mut self) {
        let _ = self.end(false);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Records two seconds of the main display (needs the Screen Recording permission): `cargo test -p sc-capture
    /// screen_mac -- --ignored`.
    #[test]
    #[ignore]
    fn records_the_main_display_without_the_pointer() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("screen.mov");
        let rec = start(
            Rect {
                x: 0.0,
                y: 0.0,
                w: 100.0,
                h: 100.0,
            },
            None,
            false,
            None,
            false,
            &path,
        )
        .unwrap();
        std::thread::sleep(std::time::Duration::from_secs(2));
        assert!(rec.stop().unwrap().started.is_some());
        let size = std::fs::metadata(&path).unwrap().len();
        assert!(size > 1000, "{size} bytes");
        if let Ok(keep) = std::env::var("SC_KEEP_VIDEO") {
            std::fs::copy(&path, keep).unwrap();
        }
    }
}
