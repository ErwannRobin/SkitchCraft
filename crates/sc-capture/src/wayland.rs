//! The protocols the Wayland compositor offers, read straight from its socket: the registry is all that is needed, so
//! no client library. Tells whether apps may capture the screen there (grim, wf-recorder).

use std::io::{Read, Write};
use std::os::unix::net::UnixStream;
use std::path::PathBuf;
use std::sync::OnceLock;
use std::time::Duration;

/// Object ids: the display is 1; the registry and the sync callback are the ids this client gives them.
const DISPLAY: u32 = 1;
const REGISTRY: u32 = 2;
const CALLBACK: u32 = 3;

/// Protocols through which an app captures the screen: wlroots' own and its standard successor.
const SCREEN_CAPTURE: &[&str] = &[
    "zwlr_screencopy_manager_v1",
    "ext_image_copy_capture_manager_v1",
];

/// Whether the compositor lets apps capture the screen. True when it cannot be asked (no socket, no answer): the tool
/// then says why it fails. Asked once.
pub(crate) fn screen_capture() -> bool {
    static CAN: OnceLock<bool> = OnceLock::new();
    *CAN.get_or_init(|| {
        globals().is_none_or(|g| g.iter().any(|i| SCREEN_CAPTURE.contains(&i.as_str())))
    })
}

fn socket_path() -> Option<PathBuf> {
    let name = PathBuf::from(std::env::var_os("WAYLAND_DISPLAY").filter(|v| !v.is_empty())?);
    if name.is_absolute() {
        Some(name)
    } else {
        Some(PathBuf::from(std::env::var_os("XDG_RUNTIME_DIR")?).join(name))
    }
}

/// The interface names of the compositor's globals; `None` when it cannot be asked.
fn globals() -> Option<Vec<String>> {
    let mut socket = UnixStream::connect(socket_path()?).ok()?;
    socket.set_read_timeout(Some(Duration::from_secs(1))).ok()?;
    socket.write_all(&requests()).ok()?;
    let mut pending = Vec::new();
    let mut found = Vec::new();
    let mut chunk = [0u8; 4096];
    loop {
        let n = socket.read(&mut chunk).ok()?;
        if n == 0 {
            return None;
        }
        pending.extend_from_slice(&chunk[..n]);
        match parse(&pending, &mut found) {
            Parsed::More(used) => {
                pending.drain(..used);
            }
            Parsed::Done => return Some(found),
            Parsed::Error => return None,
        }
    }
}

/// `wl_display.get_registry` then `wl_display.sync`: the compositor lists its globals, then answers the sync.
fn requests() -> Vec<u8> {
    let mut out = Vec::with_capacity(24);
    for (opcode, new_id) in [(1u32, REGISTRY), (0, CALLBACK)] {
        out.extend(DISPLAY.to_ne_bytes());
        out.extend(((12u32 << 16) | opcode).to_ne_bytes());
        out.extend(new_id.to_ne_bytes());
    }
    out
}

#[derive(Debug, PartialEq, Eq)]
enum Parsed {
    /// Bytes read so far (whole messages); more are needed.
    More(usize),
    /// The sync was answered: every global was listed.
    Done,
    /// A protocol error or a malformed message.
    Error,
}

/// Reads the whole messages at the start of `buf`; the registry's globals go to `found`.
fn parse(buf: &[u8], found: &mut Vec<String>) -> Parsed {
    let word = |at: usize| {
        buf.get(at..at + 4)
            .and_then(|b| <[u8; 4]>::try_from(b).ok())
            .map(u32::from_ne_bytes)
    };
    let mut at = 0;
    while let (Some(object), Some(head)) = (word(at), word(at + 4)) {
        let (size, opcode) = ((head >> 16) as usize, head & 0xffff);
        if size < 8 {
            return Parsed::Error;
        }
        let Some(body) = buf.get(at + 8..at + size) else {
            break;
        };
        match (object, opcode) {
            (DISPLAY, 0) => return Parsed::Error,
            (CALLBACK, 0) => return Parsed::Done,
            (REGISTRY, 0) => found.extend(interface(body)),
            _ => {}
        }
        at += size;
    }
    Parsed::More(at)
}

/// The interface of a `wl_registry.global` event (name, interface, version).
fn interface(body: &[u8]) -> Option<String> {
    let len = u32::from_ne_bytes(<[u8; 4]>::try_from(body.get(4..8)?).ok()?) as usize;
    let text = body.get(8..8 + len.checked_sub(1)?)?;
    String::from_utf8(text.to_vec()).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn message(object: u32, opcode: u32, body: &[u8]) -> Vec<u8> {
        let mut m = object.to_ne_bytes().to_vec();
        m.extend((((8 + body.len() as u32) << 16) | opcode).to_ne_bytes());
        m.extend(body);
        m
    }

    fn global(name: u32, interface: &str, version: u32) -> Vec<u8> {
        let mut b = name.to_ne_bytes().to_vec();
        b.extend((interface.len() as u32 + 1).to_ne_bytes());
        b.extend(interface.as_bytes());
        b.push(0);
        while !b.len().is_multiple_of(4) {
            b.push(0);
        }
        b.extend(version.to_ne_bytes());
        message(REGISTRY, 0, &b)
    }

    /// Asks the running compositor: `cargo test -p sc-capture -- --ignored asks_the_compositor` in a Wayland session.
    #[test]
    #[ignore]
    fn asks_the_compositor() {
        let g = globals().expect("no Wayland compositor answered");
        assert!(g.iter().any(|i| i == "wl_compositor"), "{g:?}");
        println!("screen capture: {}", screen_capture());
    }

    #[test]
    fn requests_ask_for_the_registry_then_sync() {
        let r = requests();
        assert_eq!(r.len(), 24);
        assert_eq!(&r[..4], &DISPLAY.to_ne_bytes());
        assert_eq!(&r[4..8], &((12u32 << 16) | 1).to_ne_bytes());
        assert_eq!(&r[20..24], &CALLBACK.to_ne_bytes());
    }

    #[test]
    fn lists_globals_until_the_sync() {
        let mut buf = global(1, "wl_compositor", 5);
        buf.extend(global(2, "zwlr_screencopy_manager_v1", 3));
        buf.extend(message(DISPLAY, 1, &3u32.to_ne_bytes())); // delete_id: ignored
        let mut found = Vec::new();
        assert_eq!(parse(&buf, &mut found), Parsed::More(buf.len()));
        assert_eq!(found, ["wl_compositor", "zwlr_screencopy_manager_v1"]);
        let done = message(CALLBACK, 0, &7u32.to_ne_bytes());
        assert_eq!(parse(&done, &mut found), Parsed::Done);
    }

    #[test]
    fn waits_for_a_whole_message() {
        let buf = global(1, "wl_shm", 1);
        let mut found = Vec::new();
        assert_eq!(parse(&buf[..buf.len() - 2], &mut found), Parsed::More(0));
        assert!(found.is_empty());
    }

    #[test]
    fn display_errors_and_bad_sizes_stop() {
        let mut found = Vec::new();
        assert_eq!(
            parse(&message(DISPLAY, 0, &[0; 12]), &mut found),
            Parsed::Error
        );
        let mut bad = REGISTRY.to_ne_bytes().to_vec();
        bad.extend((4u32 << 16).to_ne_bytes());
        assert_eq!(parse(&bad, &mut found), Parsed::Error);
    }
}
