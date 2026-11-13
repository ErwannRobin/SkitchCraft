//! Timings of every edit operation on synthetic images.
//!
//! `cargo run --release -p sc-edit --example edit_bench [-- --png <dir>]`
//! With `--png`, a few downscaled results are written for visual inspection.

use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::time::Instant;

use image::{Rgba, RgbaImage};
use sc_edit::{EditOp, FlipAxis, Point, Progress, RemoveBackgroundMethod, apply, detect_document};

const BIG: u64 = 1 << 32;

/// Smooth gradients, texture, a few discs and a stripe band: enough structure for PatchMatch.
fn photo(w: u32, h: u32) -> RgbaImage {
    RgbaImage::from_fn(w, h, |x, y| {
        let (fx, fy) = (x as f32 / w as f32, y as f32 / h as f32);
        let noise = ((x.wrapping_mul(73856093) ^ y.wrapping_mul(19349663)) % 23) as f32;
        let wave = (fx * 40.0).sin() * (fy * 30.0).cos() * 18.0;
        let mut c = [
            90.0 + 100.0 * fx + wave + noise,
            140.0 + 60.0 * fy + wave + noise,
            200.0 - 90.0 * fx + noise,
        ];
        let (dx, dy) = (fx - 0.5, fy - 0.45);
        if dx * dx + dy * dy < 0.04 {
            c = [200.0 + noise, 60.0 + wave, 50.0];
        }
        if (0.7..0.76).contains(&fy) {
            c = [235.0, 235.0, 220.0 + noise];
        }
        Rgba([c[0] as u8, c[1] as u8, c[2] as u8, 255])
    })
}

fn time<T>(label: &str, size: &str, f: impl FnOnce() -> T) -> T {
    let start = Instant::now();
    let out = f();
    println!(
        "| {label} | {size} | {:.0} ms |",
        start.elapsed().as_secs_f64() * 1000.0
    );
    out
}

fn run(img: &RgbaImage, op: &EditOp) -> RgbaImage {
    let cancel = AtomicBool::new(false);
    let report = |_: f32, _: &str| {};
    let progress = Progress {
        report: &report,
        cancel: &cancel,
    };
    apply(img, op, BIG, &progress).expect("edit succeeds").image
}

fn save(dir: &Option<PathBuf>, name: &str, img: &RgbaImage) {
    let Some(dir) = dir else { return };
    let long = img.width().max(img.height());
    let small = if long > 1600 {
        let s = 1600.0 / long as f32;
        image::imageops::resize(
            img,
            (img.width() as f32 * s) as u32,
            (img.height() as f32 * s) as u32,
            image::imageops::FilterType::Triangle,
        )
    } else {
        img.clone()
    };
    small
        .save(dir.join(format!("{name}.png")))
        .expect("write png");
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let png_dir = args
        .iter()
        .position(|a| a == "--png")
        .map(|i| PathBuf::from(&args[i + 1]));
    if let Some(d) = &png_dir {
        std::fs::create_dir_all(d).expect("create output dir");
    }
    println!("| Operation | Input | Time |\n|---|---|---|");

    let mp12 = photo(4000, 3000);
    let mp100 = RgbaImage::from_fn(10000, 10000, |x, y| {
        Rgba([(x >> 5) as u8, (y >> 5) as u8, (x ^ y) as u8, 255])
    });
    time("rotate 90", "100 MP", || {
        run(&mp100, &EditOp::Rotate { quarter_turns: 1 })
    });
    time("rotate 180", "100 MP", || {
        run(&mp100, &EditOp::Rotate { quarter_turns: 2 })
    });
    time("flip horizontal", "100 MP", || {
        run(
            &mp100,
            &EditOp::Flip {
                axis: FlipAxis::Horizontal,
            },
        )
    });
    time("flip vertical", "100 MP", || {
        run(
            &mp100,
            &EditOp::Flip {
                axis: FlipAxis::Vertical,
            },
        )
    });
    time("detect_document", "100 MP", || detect_document(&mp100));
    drop(mp100);

    let up = time("upscale x2", "12 MP", || {
        run(&mp12, &EditOp::Upscale { factor: 2 })
    });
    save(&png_dir, "upscale2", &up);
    drop(up);
    let margin = |w: u32, h: u32| EditOp::Extend {
        left: w / 4,
        top: h / 4,
        right: w / 4,
        bottom: h / 4,
    };
    let ext = time("extend 25% margins", "12 MP", || {
        run(&mp12, &margin(4000, 3000))
    });
    save(&png_dir, "extend12mp", &ext);
    drop(ext);
    let small = photo(800, 600);
    let ext = time("extend 25% margins", "0.5 MP", || {
        run(&small, &margin(800, 600))
    });
    save(&png_dir, "extend_small", &ext);
    let ext = run(
        &small,
        &EditOp::Extend {
            left: 0,
            top: 0,
            right: 1600,
            bottom: 0,
        },
    );
    save(&png_dir, "extend_right_2x", &ext);

    let quad = [
        Point { x: 300.0, y: 200.0 },
        Point {
            x: 3700.0,
            y: 350.0,
        },
        Point {
            x: 3600.0,
            y: 2800.0,
        },
        Point {
            x: 400.0,
            y: 2700.0,
        },
    ];
    let warped = time("perspective", "12 MP", || {
        run(&mp12, &EditOp::Perspective { quad })
    });
    save(&png_dir, "perspective", &warped);

    let logo = RgbaImage::from_fn(4000, 3000, |x, y| {
        let inside = (1200..2800).contains(&x) && (900..2100).contains(&y);
        let noise = (x.wrapping_mul(2654435761) ^ y.wrapping_mul(40503)) % 5;
        if inside {
            Rgba([30, 40, 50 + noise as u8, 255])
        } else {
            Rgba([250 - noise as u8, 250, 250, 255])
        }
    });
    let cut = time("removeBackground flat", "12 MP", || {
        run(
            &logo,
            &EditOp::RemoveBackground {
                method: RemoveBackgroundMethod::Flat,
            },
        )
    });
    save(&png_dir, "flat", &cut);
    time("removeBackground auto", "12 MP", || {
        run(
            &logo,
            &EditOp::RemoveBackground {
                method: RemoveBackgroundMethod::Auto,
            },
        )
    });

    let eyes = vec![sc_edit::RedEye {
        x: 2000.0,
        y: 1500.0,
        radius: 60.0,
    }];
    time("redEye (1 circle)", "12 MP", || {
        run(&mp12, &EditOp::RedEye { eyes })
    });
    let sheet = RgbaImage::from_fn(4000, 3000, |x, y| {
        let on = (500..3400).contains(&x) && (400..2600).contains(&y) && x + y / 4 > 900;
        if on {
            Rgba([230, 228, 220, 255])
        } else {
            Rgba([60, 64, 70, 255])
        }
    });
    let found = time("detect_document (sheet)", "12 MP", || {
        detect_document(&sheet)
    });
    println!(
        "\ndetect_document found: {:?}",
        found.map(|(q, c)| (q[0], q[2], c))
    );
    time("detect_document", "1 MP", || {
        detect_document(&photo(1200, 800))
    });
}
