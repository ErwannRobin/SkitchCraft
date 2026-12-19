//! `skitchcraft://` links (issue #287, 5.3 P; rules in docs/cloud-compatibility.md section 6, "Deep link scheme").
//!
//! Three forms, permanent once released:
//! - `skitchcraft://cloud/open?id=<public id>`: open the picture's editable copy, in a new window when this one holds a
//!   picture (opening never replaces or closes a document);
//! - `skitchcraft://cloud/library` (optional `folder=<id>`): back to the library (the Shared links sheet for now);
//! - `skitchcraft://cloud/account`: back from a sign-in or a payment (the sheet, with the account read again).
//!
//! A link holds identifiers only: the app then asks its own service (`publish::origin`) with its own device key, so a
//! link can never make it fetch anything else. Anything this version does not understand (another path, a malformed
//! id, a link over the rate limit) only brings the app to the front.
//!
//! Where links come in: macOS gives them as `RunEvent::Opened` (windows.rs); Windows and Linux start the app with the
//! link as an argument (`setup` below for the first launch, the single-instance plugin for the next ones). Each bundle
//! declares the scheme from `plugins.deep-link` of tauri.conf.json (Info.plist, the NSIS registry keys, the desktop
//! file); an AppImage registers it again at start (`register_appimage`), since nothing installs it.

use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

use crate::error::CmdError;

pub const SCHEME: &str = "skitchcraft";
/// A longer link is not one of ours.
const MAX_LINK_LEN: usize = 2048;
/// Public ids (site/src/share-ids.js): 10 symbols of this alphabet.
const ID_ALPHABET: &[u8] = b"23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const ID_LENGTH: usize = 10;
/// Folder ids are opaque (`f_` and 14 symbols today): letters, digits, `_` and `-`, at most this long.
const MAX_FOLDER_ID: usize = 64;
/// Rate limits (decision 71): opening downloads a file and may open a window, so at most this many a minute; the other
/// links only open a sheet, so more of them.
const OPENS_PER_MINUTE: usize = 5;
const OTHERS_PER_MINUTE: usize = 20;
/// The event a window gets for a link it should act on.
pub const EVENT: &str = "cloud-link";

/// What a link asks for, as the UI gets it: `{"action": "open", "id": "…"}`, `{"action": "library", "folder": null}`,
/// `{"action": "account"}`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub enum CloudLink {
    Open { id: String },
    Library { folder: Option<String> },
    Account,
}

/// A `skitchcraft:` link read: one this version acts on, or one it only answers by coming to the front.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Parsed {
    Cloud(CloudLink),
    Unknown,
}

/// Whether a command-line argument is a `skitchcraft:` link (not a file).
pub fn is_link(arg: &str) -> bool {
    arg.len() > SCHEME.len()
        && arg.as_bytes()[SCHEME.len()] == b':'
        && arg[..SCHEME.len()].eq_ignore_ascii_case(SCHEME)
}

/// A public id as the service makes them.
pub fn is_public_id(id: &str) -> bool {
    id.len() == ID_LENGTH && id.bytes().all(|b| ID_ALPHABET.contains(&b))
}

