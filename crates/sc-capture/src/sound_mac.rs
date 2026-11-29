//! The computer's sound on macOS 13+: a ScreenCaptureKit stream that only takes the audio of the main display
//! (this app's own sound left out), written to an AAC file beside screencapture's video, then mixed into the video
//! when the segment ends (AVAssetReader / AVAssetWriter: the video is copied as is, the microphone and the computer's
//! sound become one AAC track, so every player plays both).
//!
//! The sound and the video are lined up by their ends: both stop at the same moment, while screencapture takes a
//! moment to start recording.
#![allow(deprecated)] // the synchronous track loaders and finishWriting still work and keep this code simple

use std::cell::Cell;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::channel;
use std::time::Duration;

use block2::RcBlock;
use dispatch2::{DispatchQueue, DispatchRetained};
use objc2::rc::{Retained, autoreleasepool};
use objc2::runtime::{AnyObject, ProtocolObject};
use objc2::{AnyThread, DefinedClass, Message, define_class, msg_send};
use objc2_av_foundation::{
    AVAssetReader, AVAssetReaderAudioMixOutput, AVAssetReaderOutput, AVAssetReaderStatus,
    AVAssetReaderTrackOutput, AVAssetTrack, AVAssetWriter, AVAssetWriterInput, AVAssetWriterStatus,
    AVCaptureDevice, AVFileTypeAppleM4A, AVFileTypeQuickTimeMovie, AVMediaTypeAudio,
    AVMediaTypeVideo, AVMutableComposition, AVURLAsset,
};
use objc2_core_media::{
    CMFormatDescription, CMSampleBuffer, CMTime, CMTimeGetSeconds, CMTimeMake,
    CMTimeMakeWithSeconds, CMTimeRange, kCMTimeZero,
};
use objc2_foundation::{
    NSArray, NSDictionary, NSError, NSNumber, NSObject, NSObjectProtocol, NSOperatingSystemVersion,
    NSProcessInfo, NSString, NSURL,
};
use objc2_screen_capture_kit::{
    SCContentFilter, SCShareableContent, SCStream, SCStreamConfiguration, SCStreamOutput,
    SCStreamOutputType,
};

/// File extension of the captured sound.
pub(crate) const EXT: &str = "m4a";
const RATE: i32 = 48_000;
const CHANNELS: i32 = 2;
/// `kAudioFormatMPEG4AAC` ('aac ') and `kAudioFormatLinearPCM` ('lpcm').
const AAC: i32 = 0x6161_6320;
const LPCM: i32 = 0x6C70_636D;
/// How long ScreenCaptureKit may take to answer.
const WAIT: Duration = Duration::from_secs(5);

pub(crate) type Dict = Retained<NSDictionary<NSString, AnyObject>>;

/// True on macOS 13 and later (ScreenCaptureKit captures sound from 13).
pub(crate) fn available() -> bool {
    NSProcessInfo::processInfo().isOperatingSystemAtLeastVersion(NSOperatingSystemVersion {
        majorVersion: 13,
        minorVersion: 0,
        patchVersion: 0,
    })
}

/// What the stream's sample handler writes to (only touched on the stream's queue, and after a barrier on it).
struct Ivars {
    writer: Retained<AVAssetWriter>,
    input: Retained<AVAssetWriterInput>,
    started: Cell<bool>,
    stopped: AtomicBool,
}

