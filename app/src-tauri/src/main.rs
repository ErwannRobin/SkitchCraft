// Prevents an extra console window on Windows in release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "linux")]
    prefer_gles();
    sc_app_lib::run()
}

/// Linux on Wayland: GTK asks EGL for desktop OpenGL first, which some drivers do not offer (a VM with virgl). GTK then
/// has no GL, WebKitGTK renders in software and the window cannot be transparent. GLES works with every EGL driver.
/// GTK reads `GDK_GL` once, when it starts, so it is set before anything else; a value the user set is kept. Not on
/// X11, where GTK 3 uses GLX and has no GLES.
#[cfg(target_os = "linux")]
fn prefer_gles() {
    let wayland = std::env::var_os("WAYLAND_DISPLAY").is_some_and(|v| !v.is_empty());
    let x11_forced = std::env::var("GDK_BACKEND").is_ok_and(|b| b.trim_start().starts_with("x11"));
    if wayland && !x11_forced && std::env::var_os("GDK_GL").is_none() {
        // SAFETY: first thing in main, before any other thread exists.
        unsafe { std::env::set_var("GDK_GL", "gles") };
    }
}
