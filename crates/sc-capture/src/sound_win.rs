//! The computer's sound on Windows: WASAPI loopback of the default output device, written as raw samples beside the
//! video, then mixed into it by ffmpeg (`record::ffmpeg_mix`) when the segment ends.
//!
//! Loopback sends nothing while the computer is silent, so the capture thread fills those gaps with silence, keeping
//! the file as long as the time it ran.

use std::fs::File;
use std::io::{BufWriter, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Sender, channel};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use windows::Win32::Media::Audio::{
    AUDCLNT_BUFFERFLAGS_SILENT, AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK,
    IAudioCaptureClient, IAudioClient, IMMDeviceEnumerator, MMDeviceEnumerator, WAVEFORMATEX,
    WAVEFORMATEXTENSIBLE, eConsole, eRender,
};
use windows::Win32::System::Com::{
    CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree,
    CoUninitialize,
};

use crate::record::RawFormat;

/// File extension of the captured sound.
pub(crate) const EXT: &str = "raw";
/// How often the capture thread reads the device.
const TICK: Duration = Duration::from_millis(10);
/// Silence is added once the file is this far behind the clock without any packet.
const GAP: Duration = Duration::from_millis(100);
/// How long the device may take to start.
const START_TIMEOUT: Duration = Duration::from_secs(3);

const WAVE_FORMAT_PCM: u16 = 1;
const WAVE_FORMAT_IEEE_FLOAT: u16 = 3;
const WAVE_FORMAT_EXTENSIBLE: u16 = 0xFFFE;

/// The computer's sound being captured.
pub(crate) struct Tap {
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<Result<u64, String>>>,
    path: PathBuf,
    format: RawFormat,
}

/// The captured sound of one segment.
pub(crate) struct Taken {
    path: PathBuf,
    format: RawFormat,
    secs: f64,
}

/// Starts capturing what the default output device plays into `path`.
pub(crate) fn start(path: &Path) -> Result<Tap, String> {
    let stop = Arc::new(AtomicBool::new(false));
    let (tx, rx) = channel();
    let (p, s) = (path.to_path_buf(), stop.clone());
    let thread = std::thread::Builder::new()
        .name("sc-loopback".into())
        .spawn(move || capture(&p, &s, &tx))
        .map_err(|e| e.to_string())?;
    match rx.recv_timeout(START_TIMEOUT) {
        Ok(Ok(format)) => Ok(Tap {
            stop,
            thread: Some(thread),
            path: path.to_path_buf(),
            format,
        }),
        Ok(Err(e)) => {
            let _ = thread.join();
            Err(e)
        }
        Err(_) => {
            stop.store(true, Ordering::SeqCst);
            Err("the sound device did not start".into())
        }
    }
}

impl Tap {
    /// Stops the capture and returns the file.
    pub(crate) fn stop(mut self) -> Result<Taken, String> {
        self.stop.store(true, Ordering::SeqCst);
        let frames = self
            .thread
            .take()
            .ok_or("no capture")?
            .join()
            .map_err(|_| "the capture thread panicked".to_string())??;
        Ok(Taken {
            path: self.path.clone(),
            format: self.format,
            secs: frames as f64 / f64::from(self.format.rate.max(1)),
        })
    }
}

impl Drop for Tap {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
    }
}

/// Mixes `sound` into `video` (with its microphone track when `mic`) and writes `out`.
pub(crate) fn mix(video: &Path, sound: &Taken, mic: bool, out: &Path) -> Result<(), String> {
    crate::record::ffmpeg_mix(video, &sound.path, sound.format, sound.secs, mic, out)
}

/// The raw sample format of a mix format (`None`: not one ffmpeg is told here).
fn raw_format(fmt: &WAVEFORMATEX, sub_tag: Option<u16>) -> Option<RawFormat> {
    let tag = if fmt.wFormatTag == WAVE_FORMAT_EXTENSIBLE {
        sub_tag?
    } else {
        fmt.wFormatTag
    };
    let sample = match (tag, fmt.wBitsPerSample) {
        (WAVE_FORMAT_IEEE_FLOAT, 32) => "f32le",
        (WAVE_FORMAT_PCM, 16) => "s16le",
        (WAVE_FORMAT_PCM, 24) => "s24le",
        (WAVE_FORMAT_PCM, 32) => "s32le",
        _ => return None,
    };
    Some(RawFormat {
        sample,
        rate: fmt.nSamplesPerSec,
        channels: fmt.nChannels,
    })
}