define_class!(
    // SAFETY: NSObject has no subclassing requirements; Output does not implement Drop.
    #[unsafe(super(NSObject))]
    #[name = "SkitchCraftSoundTap"]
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
            if kind != SCStreamOutputType::Audio || iv.stopped.load(Ordering::SeqCst) {
                return;
            }
            // SAFETY: the buffer is valid for this call; the writer and its input belong to this stream.
            unsafe {
                if !buffer.is_valid() || buffer.num_samples() == 0 {
                    return;
                }
                if !iv.started.get() {
                    iv.writer
                        .startSessionAtSourceTime(buffer.presentation_time_stamp());
                    iv.started.set(true);
                }
                if iv.input.isReadyForMoreMediaData() {
                    iv.input.appendSampleBuffer(buffer);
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

struct Running {
    stream: Retained<SCStream>,
    output: Retained<Output>,
    queue: DispatchRetained<DispatchQueue>,
}

/// The computer's sound being captured.
pub(crate) struct Tap {
    running: Option<Running>,
    path: PathBuf,
}

// SAFETY: the stream, its output and queue are only used by the thread that owns the Tap (and by the stream's queue,
// which ScreenCaptureKit drives); the Tap moves between threads as a whole.
unsafe impl Send for Tap {}

/// The captured sound of one segment.
pub(crate) struct Taken {
    path: PathBuf,
}

pub(crate) fn err_text(e: &NSError) -> String {
    e.localizedDescription().to_string()
}

pub(crate) fn num(v: i32) -> Retained<AnyObject> {
    // SAFETY: NSNumber is an NSObject.
    unsafe { Retained::cast_unchecked(NSNumber::new_i32(v)) }
}

fn flag(v: bool) -> Retained<AnyObject> {
    // SAFETY: as above.
    unsafe { Retained::cast_unchecked(NSNumber::new_bool(v)) }
}

/// An audio settings dictionary. The keys of AVAudioSettings.h (AVFAudio) are strings equal to their names.
pub(crate) fn dict(pairs: &[(&str, Retained<AnyObject>)]) -> Dict {
    let keys: Vec<Retained<NSString>> = pairs.iter().map(|(k, _)| NSString::from_str(k)).collect();
    let keys: Vec<&NSString> = keys.iter().map(|k| &**k).collect();
    let vals: Vec<Retained<AnyObject>> = pairs.iter().map(|(_, v)| v.clone()).collect();
    NSDictionary::from_retained_objects(&keys, &vals)
}

/// AAC at `RATE`, `CHANNELS`.
pub(crate) fn aac() -> Dict {
    dict(&[
        ("AVFormatIDKey", num(AAC)),
        ("AVSampleRateKey", num(RATE)),
        ("AVNumberOfChannelsKey", num(CHANNELS)),
        ("AVEncoderBitRateKey", num(160_000)),
    ])
}

pub(crate) fn file_url(path: &Path) -> Result<Retained<NSURL>, String> {
    let s = path.to_str().ok_or("the file name is not UTF-8")?;
    Ok(NSURL::fileURLWithPath(&NSString::from_str(s)))
}

fn secs(t: CMTime) -> f64 {
    // SAFETY: plain value conversion.
    let v = unsafe { CMTimeGetSeconds(t) };
    if v.is_finite() { v } else { 0.0 }
}

/// Waits for a completion handler that reports an error (or none).
pub(crate) fn wait(start: impl FnOnce(&RcBlock<dyn Fn(*mut NSError)>)) -> Result<(), String> {
    let (tx, rx) = channel::<Option<String>>();
    let done = RcBlock::new(move |e: *mut NSError| {
        // SAFETY: the error, when there is one, is valid during the handler.
        let why = unsafe { e.as_ref() }.map(err_text);
        let _ = tx.send(why);
    });
    start(&done);
    match rx.recv_timeout(WAIT) {
        Ok(None) => Ok(()),
        Ok(Some(why)) => Err(why),
        Err(_) => Err("ScreenCaptureKit did not answer".into()),
    }
}

/// The displays and windows that can be captured (needs the Screen Recording permission).
pub(crate) fn shareable_content() -> Result<Retained<SCShareableContent>, String> {
    let (tx, rx) = channel::<Result<Retained<SCShareableContent>, String>>();
    let done = RcBlock::new(move |content: *mut SCShareableContent, e: *mut NSError| {
        // SAFETY: both pointers are valid during the handler; the content is retained before it leaves.
        let r = unsafe {
            match (content.as_ref(), e.as_ref()) {
                (Some(c), _) => Ok(c.retain()),
                (None, Some(e)) => Err(err_text(e)),
                (None, None) => Err("no shareable content".into()),
            }
        };
        let _ = tx.send(r);
    });
    // SAFETY: plain ScreenCaptureKit call.
    unsafe { SCShareableContent::getShareableContentWithCompletionHandler(&done) };
    rx.recv_timeout(WAIT)
        .map_err(|_| "ScreenCaptureKit did not answer".to_string())?
}

/// Starts capturing what the computer plays into `path` (an `.m4a`).
pub(crate) fn start(path: &Path) -> Result<Tap, String> {
    if !available() {
        return Err("the computer's sound needs macOS 13 or later".into());
    }
    autoreleasepool(|_| {
        let url = file_url(path)?;
        let _ = std::fs::remove_file(path);
        // SAFETY: plain AVFoundation and ScreenCaptureKit calls on retained objects; statics are valid once the
        // frameworks are loaded.
        unsafe {
            let ft = AVFileTypeAppleM4A.ok_or("file type missing")?;
            let writer = AVAssetWriter::assetWriterWithURL_fileType_error(&url, ft)
                .map_err(|e| format!("sound file: {}", err_text(&e)))?;
            let settings = aac();
            let media = AVMediaTypeAudio.ok_or("AVMediaTypeAudio missing")?;
            let input = AVAssetWriterInput::assetWriterInputWithMediaType_outputSettings(
                media,
                Some(&settings),
            );
            input.setExpectsMediaDataInRealTime(true);
            if !writer.canAddInput(&input) {
                return Err("the sound file rejects AAC".into());
            }
            writer.addInput(&input);
            if !writer.startWriting() {
                let why = writer.error().map(|e| err_text(&e)).unwrap_or_default();
                return Err(format!("sound file: {why}"));
            }

            let content = shareable_content()?;
            let display = content
                .displays()
                .firstObject()
                .ok_or("no display to take the sound from")?;
            let filter = SCContentFilter::initWithDisplay_excludingWindows(
                SCContentFilter::alloc(),
                &display,
                &NSArray::new(),
            );
            let config = SCStreamConfiguration::new();
            config.setCapturesAudio(true);
            config.setExcludesCurrentProcessAudio(true);
            config.setSampleRate(RATE as isize);
            config.setChannelCount(CHANNELS as isize);
            // the stream's video is not used: the smallest and slowest frames
            config.setWidth(2);
            config.setHeight(2);
            config.setMinimumFrameInterval(CMTimeMake(1, 1));

            let output = Output::new(Ivars {
                writer,
                input,
                started: Cell::new(false),
                stopped: AtomicBool::new(false),
            });
            let queue = DispatchQueue::new("com.skitchcraft.computer-sound", None);
            let stream = SCStream::initWithFilter_configuration_delegate(
                SCStream::alloc(),
                &filter,
                &config,
                None,
            );
            stream
                .addStreamOutput_type_sampleHandlerQueue_error(
                    ProtocolObject::from_ref(&*output),
                    SCStreamOutputType::Audio,
                    Some(&queue),
                )
                .map_err(|e| err_text(&e))?;
            wait(|done| stream.startCaptureWithCompletionHandler(Some(done)))?;
            Ok(Tap {
                running: Some(Running {
                    stream,
                    output,
                    queue,
                }),
                path: path.to_path_buf(),
            })
        }
    })
}

impl Tap {
    /// Stops the capture and finishes the file.
    pub(crate) fn stop(mut self) -> Result<Taken, String> {
        self.end(true)?;
        Ok(Taken {
            path: self.path.clone(),
        })
    }

    /// Stops the stream; `keep`: finish the file (else it is dropped).
    fn end(&mut self, keep: bool) -> Result<(), String> {
        let Some(r) = self.running.take() else {
            return Ok(());
        };
        autoreleasepool(|_| {
            // SAFETY: as in `start`.
            unsafe {
                let stopped = wait(|done| r.stream.stopCaptureWithCompletionHandler(Some(done)));
                // the samples already queued are handled, then no more are taken
                r.queue.exec_sync(|| {});
                let iv = r.output.ivars();
                iv.stopped.store(true, Ordering::SeqCst);
                if !keep || !iv.started.get() {
                    iv.writer.cancelWriting();
                    stopped?;
                    return if keep {
                        Err("no sound arrived".into())
                    } else {
                        Ok(())
                    };
                }
                iv.input.markAsFinished();
                if !iv.writer.finishWriting()
                    || iv.writer.status() != AVAssetWriterStatus::Completed
                {
                    let why = iv.writer.error().map(|e| err_text(&e)).unwrap_or_default();
                    return Err(format!("sound file: {why}"));
                }
                Ok(())
            }
        })
    }
}

impl Drop for Tap {
    fn drop(&mut self) {
        let _ = self.end(false);
    }
}

/// A reader output and the writer input it feeds.
struct Pipe {
    out: Retained<AVAssetReaderOutput>,
    input: Retained<AVAssetWriterInput>,
    done: bool,
}

/// Mixes `sound` into `video` and writes `out` (a `.mov`): the video copied as is, the video's own audio (the
/// microphone) and the computer's sound mixed into one AAC track. `_mic` is read from the video itself.
pub(crate) fn mix(video: &Path, sound: &Taken, _mic: bool, out: &Path) -> Result<(), String> {
    let (vurl, surl, ourl) = (file_url(video)?, file_url(&sound.path)?, file_url(out)?);
    let _ = std::fs::remove_file(out);
    autoreleasepool(|_| {
        // SAFETY: plain AVFoundation calls on retained objects; statics are valid once the framework is loaded.
        unsafe {
            let vmedia = AVMediaTypeVideo.ok_or("AVMediaTypeVideo missing")?;
            let amedia = AVMediaTypeAudio.ok_or("AVMediaTypeAudio missing")?;
            let vasset = AVURLAsset::URLAssetWithURL_options(&vurl, None);
            let sasset = AVURLAsset::URLAssetWithURL_options(&surl, None);
            let vtrack = vasset
                .tracksWithMediaType(vmedia)
                .firstObject()
                .ok_or("the video has no picture")?;
            let strack = sasset
                .tracksWithMediaType(amedia)
                .firstObject()
                .ok_or("the sound file is empty")?;
            let vrange: CMTimeRange = vtrack.timeRange();
            let vlen = secs(vrange.duration);

            let comp = AVMutableComposition::composition();
            let cv = comp
                .addMutableTrackWithMediaType_preferredTrackID(vmedia, 0)
                .ok_or("cannot add a video track")?;
            cv.insertTimeRange_ofTrack_atTime_error(vrange, &vtrack, kCMTimeZero)
                .map_err(|e| err_text(&e))?;

            // the microphone, as recorded with the video
            let mut atracks = Vec::new();
            for mic in vasset.tracksWithMediaType(amedia).to_vec() {
                let r: CMTimeRange = mic.timeRange();
                let at = (secs(r.start) - secs(vrange.start)).max(0.0);
                let len = secs(r.duration).min(vlen - at);
                if len <= 0.0 {
                    continue;
                }
                let t = comp
                    .addMutableTrackWithMediaType_preferredTrackID(amedia, 0)
                    .ok_or("cannot add an audio track")?;
                t.insertTimeRange_ofTrack_atTime_error(
                    CMTimeRange {
                        start: r.start,
                        duration: CMTimeMakeWithSeconds(len, 48_000),
                    },
                    &mic,
                    CMTimeMakeWithSeconds(at, 48_000),
                )
                .map_err(|e| err_text(&e))?;
                atracks.push(t);
            }

            // the computer's sound, its end on the video's end
            let srange: CMTimeRange = strack.timeRange();
            let slen = secs(srange.duration);
            let offset = slen - vlen;
            let (from, at) = if offset >= 0.0 {
                (secs(srange.start) + offset, 0.0)
            } else {
                (secs(srange.start), -offset)
            };
            let len = (slen - offset.max(0.0)).min(vlen - at);
            if len > 0.0 {
                let t = comp
                    .addMutableTrackWithMediaType_preferredTrackID(amedia, 0)
                    .ok_or("cannot add an audio track")?;
                t.insertTimeRange_ofTrack_atTime_error(
                    CMTimeRange {
                        start: CMTimeMakeWithSeconds(from, 48_000),
                        duration: CMTimeMakeWithSeconds(len, 48_000),
                    },
                    &strack,
                    CMTimeMakeWithSeconds(at, 48_000),
                )
                .map_err(|e| err_text(&e))?;
                atracks.push(t);
            }
            if atracks.is_empty() {
                return Err("nothing to mix".into());
            }

            // read: the video as stored, the sound tracks mixed into 16-bit PCM
            let reader =
                AVAssetReader::assetReaderWithAsset_error(&comp).map_err(|e| err_text(&e))?;
            let vout =
                AVAssetReaderTrackOutput::assetReaderTrackOutputWithTrack_outputSettings(&cv, None);
            vout.setAlwaysCopiesSampleData(false);
            let pcm = dict(&[
                ("AVFormatIDKey", num(LPCM)),
                ("AVSampleRateKey", num(RATE)),
                ("AVNumberOfChannelsKey", num(CHANNELS)),
                ("AVLinearPCMBitDepthKey", num(16)),
                ("AVLinearPCMIsFloatKey", flag(false)),
                ("AVLinearPCMIsBigEndianKey", flag(false)),
                ("AVLinearPCMIsNonInterleaved", flag(false)),
            ]);
            let tracks: Vec<&AVAssetTrack> = atracks.iter().map(|t| &****t).collect();
            let aout =
                AVAssetReaderAudioMixOutput::assetReaderAudioMixOutputWithAudioTracks_audioSettings(
                    &NSArray::from_slice(&tracks),
                    Some(&pcm),
                );
            if !reader.canAddOutput(&vout) || !reader.canAddOutput(&aout) {
                return Err("cannot read the recording".into());
            }
            reader.addOutput(&vout);
            reader.addOutput(&aout);

            // write: the video passed through, the sound as AAC
            let ft = AVFileTypeQuickTimeMovie.ok_or("file type missing")?;
            let writer = AVAssetWriter::assetWriterWithURL_fileType_error(&ourl, ft)
                .map_err(|e| err_text(&e))?;
            let hint = vtrack
                .formatDescriptions()
                .firstObject()
                .map(|d| &*(Retained::as_ptr(&d).cast::<CMFormatDescription>()));
            let vin =
                AVAssetWriterInput::assetWriterInputWithMediaType_outputSettings_sourceFormatHint(
                    vmedia, None, hint,
                );
            let ain = AVAssetWriterInput::assetWriterInputWithMediaType_outputSettings(
                amedia,
                Some(&aac()),
            );
            if !writer.canAddInput(&vin) || !writer.canAddInput(&ain) {
                return Err("cannot write the recording".into());
            }
            writer.addInput(&vin);
            writer.addInput(&ain);

            if !reader.startReading() {
                let why = reader.error().map(|e| err_text(&e)).unwrap_or_default();
                return Err(format!("reader: {why}"));
            }
            if !writer.startWriting() {
                let why = writer.error().map(|e| err_text(&e)).unwrap_or_default();
                return Err(format!("writer: {why}"));
            }
            writer.startSessionAtSourceTime(kCMTimeZero);
            let mut pipes = [
                Pipe {
                    out: Retained::into_super(vout),
                    input: vin,
                    done: false,
                },
                Pipe {
                    out: Retained::into_super(aout),
                    input: ain,
                    done: false,
                },
            ];
            while !pipes.iter().all(|p| p.done) {
                let mut moved = false;
                for p in &mut pipes {
                    while !p.done && p.input.isReadyForMoreMediaData() {
                        let sb: Option<Retained<CMSampleBuffer>> =
                            autoreleasepool(|_| p.out.copyNextSampleBuffer());
                        match sb {
                            Some(sb) => {
                                if !p.input.appendSampleBuffer(&sb) {
                                    let why =
                                        writer.error().map(|e| err_text(&e)).unwrap_or_default();
                                    reader.cancelReading();
                                    return Err(format!("writer: {why}"));
                                }
                            }
                            None => {
                                p.done = true;
                                p.input.markAsFinished();
                            }
                        }
                        moved = true;
                    }
                }
                if reader.status() == AVAssetReaderStatus::Failed {
                    let why = reader.error().map(|e| err_text(&e)).unwrap_or_default();
                    writer.cancelWriting();
                    return Err(format!("reader: {why}"));
                }
                if writer.status() == AVAssetWriterStatus::Failed {
                    let why = writer.error().map(|e| err_text(&e)).unwrap_or_default();
                    reader.cancelReading();
                    return Err(format!("writer: {why}"));
                }
                if !moved {
                    std::thread::sleep(Duration::from_millis(2));
                }
            }
            if !writer.finishWriting() || writer.status() != AVAssetWriterStatus::Completed {
                let why = writer.error().map(|e| err_text(&e)).unwrap_or_default();
                return Err(format!("writer: {why}"));
            }
            Ok(())
        }
    })
}

/// The microphones connected now (AVFoundation's audio capture devices): their unique IDs are what `screencapture -G`
/// and ScreenCaptureKit's `microphoneCaptureDeviceID` take.
pub(crate) fn audio_inputs() -> Vec<crate::record::AudioInput> {
    autoreleasepool(|_| {
        let Some(media) = (unsafe { AVMediaTypeAudio }) else {
            return Vec::new();
        };
        // SAFETY: a class method on a framework static; the devices are retained by the array.
        // The discovery session that replaces it needs a device type per kind of microphone (macOS 14 renamed them).
        #[allow(deprecated)]
        let devices = unsafe { AVCaptureDevice::devicesWithMediaType(media) };
        devices
            .to_vec()
            .into_iter()
            .map(|d| unsafe {
                crate::record::AudioInput {
                    id: d.uniqueID().to_string(),
                    name: d.localizedName().to_string(),
                }
            })
            .collect()
    })
}
