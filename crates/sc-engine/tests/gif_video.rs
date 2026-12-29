//! Videos saved as GIF (needs ffmpeg: skipped without it).
use std::path::{Path, PathBuf};
use std::process::Command;

use image::{AnimationDecoder, RgbaImage, codecs::gif::GifDecoder};
use sc_engine::{GifOptions, VideoPart, estimate_video_gif, video_to_gif};

const WHOLE: VideoPart = VideoPart {
    start: 0.0,
    end: 1e6,
    speed: 1.0,
};
const TEN: GifOptions = GifOptions {
    fps: 10,
    max_width: 0,
    repeat: true,
};

/// A video made by ffmpeg from a filter; `None` (test skipped) without ffmpeg.
fn clip(dir: &Path, filter: &str, extra: &[&str]) -> Option<PathBuf> {
    let out = dir.join("clip.mp4");
    let ok = Command::new(sc_ffmpeg::find()?)
        .args(["-nostdin", "-loglevel", "error", "-y", "-f", "lavfi", "-i"])
        .arg(filter)
        .args(extra)
        .args(["-c:v", "libx264", "-crf", "12", "-pix_fmt", "yuv420p"])
        .arg(&out)
        .status()
        .is_ok_and(|s| s.success());
    if !ok {
        eprintln!("skipped: ffmpeg could not make the clip");
    }
    ok.then_some(out)
}

/// Every frame as shown, with its delay in 1/100 s.
fn read(gif: &Path) -> Vec<(RgbaImage, u32)> {
    let file = std::io::BufReader::new(std::fs::File::open(gif).unwrap());
    GifDecoder::new(file)
        .unwrap()
        .into_frames()
        .map(|f| {
            let f = f.unwrap();
            let (n, d) = f.delay().numer_denom_ms();
            (f.into_buffer(), n / d / 10)
        })
        .collect()
}

fn convert(src: &Path, part: VideoPart, options: GifOptions) -> Vec<(RgbaImage, u32)> {
    let out = src.with_extension("gif");
    video_to_gif(src, &out, part, options, &mut |_, i| Ok(i), &mut |_| true).unwrap();
    read(&out)
}

fn length(frames: &[(RgbaImage, u32)]) -> u32 {
    frames.iter().map(|f| f.1).sum()
}

#[test]
fn the_length_follows_the_video_the_cut_and_the_speed() {
    let dir = tempfile::tempdir().unwrap();
    let Some(src) = clip(dir.path(), "testsrc=size=160x120:rate=30", &["-t", "2"]) else {
        return;
    };
    for fps in [5, 10, 15] {
        let frames = convert(&src, WHOLE, GifOptions { fps, ..TEN });
        assert_eq!(length(&frames), 200, "{fps} fps");
        assert_eq!(frames[0].0.dimensions(), (160, 120));
    }
    let cut = VideoPart {
        start: 0.5,
        end: 1.5,
        speed: 1.0,
    };
    assert_eq!(length(&convert(&src, cut, TEN)), 100);
    let fast = VideoPart { speed: 2.0, ..cut };
    assert_eq!(length(&convert(&src, fast, TEN)), 50);
    let slow = VideoPart { speed: 0.5, ..cut };
    assert_eq!(length(&convert(&src, slow, TEN)), 200);
}

/// White, black from second 1 on, white again from second 2 on.
const BLINK: &str = "color=white:size=64x48:rate=30:duration=3,drawbox=color=black:t=fill:enable='between(t,1,1.99)'";

#[test]
fn a_change_shows_when_it_does_in_the_video() {
    let dir = tempfile::tempdir().unwrap();
    let Some(src) = clip(dir.path(), BLINK, &["-t", "3"]) else {
        return;
    };
    let times = |part| -> Vec<(bool, u32)> {
        let gif = convert(&src, part, TEN);
        gif.iter()
            .map(|(img, cs)| (img.get_pixel(30, 20).0[0] > 128, *cs))
            .collect()
    };
    // a still picture is one frame that lasts
    assert_eq!(times(WHOLE), [(true, 100), (false, 100), (true, 100)]);
    let cut = VideoPart {
        start: 0.5,
        end: 2.5,
        speed: 1.0,
    };
    assert_eq!(times(cut), [(true, 50), (false, 100), (true, 50)]);
    let fast = VideoPart { speed: 2.0, ..cut };
    assert_eq!(times(fast), [(true, 30), (false, 50), (true, 20)]);
}

