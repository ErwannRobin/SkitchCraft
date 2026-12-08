//! Headless benchmark for the Phase 0 engine. See docs/phase0/validation-plan.md
//!
//! Usage: `sc-bench [--quick] [--input <file|dir>] [--out-dir <dir>] [--markdown <file>] [--json <file>]`

mod synth;

use rayon::prelude::*;
use sc_engine::{DecodeOptions, Pyramid, TILE_SIZE, decode_file, thumbnail};
use serde::Serialize;
use std::fmt::Write as _;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

#[derive(Default)]
struct Args {
    quick: bool,
    input: Option<PathBuf>,
    out_dir: Option<PathBuf>,
    markdown: Option<PathBuf>,
    json: Option<PathBuf>,
}

fn parse_args() -> Result<Args, String> {
    let mut a = Args::default();
    let mut it = std::env::args().skip(1);
    while let Some(arg) = it.next() {
        let mut val = |name: &str| {
            it.next()
                .map(PathBuf::from)
                .ok_or_else(|| format!("{name} needs a value"))
        };
        match arg.as_str() {
            "--quick" => a.quick = true,
            "--input" => a.input = Some(val("--input")?),
            "--out-dir" => a.out_dir = Some(val("--out-dir")?),
            "--markdown" => a.markdown = Some(val("--markdown")?),
            "--json" => a.json = Some(val("--json")?),
            "-h" | "--help" => {
                return Err("usage: sc-bench [--quick] [--input <file|dir>] [--out-dir <dir>] [--markdown <file>] [--json <file>]".into());
            }
            other => return Err(format!("unknown argument {other}")),
        }
    }
    Ok(a)
}

#[derive(Serialize)]
struct Header {
    os: String,
    arch: String,
    logical_cpus: usize,
    commit: Option<String>,
    mode: String,
}

#[derive(Serialize, Default)]
struct ImageResult {
    name: String,
    width: u32,
    height: u32,
    file_mb: f64,
    decode_ms: f64,
    orient_ms: f64,
    color_ms: f64,
    pyramid_ms: f64,
    total_ms: f64,
    first_tile_coarse_ms: f64,
    first_tile_center_ms: f64,
    memory_ratio: f64,
    rss_before_mb: f64,
    rss_after_mb: f64,
    rss_peak_mb: f64,
    icc: Option<String>,
    levels: usize,
    error: Option<String>,
}

#[derive(Serialize)]
struct FolderResult {
    name: String,
    images: usize,
    failed: usize,
    workers: usize,
    total_ms: f64,
    mean_ms: f64,
    p95_ms: f64,
}

#[derive(Serialize)]
struct Report {
    header: Header,
    images: Vec<ImageResult>,
    folders: Vec<FolderResult>,
}

fn rss_bytes() -> u64 {
    memory_stats::memory_stats().map_or(0, |m| m.physical_mem as u64)
}

fn mb(b: u64) -> f64 {
    b as f64 / (1024.0 * 1024.0)
}

/// Polls process RSS in the background to catch the peak during a measurement.
struct PeakSampler {
    peak: Arc<AtomicU64>,
    stop: Arc<std::sync::atomic::AtomicBool>,
    handle: Option<std::thread::JoinHandle<()>>,
}

impl PeakSampler {
    fn start() -> Self {
        let peak = Arc::new(AtomicU64::new(rss_bytes()));
        let stop = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let (p, s) = (peak.clone(), stop.clone());
        let handle = std::thread::spawn(move || {
            while !s.load(Ordering::Relaxed) {
                p.fetch_max(rss_bytes(), Ordering::Relaxed);
                std::thread::sleep(Duration::from_millis(5));
            }
        });
        Self {
            peak,
            stop,
            handle: Some(handle),
        }
    }
    fn finish(mut self) -> u64 {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(h) = self.handle.take() {
            let _ = h.join();
        }
        self.peak.fetch_max(rss_bytes(), Ordering::Relaxed);
        self.peak.load(Ordering::Relaxed)
    }
}

fn ms(t: Instant) -> f64 {
    t.elapsed().as_secs_f64() * 1000.0
}

