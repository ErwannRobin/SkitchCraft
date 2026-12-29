//! AVFoundation backend (macOS): AVAssetReader -> frames -> callback -> AVAssetWriter, audio passed through.
//! Contract: docs/annotate-video.md ("Engine", backend 1). All calls run on the calling thread.
#![allow(deprecated)] // the synchronous track / composition loaders still work and keep this code simple

use std::path::Path;
use std::ptr::NonNull;
use std::time::Duration;

use image::RgbaImage;
use objc2::AnyThread;
use objc2::rc::{Retained, autoreleasepool};
use objc2::runtime::{AnyObject, ProtocolObject};
use objc2_av_foundation::{
    AVAssetExportPresetHighestQuality, AVAssetExportPresetPassthrough, AVAssetExportSession,
    AVAssetExportSessionStatus, AVAssetReader, AVAssetReaderStatus, AVAssetReaderTrackOutput,
    AVAssetReaderVideoCompositionOutput, AVAssetTrack, AVAssetWriter, AVAssetWriterInput,
    AVAssetWriterInputPixelBufferAdaptor, AVAssetWriterStatus, AVAudioTimePitchAlgorithmSpectral,
    AVFileTypeAppleM4V, AVFileTypeMPEG4, AVFileTypeQuickTimeMovie, AVMediaTypeAudio,
    AVMediaTypeVideo, AVMutableComposition, AVMutableVideoComposition,
    AVMutableVideoCompositionInstruction, AVMutableVideoCompositionLayerInstruction, AVURLAsset,
    AVVideoAverageBitRateKey, AVVideoCodecKey, AVVideoCodecTypeH264, AVVideoCodecTypeHEVC,
    AVVideoColorPrimaries_ITU_R_709_2, AVVideoColorPrimariesKey, AVVideoColorPropertiesKey,
    AVVideoComposition, AVVideoCompositionInstructionProtocol, AVVideoCompositionLayerInstruction,
    AVVideoCompressionPropertiesKey, AVVideoHeightKey, AVVideoTransferFunction_ITU_R_709_2,
    AVVideoTransferFunctionKey, AVVideoWidthKey, AVVideoYCbCrMatrix_ITU_R_709_2,
    AVVideoYCbCrMatrixKey,
};
use objc2_core_foundation::{CFRetained, CFString, CGAffineTransform, CGSize};
use objc2_core_media::{
    CMFormatDescription, CMSampleBuffer, CMTime, CMTimeAdd, CMTimeGetSeconds, CMTimeRange,
    CMTimeSubtract, kCMTimeZero,
};
use objc2_core_video::{
    CVPixelBuffer, CVPixelBufferGetBaseAddress, CVPixelBufferGetBytesPerRow,
    CVPixelBufferGetHeight, CVPixelBufferGetWidth, CVPixelBufferLockBaseAddress,
    CVPixelBufferLockFlags, CVPixelBufferPool, CVPixelBufferUnlockBaseAddress,
    kCVPixelBufferHeightKey, kCVPixelBufferPixelFormatTypeKey, kCVPixelBufferWidthKey,
    kCVPixelFormatType_32BGRA,
};
use objc2_foundation::{NSArray, NSDictionary, NSNumber, NSString, NSURL};
use rayon::prelude::*;

use crate::error::EngineError;
use crate::media::FrameFn;
use crate::video::{Fail, SampleFn, SampleTimes, trim_even};

type Dict = Retained<NSDictionary<NSString, AnyObject>>;

fn err_text(e: &objc2_foundation::NSError) -> String {
    e.localizedDescription().to_string()
}

