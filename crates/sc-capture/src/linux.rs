//! Linux: the desktop's own screenshot tool, found on `PATH`, writing a PNG into a private temp folder.
//!
//! Wayland: `spectacle` (KDE), `gnome-screenshot` (GNOME), `grim` + `slurp` (wlroots: Sway, Hyprland…).
//! X11: `maim`, `scrot`, `spectacle`, `gnome-screenshot`, `import` (ImageMagick).
//! X11-only tools are skipped on Wayland, where they would only see XWayland windows.
//!
//! In the Flatpak the tools are the host's: they are found and started with `flatpak-spawn --host` (the manifest,
//! packaging/flatpak, lets the app talk to `org.freedesktop.Flatpak`), and write into the app's cache folder, which
//! the host sees at the same path.

use std::collections::HashSet;
use std::ffi::OsString;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use image::RgbaImage;

use crate::util::wait_child;
use crate::{CaptureError, CaptureMode};

const POLL: Duration = Duration::from_millis(50);

/// The display server of the session.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Session {
    Wayland,
    X11,
}

/// A screenshot tool and how it is driven.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Tool {
    Spectacle,
    GnomeScreenshot,
    Grim,
    Maim,
    Scrot,
    Import,
}

impl Tool {
    /// Executable name.
    pub(crate) fn exe(self) -> &'static str {
        match self {
            Tool::Spectacle => "spectacle",
            Tool::GnomeScreenshot => "gnome-screenshot",
            Tool::Grim => "grim",
            Tool::Maim => "maim",
            Tool::Scrot => "scrot",
            Tool::Import => "import",
        }
    }

    /// Other executables the tool needs for `mode`.
    fn helpers(self, mode: CaptureMode) -> &'static [&'static str] {
        match (self, mode) {
            (Tool::Grim, CaptureMode::Region) => &["slurp"],
            _ => &[],
        }
    }

    fn supports(self, mode: CaptureMode) -> bool {
        !matches!((self, mode), (Tool::Grim, CaptureMode::Window))
    }

    /// Arguments for a one-step capture into `out`. `None` for grim regions (two steps, see `capture`).
    pub(crate) fn args(self, mode: CaptureMode, out: &Path) -> Option<Vec<OsString>> {
        use CaptureMode::*;
        let flags: &[&str] = match (self, mode) {
            // background, no notification, monitor under the cursor / active window / region picker
            (Tool::Spectacle, Screen) => &["-b", "-n", "-m", "-o"],
            (Tool::Spectacle, Window) => &["-b", "-n", "-a", "-o"],
            (Tool::Spectacle, Region) => &["-b", "-n", "-r", "-o"],
            (Tool::GnomeScreenshot, Screen) => &["-f"],
            (Tool::GnomeScreenshot, Window) => &["-w", "-f"],
            (Tool::GnomeScreenshot, Region) => &["-a", "-f"],
            (Tool::Grim, Screen) => &[],
            (Tool::Grim, _) => return None,
            (Tool::Maim, Screen) => &[],
            // click a window or drag a rectangle
            (Tool::Maim, Window | Region) => &["-s"],
            (Tool::Scrot, Screen) => &[],
            (Tool::Scrot, Window | Region) => &["-s"],
            (Tool::Import, Screen) => &["-window", "root"],
            (Tool::Import, Window | Region) => &[],
        };
        let mut a: Vec<OsString> = flags.iter().map(OsString::from).collect();
        a.push(out.as_os_str().to_owned());
        Some(a)
    }
}

/// Tools in order of preference for this session and desktop (`XDG_CURRENT_DESKTOP`).
pub(crate) fn preference(session: Session, desktop: &str) -> Vec<Tool> {
    let desktop = desktop.to_ascii_lowercase();
    let mut native = vec![Tool::Spectacle, Tool::GnomeScreenshot];
    if desktop.contains("gnome") || desktop.contains("unity") || desktop.contains("cinnamon") {
        native.reverse();
    }
    match session {
        Session::Wayland => [native, vec![Tool::Grim]].concat(),
        Session::X11 => [vec![Tool::Maim, Tool::Scrot], native, vec![Tool::Import]].concat(),
    }
}

