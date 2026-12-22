//! A screen recorder on macOS 15+: a ScreenCaptureKit stream of one display, written to a `.mov` (H.264, HEVC above
//! 4096 pixels) with the microphone as an AAC track.
//!
//! `screencapture -v` always draws the pointer (`-C` changes nothing in video mode), so a recording that leaves it
//! out uses this instead (`showsCursor` off). So does every recording in the App Sandbox, where the `screencapture`
//! child process does not record. The computer's sound is still captured by `sound_mac` and mixed in when the segment ends,
//! as with screencapture. The studio bar (title [`crate::record::BAR_TITLE`]) is left out of the video.
//!
//! It also records one window wherever it goes ([`Area::Window`](crate::record::Area)): the display under the window,
//! with only the window's app and this app in it, cut to the window's frame ([`Screen::follow`] moves the cut). So the
//! menus of the window and the studio's drawings and camera, windows of their own, are in the video, and the other
//! apps' windows over it are not. The other normal windows of both apps are left out ([`left_out`]).
#![allow(deprecated)] // finishWriting (synchronous) keeps this code simple

use std::cell::Cell;
use std::ffi::c_void;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use dispatch2::{DispatchQueue, DispatchRetained};
use objc2::rc::{Retained, autoreleasepool};
use objc2::runtime::{AnyObject, ProtocolObject};
use objc2::{AnyThread, DefinedClass, define_class, msg_send};
use objc2_av_foundation::{
    AVAssetWriter, AVAssetWriterInput, AVAssetWriterStatus, AVFileTypeQuickTimeMovie,
    AVMediaTypeAudio, AVMediaTypeVideo,
};
use objc2_core_foundation::{CGPoint, CGRect, CGSize};
use objc2_core_media::{CMClockGetHostTimeClock, CMClockGetTime, CMSampleBuffer, CMTimeMake};
use objc2_foundation::{
    NSArray, NSObject, NSObjectProtocol, NSOperatingSystemVersion, NSProcessInfo, NSString,
};
use objc2_screen_capture_kit::{
    SCContentFilter, SCDisplay, SCRunningApplication, SCShareableContent, SCStream,
    SCStreamConfiguration, SCStreamOutput, SCStreamOutputType, SCWindow,
};

use crate::follow::{WindowNow, view};
use crate::record::{CAMERA_TITLE, DRAW_TITLE, Rect};
use crate::sound_mac::{aac, dict, err_text, file_url, num, shareable_content, wait};

/// Frames per second at most (the stream only sends a frame when the screen changes).
const FPS: i32 = 60;
/// H.264 encoders stop at 4096 pixels; HEVC takes a 5K or 6K display.
const H264_MAX: usize = 4096;
/// How often the windows to leave out of a followed window's video are looked up again (an app can open more).
const LOOK_AGAIN: Duration = Duration::from_secs(2);