fn s(v: &'static NSString) -> &'static NSString {
    v
}

fn cf_as_ns(k: &'static CFString) -> &'static NSString {
    // SAFETY: CFString is toll-free bridged to NSString.
    unsafe { &*(k as *const CFString).cast::<NSString>() }
}

fn num_i32(v: i32) -> Retained<AnyObject> {
    let n = NSNumber::new_i32(v);
    // SAFETY: NSNumber is an NSObject.
    unsafe { Retained::cast_unchecked(n) }
}

fn as_obj<T: objc2::Message>(v: &T) -> Retained<AnyObject> {
    // SAFETY: every ObjC object is an AnyObject; `retain` keeps it alive.
    unsafe { Retained::cast_unchecked(v.retain()) }
}

fn dict(pairs: &[(&NSString, Retained<AnyObject>)]) -> Dict {
    let keys: Vec<&NSString> = pairs.iter().map(|(k, _)| *k).collect();
    let vals: Vec<Retained<AnyObject>> = pairs.iter().map(|(_, v)| v.clone()).collect();
    NSDictionary::from_retained_objects(&keys, &vals)
}

fn dict_obj(d: Dict) -> Retained<AnyObject> {
    // SAFETY: NSDictionary is an NSObject.
    unsafe { Retained::cast_unchecked(d) }
}

fn secs(t: CMTime) -> f64 {
    // SAFETY: plain value conversion.
    let v = unsafe { CMTimeGetSeconds(t) };
    if v.is_finite() { v } else { 0.0 }
}

/// The source: asset, its first video track, the composition that makes frames upright.
struct Source {
    asset: Retained<AVURLAsset>,
    vtrack: Retained<AVAssetTrack>,
    comp: Retained<AVVideoComposition>,
    duration: f64,
}

fn open(path: &Path) -> Result<Source, Fail> {
    let path_str = path
        .to_str()
        .ok_or_else(|| Fail::Final(EngineError::Unsupported("file name is not UTF-8".into())))?;
    // SAFETY: plain AVFoundation calls on retained objects; statics are valid after the framework loads.
    unsafe {
        let url = NSURL::fileURLWithPath(&NSString::from_str(path_str));
        let asset = AVURLAsset::URLAssetWithURL_options(&url, None);
        let media =
            AVMediaTypeVideo.ok_or_else(|| Fail::Backend("AVMediaTypeVideo missing".into()))?;
        let vtrack = asset
            .tracksWithMediaType(media)
            .firstObject()
            .ok_or_else(|| Fail::Backend("no video track".into()))?;
        let comp = AVVideoComposition::videoCompositionWithPropertiesOfAsset(&asset);
        let duration = secs(asset.duration());
        Ok(Source {
            asset,
            vtrack,
            comp,
            duration,
        })
    }
}

struct VideoReader {
    reader: Retained<AVAssetReader>,
    vout: Retained<AVAssetReaderVideoCompositionOutput>,
    aout: Vec<(Retained<AVAssetReaderTrackOutput>, Retained<AVAssetTrack>)>,
}

fn make_reader(src: &Source, with_audio: bool) -> Result<VideoReader, Fail> {
    make_reader_from(src, with_audio, 0.0)
}

/// A reader of `src` from `start` (seconds) on.
fn make_reader_from(src: &Source, with_audio: bool, start: f64) -> Result<VideoReader, Fail> {
    // SAFETY: as above.
    unsafe {
        let reader = AVAssetReader::assetReaderWithAsset_error(&src.asset)
            .map_err(|e| Fail::Backend(format!("reader: {}", err_text(&e))))?;
        let tracks = NSArray::from_retained_slice(std::slice::from_ref(&src.vtrack));
        let settings = dict(&[(
            cf_as_ns(kCVPixelBufferPixelFormatTypeKey),
            num_i32(kCVPixelFormatType_32BGRA as i32),
        )]);
        let vout = AVAssetReaderVideoCompositionOutput::assetReaderVideoCompositionOutputWithVideoTracks_videoSettings(
            &tracks,
            Some(&settings),
        );
        vout.setVideoComposition(Some(&src.comp));
        vout.setAlwaysCopiesSampleData(false);
        if !reader.canAddOutput(&vout) {
            return Err(Fail::Backend("cannot read the video track".into()));
        }
        reader.addOutput(&vout);
        let mut aout = Vec::new();
        if with_audio {
            let media =
                AVMediaTypeAudio.ok_or_else(|| Fail::Backend("AVMediaTypeAudio missing".into()))?;
            for t in src.asset.tracksWithMediaType(media).to_vec() {
                let out = AVAssetReaderTrackOutput::assetReaderTrackOutputWithTrack_outputSettings(
                    &t, None,
                );
                out.setAlwaysCopiesSampleData(false);
                if !reader.canAddOutput(&out) {
                    return Err(Fail::Backend("cannot read an audio track".into()));
                }
                reader.addOutput(&out);
                aout.push((out, t));
            }
        }
        if start > 0.0 {
            reader.setTimeRange(CMTimeRange {
                start: CMTime::with_seconds(start, 600),
                duration: CMTime::with_seconds((src.duration - start).max(0.01), 600),
            });
        }
        if !reader.startReading() {
            let why = reader.error().map(|e| err_text(&e)).unwrap_or_default();
            return Err(Fail::Backend(format!("reader did not start: {why}")));
        }
        Ok(VideoReader { reader, vout, aout })
    }
}

/// BGRA pixel buffer -> upright RGBA image (alpha forced opaque).
fn to_image(pb: &CVPixelBuffer) -> Result<RgbaImage, Fail> {
    // SAFETY: the buffer is locked read-only while its rows are copied; rows are `stride` apart.
    unsafe {
        let (w, h) = (CVPixelBufferGetWidth(pb), CVPixelBufferGetHeight(pb));
        if CVPixelBufferLockBaseAddress(pb, CVPixelBufferLockFlags::ReadOnly) != 0 {
            return Err(Fail::Backend("could not lock a frame".into()));
        }
        let base = CVPixelBufferGetBaseAddress(pb).cast::<u8>().cast_const();
        let stride = CVPixelBufferGetBytesPerRow(pb);
        let mut out = vec![0u8; w * h * 4];
        if base.is_null() || stride < w * 4 {
            CVPixelBufferUnlockBaseAddress(pb, CVPixelBufferLockFlags::ReadOnly);
            return Err(Fail::Backend("frame has no pixel data".into()));
        }
        let src = std::slice::from_raw_parts(base, stride * h);
        out.par_chunks_mut(w * 4).enumerate().for_each(|(y, row)| {
            let line = &src[y * stride..y * stride + w * 4];
            for (d, s) in row
                .as_chunks_mut::<4>()
                .0
                .iter_mut()
                .zip(line.as_chunks::<4>().0)
            {
                d[0] = s[2];
                d[1] = s[1];
                d[2] = s[0];
                d[3] = 255;
            }
        });
        CVPixelBufferUnlockBaseAddress(pb, CVPixelBufferLockFlags::ReadOnly);
        RgbaImage::from_raw(w as u32, h as u32, out)
            .ok_or_else(|| Fail::Backend("frame size mismatch".into()))
    }
}

fn next_frame(v: &VideoReader) -> Result<Option<(RgbaImage, CMTime)>, Fail> {
    match next_buffer(v)? {
        Some((pb, pts)) => Ok(Some((to_image(&pb)?, pts))),
        None => Ok(None),
    }
}

fn next_buffer(v: &VideoReader) -> Result<Option<(CFRetained<CVPixelBuffer>, CMTime)>, Fail> {
    autoreleasepool(|_| {
        // SAFETY: copyNextSampleBuffer is valid after startReading.
        let sb: Option<Retained<CMSampleBuffer>> = unsafe { v.vout.copyNextSampleBuffer() };
        let Some(sb) = sb else {
            return Ok(None);
        };
        // SAFETY: valid sample buffer.
        let (ib, pts) = unsafe { (sb.image_buffer(), sb.presentation_time_stamp()) };
        let Some(ib) = ib else {
            return Err(Fail::Backend("sample without an image".into()));
        };
        Ok(Some((ib, pts)))
    })
}

fn reader_failure(r: &AVAssetReader) -> Option<String> {
    // SAFETY: plain property reads.
    unsafe {
        (r.status() == AVAssetReaderStatus::Failed).then(|| {
            r.error()
                .map(|e| err_text(&e))
                .unwrap_or_else(|| "read failed".into())
        })
    }
}

pub(crate) fn poster(path: &Path) -> Result<RgbaImage, Fail> {
    autoreleasepool(|_| {
        let src = open(path)?;
        let r = make_reader(&src, false)?;
        let frame = next_frame(&r);
        // SAFETY: the reader is ours.
        unsafe { r.reader.cancelReading() };
        match frame? {
            Some((img, _)) => Ok(img),
            None => Err(Fail::Backend(
                reader_failure(&r.reader).unwrap_or_else(|| "the video has no frames".into()),
            )),
        }
    })
}

/// How long the video is, in seconds.
pub(crate) fn duration(path: &Path) -> Result<f64, Fail> {
    autoreleasepool(|_| Ok(open(path)?.duration))
}

/// The frame on screen at each of `times`; see `sample_video`.
pub(crate) fn sample(path: &Path, times: SampleTimes, emit: &mut SampleFn) -> Result<(), Fail> {
    autoreleasepool(|_| {
        let src = open(path)?;
        let r = make_reader_from(&src, false, times.start)?;
        let result = sample_frames(&r, times, emit);
        // SAFETY: the reader is ours.
        unsafe { r.reader.cancelReading() };
        result
    })
}

fn sample_frames(r: &VideoReader, times: SampleTimes, emit: &mut SampleFn) -> Result<(), Fail> {
    let mut next = next_buffer(r)?;
    let mut started = false;
    for i in 0..times.count {
        let t = times.start + i as f64 * times.speed / times.fps;
        let mut on_screen = None;
        // the last frame that began by `t` (a little slack: times are in 1/600 s); the first one whenever it begins
        while let Some((pb, pts)) = next.take() {
            if secs(pts) > t + 0.002 && (started || on_screen.is_some()) {
                next = Some((pb, pts));
                break;
            }
            on_screen = Some(pb);
            next = next_buffer(r)?;
        }
        if let Some(why) = reader_failure(&r.reader) {
            return Err(Fail::Backend(format!("reader: {why}")));
        }
        started |= on_screen.is_some();
        if !started {
            return Err(Fail::Backend("the video has no frames".into()));
        }
        let img = on_screen.map(|pb| to_image(&pb)).transpose()?;
        emit(i, img).map_err(Fail::Final)?;
    }
    Ok(())
}

struct AudioPipe {
    out: Retained<AVAssetReaderTrackOutput>,
    input: Retained<AVAssetWriterInput>,
    done: bool,
}

struct Out {
    writer: Retained<AVAssetWriter>,
    vin: Retained<AVAssetWriterInput>,
    adaptor: Retained<AVAssetWriterInputPixelBufferAdaptor>,
    pool: Retained<CVPixelBufferPool>,
    audio: Vec<AudioPipe>,
}

fn is_hevc(track: &AVAssetTrack) -> bool {
    // SAFETY: the descriptions are CMFormatDescriptions (toll-free bridged to the NSArray's objects).
    unsafe {
        let Some(d) = track.formatDescriptions().firstObject() else {
            return false;
        };
        let fd = &*(Retained::as_ptr(&d).cast::<CMFormatDescription>());
        matches!(fd.media_sub_type(), 0x6876_6331 | 0x6865_7631) // 'hvc1' | 'hev1'
    }
}

fn bitrate(src: &Source, (w, h): (u32, u32)) -> i32 {
    // SAFETY: property read.
    let source = f64::from(unsafe { src.vtrack.estimatedDataRate() });
    // never below ~8 Mbit/s at 1080p (scaled with the picture), never above 100 Mbit/s
    let floor = 8.0e6 * (f64::from(w) * f64::from(h) / (1920.0 * 1080.0)).max(0.25);
    source.max(floor).min(100.0e6) as i32
}

fn make_out(
    src: &Source,
    r: &VideoReader,
    tmp: &Path,
    dst: &Path,
    size: (u32, u32),
) -> Result<Out, Fail> {
    let tmp_str = tmp
        .to_str()
        .ok_or_else(|| Fail::Final(EngineError::Unsupported("file name is not UTF-8".into())))?;
    // SAFETY: plain AVFoundation calls; every static is valid once the framework is loaded.
    unsafe {
        let ext = dst
            .extension()
            .and_then(|e| e.to_str())
            .map(str::to_ascii_lowercase)
            .unwrap_or_default();
        let file_type = match ext.as_str() {
            "mov" => AVFileTypeQuickTimeMovie,
            "m4v" => AVFileTypeAppleM4V,
            _ => AVFileTypeMPEG4,
        }
        .ok_or_else(|| Fail::Backend("file type missing".into()))?;
        let url = NSURL::fileURLWithPath(&NSString::from_str(tmp_str));
        let writer = AVAssetWriter::assetWriterWithURL_fileType_error(&url, file_type)
            .map_err(|e| Fail::Backend(format!("writer: {}", err_text(&e))))?;

        let missing = || Fail::Backend("AVVideoSettings key missing".into());
        let codec = if is_hevc(&src.vtrack) {
            AVVideoCodecTypeHEVC
        } else {
            AVVideoCodecTypeH264
        }
        .ok_or_else(missing)?;
        let compression = dict(&[(
            AVVideoAverageBitRateKey.ok_or_else(missing)?,
            num_i32(bitrate(src, size)),
        )]);
        let color = dict(&[
            (
                AVVideoColorPrimariesKey.ok_or_else(missing)?,
                as_obj(s(AVVideoColorPrimaries_ITU_R_709_2.ok_or_else(missing)?)),
            ),
            (
                AVVideoTransferFunctionKey.ok_or_else(missing)?,
                as_obj(s(AVVideoTransferFunction_ITU_R_709_2.ok_or_else(missing)?)),
            ),
            (
                AVVideoYCbCrMatrixKey.ok_or_else(missing)?,
                as_obj(s(AVVideoYCbCrMatrix_ITU_R_709_2.ok_or_else(missing)?)),
            ),
        ]);
        let settings = dict(&[
            (AVVideoCodecKey.ok_or_else(missing)?, as_obj(codec)),
            (AVVideoWidthKey.ok_or_else(missing)?, num_i32(size.0 as i32)),
            (
                AVVideoHeightKey.ok_or_else(missing)?,
                num_i32(size.1 as i32),
            ),
            (
                AVVideoCompressionPropertiesKey.ok_or_else(missing)?,
                dict_obj(compression),
            ),
            (
                AVVideoColorPropertiesKey.ok_or_else(missing)?,
                dict_obj(color),
            ),
        ]);
        let media = AVMediaTypeVideo.ok_or_else(missing)?;
        let vin = AVAssetWriterInput::assetWriterInputWithMediaType_outputSettings(
            media,
            Some(&settings),
        );
        vin.setExpectsMediaDataInRealTime(false);
        let attrs = dict(&[
            (
                cf_as_ns(kCVPixelBufferPixelFormatTypeKey),
                num_i32(kCVPixelFormatType_32BGRA as i32),
            ),
            (cf_as_ns(kCVPixelBufferWidthKey), num_i32(size.0 as i32)),
            (cf_as_ns(kCVPixelBufferHeightKey), num_i32(size.1 as i32)),
        ]);
        let adaptor =
            AVAssetWriterInputPixelBufferAdaptor::assetWriterInputPixelBufferAdaptorWithAssetWriterInput_sourcePixelBufferAttributes(
                &vin,
                Some(&attrs),
            );
        if !writer.canAddInput(&vin) {
            return Err(Fail::Backend(
                "the encoder rejects this video format".into(),
            ));
        }
        writer.addInput(&vin);

        let amedia = AVMediaTypeAudio.ok_or_else(missing)?;
        let mut audio = Vec::new();
        for (out, track) in &r.aout {
            let hint = track
                .formatDescriptions()
                .firstObject()
                .map(|d| &*(Retained::as_ptr(&d).cast::<CMFormatDescription>()));
            let input =
                AVAssetWriterInput::assetWriterInputWithMediaType_outputSettings_sourceFormatHint(
                    amedia, None, hint,
                );
            input.setExpectsMediaDataInRealTime(false);
            if !writer.canAddInput(&input) {
                return Err(Fail::Backend("the container rejects an audio track".into()));
            }
            writer.addInput(&input);
            audio.push(AudioPipe {
                out: out.clone(),
                input,
                done: false,
            });
        }

        let _ = std::fs::remove_file(tmp);
        if !writer.startWriting() {
            let why = writer.error().map(|e| err_text(&e)).unwrap_or_default();
            return Err(Fail::Backend(format!("writer did not start: {why}")));
        }
        writer.startSessionAtSourceTime(kCMTimeZero);
        let pool = adaptor
            .pixelBufferPool()
            .ok_or_else(|| Fail::Backend("no pixel buffer pool".into()))?;
        Ok(Out {
            writer,
            vin,
            adaptor,
            pool,
            audio,
        })
    }
}

fn writer_failure(w: &AVAssetWriter) -> Fail {
    // SAFETY: property reads.
    let why = unsafe { w.error().map(|e| err_text(&e)) }.unwrap_or_else(|| "write failed".into());
    Fail::Backend(format!("encoder: {why}"))
}

/// Copies `img` (RGBA, writer size) into a fresh BGRA buffer from the pool and appends it at `pts`.
fn append(out: &Out, img: &RgbaImage, pts: CMTime) -> Result<(), Fail> {
    let (w, h) = (img.width() as usize, img.height() as usize);
    // SAFETY: the new buffer is locked while written; rows are `stride` apart.
    unsafe {
        let mut raw: *mut CVPixelBuffer = std::ptr::null_mut();
        let rc = objc2_core_video::CVPixelBufferPool::create_pixel_buffer(
            None,
            &out.pool,
            NonNull::from(&mut raw),
        );
        let Some(nn) = NonNull::new(raw).filter(|_| rc == 0) else {
            return Err(Fail::Backend(format!(
                "pixel buffer allocation failed ({rc})"
            )));
        };
        let pb: CFRetained<CVPixelBuffer> = CFRetained::from_raw(nn);
        if CVPixelBufferLockBaseAddress(&pb, CVPixelBufferLockFlags(0)) != 0 {
            return Err(Fail::Backend("could not lock the output buffer".into()));
        }
        let base = CVPixelBufferGetBaseAddress(&pb).cast::<u8>();
        let stride = CVPixelBufferGetBytesPerRow(&pb);
        if base.is_null() || stride < w * 4 || CVPixelBufferGetHeight(&pb) < h {
            CVPixelBufferUnlockBaseAddress(&pb, CVPixelBufferLockFlags(0));
            return Err(Fail::Backend("output buffer has the wrong layout".into()));
        }
        let dst = std::slice::from_raw_parts_mut(base, stride * h);
        let raw_in = img.as_raw();
        dst.par_chunks_mut(stride)
            .take(h)
            .enumerate()
            .for_each(|(y, row)| {
                let line = &raw_in[y * w * 4..(y + 1) * w * 4];
                for (d, s) in row[..w * 4]
                    .as_chunks_mut::<4>()
                    .0
                    .iter_mut()
                    .zip(line.as_chunks::<4>().0)
                {
                    d[0] = s[2];
                    d[1] = s[1];
                    d[2] = s[0];
                    d[3] = 255;
                }
            });
        CVPixelBufferUnlockBaseAddress(&pb, CVPixelBufferLockFlags(0));
        if !out.adaptor.appendPixelBuffer_withPresentationTime(&pb, pts) {
            return Err(writer_failure(&out.writer));
        }
    }
    Ok(())
}

pub(crate) fn rewrite(
    src_path: &Path,
    dst: &Path,
    tmp: &Path,
    f: &mut FrameFn,
    progress: &mut dyn FnMut(f32) -> bool,
) -> Result<(), Fail> {
    autoreleasepool(|_| rewrite_pooled(src_path, dst, tmp, f, progress))
}

fn rewrite_pooled(
    src_path: &Path,
    dst: &Path,
    tmp: &Path,
    f: &mut FrameFn,
    progress: &mut dyn FnMut(f32) -> bool,
) -> Result<(), Fail> {
    let src = open(src_path)?;
    let r = make_reader(&src, true)?;
    let mut out: Option<Out> = None;
    let result = pump(&src, &r, &mut out, dst, tmp, f, progress);
    // SAFETY: tearing down our own reader / writer.
    unsafe {
        if result.is_err() {
            r.reader.cancelReading();
            if let Some(o) = &out {
                o.writer.cancelWriting();
            }
        }
    }
    result?;
    let o = out.ok_or_else(|| Fail::Backend("the video has no frames".into()))?;
    // SAFETY: finishing our own writer; inputs were marked finished by `pump`.
    unsafe {
        if !o.writer.finishWriting() || o.writer.status() != AVAssetWriterStatus::Completed {
            return Err(writer_failure(&o.writer));
        }
    }
    if let Some(why) = reader_failure(&r.reader) {
        return Err(Fail::Backend(format!("reader: {why}")));
    }
    progress(1.0);
    Ok(())
}

fn pump(
    src: &Source,
    r: &VideoReader,
    out: &mut Option<Out>,
    dst: &Path,
    tmp: &Path,
    f: &mut FrameFn,
    progress: &mut dyn FnMut(f32) -> bool,
) -> Result<(), Fail> {
    let duration = src.duration.max(0.001);
    let mut index = 0usize;
    let mut video_done = false;
    let mut pending: Option<(RgbaImage, CMTime)> = None;
    let mut size = (0u32, 0u32);

    // the first frame decides the output size, so the writer starts after it
    let Some((first, pts)) = next_frame(r)? else {
        return Err(Fail::Backend(
            reader_failure(&r.reader).unwrap_or_else(|| "the video has no frames".into()),
        ));
    };
    let mut handle = |img: RgbaImage, pts: CMTime, out: &mut Option<Out>| -> Result<(), Fail> {
        let frame = trim_even(f(index, img).map_err(Fail::Final)?);
        index += 1;
        if frame.width() == 0 || frame.height() == 0 {
            return Err(Fail::Final(EngineError::Encode("empty frame".into())));
        }
        if out.is_none() {
            size = frame.dimensions();
            *out = Some(make_out(src, r, tmp, dst, size)?);
        } else if frame.dimensions() != size {
            return Err(Fail::Final(EngineError::Encode(
                "frames changed size".into(),
            )));
        }
        append(out.as_ref().expect("writer started"), &frame, pts)?;
        if !progress((secs(pts) / duration).clamp(0.0, 0.99) as f32) {
            return Err(Fail::Final(EngineError::Unsupported("cancelled".into())));
        }
        Ok(())
    };
    handle(first, pts, out)?;

    loop {
        let o = out.as_ref().expect("writer started");
        let mut moved = false;
        if !video_done {
            // SAFETY: property read on the live input.
            if unsafe { o.vin.isReadyForMoreMediaData() } {
                match next_frame(r)? {
                    Some((img, pts)) => {
                        pending = Some((img, pts));
                    }
                    None => {
                        video_done = true;
                        // SAFETY: the input is ours and has no more data.
                        unsafe { o.vin.markAsFinished() };
                    }
                }
                moved = true;
            }
        }
        if let Some((img, pts)) = pending.take() {
            handle(img, pts, out)?;
        }
        let o = out.as_mut().expect("writer started");
        for a in &mut o.audio {
            // SAFETY: as above; sample buffers are handed to the writer untouched.
            unsafe {
                while !a.done && a.input.isReadyForMoreMediaData() {
                    let sb: Option<Retained<CMSampleBuffer>> =
                        autoreleasepool(|_| a.out.copyNextSampleBuffer());
                    match sb {
                        Some(sb) => {
                            if !a.input.appendSampleBuffer(&sb) {
                                return Err(writer_failure(&o.writer));
                            }
                        }
                        None => {
                            a.done = true;
                            a.input.markAsFinished();
                        }
                    }
                    moved = true;
                }
            }
        }
        if let Some(why) = reader_failure(&r.reader) {
            return Err(Fail::Backend(format!("reader: {why}")));
        }
        // SAFETY: property read.
        if unsafe { o.writer.status() } == AVAssetWriterStatus::Failed {
            return Err(writer_failure(&o.writer));
        }
        if video_done && o.audio.iter().all(|a| a.done) {
            break;
        }
        if !moved {
            std::thread::sleep(Duration::from_millis(2));
        }
    }
    Ok(())
}

/// Joins `parts` into `dst` (a path that does not exist yet) without re-encoding: one composition, every part's
/// video track appended to one track, each audio track likewise, written by a passthrough export session.
pub(crate) fn concat(parts: &[std::path::PathBuf], dst: &Path) -> Result<(), Fail> {
    autoreleasepool(|_| {
        // SAFETY: plain AVFoundation calls on retained objects; statics are valid after the framework loads.
        unsafe {
            let media =
                AVMediaTypeVideo.ok_or_else(|| Fail::Backend("AVMediaTypeVideo missing".into()))?;
            let comp = AVMutableComposition::composition();
            let track = comp
                .addMutableTrackWithMediaType_preferredTrackID(media, 0)
                .ok_or_else(|| Fail::Backend("cannot add a video track".into()))?;
            let amedia =
                AVMediaTypeAudio.ok_or_else(|| Fail::Backend("AVMediaTypeAudio missing".into()))?;
            // One composition track per audio track index (a recording has one: the microphone). A part without
            // audio leaves a gap in it.
            let mut atracks = Vec::new();
            let mut cursor = kCMTimeZero;
            // the assets must outlive the export
            let mut assets = Vec::new();
            for (i, part) in parts.iter().enumerate() {
                let src = open(part)?;
                let range: CMTimeRange = src.vtrack.timeRange();
                if i == 0 {
                    track.setPreferredTransform(src.vtrack.preferredTransform());
                }
                track
                    .insertTimeRange_ofTrack_atTime_error(range, &src.vtrack, cursor)
                    .map_err(|e| Fail::Backend(format!("part {}: {}", i + 1, err_text(&e))))?;
                for (j, at) in src
                    .asset
                    .tracksWithMediaType(amedia)
                    .to_vec()
                    .iter()
                    .enumerate()
                {
                    if atracks.len() <= j {
                        atracks.push(
                            comp.addMutableTrackWithMediaType_preferredTrackID(amedia, 0)
                                .ok_or_else(|| Fail::Backend("cannot add an audio track".into()))?,
                        );
                    }
                    // The audio keeps its offset from the video's start, inside the video's range (it never runs
                    // past its part, so the parts stay in sync).
                    let arange: CMTimeRange = at.timeRange();
                    let (mut astart, mut adur) = (arange.start, arange.duration);
                    if secs(astart) < secs(range.start) {
                        adur = CMTimeSubtract(adur, CMTimeSubtract(range.start, astart));
                        astart = range.start;
                    }
                    let offset = CMTimeSubtract(astart, range.start);
                    let room = CMTimeSubtract(range.duration, offset);
                    if secs(adur) > secs(room) {
                        adur = room;
                    }
                    if secs(adur) <= 0.0 {
                        continue;
                    }
                    atracks[j]
                        .insertTimeRange_ofTrack_atTime_error(
                            CMTimeRange {
                                start: astart,
                                duration: adur,
                            },
                            at,
                            CMTimeAdd(cursor, offset),
                        )
                        .map_err(|e| {
                            Fail::Backend(format!("part {} audio: {}", i + 1, err_text(&e)))
                        })?;
                }
                cursor = CMTimeAdd(cursor, range.duration);
                assets.push(src);
            }
            let session = AVAssetExportSession::initWithAsset_presetName(
                AVAssetExportSession::alloc(),
                &comp,
                AVAssetExportPresetPassthrough,
            )
            .ok_or_else(|| Fail::Backend("no passthrough export for these videos".into()))?;
            export(&session, dst)
        }
    })
}

/// The export file type for `dst`: QuickTime for `.mov`, else MPEG-4.
fn file_type(dst: &Path) -> Result<&'static NSString, Fail> {
    let mov = dst
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("mov"));
    // SAFETY: statics are valid after the framework loads.
    let ft = unsafe {
        if mov {
            AVFileTypeQuickTimeMovie
        } else {
            AVFileTypeMPEG4
        }
    };
    ft.ok_or_else(|| Fail::Backend("file type missing".into()))
}