fn is_folder_id(id: &str) -> bool {
    (1..=MAX_FOLDER_ID).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// Reads a link. None when it is not a `skitchcraft:` link at all; `Unknown` for one this version does not understand:
/// another host or path, a missing or malformed id, a parameter given twice, a user name or a port. Parameters this
/// version does not know are ignored (decision 72), so a later page may add one without breaking released apps.
pub fn parse(text: &str) -> Option<Parsed> {
    let text = text.trim();
    if !is_link(text) {
        return None;
    }
    if text.len() > MAX_LINK_LEN {
        return Some(Parsed::Unknown);
    }
    let Ok(url) = reqwest::Url::parse(text) else {
        return Some(Parsed::Unknown);
    };
    let plain = url.username().is_empty() && url.password().is_none() && url.port().is_none();
    let host = url.host_str().map(str::to_ascii_lowercase);
    if !plain || host.as_deref() != Some("cloud") {
        return Some(Parsed::Unknown);
    }
    // the value of a parameter given at most once; Err when it is given twice
    let pairs: Vec<(String, String)> = url.query_pairs().into_owned().collect();
    let param = |name: &str| -> Result<Option<String>, ()> {
        let mut values = pairs.iter().filter(|(k, _)| k == name).map(|(_, v)| v);
        match (values.next(), values.next()) {
            (None, _) => Ok(None),
            (Some(v), None) => Ok(Some(v.clone())),
            (Some(_), Some(_)) => Err(()),
        }
    };
    let link = match url.path().trim_end_matches('/') {
        "/open" => match param("id") {
            Ok(Some(id)) if is_public_id(&id) => Some(CloudLink::Open { id }),
            _ => None,
        },
        "/library" => match param("folder") {
            Ok(None) => Some(CloudLink::Library { folder: None }),
            Ok(Some(folder)) if is_folder_id(&folder) => Some(CloudLink::Library {
                folder: Some(folder),
            }),
            _ => None,
        },
        "/account" => Some(CloudLink::Account),
        _ => None,
    };
    Some(link.map_or(Parsed::Unknown, Parsed::Cloud))
}

/// At most `max` events in any `window` of time.
#[derive(Debug)]
pub struct RateLimit {
    max: usize,
    window: Duration,
    times: VecDeque<Instant>,
}

impl RateLimit {
    pub fn new(max: usize, window: Duration) -> Self {
        Self {
            max,
            window,
            times: VecDeque::new(),
        }
    }

    /// Counts an event at `now`; false when it is over the limit (it is not counted then).
    pub fn allow(&mut self, now: Instant) -> bool {
        while self
            .times
            .front()
            .is_some_and(|t| now.duration_since(*t) >= self.window)
        {
            self.times.pop_front();
        }
        if self.times.len() >= self.max {
            return false;
        }
        self.times.push_back(now);
        true
    }
}

/// Links waiting for a window, the windows that listen, and the rate limits. Managed in `lib.rs`.
pub struct DeepLinkState {
    pending: Mutex<HashMap<String, Vec<CloudLink>>>,
    listening: Mutex<HashSet<String>>,
    opens: Mutex<RateLimit>,
    others: Mutex<RateLimit>,
}

impl Default for DeepLinkState {
    fn default() -> Self {
        Self {
            pending: Mutex::default(),
            listening: Mutex::default(),
            opens: Mutex::new(RateLimit::new(OPENS_PER_MINUTE, Duration::from_secs(60))),
            others: Mutex::new(RateLimit::new(OTHERS_PER_MINUTE, Duration::from_secs(60))),
        }
    }
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

impl DeepLinkState {
    fn allow(&self, link: &CloudLink, now: Instant) -> bool {
        let limit = match link {
            CloudLink::Open { .. } => &self.opens,
            _ => &self.others,
        };
        lock(limit).allow(now)
    }

    fn queue(&self, label: &str, link: CloudLink) {
        lock(&self.pending)
            .entry(label.to_owned())
            .or_default()
            .push(link);
    }

    /// Marks `label` as listening and returns the links queued for it.
    fn take(&self, label: &str) -> Vec<CloudLink> {
        lock(&self.listening).insert(label.to_owned());
        lock(&self.pending).remove(label).unwrap_or_default()
    }

    fn listens(&self, label: &str) -> bool {
        lock(&self.listening).contains(label)
    }
}

/// Gives `link` to a window: now when it listens, else when it asks (`take_cloud_links`).
fn send(app: &AppHandle, state: &DeepLinkState, w: &WebviewWindow, link: CloudLink) {
    if state.listens(w.label()) {
        let _ = app.emit_to(w.label(), EVENT, link);
    } else {
        state.queue(w.label(), link);
    }
}

/// Acts on a link that came from the system: the focused window (else the last one, else a new one) comes to the
/// front, and gets the link when this version understands it and it is within the rate limit. A build without the
/// cloud (`cloud_switch`) only comes to the front.
pub fn handle(app: &AppHandle, text: &str) {
    let Some(state) = app.try_state::<DeepLinkState>() else {
        return;
    };
    let link = match parse(text) {
        None => return,
        Some(_) if !crate::cloud_switch::ENABLED => None,
        Some(Parsed::Cloud(link)) if state.allow(&link, Instant::now()) => Some(link),
        Some(Parsed::Cloud(_)) => {
            log::info!("skitchcraft link over the rate limit: the app only comes to the front");
            None
        }
        Some(Parsed::Unknown) => {
            log::info!(
                "skitchcraft link not understood by this version: the app only comes to the front"
            );
            None
        }
    };
    match crate::windows::focused_window(app) {
        Some(w) => {
            if let Some(link) = link {
                send(app, &state, &w, link);
            }
            crate::windows::reveal(&w);
        }
        None if crate::windows::started(app) => match link {
            Some(link) => {
                if let Ok(label) = crate::windows::open_window(app, Vec::new(), true) {
                    state.queue(&label, link);
                }
            }
            None => crate::tray::open(app),
        },
        // still starting: the first window takes it when it is ready
        None => {
            if let Some(link) = link {
                state.queue("main", link);
            }
        }
    }
}

/// The links of the command line (Windows and Linux start the app with the link as an argument).
pub fn handle_args<S: AsRef<str>>(app: &AppHandle, args: impl IntoIterator<Item = S>) {
    for arg in args.into_iter().skip(1) {
        if is_link(arg.as_ref()) {
            handle(app, arg.as_ref());
        }
    }
}

/// An AppImage is not installed by a package: it declares the scheme itself at each start (a desktop file in the
/// user's data folder, through `xdg-mime`). Other builds declare it in their bundle.
pub fn register_appimage(app: &tauri::App) {
    #[cfg(target_os = "linux")]
    if crate::cloud_switch::ENABLED && app.env().appimage.is_some() {
        use tauri_plugin_deep_link::DeepLinkExt;
        if let Err(e) = app.deep_link().register_all() {
            log::warn!("could not register skitchcraft links: {e}");
        }
    }
    #[cfg(not(target_os = "linux"))]
    let _ = app;
}

/// The calling window now listens for `cloud-link`; returns (and clears) the links that came before.
#[tauri::command]
pub fn take_cloud_links(
    window: WebviewWindow,
    state: tauri::State<'_, DeepLinkState>,
) -> Vec<CloudLink> {
    state.take(window.label())
}

/// Opens a picture's editable copy in a new window: the window that got the link holds a picture, and opening never
/// replaces it.
#[tauri::command]
pub async fn cloud_open_in_new_window(
    app: AppHandle,
    state: tauri::State<'_, DeepLinkState>,
    id: String,
) -> Result<(), CmdError> {
    if !is_public_id(&id) {
        return Err(CmdError::invalid("bad id"));
    }
    let label = crate::windows::open_window(&app, Vec::new(), true)?;
    state.queue(&label, CloudLink::Open { id });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cloud(link: CloudLink) -> Option<Parsed> {
        Some(Parsed::Cloud(link))
    }

    #[test]
    fn the_three_forms_are_read() {
        assert_eq!(
            parse("skitchcraft://cloud/open?id=Ab3dEf7hJk"),
            cloud(CloudLink::Open {
                id: "Ab3dEf7hJk".into()
            })
        );
        assert_eq!(
            parse("skitchcraft://cloud/library"),
            cloud(CloudLink::Library { folder: None })
        );
        assert_eq!(
            parse("skitchcraft://cloud/library?folder=f_Ab3dEf7hJkmnpq"),
            cloud(CloudLink::Library {
                folder: Some("f_Ab3dEf7hJkmnpq".into())
            })
        );
        assert_eq!(
            parse("skitchcraft://cloud/account"),
            cloud(CloudLink::Account)
        );
    }

    #[test]
    fn small_variations_are_tolerated() {
        // the scheme and host in capitals, a trailing slash, spaces around, a fragment
        assert_eq!(
            parse(" SkitchCraft://Cloud/account/ "),
            cloud(CloudLink::Account)
        );
        assert_eq!(
            parse("skitchcraft://cloud/library#top"),
            cloud(CloudLink::Library { folder: None })
        );
    }

    #[test]
    fn unknown_parameters_are_ignored() {
        assert_eq!(
            parse("skitchcraft://cloud/open?id=Ab3dEf7hJk&from=web&view=grid"),
            cloud(CloudLink::Open {
                id: "Ab3dEf7hJk".into()
            })
        );
        assert_eq!(
            parse("skitchcraft://cloud/account?session=whatever"),
            cloud(CloudLink::Account)
        );
    }

    #[test]
    fn what_this_version_does_not_understand_only_focuses() {
        for link in [
            "skitchcraft://cloud/settings",
            "skitchcraft://cloud",
            "skitchcraft://other/open?id=Ab3dEf7hJk",
            "skitchcraft:cloud/open?id=Ab3dEf7hJk",
            "skitchcraft://cloud/open",
            "skitchcraft://cloud/open?id=",
            // look-alikes (0 O 1 I l) are not in the alphabet; wrong lengths
            "skitchcraft://cloud/open?id=Ab3dEf7hJ0",
            "skitchcraft://cloud/open?id=Ab3dEf7hJ",
            "skitchcraft://cloud/open?id=Ab3dEf7hJkm",
            "skitchcraft://cloud/open?id=../../etc",
            "skitchcraft://cloud/open?id=https%3A%2F%2Fevil.example%2Fx",
            // twice the same parameter
            "skitchcraft://cloud/open?id=Ab3dEf7hJk&id=Zx3dEf7hJk",
            "skitchcraft://cloud/library?folder=a/b",
            "skitchcraft://cloud/library?folder=",
            // a user, a password or a port
            "skitchcraft://me@cloud/account",
            "skitchcraft://cloud:8080/account",
        ] {
            assert_eq!(parse(link), Some(Parsed::Unknown), "{link}");
        }
        let long = format!("skitchcraft://cloud/account?x={}", "a".repeat(MAX_LINK_LEN));
        assert_eq!(parse(&long), Some(Parsed::Unknown));
    }

    #[test]
    fn other_texts_are_not_links() {
        for text in [
            "",
            "skitchcraft",
            "https://skitchcraft.com/s/Ab3dEf7hJk",
            "/Users/me/skitchcraft://x.png",
            "file:///tmp/a.png",
        ] {
            assert_eq!(parse(text), None, "{text}");
            assert!(!is_link(text), "{text}");
        }
        assert!(is_link("SKITCHCRAFT:anything"));
    }

    #[test]
    fn the_ui_gets_a_tagged_action() {
        let json = |l: CloudLink| serde_json::to_value(l).unwrap();
        assert_eq!(
            json(CloudLink::Open {
                id: "Ab3dEf7hJk".into()
            }),
            serde_json::json!({ "action": "open", "id": "Ab3dEf7hJk" })
        );
        assert_eq!(
            json(CloudLink::Library { folder: None }),
            serde_json::json!({ "action": "library", "folder": null })
        );
        assert_eq!(
            json(CloudLink::Account),
            serde_json::json!({ "action": "account" })
        );
    }

    #[test]
    fn the_rate_limit_slides() {
        let start = Instant::now();
        let mut limit = RateLimit::new(2, Duration::from_secs(60));
        assert!(limit.allow(start));
        assert!(limit.allow(start + Duration::from_secs(1)));
        assert!(!limit.allow(start + Duration::from_secs(2)));
        // the first one leaves the window
        assert!(limit.allow(start + Duration::from_secs(60)));
        assert!(!limit.allow(start + Duration::from_millis(60_500)));
        // the second one leaves too
        assert!(limit.allow(start + Duration::from_secs(61)));
        assert!(!limit.allow(start + Duration::from_secs(62)));
    }

    #[test]
    fn opens_and_other_links_have_their_own_limits() {
        let state = DeepLinkState::default();
        let now = Instant::now();
        let open = CloudLink::Open {
            id: "Ab3dEf7hJk".into(),
        };
        for _ in 0..OPENS_PER_MINUTE {
            assert!(state.allow(&open, now));
        }
        assert!(!state.allow(&open, now));
        assert!(state.allow(&CloudLink::Account, now));
    }

    #[test]
    fn queued_links_are_taken_once_and_the_window_then_listens() {
        let state = DeepLinkState::default();
        assert!(!state.listens("main"));
        state.queue("main", CloudLink::Account);
        state.queue("w1", CloudLink::Library { folder: None });
        assert_eq!(state.take("main"), [CloudLink::Account]);
        assert!(state.take("main").is_empty());
        assert!(state.listens("main"));
        assert!(!state.listens("w1"));
        assert_eq!(state.take("w1"), [CloudLink::Library { folder: None }]);
    }
}