unsafe extern "C" {
    /// CoreMedia (linked through objc2-core-media): the frame of a sample buffer, null for a status-only buffer.
    fn CMSampleBufferGetImageBuffer(sbuf: &CMSampleBuffer) -> *const c_void;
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
    /// The followed window is hidden: the video stays on its last picture.
    held: AtomicBool,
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
                    if iv.started.get() && iv.held.load(Ordering::SeqCst) {
                        return;
                    }
                    if !iv.started.get() {
                        iv.writer
                            .startSessionAtSourceTime(buffer.presentation_time_stamp());
                        iv.started.set(true);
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
    config: Retained<SCStreamConfiguration>,
    /// The followed window (`None`: a whole display is recorded).
    target: Option<Target>,
}

/// A followed window, as the stream shows it now.
struct Target {
    id: u32,
    frame: Rect,
    /// The display it is recorded on.
    display: Rect,
    /// The windows left out, sorted.
    without: Vec<u32>,
    looked: Instant,
}

fn rect(f: CGRect) -> Rect {
    Rect {
        x: f.origin.x,
        y: f.origin.y,
        w: f.size.width,
        h: f.size.height,
    }
}

fn cg(r: Rect) -> CGRect {
    CGRect {
        origin: CGPoint { x: r.x, y: r.y },
        size: CGSize {
            width: r.w,
            height: r.h,
        },
    }
}

fn center_in(r: Rect, d: Rect) -> bool {
    let (x, y) = (r.x + r.w / 2.0, r.y + r.h / 2.0);
    x >= d.x && x < d.x + d.w && y >= d.y && y < d.y + d.h
}

/// The display under the centre of `r`.
fn display_under(content: &SCShareableContent, r: Rect) -> Option<Retained<SCDisplay>> {
    // SAFETY: plain ScreenCaptureKit getters.
    unsafe {
        content
            .displays()
            .to_vec()
            .into_iter()
            .find(|d| center_in(r, rect(d.frame())))
    }
}

/// What tells whether a window is in the video of a followed window.
struct Seen {
    id: u32,
    /// This app's window (else the followed window's app's).
    own: bool,
    /// 0: a normal window; menus, pop-ups and floating windows are above.
    layer: isize,
    title: String,
    frame: Rect,
}

/// Whether the window `w` stays out of the video of the window `target`, now at `frame`. This app: all but the target
/// and the studio's drawings and camera. The target's app: its other normal windows, but not a sheet or dialog of the
/// target (a window without a title, inside its frame).
fn left_out(w: &Seen, target: u32, frame: Rect) -> bool {
    if w.id == target {
        return false;
    }
    if w.own {
        return w.layer == 0 || !(w.title == DRAW_TITLE || w.title == CAMERA_TITLE);
    }
    let inside = w.frame.x >= frame.x
        && w.frame.y >= frame.y
        && w.frame.x + w.frame.w <= frame.x + frame.w
        && w.frame.y + w.frame.h <= frame.y + frame.h;
    w.layer == 0 && !(w.title.is_empty() && inside)
}

/// The filter that shows the window `id`, now at `frame`, on `display`, and the windows it leaves out (sorted).
fn window_filter(
    content: &SCShareableContent,
    display: &SCDisplay,
    id: u32,
    frame: Rect,
) -> Result<(Retained<SCContentFilter>, Vec<u32>), String> {
    let me = std::process::id() as i32;
    // SAFETY: plain ScreenCaptureKit calls on retained objects.
    unsafe {
        let windows = content.windows().to_vec();
        let pid = windows
            .iter()
            .find(|w| w.windowID() == id)
            .and_then(|w| w.owningApplication())
            .map(|a| a.processID())
            .ok_or("the window is not on screen")?;
        let apps: Vec<Retained<SCRunningApplication>> = content
            .applications()
            .to_vec()
            .into_iter()
            .filter(|a| a.processID() == pid || a.processID() == me)
            .collect();
        let out: Vec<Retained<SCWindow>> = windows
            .into_iter()
            .filter(|w| {
                let Some(owner) = w.owningApplication().map(|a| a.processID()) else {
                    return false;
                };
                (owner == pid || owner == me)
                    && left_out(
                        &Seen {
                            id: w.windowID(),
                            own: owner == me,
                            layer: w.windowLayer(),
                            title: w.title().map(|t| t.to_string()).unwrap_or_default(),
                            frame: rect(w.frame()),
                        },
                        id,
                        frame,
                    )
            })
            .collect();
        let mut ids: Vec<u32> = out.iter().map(|w| w.windowID()).collect();
        ids.sort_unstable();
        let apps: Vec<&SCRunningApplication> = apps.iter().map(|a| &**a).collect();
        let out: Vec<&SCWindow> = out.iter().map(|w| &**w).collect();
        let filter = SCContentFilter::initWithDisplay_includingApplications_exceptingWindows(
            SCContentFilter::alloc(),
            display,
            &NSArray::from_slice(&apps),
            &NSArray::from_slice(&out),
        );
        Ok((filter, ids))
    }
}

/// Points the stream at the window at `frame` on `display`, in a video of `size` pixels.
fn aim(config: &SCStreamConfiguration, frame: Rect, display: Rect, size: (usize, usize)) {
    let (from, to) = view(frame, display, (size.0 as f64, size.1 as f64));
    // SAFETY: plain setters.
    unsafe {
        config.setSourceRect(cg(from));
        config.setDestinationRect(cg(to));
    }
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

/// Starts recording the display under `r` (points, global; the whole display is recorded) to `path` (a `.mov`), or,
/// with `window`, that window alone (now, or last seen, at `r`), in a video of the given pixels (`None`: its own);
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
            let window = match window {
                Some((id, size)) => Some((u32::try_from(id).map_err(|e| e.to_string())?, size)),
                None => None,
            };
            let r = match window.map(|(id, _)| crate::follow::now(u64::from(id))) {
                Some(WindowNow::Shown(now)) => now,
                _ => r,
            };
            let display = display_under(&content, r).ok_or("no display under the recorded area")?;
            let shown = rect(display.frame());
            let (filter, without) = if let Some((id, _)) = window {
                window_filter(&content, &display, id, r)?
            } else {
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
                (filter, Vec::new())
            };
            let scale = f64::from(filter.pointPixelScale()).max(1.0);
            let recorded = if window.is_some() { r } else { shown };
            let even = |points: f64| ((points * scale).round() as usize).max(2) & !1;
            let (w, h) = window
                .and_then(|(_, size)| size)
                .unwrap_or_else(|| (even(recorded.w), even(recorded.h)));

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
            let target = window.map(|(id, _)| {
                aim(&config, r, shown, (w, h));
                Target {
                    id,
                    frame: r,
                    display: shown,
                    without,
                    looked: Instant::now(),
                }
            });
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
                held: AtomicBool::new(false),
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
                config,
                target,
            })
        }
    })
}

