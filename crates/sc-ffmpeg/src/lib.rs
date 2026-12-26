//! The `ffmpeg` program: where it is, how to start it, and which H.264 encoder it has.
//!
//! The Windows installer ships a small `ffmpeg.exe` next to the app (decision D25, scripts/release/ffmpeg-windows.sh).
//! An ffmpeg installed on the computer comes first: it usually has more formats, and the user can replace ours.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Mutex, OnceLock};

const EXE: &str = if cfg!(windows) {
    "ffmpeg.exe"
} else {
    "ffmpeg"
};

/// The winget package that provides ffmpeg on Windows.
pub const WINGET_PACKAGE: &str = "Gyan.FFmpeg";

/// The ffmpeg to use: the installed one, else the one shipped with the app.
pub fn find() -> Option<PathBuf> {
    find_installed().or_else(bundled)
}

/// The ffmpeg installed on the computer: on `PATH`, in the usual package manager folders (apps started from the Dock
/// or Start menu get a short PATH), or where winget puts it (a PATH change made by winget only reaches processes
/// started after it).
pub fn find_installed() -> Option<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    dirs.extend(
        [
            "/opt/homebrew/bin",
            "/usr/local/bin",
            "/usr/bin",
            "/opt/local/bin",
        ]
        .map(PathBuf::from),
    );
    if let Some(local) = std::env::var_os("LOCALAPPDATA").map(PathBuf::from) {
        dirs.extend(winget_dirs(&local));
    }
    dirs.into_iter().map(|d| d.join(EXE)).find(|p| p.is_file())
}

/// The ffmpeg shipped with the app, in the folder of its executable (Windows only).
fn bundled() -> Option<PathBuf> {
    if !cfg!(windows) {
        return None;
    }
    Some(std::env::current_exe().ok()?.with_file_name(EXE)).filter(|p| p.is_file())
}

/// Where winget puts ffmpeg under `%LOCALAPPDATA%`: the `Links` folder, and the package's own
/// `Packages/Gyan.FFmpeg_<source>/ffmpeg-<version>-full_build/bin` folder.
fn winget_dirs(local_app_data: &Path) -> Vec<PathBuf> {
    let winget = local_app_data.join("Microsoft").join("WinGet");
    let mut dirs = vec![winget.join("Links")];
    if let Ok(pkgs) = std::fs::read_dir(winget.join("Packages")) {
        for pkg in pkgs.flatten() {
            if !pkg
                .file_name()
                .to_string_lossy()
                .starts_with(WINGET_PACKAGE)
            {
                continue;
            }
            if let Ok(builds) = std::fs::read_dir(pkg.path()) {
                dirs.extend(builds.flatten().map(|b| b.path().join("bin")));
            }
        }
    }
    dirs
}

/// A command that runs `bin` without opening a console window (Windows).
pub fn command(bin: &Path) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new(bin);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// An H.264 encoder of ffmpeg, or the closest there is. Not every build has libx264: it makes ffmpeg GPL.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Encoder {
    X264,
    /// Windows' own encoder (Media Foundation).
    MediaFoundation,
    /// The Mac's own encoder.
    VideoToolbox,
    OpenH264,
    /// MPEG-4 part 2, not H.264: always built in, plays almost everywhere.
    Mpeg4,
}

