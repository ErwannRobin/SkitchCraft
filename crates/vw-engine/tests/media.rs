//! Animated images and videos: detection and rotated / flipped copies.

use std::io::Write;

use image::codecs::gif::{GifDecoder, GifEncoder, Repeat};
use image::{AnimationDecoder, Delay, Frame, Rgba, RgbaImage};
use vw_engine::{MediaKind, MediaTransform, probe_media, save_media_transformed};

/// 3 x 2 frame: red top-left pixel, rest of `fill`.
fn frame(fill: [u8; 4]) -> RgbaImage {
    let mut img = RgbaImage::from_pixel(3, 2, Rgba(fill));
    img.put_pixel(0, 0, Rgba([255, 0, 0, 255]));
    img
}

fn gif(path: &std::path::Path) {
    let f = std::fs::File::create(path).unwrap();
    let mut enc = GifEncoder::new(f);
    enc.set_repeat(Repeat::Infinite).unwrap();
    let frames = [[0, 0, 255, 255], [0, 255, 0, 255]]
        .map(|c| Frame::from_parts(frame(c), 0, 0, Delay::from_numer_denom_ms(100, 1)));
    enc.encode_frames(frames).unwrap();
}

#[test]
fn animated_gif_is_detected_and_rotated_frame_by_frame() {
    let dir = tempfile::tempdir().unwrap();
    let src = dir.path().join("a.gif");
    gif(&src);
    let p = probe_media(&src).unwrap();
    assert_eq!(p.kind, MediaKind::Animated);
    let dst = dir.path().join("b.gif");
    save_media_transformed(
        &src,
        &dst,
        MediaTransform {
            rotate: 90,
            flip: false,
        },
    )
    .unwrap();
    let frames = GifDecoder::new(std::io::BufReader::new(std::fs::File::open(&dst).unwrap()))
        .unwrap()
        .into_frames()
        .collect_frames()
        .unwrap();
    assert_eq!(frames.len(), 2);
    let b = frames[0].buffer();
    assert_eq!(b.dimensions(), (2, 3));
    // red top-left moves to the top-right after a clockwise turn
    assert_eq!(b.get_pixel(1, 0).0[0], 255);
    assert_eq!(b.get_pixel(0, 0).0[0], 0);
}

#[test]
fn still_gif_and_png_stay_with_the_image_engine() {
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path().join("s.png");
    frame([0, 0, 255, 255]).save(&p).unwrap();
    assert!(probe_media(&p).is_none());
}

#[test]
fn apng_round_trip_keeps_frames_and_flips() {
    let dir = tempfile::tempdir().unwrap();
    let src = dir.path().join("a.png");
    {
        let f = std::fs::File::create(&src).unwrap();
        let mut enc = png::Encoder::new(std::io::BufWriter::new(f), 3, 2);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        enc.set_animated(2, 0).unwrap();
        let mut w = enc.write_header().unwrap();
        for c in [[0, 0, 255, 255], [0, 255, 0, 255]] {
            w.write_image_data(frame(c).as_raw()).unwrap();
        }
        w.finish().unwrap();
    }
    assert_eq!(probe_media(&src).unwrap().kind, MediaKind::Animated);
    let dst = dir.path().join("b.png");
    save_media_transformed(
        &src,
        &dst,
        MediaTransform {
            rotate: 0,
            flip: true,
        },
    )
    .unwrap();
    let dec = image::codecs::png::PngDecoder::new(std::io::BufReader::new(
        std::fs::File::open(&dst).unwrap(),
    ))
    .unwrap();
    assert!(dec.is_apng().unwrap());
    let frames = dec.apng().unwrap().into_frames().collect_frames().unwrap();
    assert_eq!(frames.len(), 2);
    // mirrored: the red pixel is now top-right
    assert_eq!(frames[0].buffer().get_pixel(2, 0).0, [255, 0, 0, 255]);
}

#[test]
fn animated_webp_round_trip() {
    let dir = tempfile::tempdir().unwrap();
    let src = dir.path().join("a.webp");
    let config = webp::WebPConfig::new().unwrap();
    let (a, b) = (frame([0, 0, 255, 255]), frame([0, 255, 0, 255]));
    let mut enc = webp::AnimEncoder::new(3, 2, &config);
    enc.add_frame(webp::AnimFrame::from_rgba(a.as_raw(), 3, 2, 0));
    enc.add_frame(webp::AnimFrame::from_rgba(b.as_raw(), 3, 2, 100));
    std::fs::File::create(&src)
        .unwrap()
        .write_all(&enc.encode())
        .unwrap();
    assert_eq!(probe_media(&src).unwrap().kind, MediaKind::Animated);
    let dst = dir.path().join("b.webp");
    save_media_transformed(
        &src,
        &dst,
        MediaTransform {
            rotate: 270,
            flip: false,
        },
    )
    .unwrap();
    let data = std::fs::read(&dst).unwrap();
    let anim = webp::AnimDecoder::new(&data).decode().unwrap();
    assert_eq!(anim.len(), 2);
    let f = anim.get_frame(0).unwrap();
    assert_eq!((f.width(), f.height()), (2, 3));
}