impl Screen {
    /// The video's pixels.
    pub(crate) fn size(&self) -> (usize, usize) {
        self.size
    }

    /// Follows the window to where it is `now`; a hidden one leaves the video on its last picture.
    pub(crate) fn follow(&mut self, now: &WindowNow) -> Result<(), String> {
        let (Some(stream), Some(target)) = (&self.stream, &mut self.target) else {
            return Ok(());
        };
        let WindowNow::Shown(frame) = *now else {
            self.output.ivars().held.store(true, Ordering::SeqCst);
            return Ok(());
        };
        let moved = frame != target.frame;
        let away = !center_in(frame, target.display);
        autoreleasepool(|_| {
            if away || target.looked.elapsed() >= LOOK_AGAIN {
                target.looked = Instant::now();
                let content = shareable_content()?;
                // between two displays: the last one still shows a part of it
                if let Some(display) = display_under(&content, frame) {
                    let (filter, without) = window_filter(&content, &display, target.id, frame)?;
                    // SAFETY: plain ScreenCaptureKit calls on retained objects.
                    let shown = rect(unsafe { display.frame() });
                    if shown != target.display || without != target.without {
                        // SAFETY: as above.
                        wait(|done| unsafe {
                            stream.updateContentFilter_completionHandler(&filter, Some(done));
                        })?;
                        aim(&self.config, frame, shown, self.size);
                        // SAFETY: as above.
                        wait(|done| unsafe {
                            stream.updateConfiguration_completionHandler(&self.config, Some(done));
                        })?;
                        target.display = shown;
                        target.without = without;
                        target.frame = frame;
                        return Ok(());
                    }
                }
            }
            if moved {
                aim(&self.config, frame, target.display, self.size);
                // SAFETY: as above.
                wait(|done| unsafe {
                    stream.updateConfiguration_completionHandler(&self.config, Some(done));
                })?;
                target.frame = frame;
            }
            Ok::<(), String>(())
        })?;
        self.output.ivars().held.store(false, Ordering::SeqCst);
        Ok(())
    }

    /// Stops the stream and finishes the file. The video lasts until now, even when the screen did not change at
    /// the end (the last frame stays on).
    pub(crate) fn stop(mut self) -> Result<(), String> {
        self.end(true)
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

    #[test]
    fn other_windows_of_the_two_apps_stay_out() {
        let r = |x, y, w, h| Rect { x, y, w, h };
        let frame = r(100.0, 100.0, 800.0, 600.0);
        let out = |id, own, layer, title: &str, at| {
            let w = Seen {
                id,
                own,
                layer,
                title: title.into(),
                frame: at,
            };
            left_out(&w, 7, frame)
        };
        assert!(!out(7, false, 0, "Notes", frame));
        // another document, even over it; its menus and sheets stay
        assert!(out(8, false, 0, "Other", r(200.0, 200.0, 300.0, 200.0)));
        assert!(!out(9, false, 101, "", r(700.0, 600.0, 300.0, 300.0)));
        assert!(!out(10, false, 0, "", r(300.0, 130.0, 400.0, 200.0)));
        assert!(out(11, false, 0, "", r(0.0, 0.0, 400.0, 200.0)));
        // this app: the studio's drawings and camera only (a document may be called Camera too)
        assert!(!out(12, true, 3, DRAW_TITLE, frame));
        assert!(!out(13, true, 3, CAMERA_TITLE, frame));
        assert!(out(14, true, 0, CAMERA_TITLE, frame));
        assert!(out(15, true, 3, crate::record::BAR_TITLE, frame));
        assert!(out(16, true, 0, "SkitchCraft", frame));
    }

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
        rec.stop().unwrap();
        let size = std::fs::metadata(&path).unwrap().len();
        assert!(size > 1000, "{size} bytes");
        if let Ok(keep) = std::env::var("SC_KEEP_VIDEO") {
            std::fs::copy(&path, keep).unwrap();
        }
    }
}