/// Runs `session` to `dst` and waits for it.
fn export(session: &AVAssetExportSession, dst: &Path) -> Result<(), Fail> {
    let out_str = dst
        .to_str()
        .ok_or_else(|| Fail::Final(EngineError::Unsupported("file name is not UTF-8".into())))?;
    let ft = file_type(dst)?;
    // SAFETY: plain AVFoundation calls on a retained session.
    unsafe {
        session.setOutputURL(Some(&NSURL::fileURLWithPath(&NSString::from_str(out_str))));
        session.setOutputFileType(Some(ft));
        let (tx, rx) = std::sync::mpsc::channel::<()>();
        let done = block2::RcBlock::new(move || {
            let _ = tx.send(());
        });
        session.exportAsynchronouslyWithCompletionHandler(&done);
        rx.recv()
            .map_err(|_| Fail::Backend("export did not finish".into()))?;
        if session.status() == AVAssetExportSessionStatus::Completed {
            Ok(())
        } else {
            let why = session
                .error()
                .map_or_else(|| "export failed".into(), |e| err_text(&e));
            Err(Fail::Backend(format!("export: {why}")))
        }
    }
}

/// Keeps `start .. end` (seconds) of `src` in `dst` (a path that does not exist yet) without re-encoding: a passthrough
/// export session over that time range.
pub(crate) fn trim(src: &Path, dst: &Path, start: f64, end: f64) -> Result<(), Fail> {
    autoreleasepool(|_| {
        let source = open(src)?;
        let end = end.min(source.duration.max(start));
        if end - start < 0.05 {
            return Err(Fail::Final(EngineError::Unsupported(
                "nothing left to keep".into(),
            )));
        }
        // SAFETY: plain AVFoundation calls on retained objects; statics are valid after the framework loads.
        unsafe {
            let session = AVAssetExportSession::initWithAsset_presetName(
                AVAssetExportSession::alloc(),
                &source.asset,
                AVAssetExportPresetPassthrough,
            )
            .ok_or_else(|| Fail::Backend("no passthrough export for this video".into()))?;
            session.setTimeRange(CMTimeRange {
                start: CMTime::with_seconds(start, 600),
                duration: CMTime::with_seconds(end - start, 600),
            });
            export(&session, dst)
        }
    })
}