/// The first tool in `order` that supports `mode` and whose executables exist.
pub(crate) fn pick(order: &[Tool], mode: CaptureMode, has: &impl Fn(&str) -> bool) -> Option<Tool> {
    order
        .iter()
        .copied()
        .find(|t| t.supports(mode) && has(t.exe()) && t.helpers(mode).iter().all(|h| has(h)))
}

pub(crate) fn session() -> Session {
    let wayland = std::env::var_os("WAYLAND_DISPLAY").is_some_and(|v| !v.is_empty())
        || std::env::var("XDG_SESSION_TYPE").is_ok_and(|v| v.eq_ignore_ascii_case("wayland"));
    if wayland {
        Session::Wayland
    } else {
        Session::X11
    }
}

fn order() -> Vec<Tool> {
    let session = session();
    let mut tools = preference(
        session,
        &std::env::var("XDG_CURRENT_DESKTOP").unwrap_or_default(),
    );
    // grim needs the compositor's screen capture protocol (wlroots desktops); without it, it only fails
    if session == Session::Wayland && !crate::wayland::screen_capture() {
        tools.retain(|&t| t != Tool::Grim);
    }
    tools
}

/// Full path of an executable on `PATH`.
fn which(exe: &str) -> Option<PathBuf> {
    std::env::split_paths(&std::env::var_os("PATH")?)
        .map(|d| d.join(exe))
        .find(|p| p.is_file())
}

/// Every executable a tool may need, for the one lookup on the host.
const EXES: &[&str] = &[
    "spectacle",
    "gnome-screenshot",
    "grim",
    "slurp",
    "maim",
    "scrot",
    "import",
    // package managers, for the install command of `setup`
    "apt",
    "dnf",
    "pacman",
    "zypper",
];

/// Whether the app runs in a Flatpak sandbox.
fn in_flatpak() -> bool {
    Path::new("/.flatpak-info").exists()
}

/// The executables of [`EXES`] on the host's `PATH`, looked up once and again after [`forget_host_exes`] (a tool
/// installed while the app runs is found when the user checks again).
fn host_exes() -> Arc<HashSet<String>> {
    HOST_EXES
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get_or_insert_with(|| Arc::new(look_up_host_exes()))
        .clone()
}

static HOST_EXES: Mutex<Option<Arc<HashSet<String>>>> = Mutex::new(None);

/// Makes the next [`host_exes`] look on the host again.
fn forget_host_exes() {
    *HOST_EXES.lock().unwrap_or_else(|e| e.into_inner()) = None;
}

fn look_up_host_exes() -> HashSet<String> {
    let script = r#"for e; do command -v "$e" >/dev/null 2>&1 && echo "$e"; done"#;
    let (program, args) = command_line(true, "sh", &["-c".into(), script.into(), "sh".into()]);
    let out = Command::new(program)
        .args(args)
        .args(EXES)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output();
    match out {
        Ok(o) => String::from_utf8_lossy(&o.stdout)
            .lines()
            .map(str::to_owned)
            .collect(),
        Err(_) => HashSet::new(),
    }
}

fn has(exe: &str) -> bool {
    if in_flatpak() {
        host_exes().contains(exe)
    } else {
        which(exe).is_some()
    }
}

/// The program and arguments that run `exe` with `args`: on the host from a Flatpak, where `--watch-bus` ends the
/// host process when the app stops waiting for it (cancel).
pub(crate) fn command_line(
    flatpak: bool,
    exe: &str,
    args: &[OsString],
) -> (OsString, Vec<OsString>) {
    if flatpak {
        let mut a: Vec<OsString> = vec!["--host".into(), "--watch-bus".into(), exe.into()];
        a.extend(args.iter().cloned());
        ("flatpak-spawn".into(), a)
    } else {
        (exe.into(), args.to_vec())
    }
}