/// Runs on its own thread: tells `ready` the format (or why it cannot start), then writes until `stop`. Returns the
/// number of frames written.
fn capture(
    path: &Path,
    stop: &AtomicBool,
    ready: &Sender<Result<RawFormat, String>>,
) -> Result<u64, String> {
    // SAFETY: COM is initialised for this thread and every interface is used on it only.
    unsafe {
        if CoInitializeEx(None, COINIT_MULTITHREADED).is_err() {
            let _ = ready.send(Err("COM did not start".into()));
            return Err("COM did not start".into());
        }
        let r = run(path, stop, ready);
        CoUninitialize();
        if let Err(e) = &r {
            // no effect once the format was sent
            let _ = ready.send(Err(e.clone()));
        }
        r
    }
}

/// # Safety
/// COM must be initialised on this thread.
unsafe fn run(
    path: &Path,
    stop: &AtomicBool,
    ready: &Sender<Result<RawFormat, String>>,
) -> Result<u64, String> {
    fn e(what: &'static str) -> impl Fn(windows::core::Error) -> String {
        move |err| format!("{what}: {err}")
    }
    // SAFETY: plain COM calls on interfaces owned by this function; the mix format is freed with CoTaskMemFree.
    unsafe {
        let devices: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(e("devices"))?;
        let device = devices
            .GetDefaultAudioEndpoint(eRender, eConsole)
            .map_err(e("no output device"))?;
        let client: IAudioClient = device
            .Activate(CLSCTX_ALL, None)
            .map_err(e("audio client"))?;
        let mix = client.GetMixFormat().map_err(e("mix format"))?;
        let fmt = *mix;
        let sub_tag = (fmt.wFormatTag == WAVE_FORMAT_EXTENSIBLE).then(|| {
            // the sub-format GUID of PCM and IEEE float is the old format tag followed by a fixed suffix
            let ext = std::ptr::read_unaligned(mix.cast::<WAVEFORMATEXTENSIBLE>());
            let sub = ext.SubFormat;
            sub.data1 as u16
        });
        let init = client.Initialize(
            AUDCLNT_SHAREMODE_SHARED,
            AUDCLNT_STREAMFLAGS_LOOPBACK,
            // a one-second buffer (100 ns units)
            10_000_000,
            0,
            mix,
            None,
        );
        CoTaskMemFree(Some(mix.cast_const().cast()));
        init.map_err(e("loopback"))?;
        let tag = fmt.wFormatTag;
        let format = raw_format(&fmt, sub_tag)
            .ok_or_else(|| format!("unsupported sound format (tag {tag})"))?;
        let block = usize::from(fmt.nBlockAlign.max(1));
        let capture: IAudioCaptureClient = client.GetService().map_err(e("capture client"))?;
        let mut file =
            BufWriter::new(File::create(path).map_err(|err| format!("sound file: {err}"))?);
        client.Start().map_err(e("start"))?;
        let _ = ready.send(Ok(format));
        let t0 = Instant::now();
        let rate = f64::from(format.rate);
        let mut written: u64 = 0;
        let silence = |file: &mut BufWriter<File>, frames: u64| -> Result<(), String> {
            let zeros = vec![0u8; 4096];
            let mut left = frames as usize * block;
            while left > 0 {
                let n = left.min(zeros.len());
                file.write_all(&zeros[..n]).map_err(|err| err.to_string())?;
                left -= n;
            }
            Ok(())
        };
        loop {
            let last = stop.load(Ordering::SeqCst);
            let mut got = false;
            loop {
                let size = capture.GetNextPacketSize().map_err(e("read"))?;
                if size == 0 {
                    break;
                }
                let mut data: *mut u8 = std::ptr::null_mut();
                let mut frames = 0u32;
                let mut flags = 0u32;
                capture
                    .GetBuffer(&mut data, &mut frames, &mut flags, None, None)
                    .map_err(e("read"))?;
                let bytes = frames as usize * block;
                if flags & (AUDCLNT_BUFFERFLAGS_SILENT.0 as u32) != 0 || data.is_null() {
                    silence(&mut file, u64::from(frames))?;
                } else {
                    file.write_all(std::slice::from_raw_parts(data, bytes))
                        .map_err(|err| err.to_string())?;
                }
                capture.ReleaseBuffer(frames).map_err(e("read"))?;
                written += u64::from(frames);
                got = true;
            }
            // nothing is sent while the computer is silent: catch up with the clock
            let due = (t0.elapsed().as_secs_f64() * rate) as u64;
            if !got && due > written + (GAP.as_secs_f64() * rate) as u64 {
                silence(&mut file, due - written)?;
                written = due;
            }
            if last {
                break;
            }
            std::thread::sleep(TICK);
        }
        let _ = client.Stop();
        file.flush().map_err(|err| err.to_string())?;
        Ok(written)
    }
}
