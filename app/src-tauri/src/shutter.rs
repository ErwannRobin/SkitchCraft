//! The sound of a screenshot (Settings ▸ Capture, "Play a sound when a screenshot is taken"). It is played by the system,
//! not by the web view: the window is often hidden then, and web views hold back sounds nobody clicked for.

use tauri::AppHandle;

/// On unless the user turned it off. Also read and written by the settings sheet (`CAPTURE_SOUND_PREF`).
const SOUND_PREF: &str = "capture.sound";

/// Made by `scripts/make-shutter-sound.py`.
static SHUTTER: &[u8] = include_bytes!("../sounds/shutter.wav");

/// Plays the shutter sound if the user wants it. Returns at once; a sound that cannot play is only logged.
pub fn play(app: &AppHandle) {
    let wanted = crate::session::pref_value(app, SOUND_PREF).and_then(|v| v.as_bool());
    if wanted.unwrap_or(true) {
        play_wav(app);
    }
}

#[cfg(target_os = "macos")]
fn play_wav(app: &AppHandle) {
    use objc2::AnyThread;
    use objc2::rc::Retained;
    use objc2_app_kit::NSSound;
    use objc2_foundation::NSData;
    use std::cell::RefCell;

    thread_local! {
        // kept: a sound released while it plays stops
        static SOUND: RefCell<Option<Retained<NSSound>>> = const { RefCell::new(None) };
    }
    let _ = app.run_on_main_thread(|| {
        SOUND.with_borrow_mut(|kept| {
            if kept.is_none() {
                *kept = NSSound::initWithData(NSSound::alloc(), &NSData::with_bytes(SHUTTER));
            }
            let Some(sound) = kept else {
                log::warn!("cannot load the shutter sound");
                return;
            };
            // from the start again when the last one still plays
            sound.stop();
            if !sound.play() {
                log::warn!("cannot play the shutter sound");
            }
        });
    });
}

#[cfg(windows)]
fn play_wav(_: &AppHandle) {
    use windows_sys::Win32::Media::Audio::{PlaySoundW, SND_ASYNC, SND_MEMORY, SND_NODEFAULT};
    // SAFETY: with SND_MEMORY the pointer is a whole WAV file in memory; it is static, so it outlives the playing.
    let ok = unsafe {
        PlaySoundW(
            SHUTTER.as_ptr().cast(),
            std::ptr::null_mut(),
            SND_MEMORY | SND_ASYNC | SND_NODEFAULT,
        )
    };
    if ok == 0 {
        log::warn!("cannot play the shutter sound");
    }
}

/// With the first player found of PipeWire, PulseAudio and ALSA.
#[cfg(target_os = "linux")]
fn play_wav(_: &AppHandle) {
    std::thread::spawn(|| {
        if let Err(e) = play_with(&["pw-play", "paplay", "aplay"]) {
            log::warn!("cannot play the shutter sound: {e}");
        }
    });
}

/// Plays the sound with the first of `players` that works, and waits for its end.
#[cfg(target_os = "linux")]
fn play_with(players: &[&str]) -> std::io::Result<()> {
    use std::process::{Command, Stdio};
    let dir = tempfile::Builder::new().prefix("sc-sound-").tempdir()?;
    let file = dir.path().join("shutter.wav");
    std::fs::write(&file, SHUTTER)?;
    for player in players {
        let status = Command::new(player)
            .arg(&file)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
        if status.is_ok_and(|s| s.success()) {
            return Ok(());
        }
    }
    Err(std::io::Error::other(format!(
        "none of {} worked",
        players.join(", ")
    )))
}

#[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
fn play_wav(_: &AppHandle) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_sound_is_a_short_wav() {
        assert_eq!(&SHUTTER[..4], b"RIFF");
        assert_eq!(&SHUTTER[8..12], b"WAVE");
        let rate = u32::from_le_bytes(SHUTTER[28..32].try_into().unwrap());
        assert!(
            SHUTTER.len() < rate as usize / 2,
            "longer than half a second"
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn tries_the_next_player() {
        assert!(play_with(&["sc-no-such-player", "false", "true"]).is_ok());
        assert!(play_with(&["sc-no-such-player", "false"]).is_err());
    }
}