/// Keeps `start .. end` (seconds) of `src` in `dst` (a path that does not exist yet), played `speed` times as fast:
/// a composition of that range (video track turned as the source, every audio track) scaled to its new length, then
/// exported at the highest quality. The sound keeps its pitch (spectral time stretch).
pub(crate) fn trim_at_speed(
    src: &Path,
    dst: &Path,
    start: f64,
    end: f64,
    speed: f64,
) -> Result<(), Fail> {
    autoreleasepool(|_| {
        let source = open(src)?;
        let end = end.min(source.duration.max(start));
        if end - start < 0.05 {
            return Err(Fail::Final(EngineError::Unsupported(
                "nothing left to keep".into(),
            )));
        }
        // SAFETY: plain AVFoundation calls on retained objects; statics are valid after the framework loads.
        unsafe {
            let media =
                AVMediaTypeVideo.ok_or_else(|| Fail::Backend("AVMediaTypeVideo missing".into()))?;
            let amedia =
                AVMediaTypeAudio.ok_or_else(|| Fail::Backend("AVMediaTypeAudio missing".into()))?;
            let comp = AVMutableComposition::composition();
            let range = CMTimeRange {
                start: CMTime::with_seconds(start, 600),
                duration: CMTime::with_seconds(end - start, 600),
            };
            let track = comp
                .addMutableTrackWithMediaType_preferredTrackID(media, 0)
                .ok_or_else(|| Fail::Backend("cannot add a video track".into()))?;
            track.setPreferredTransform(source.vtrack.preferredTransform());
            track
                .insertTimeRange_ofTrack_atTime_error(range, &source.vtrack, kCMTimeZero)
                .map_err(|e| Fail::Backend(format!("video: {}", err_text(&e))))?;
            for at in source.asset.tracksWithMediaType(amedia).to_vec() {
                // only the part of the sound inside the range kept
                let arange: CMTimeRange = at.timeRange();
                let a0 = secs(arange.start).max(start);
                let a1 = (secs(arange.start) + secs(arange.duration)).min(end);
                if a1 - a0 < 0.01 {
                    continue;
                }
                let atrack = comp
                    .addMutableTrackWithMediaType_preferredTrackID(amedia, 0)
                    .ok_or_else(|| Fail::Backend("cannot add an audio track".into()))?;
                atrack
                    .insertTimeRange_ofTrack_atTime_error(
                        CMTimeRange {
                            start: CMTime::with_seconds(a0, 48_000),
                            duration: CMTime::with_seconds(a1 - a0, 48_000),
                        },
                        &at,
                        CMTime::with_seconds(a0 - start, 48_000),
                    )
                    .map_err(|e| Fail::Backend(format!("audio: {}", err_text(&e))))?;
            }
            comp.scaleTimeRange_toDuration(
                CMTimeRange {
                    start: kCMTimeZero,
                    duration: CMTime::with_seconds(end - start, 600),
                },
                CMTime::with_seconds((end - start) / speed, 600),
            );
            let session = AVAssetExportSession::initWithAsset_presetName(
                AVAssetExportSession::alloc(),
                &comp,
                AVAssetExportPresetHighestQuality,
            )
            .ok_or_else(|| Fail::Backend("no export for this video".into()))?;
            if let Some(algo) = AVAudioTimePitchAlgorithmSpectral {
                session.setAudioTimePitchAlgorithm(algo);
            }
            export(&session, dst)
        }
    })
}