fn command(exe: &str, args: &[OsString]) -> Command {
    let (program, args) = command_line(in_flatpak(), exe, args);
    let mut c = Command::new(program);
    c.args(args);
    c
}

/// A private folder (0700) for the tool's PNG, removed with its contents. In the Flatpak it is in the app's cache
/// folder, which the host's tool sees at the same path; the sandbox's /tmp is its own.
fn capture_dir() -> std::io::Result<tempfile::TempDir> {
    let mut b = tempfile::Builder::new();
    b.prefix("sc-capture-");
    match std::env::var_os("XDG_CACHE_HOME").filter(|_| in_flatpak()) {
        Some(cache) => {
            std::fs::create_dir_all(&cache)?;
            b.tempdir_in(cache)
        }
        None => b.tempdir(),
    }
}

/// Modes with a usable tool, and the tool each one uses.
pub(crate) fn available() -> Vec<(CaptureMode, Tool)> {
    let order = order();
    [
        CaptureMode::Screen,
        CaptureMode::Window,
        CaptureMode::Region,
    ]
    .into_iter()
    .filter_map(|m| pick(&order, m, &has).map(|t| (m, t)))
    .collect()
}

/// The tools to suggest when none is found: the desktop's own, else the usual one for the session.
pub(crate) fn suggested(session: Session, desktop: &str) -> &'static [&'static str] {
    let desktop = desktop.to_ascii_lowercase();
    if desktop.contains("kde") {
        &["spectacle"]
    } else if desktop.contains("gnome") || desktop.contains("unity") || desktop.contains("cinnamon")
    {
        &["gnome-screenshot"]
    } else {
        match session {
            Session::Wayland => &["grim", "slurp"],
            Session::X11 => &["maim"],
        }
    }
}

/// What to install so that screenshots work (nothing when a tool is found). Looks on the host again from a Flatpak.
pub(crate) fn setup() -> crate::record::Setup {
    forget_host_exes();
    let mut s = crate::record::Setup {
        missing: Vec::new(),
        command: None,
        can_install: false,
        download_url: None,
        blocked: false,
    };
    if !available().is_empty() {
        return s;
    }
    let desktop = std::env::var("XDG_CURRENT_DESKTOP").unwrap_or_default();
    let tools = suggested(session(), &desktop);
    // grim would be the tool, but the compositor does not let apps capture the screen: nothing to install
    if tools.contains(&"grim") && !crate::wayland::screen_capture() {
        s.blocked = true;
        return s;
    }
    let missing: Vec<&str> = tools.iter().copied().filter(|e| !has(e)).collect();
    let manager = crate::record::MANAGERS.into_iter().find(|m| has(m));
    s.command = manager.and_then(|m| crate::record::install_command(m, &missing));
    s.missing = missing.into_iter().map(String::from).collect();
    s
}

pub(crate) fn capture(
    mode: CaptureMode,
    cancel: &AtomicBool,
) -> Result<Option<RgbaImage>, CaptureError> {
    let tool = pick(&order(), mode, &has).ok_or_else(|| {
        CaptureError::Unavailable(
            "no screenshot tool found (install spectacle, gnome-screenshot, grim and slurp, maim or scrot)"
                .into(),
        )
    })?;
    // Private directory (0700); the PNG inside is removed with the directory.
    let dir = capture_dir()
        .map_err(|e| CaptureError::Failed(format!("cannot create a temporary folder: {e}")))?;
    let out = dir.path().join("capture.png");
    let args = match tool.args(mode, &out) {
        Some(a) => a,
        None => {
            // grim region: slurp prints the dragged geometry, grim captures it.
            let Some(geometry) = slurp(false, cancel)? else {
                return Ok(None);
            };
            vec!["-g".into(), geometry.into(), out.as_os_str().to_owned()]
        }
    };
    let (ok, stderr) = run(tool.exe(), &args, cancel)?;
    read_output(mode, ok, &out, tool.exe(), &stderr)
}

