//! How long the start of the app takes, for the log (`skitchcraft.log`): one line per step, in milliseconds since
//! [`begin`].

use std::sync::{Mutex, OnceLock};
use std::time::Instant;

static START: OnceLock<Instant> = OnceLock::new();
/// The steps logged so far.
static LOGGED: Mutex<Vec<&'static str>> = Mutex::new(Vec::new());

/// The app starts now: the first thing `run` does.
pub fn begin() {
    let _ = START.set(Instant::now());
}

/// Logs that `step` is reached, the first time only (every window says that its UI is ready).
pub fn log_step(step: &'static str) {
    let Some(start) = START.get() else { return };
    let ms = start.elapsed().as_millis();
    if first_time(&mut LOGGED.lock().unwrap_or_else(|e| e.into_inner()), step) {
        log::info!("startup: {step} after {ms} ms");
    }
}

fn first_time(logged: &mut Vec<&'static str>, step: &'static str) -> bool {
    let first = !logged.contains(&step);
    if first {
        logged.push(step);
    }
    first
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_step_counts_once() {
        let mut logged = Vec::new();
        assert!(first_time(&mut logged, "window shown"));
        assert!(first_time(&mut logged, "UI ready"));
        assert!(!first_time(&mut logged, "UI ready"));
    }
}