/// Keeps the part `(x, y, w, h)` (fractions of the upright frame, from its top left) of `src` in `dst` (a path that
/// does not exist yet): a video composition that renders only that part, exported at the highest quality on the GPU.
/// The audio is kept. For upright videos only (a screen recording): a turned one is left to the frame-by-frame path.
pub(crate) fn crop(src: &Path, dst: &Path, part: (f64, f64, f64, f64)) -> Result<(), Fail> {
    autoreleasepool(|_| {
        let source = open(src)?;
        // SAFETY: plain AVFoundation calls on retained objects; statics are valid after the framework loads.
        unsafe {
            let t = source.vtrack.preferredTransform();
            if t.b != 0.0 || t.c != 0.0 || t.a != 1.0 || t.d != 1.0 {
                return Err(Fail::Backend("the video is turned".into()));
            }
            let size = source.vtrack.naturalSize();
            let (x, y, w, h) = part;
            let even = |v: f64| ((v / 2.0).floor() * 2.0).max(2.0);
            let (rw, rh) = (even(w * size.width), even(h * size.height));
            let (ox, oy) = ((x * size.width).round(), (y * size.height).round());
            // the asset's own frame rate; render size and one instruction replaced
            let comp =
                AVMutableVideoComposition::videoCompositionWithPropertiesOfAsset(&source.asset);
            comp.setRenderSize(CGSize {
                width: rw,
                height: rh,
            });
            let layer =
                AVMutableVideoCompositionLayerInstruction::videoCompositionLayerInstructionWithAssetTrack(
                    &source.vtrack,
                );
            // the composition's origin is the top left: moving the frame by -offset shows the part kept
            layer.setTransform_atTime(
                CGAffineTransform {
                    a: 1.0,
                    b: 0.0,
                    c: 0.0,
                    d: 1.0,
                    tx: t.tx - ox,
                    ty: t.ty - oy,
                },
                kCMTimeZero,
            );
            let ins = AVMutableVideoCompositionInstruction::videoCompositionInstruction();
            ins.setTimeRange(CMTimeRange {
                start: kCMTimeZero,
                duration: source.asset.duration(),
            });
            let layer: Retained<AVVideoCompositionLayerInstruction> = Retained::into_super(layer);
            ins.setLayerInstructions(&NSArray::from_retained_slice(&[layer]));
            let ins: Retained<ProtocolObject<dyn AVVideoCompositionInstructionProtocol>> =
                ProtocolObject::from_retained(ins);
            comp.setInstructions(&NSArray::from_retained_slice(&[ins]));
            let session = AVAssetExportSession::initWithAsset_presetName(
                AVAssetExportSession::alloc(),
                &source.asset,
                AVAssetExportPresetHighestQuality,
            )
            .ok_or_else(|| Fail::Backend("no export for this video".into()))?;
            session.setVideoComposition(Some(&comp));
            export(&session, dst)
        }
    })
}

/// Duration in seconds of the video at `path`, read through AVFoundation (tests).
#[cfg(test)]
pub(crate) fn duration_of(path: &Path) -> Result<f64, Fail> {
    open(path).map(|s| s.duration)
}