impl Encoder {
    /// The encoders, best first, with their ffmpeg names.
    const ALL: [(Encoder, &'static str); 5] = [
        (Encoder::X264, "libx264"),
        (Encoder::MediaFoundation, "h264_mf"),
        (Encoder::VideoToolbox, "h264_videotoolbox"),
        (Encoder::OpenH264, "libopenh264"),
        (Encoder::Mpeg4, "mpeg4"),
    ];

    /// The best encoder of `bin` for frames of `size` pixels.
    pub fn pick(bin: &Path, size: (u32, u32)) -> Encoder {
        let out = command(bin)
            .args(["-hide_banner", "-encoders"])
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .output();
        match out {
            Ok(o) => pick_from(&String::from_utf8_lossy(&o.stdout), |e| {
                e != Encoder::MediaFoundation || encodes(bin, "h264_mf", size)
            }),
            Err(_) => Encoder::X264,
        }
    }

    /// The options of a video of `size` pixels at `fps`; `crf` is the quality of the encoders that take one
    /// (libx264), the others get a bit rate that fits the size.
    pub fn args(self, size: (u32, u32), fps: f64, crf: u8) -> Vec<String> {
        let name = Self::ALL
            .iter()
            .find(|e| e.0 == self)
            .map_or("mpeg4", |e| e.1);
        let mut a = vec!["-c:v".to_string(), name.to_string()];
        let mut add = |o: &str, v: String| a.extend([o.to_string(), v]);
        match self {
            Encoder::X264 => {
                add("-preset", "veryfast".into());
                add("-crf", crf.to_string());
            }
            Encoder::Mpeg4 => add("-q:v", "3".into()),
            _ => add("-b:v", bit_rate(size, fps).to_string()),
        }
        a
    }
}

/// Bits per second: 12 Mbit/s for 1920 × 1080 at 30 fps, in proportion for the others.
fn bit_rate(size: (u32, u32), fps: f64) -> u64 {
    let pixels = f64::from(size.0) * f64::from(size.1) * fps.clamp(10.0, 60.0);
    (pixels / (1920.0 * 1080.0 * 30.0) * 12e6).clamp(2e6, 50e6) as u64
}

/// The first encoder that `ffmpeg -encoders` lists (the name is the second column) and that `works`.
fn pick_from(encoders: &str, works: impl Fn(Encoder) -> bool) -> Encoder {
    let has = |name: &str| {
        encoders
            .lines()
            .any(|l| l.split_whitespace().nth(1) == Some(name))
    };
    Encoder::ALL
        .into_iter()
        .find(|(e, name)| has(name) && works(*e))
        .map_or(Encoder::Mpeg4, |(e, _)| e)
}

/// Whether the encoder takes a frame of this size. Windows' own is missing on some editions (N, Server) and has a
/// smallest and a largest frame size, which only trying tells. Remembered for the run.
fn encodes(bin: &Path, encoder: &str, (w, h): (u32, u32)) -> bool {
    type Known = Mutex<HashMap<(PathBuf, u32, u32), bool>>;
    static KNOWN: OnceLock<Known> = OnceLock::new();
    let known = KNOWN.get_or_init(Mutex::default);
    let key = (bin.to_path_buf(), w, h);
    if let Some(ok) = known.lock().ok().and_then(|k| k.get(&key).copied()) {
        return ok;
    }
    let ok = command(bin)
        .args(["-nostdin", "-loglevel", "error", "-f", "lavfi", "-i"])
        .arg(format!("color=size={w}x{h}:rate=30"))
        .args(["-frames:v", "2", "-pix_fmt", "yuv420p", "-c:v", encoder])
        .args(["-b:v", "2M", "-f", "null", "-"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|s| s.success());
    if let Ok(mut k) = known.lock() {
        k.insert(key, ok);
    }
    ok
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encoder_falls_back() {
        let pick = |list: &str| pick_from(list, |_| true);
        let x264 = " V....D libx264              libx264 H.264 / AVC\n V....D h264_mf  H264 via MediaFoundation\n V....D mpeg4                MPEG-4 part 2";
        assert_eq!(pick(x264), Encoder::X264);
        let fedora = " V....D libopenh264          OpenH264 H.264\n V....D mpeg4                MPEG-4 part 2";
        assert_eq!(pick(fedora), Encoder::OpenH264);
        // a description mentioning libx264 is not the encoder
        assert_eq!(
            pick(" V....D h264_vaapi   H.264 (like libx264)"),
            Encoder::Mpeg4
        );
        let ours = " V....D h264_mf              H264 via MediaFoundation\n V....D mpeg4                MPEG-4 part 2";
        assert_eq!(pick(ours), Encoder::MediaFoundation);
        // a Windows without Media Foundation, or a size it does not take
        assert_eq!(
            pick_from(ours, |e| e != Encoder::MediaFoundation),
            Encoder::Mpeg4
        );
    }

    #[test]
    fn options_per_encoder() {
        let hd = (1920, 1080);
        assert_eq!(
            Encoder::X264.args(hd, 30.0, 20).join(" "),
            "-c:v libx264 -preset veryfast -crf 20"
        );
        assert_eq!(
            Encoder::MediaFoundation.args(hd, 30.0, 20).join(" "),
            "-c:v h264_mf -b:v 12000000"
        );
        assert_eq!(bit_rate((64, 64), 30.0), 2_000_000);
        assert_eq!(bit_rate((7680, 4320), 60.0), 50_000_000);
    }

    #[test]
    fn winget_package_folder_is_searched() {
        let local = tempfile::tempdir().unwrap();
        let bin = local.path().join("Microsoft/WinGet/Packages/Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe/ffmpeg-8.0-full_build/bin");
        std::fs::create_dir_all(&bin).unwrap();
        std::fs::create_dir_all(
            local
                .path()
                .join("Microsoft/WinGet/Packages/Other.Tool_x/v1"),
        )
        .unwrap();
        let dirs = winget_dirs(local.path());
        assert!(dirs.contains(&local.path().join("Microsoft/WinGet/Links")));
        assert!(dirs.contains(&bin));
        assert_eq!(dirs.len(), 2);
    }
}