#[test]
fn a_variable_frame_rate_keeps_its_times() {
    let dir = tempfile::tempdir().unwrap();
    // only the frames where something changes are in the file, as in some screen recordings
    let filter = format!("{BLINK},select='eq(n,0)+eq(n,30)+eq(n,60)+eq(n,89)'");
    let Some(src) = clip(dir.path(), &filter, &["-t", "3", "-fps_mode", "vfr"]) else {
        return;
    };
    let cut = VideoPart {
        start: 0.5,
        end: 2.5,
        speed: 1.0,
    };
    let gif = convert(&src, cut, TEN);
    let delays: Vec<u32> = gif.iter().map(|f| f.1).collect();
    assert_eq!(delays, [50, 100, 50]);
    assert!(gif[0].0.get_pixel(30, 20).0[0] > 200, "white at the cut");
}

#[test]
fn text_keeps_its_ink_and_paper_and_a_small_mark_its_color() {
    let dir = tempfile::tempdir().unwrap();
    // a photo-like half with thousands of colors, next to a page of thin black lines with one small red mark
    let filter =
        "gradients=size=640x360:rate=10:c0=blue:c1=orange:x0=0:y0=0:x1=640:y1=360,format=rgb24";
    let Some(src) = clip(dir.path(), filter, &["-t", "0.5"]) else {
        return;
    };
    let out = dir.path().join("page.gif");
    let mut page = |_: usize, mut img: RgbaImage| {
        for (x, y, p) in img.enumerate_pixels_mut() {
            if x >= 320 {
                p.0 = match (x, y) {
                    (600..606, 300..306) => [220, 20, 30, 255],
                    _ if x % 5 == 0 => [20, 20, 20, 255],
                    _ => [255, 255, 255, 255],
                };
            }
        }
        Ok(img)
    };
    video_to_gif(&src, &out, WHOLE, TEN, &mut page, &mut |_| true).unwrap();
    for (img, _) in read(&out) {
        assert_eq!(img.get_pixel(401, 100).0[..3], [255, 255, 255]);
        assert_eq!(img.get_pixel(400, 100).0[..3], [20, 20, 20]);
        let red = img.get_pixel(602, 302).0;
        assert!(
            red[0].abs_diff(220) < 16 && red[1] < 40 && red[2] < 50,
            "{red:?}"
        );
    }
}

#[test]
fn the_width_shrinks_and_never_grows() {
    let dir = tempfile::tempdir().unwrap();
    let Some(src) = clip(dir.path(), "testsrc=size=320x240:rate=10", &["-t", "0.5"]) else {
        return;
    };
    let of = |max_width| {
        convert(&src, WHOLE, GifOptions { max_width, ..TEN })[0]
            .0
            .dimensions()
    };
    assert_eq!(of(101), (101, 76));
    assert_eq!(of(4000), (320, 240));
}

#[test]
fn loops_only_when_asked() {
    let dir = tempfile::tempdir().unwrap();
    let Some(src) = clip(dir.path(), "testsrc=size=64x48:rate=10", &["-t", "0.5"]) else {
        return;
    };
    let out = dir.path().join("a.gif");
    for repeat in [true, false] {
        let options = GifOptions { repeat, ..TEN };
        video_to_gif(&src, &out, WHOLE, options, &mut |_, i| Ok(i), &mut |_| true).unwrap();
        let bytes = std::fs::read(&out).unwrap();
        assert_eq!(bytes.windows(8).any(|w| w == b"NETSCAPE"), repeat);
    }
}

#[test]
fn a_cancel_leaves_nothing_behind() {
    let dir = tempfile::tempdir().unwrap();
    let Some(src) = clip(dir.path(), "testsrc=size=64x48:rate=10", &["-t", "1"]) else {
        return;
    };
    let out = dir.path().join("a.gif");
    let mut calls = 0;
    let res = video_to_gif(&src, &out, WHOLE, TEN, &mut |_, i| Ok(i), &mut |_| {
        calls += 1;
        calls < 4
    });
    assert!(res.unwrap_err().to_string().contains("cancelled"));
    let left: Vec<_> = std::fs::read_dir(dir.path())
        .unwrap()
        .map(|e| e.unwrap().file_name())
        .collect();
    assert_eq!(left, ["clip.mp4"]);
}

#[test]
fn the_estimate_is_exact_for_a_short_gif_and_near_for_a_long_one() {
    let dir = tempfile::tempdir().unwrap();
    let Some(src) = clip(dir.path(), "testsrc2=size=160x120:rate=15", &["-t", "15"]) else {
        return;
    };
    let out = dir.path().join("a.gif");
    for (end, slack) in [(2.0, 0.0), (15.0, 0.3)] {
        let part = VideoPart { end, ..WHOLE };
        video_to_gif(&src, &out, part, TEN, &mut |_, i| Ok(i), &mut |_| true).unwrap();
        let real = std::fs::metadata(&out).unwrap().len() as f64;
        let guess = estimate_video_gif(&src, part, TEN, &mut |_, i| Ok(i)).unwrap() as f64;
        assert!(
            (guess - real).abs() <= real * slack,
            "{end} s: {guess} for {real}"
        );
    }
}