fn spawn_error(exe: &str, e: std::io::Error) -> CaptureError {
    if e.kind() == std::io::ErrorKind::NotFound {
        CaptureError::Unavailable(format!("{exe} is missing"))
    } else {
        CaptureError::Failed(format!("cannot start {exe}: {e}"))
    }
}

/// Runs the tool; whether it succeeded, and what it wrote on stderr (the reason it failed).
fn run(exe: &str, args: &[OsString], cancel: &AtomicBool) -> Result<(bool, String), CaptureError> {
    let mut child = command(exe, args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| spawn_error(exe, e))?;
    // read while it runs: a tool that writes more than the pipe holds would block
    let mut err_pipe = child.stderr.take();
    let reader = std::thread::spawn(move || {
        let mut text = String::new();
        if let Some(p) = err_pipe.as_mut() {
            let _ = p.read_to_string(&mut text);
        }
        text
    });
    let ok = wait_child(&mut child, cancel, POLL)?;
    Ok((ok, reader.join().unwrap_or_default()))
}

/// Lets the user drag a region (or, with `output`, click a screen); `None` when they pressed Esc.
pub(crate) fn slurp(output: bool, cancel: &AtomicBool) -> Result<Option<String>, CaptureError> {
    let args: &[OsString] = if output { &["-o".into()] } else { &[] };
    let mut child = command("slurp", args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| spawn_error("slurp", e))?;
    let ok = wait_child(&mut child, cancel, POLL)?;
    let mut text = String::new();
    if let Some(mut out) = child.stdout.take() {
        let _ = out.read_to_string(&mut text);
    }
    Ok(parse_geometry(ok, &text))
}

/// slurp's `X,Y WxH` line, or `None` when it was cancelled.
pub(crate) fn parse_geometry(exited_ok: bool, stdout: &str) -> Option<String> {
    let g = stdout.trim();
    (exited_ok && !g.is_empty()).then(|| g.to_owned())
}