/// A tiny movie header: moov > trak > (tkhd v0, mdia > hdlr "vide"), plus an mdat after it.
fn mp4(path: &std::path::Path, w: u32, h: u32) {
    fn bx(ty: &[u8; 4], body: &[u8]) -> Vec<u8> {
        let mut v = ((body.len() + 8) as u32).to_be_bytes().to_vec();
        v.extend_from_slice(ty);
        v.extend_from_slice(body);
        v
    }
    let mut tkhd = vec![0u8; 4 + 4 * 5 + 8 + 8]; // version/flags, times, id, reserved, duration, reserved, layer..volume
    let ident: [i32; 9] = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x4000_0000];
    for v in ident {
        tkhd.extend_from_slice(&v.to_be_bytes());
    }
    tkhd.extend_from_slice(&(w << 16).to_be_bytes());
    tkhd.extend_from_slice(&(h << 16).to_be_bytes());
    let hdlr = bx(
        b"hdlr",
        &[
            0, 0, 0, 0, 0, 0, 0, 0, b'v', b'i', b'd', b'e', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
        ],
    );
    let trak = bx(b"trak", &[bx(b"tkhd", &tkhd), bx(b"mdia", &hdlr)].concat());
    let moov = bx(b"moov", &trak);
    let file = [
        bx(b"ftyp", b"isom\0\0\0\0isom"),
        moov,
        bx(b"mdat", &[1, 2, 3, 4]),
    ]
    .concat();
    std::fs::write(path, file).unwrap();
}

fn matrix(path: &std::path::Path) -> [i32; 9] {
    let d = std::fs::read(path).unwrap();
    let at = d.windows(4).position(|w| w == b"tkhd").unwrap() + 4 + 40;
    std::array::from_fn(|i| i32::from_be_bytes(d[at + i * 4..at + i * 4 + 4].try_into().unwrap()))
}

#[test]
fn mp4_rotation_rewrites_the_display_matrix_losslessly() {
    let dir = tempfile::tempdir().unwrap();
    let src = dir.path().join("a.mp4");
    mp4(&src, 640, 360);
    assert_eq!(probe_media(&src).unwrap().kind, MediaKind::Video);
    let dst = dir.path().join("b.mp4");
    save_media_transformed(
        &src,
        &dst,
        MediaTransform {
            rotate: 90,
            flip: false,
        },
    )
    .unwrap();
    // the standard 90° clockwise matrix: a=0 b=1 c=-1 d=0, x translation = height
    let m = matrix(&dst);
    assert_eq!([m[0], m[1], m[3], m[4]], [0, 0x10000, -0x10000, 0]);
    assert_eq!((m[6], m[7]), (360 << 16, 0));
    // the media data is untouched
    let (a, b) = (std::fs::read(&src).unwrap(), std::fs::read(&dst).unwrap());
    assert_eq!(a.len(), b.len());
    assert_eq!(a[a.len() - 4..], b[b.len() - 4..]);
    // turning it back gives the identity again
    let back = dir.path().join("c.mp4");
    save_media_transformed(
        &dst,
        &back,
        MediaTransform {
            rotate: 270,
            flip: false,
        },
    )
    .unwrap();
    let m = matrix(&back);
    assert_eq!(
        [m[0], m[1], m[3], m[4], m[6], m[7]],
        [0x10000, 0, 0, 0x10000, 0, 0]
    );
}

#[test]
fn the_engine_opens_the_first_frame_of_animations() {
    let dir = tempfile::tempdir().unwrap();
    // animated WebP
    let src = dir.path().join("a.webp");
    let config = webp::WebPConfig::new().unwrap();
    let (a, b) = (frame([0, 0, 255, 255]), frame([0, 255, 0, 255]));
    let mut enc = webp::AnimEncoder::new(3, 2, &config);
    enc.add_frame(webp::AnimFrame::from_rgba(a.as_raw(), 3, 2, 0));
    enc.add_frame(webp::AnimFrame::from_rgba(b.as_raw(), 3, 2, 100));
    std::fs::File::create(&src)
        .unwrap()
        .write_all(&enc.encode())
        .unwrap();
    let (r, _, _) = vw_engine::decode_file(&src, &vw_engine::DecodeOptions::default()).unwrap();
    assert_eq!((r.width, r.height), (3, 2));
    // animated GIF
    let g = dir.path().join("a.gif");
    gif(&g);
    let (r, _, _) = vw_engine::decode_file(&g, &vw_engine::DecodeOptions::default()).unwrap();
    assert_eq!((r.width, r.height), (3, 2));
}

#[test]
fn animations_decode_for_playback_with_their_timing() {
    let dir = tempfile::tempdir().unwrap();
    let src = dir.path().join("a.gif");
    gif(&src);
    let a = vw_engine::decode_animation(&src, 1 << 24, 1 << 30).unwrap();
    assert_eq!(
        (a.width, a.height, a.frame_width, a.frame_height),
        (3, 2, 3, 2)
    );
    assert_eq!(a.delays_ms, vec![100, 100]);
    assert_eq!(a.frames[1].get_pixel(2, 1).0, [0, 255, 0, 255]);
    // over the limits: every frame is scaled down evenly
    let small = vw_engine::decode_animation(&src, 2, 1 << 30).unwrap();
    assert_eq!(small.frames.len(), 2);
    assert!(small.frame_width < 3 && small.frames[0].width() == small.frame_width);
}
