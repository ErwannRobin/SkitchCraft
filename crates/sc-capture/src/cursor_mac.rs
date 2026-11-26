//! The big pointer on macOS: the system pointer itself is drawn larger (the scale that System Settings ▸
//! Accessibility ▸ Display ▸ Pointer size sets), through SkyLight's `CGSSetCursorScale`. The pointer stays exactly
//! where it is and every recorder captures it as drawn. Private API, looked up at run time: when it is missing the
//! pointer keeps its size.
//!
//! The user's own scale is kept in a small file while it is changed, so a crash cannot leave the pointer big:
//! [`restore_left_over`] puts it back on the next start.

use std::ffi::{CStr, c_char, c_int, c_void};
use std::path::PathBuf;
use std::sync::Mutex;

type MainConnection = unsafe extern "C" fn() -> c_int;
type SetScale = unsafe extern "C" fn(c_int, f32) -> c_int;
type GetScale = unsafe extern "C" fn(c_int, *mut f32) -> c_int;

unsafe extern "C" {
    fn dlopen(path: *const c_char, mode: c_int) -> *mut c_void;
    fn dlsym(handle: *mut c_void, name: *const c_char) -> *mut c_void;
}
const RTLD_NOW: c_int = 2;

struct Api {
    conn: c_int,
    set: SetScale,
    get: GetScale,
}

fn sym(h: *mut c_void, names: &[&CStr]) -> Option<*mut c_void> {
    // SAFETY: `h` is a handle from dlopen, the names are NUL-terminated.
    names
        .iter()
        .map(|n| unsafe { dlsym(h, n.as_ptr()) })
        .find(|p| !p.is_null())
}

fn api() -> Option<Api> {
    // SAFETY: dlopen of a system framework; the symbols have these C signatures (int connection, float scale).
    unsafe {
        let h = dlopen(
            c"/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight".as_ptr(),
            RTLD_NOW,
        );
        if h.is_null() {
            return None;
        }
        let conn = sym(h, &[c"SLSMainConnectionID", c"CGSMainConnectionID"])?;
        let set = sym(h, &[c"SLSSetCursorScale", c"CGSSetCursorScale"])?;
        let get = sym(h, &[c"SLSGetCursorScale", c"CGSGetCursorScale"])?;
        let conn: MainConnection = std::mem::transmute(conn);
        Some(Api {
            conn: conn(),
            set: std::mem::transmute::<*mut c_void, SetScale>(set),
            get: std::mem::transmute::<*mut c_void, GetScale>(get),
        })
    }
}

/// The user's scale while the pointer is big (`None`: not changed by us).
static SAVED: Mutex<Option<f32>> = Mutex::new(None);

fn marker() -> PathBuf {
    std::env::temp_dir().join("skitchcraft-pointer-scale")
}

fn get(a: &Api) -> Option<f32> {
    let mut v = 0.0f32;
    // SAFETY: see `api`.
    (unsafe { (a.get)(a.conn, &mut v) } == 0 && v.is_finite() && v > 0.0).then_some(v)
}

/// Draws the pointer `scale` times its usual size (never smaller than the user's own setting), or back to the
/// user's size. False when the system does not let us.
pub(crate) fn set_big(big: bool, scale: f32) -> bool {
    let Some(a) = api() else {
        return false;
    };
    let Ok(mut saved) = SAVED.lock() else {
        return false;
    };
    // SAFETY: see `api`.
    unsafe {
        if big {
            let own = match *saved {
                Some(s) => s,
                None => {
                    let Some(s) = get(&a) else { return false };
                    let _ = std::fs::write(marker(), s.to_string());
                    *saved = Some(s);
                    s
                }
            };
            (a.set)(a.conn, scale.max(own)) == 0
        } else {
            let Some(own) = saved.take() else {
                return true;
            };
            let ok = (a.set)(a.conn, own) == 0;
            let _ = std::fs::remove_file(marker());
            ok
        }
    }
}

/// Puts the user's pointer size back when a previous run ended while the pointer was big.
pub(crate) fn restore_left_over() {
    let Ok(text) = std::fs::read_to_string(marker()) else {
        return;
    };
    if let (Ok(own), Some(a)) = (text.trim().parse::<f32>(), api())
        && own.is_finite()
        && own > 0.0
    {
        // SAFETY: see `api`.
        unsafe { (a.set)(a.conn, own) };
    }
    let _ = std::fs::remove_file(marker());
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Makes the pointer big for a moment, then back (changes the real pointer): `cargo test -p sc-capture
    /// cursor_mac -- --ignored`.
    #[test]
    #[ignore]
    fn pointer_goes_big_and_back() {
        let a = api().expect("SkyLight");
        let own = get(&a).unwrap();
        assert!(set_big(true, 3.0));
        assert_eq!(get(&a), Some(3.0f32.max(own)));
        assert!(marker().exists());
        assert!(set_big(false, 3.0));
        assert_eq!(get(&a), Some(own));
        assert!(!marker().exists());
    }
}