/// A missing or empty file after an interactive run means the user cancelled.
fn read_output(
    mode: CaptureMode,
    exited_ok: bool,
    out: &Path,
    exe: &str,
    stderr: &str,
) -> Result<Option<RgbaImage>, CaptureError> {
    let has_file = std::fs::metadata(out).is_ok_and(|m| m.len() > 0);
    if !has_file {
        // the tool's last words, e.g. grim's "compositor doesn't support the screen capture protocol"
        let why = stderr.lines().map(str::trim).rfind(|l| !l.is_empty());
        return if mode == CaptureMode::Screen {
            Err(CaptureError::Failed(match (exited_ok, why) {
                (true, _) => format!("{exe} produced no image"),
                (false, Some(why)) => format!("{exe} failed: {why}"),
                (false, None) => format!("{exe} failed"),
            }))
        } else {
            Ok(None)
        };
    }
    let img = image::open(out)
        .map_err(|e| CaptureError::Failed(format!("cannot read the capture: {e}")))?;
    Ok(Some(img.into_rgba8()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(v: Option<Vec<OsString>>) -> Vec<String> {
        v.unwrap()
            .iter()
            .map(|o| o.to_string_lossy().into_owned())
            .collect()
    }

    #[test]
    fn suggests_the_desktops_tool() {
        assert_eq!(suggested(Session::Wayland, "KDE"), ["spectacle"]);
        assert_eq!(
            suggested(Session::X11, "ubuntu:GNOME"),
            ["gnome-screenshot"]
        );
        assert_eq!(suggested(Session::Wayland, "sway"), ["grim", "slurp"]);
        assert_eq!(suggested(Session::X11, ""), ["maim"]);
    }

    #[test]
    fn args_per_tool() {
        let out = Path::new("/tmp/c.png");
        assert_eq!(
            s(Tool::Spectacle.args(CaptureMode::Region, out)),
            ["-b", "-n", "-r", "-o", "/tmp/c.png"]
        );
        assert_eq!(
            s(Tool::GnomeScreenshot.args(CaptureMode::Window, out)),
            ["-w", "-f", "/tmp/c.png"]
        );
        assert_eq!(s(Tool::Grim.args(CaptureMode::Screen, out)), ["/tmp/c.png"]);
        assert!(Tool::Grim.args(CaptureMode::Region, out).is_none());
        assert_eq!(
            s(Tool::Import.args(CaptureMode::Screen, out)),
            ["-window", "root", "/tmp/c.png"]
        );
        assert_eq!(
            s(Tool::Scrot.args(CaptureMode::Region, out)),
            ["-s", "/tmp/c.png"]
        );
    }

    #[test]
    fn wayland_skips_x11_tools() {
        let order = preference(Session::Wayland, "sway");
        assert!(!order.contains(&Tool::Maim));
        assert!(!order.contains(&Tool::Scrot));
        assert!(!order.contains(&Tool::Import));
        assert_eq!(order.last(), Some(&Tool::Grim));
    }

    #[test]
    fn desktop_tool_comes_first() {
        assert_eq!(
            preference(Session::Wayland, "ubuntu:GNOME")[0],
            Tool::GnomeScreenshot
        );
        assert_eq!(preference(Session::Wayland, "KDE")[0], Tool::Spectacle);
        assert_eq!(preference(Session::X11, "XFCE")[0], Tool::Maim);
    }

    #[test]
    fn pick_needs_helpers_and_support() {
        let order = preference(Session::Wayland, "sway");
        let only_grim = |e: &str| e == "grim";
        assert_eq!(
            pick(&order, CaptureMode::Screen, &only_grim),
            Some(Tool::Grim)
        );
        assert_eq!(pick(&order, CaptureMode::Region, &only_grim), None);
        assert_eq!(pick(&order, CaptureMode::Window, &only_grim), None);
        let grim_slurp = |e: &str| e == "grim" || e == "slurp";
        assert_eq!(
            pick(&order, CaptureMode::Region, &grim_slurp),
            Some(Tool::Grim)
        );
        assert_eq!(pick(&order, CaptureMode::Screen, &|_: &str| false), None);
    }

    #[test]
    fn flatpak_runs_tools_on_the_host() {
        let args = [OsString::from("-f"), OsString::from("/c.png")];
        let (p, a) = command_line(false, "gnome-screenshot", &args);
        assert_eq!(p, "gnome-screenshot");
        assert_eq!(a, args);
        let (p, a) = command_line(true, "gnome-screenshot", &args);
        assert_eq!(p, "flatpak-spawn");
        assert_eq!(
            a,
            ["--host", "--watch-bus", "gnome-screenshot", "-f", "/c.png"].map(OsString::from)
        );
        for t in [
            Tool::Spectacle,
            Tool::GnomeScreenshot,
            Tool::Grim,
            Tool::Maim,
            Tool::Scrot,
            Tool::Import,
        ] {
            assert!(EXES.contains(&t.exe()));
        }
        assert!(EXES.contains(&"slurp"));
    }

    #[test]
    fn slurp_cancel_is_none() {
        assert_eq!(parse_geometry(false, ""), None);
        assert_eq!(parse_geometry(true, "  \n"), None);
        assert_eq!(
            parse_geometry(true, "10,20 300x200\n").as_deref(),
            Some("10,20 300x200")
        );
    }

    #[test]
    fn missing_file_is_cancel_for_pickers() {
        let dir = tempfile::tempdir().unwrap();
        let out = dir.path().join("none.png");
        assert!(
            read_output(CaptureMode::Region, false, &out, "scrot", "")
                .unwrap()
                .is_none()
        );
        assert!(read_output(CaptureMode::Screen, true, &out, "scrot", "").is_err());
        let err = read_output(
            CaptureMode::Screen,
            false,
            &out,
            "grim",
            "warn\nno protocol\n\n",
        )
        .unwrap_err()
        .to_string();
        assert!(err.ends_with("grim failed: no protocol"), "{err}");
    }
}
