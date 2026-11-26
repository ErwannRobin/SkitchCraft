fn main() {
    // ScreenCaptureKit (the computer's sound in recordings, sc-capture) exists from macOS 12.3: link it weakly so the
    // app still starts on older systems, where that option is simply not offered.
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rustc-link-arg=-Wl,-weak_framework,ScreenCaptureKit");
    }
    tauri_build::build()
}