fn bench_image(path: &Path) -> ImageResult {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let mut r = ImageResult {
        name,
        file_mb: std::fs::metadata(path).map_or(0.0, |m| mb(m.len())),
        rss_before_mb: mb(rss_bytes()),
        ..ImageResult::default()
    };
    let sampler = PeakSampler::start();
    let started = Instant::now();
    match decode_file(path, &DecodeOptions::default()) {
        Err(e) => r.error = Some(e.to_string()),
        Ok((raster, info, t)) => {
            let (w, h) = (raster.width, raster.height);
            r.width = w;
            r.height = h;
            r.icc = info.icc_profile;
            r.decode_ms = t.decode_ms;
            r.orient_ms = t.orient_ms;
            r.color_ms = t.color_ms;
            let tp = Instant::now();
            let pyramid = Pyramid::build(raster);
            r.pyramid_ms = ms(tp);
            r.total_ms = ms(started);
            r.levels = pyramid.levels().len();
            r.memory_ratio = pyramid.memory_bytes() as f64 / (f64::from(w) * f64::from(h) * 4.0);
            r.rss_after_mb = mb(rss_bytes());
            let top = pyramid.levels().len() - 1;
            let tt = Instant::now();
            let coarse = pyramid.tile_rgba(top, 0, 0);
            r.first_tile_coarse_ms = ms(tt);
            let l0 = pyramid.levels()[0];
            let tt = Instant::now();
            let centre = pyramid.tile_rgba(0, l0.cols / 2, l0.rows / 2);
            r.first_tile_center_ms = ms(tt);
            if coarse.is_none() || centre.is_none() {
                r.error = Some("tile read failed".into());
            }
            drop(pyramid);
        }
    }
    r.rss_peak_mb = mb(sampler.finish());
    r
}

fn bench_folder(name: &str, files: &[PathBuf]) -> FolderResult {
    let workers = 4;
    let pool = rayon::ThreadPoolBuilder::new().num_threads(workers).build();
    let started = Instant::now();
    let work = |files: &[PathBuf]| -> Vec<Option<f64>> {
        files
            .par_iter()
            .map(|f| {
                let t = Instant::now();
                thumbnail(f, 256).ok().map(|_| ms(t))
            })
            .collect()
    };
    let times = match &pool {
        Ok(p) => p.install(|| work(files)),
        Err(_) => work(files),
    };
    let total_ms = ms(started);
    let mut ok: Vec<f64> = times.iter().flatten().copied().collect();
    ok.sort_by(|a, b| a.total_cmp(b));
    let mean_ms = if ok.is_empty() {
        0.0
    } else {
        ok.iter().sum::<f64>() / ok.len() as f64
    };
    let p95_ms = if ok.is_empty() {
        0.0
    } else {
        ok[((ok.len() as f64 * 0.95).ceil() as usize).clamp(1, ok.len()) - 1]
    };
    FolderResult {
        name: name.to_string(),
        images: files.len(),
        failed: files.len() - ok.len(),
        workers,
        total_ms,
        mean_ms,
        p95_ms,
    }
}

fn is_image(p: &Path) -> bool {
    p.extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .is_some_and(|e| {
            matches!(
                e.as_str(),
                "jpg" | "jpeg" | "png" | "webp" | "gif" | "bmp" | "tif" | "tiff"
            )
        })
}

fn list_images(dir: &Path) -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_file() && is_image(p))
        .collect();
    v.sort();
    v
}

fn git_commit() -> Option<String> {
    let out = std::process::Command::new("git")
        .args(["rev-parse", "--short", "HEAD"])
        .output()
        .ok()?;
    out.status
        .success()
        .then(|| String::from_utf8_lossy(&out.stdout).trim().to_string())
        .filter(|s| !s.is_empty())
}

fn markdown(r: &Report) -> String {
    let h = &r.header;
    let mut s = String::new();
    let _ = writeln!(s, "## sc-bench ({})\n", h.mode);
    let _ = writeln!(
        s,
        "- OS: {} / {}\n- Logical CPUs: {}\n- Commit: {}\n",
        h.os,
        h.arch,
        h.logical_cpus,
        h.commit.as_deref().unwrap_or("unknown")
    );
    let _ = writeln!(
        s,
        "| Image | Size (px) | File MB | Decode ms | Orient ms | Color ms | Pyramid ms | Total ms | Tile coarse ms | Tile centre ms | Mem ratio | RSS before MB | RSS after MB | RSS peak MB |"
    );
    let _ = writeln!(
        s,
        "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|"
    );
    for i in &r.images {
        if let Some(e) = &i.error {
            let _ = writeln!(s, "| {} | error: {} | | | | | | | | | | | | |", i.name, e);
            continue;
        }
        let _ = writeln!(
            s,
            "| {} | {}x{} | {:.1} | {:.0} | {:.0} | {:.0} | {:.0} | {:.0} | {:.3} | {:.3} | {:.2} | {:.0} | {:.0} | {:.0} |",
            i.name,
            i.width,
            i.height,
            i.file_mb,
            i.decode_ms,
            i.orient_ms,
            i.color_ms,
            i.pyramid_ms,
            i.total_ms,
            i.first_tile_coarse_ms,
            i.first_tile_center_ms,
            i.memory_ratio,
            i.rss_before_mb,
            i.rss_after_mb,
            i.rss_peak_mb
        );
    }
    if !r.folders.is_empty() {
        let _ = writeln!(
            s,
            "\n| Folder thumbnails ({} px) | Images | Failed | Workers | Total ms | Mean ms | p95 ms |",
            256
        );
        let _ = writeln!(s, "|---|---:|---:|---:|---:|---:|---:|");
        for f in &r.folders {
            let _ = writeln!(
                s,
                "| {} | {} | {} | {} | {:.0} | {:.1} | {:.1} |",
                f.name, f.images, f.failed, f.workers, f.total_ms, f.mean_ms, f.p95_ms
            );
        }
    }
    let _ = writeln!(
        s,
        "\nTile size {TILE_SIZE}; Mem ratio = pyramid bytes / (w*h*4)."
    );
    s
}

fn run() -> Result<(), String> {
    let args = parse_args()?;
    let out_dir = args
        .out_dir
        .clone()
        .unwrap_or_else(|| PathBuf::from("target/sc-bench"));
    let mut images = Vec::new();
    let mut folders = Vec::new();

    let (image_files, folder_sets): (Vec<PathBuf>, Vec<(String, Vec<PathBuf>)>) = match &args.input
    {
        Some(p) if p.is_dir() => {
            let files = list_images(p);
            (files.clone(), vec![(p.display().to_string(), files)])
        }
        Some(p) => (vec![p.clone()], Vec::new()),
        None => {
            let set = synth::ensure(&out_dir, args.quick)?;
            (
                set.images,
                vec![("synthetic folder".to_string(), set.folder)],
            )
        }
    };
    if image_files.is_empty() {
        return Err("no images to benchmark".into());
    }
    for f in &image_files {
        eprintln!("bench {}", f.display());
        images.push(bench_image(f));
    }
    for (name, files) in &folder_sets {
        eprintln!("thumbnails: {name} ({} files)", files.len());
        folders.push(bench_folder(name, files));
    }

    let report = Report {
        header: Header {
            os: std::env::consts::OS.to_string(),
            arch: std::env::consts::ARCH.to_string(),
            logical_cpus: std::thread::available_parallelism().map_or(1, |n| n.get()),
            commit: git_commit(),
            mode: if args.quick { "quick" } else { "full" }.to_string(),
        },
        images,
        folders,
    };
    let md = markdown(&report);
    print!("{md}");
    if let Some(p) = &args.markdown {
        std::fs::write(p, &md).map_err(|e| format!("write {}: {e}", p.display()))?;
    }
    if let Some(p) = &args.json {
        let j = serde_json::to_string_pretty(&report).map_err(|e| e.to_string())?;
        std::fs::write(p, j).map_err(|e| format!("write {}: {e}", p.display()))?;
    }
    Ok(())
}

fn main() {
    if let Err(e) = run() {
        eprintln!("sc-bench: {e}");
        std::process::exit(1);
    }
}
