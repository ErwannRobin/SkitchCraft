//! SkitchCraft Cloud, stage 1 (issue #243): publish the current picture to skitchcraft.com and get a public link,
//! with no account. Only on an explicit action of the user.
//!
//! What leaves the computer is the flattened picture, rendered by the same pipeline as a local export (redactions
//! burned in and verified on the pixels), encoded fresh from those pixels (so no EXIF, position or camera data), then
//! **decoded again and compared with the verified pixels**: the redactions are checked on the very bytes that are
//! uploaded. The editable copy is uploaded only when the person asks for it: then everything up to the last redaction is
//! burned into its picture first (commands.rs, `cloud_document_bytes`), it is sent apart once the picture's link is
//! ready (`PUT …/document`, 5.3 N; cloud_upload.rs), and only its owner can download it (docs/decisions.md D22). The device key (256 random bits) lives in the system keychain
//! (macOS Keychain, Windows Credential Manager) or, on Linux, in a private file of the app's data folder; it is sent
//! only in the `Authorization` header and never logged.

use std::time::Duration;

use base64::Engine as _;
use sc_annotate::{Annotation, Rect};
use sc_engine::Raster;
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::commands::{Padding, Shared, blocking, render_pipeline};
use crate::error::{CmdError, ServiceAction, ServiceDetail};

/// The service, overridable for development and previews with `SKITCHCRAFT_CLOUD_URL` (an origin, no trailing slash).
const DEFAULT_ORIGIN: &str = "https://skitchcraft.com";
/// Same limits as the server (site/src/share.js); checked here first to give a clear message without uploading.
pub const MAX_BYTES: usize = 25 * 1024 * 1024;
pub const MAX_PIXELS: u64 = 100_000_000;
/// Largest editable copy (same as the server: 90 MB, under the 100 MB a request may carry through its edge, 5.3 N).
pub const MAX_DOCUMENT_BYTES: usize = 90 * 1024 * 1024;
/// Largest side of a WebP picture; bigger ones are published as PNG.
const WEBP_MAX_SIDE: u32 = 16383;

pub(crate) fn origin() -> String {
    std::env::var("SKITCHCRAFT_CLOUD_URL")
        .ok()
        .and_then(|s| allowed_origin(&s))
        .unwrap_or_else(|| DEFAULT_ORIGIN.to_owned())
}

/// A service origin the device key may be sent to: https, or plain http to this computer only (for development).
fn allowed_origin(value: &str) -> Option<String> {
    let url = reqwest::Url::parse(value).ok()?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    let ok = url.scheme() == "https" || (url.scheme() == "http" && local);
    (ok && url.username().is_empty() && url.password().is_none())
        .then(|| value.trim_end_matches('/').to_owned())
}

// ---- the picture ----

/// The file to upload: its bytes, extension and MIME type.
#[derive(Debug)]
pub struct Encoded {
    pub bytes: Vec<u8>,
    pub mime: &'static str,
    pub width: u32,
    pub height: u32,
}

/// Encodes the verified raster for upload: lossless WebP (the smallest lossless format for screenshots), or PNG when
/// a side is too long for WebP. Lossless, so the file can be compared with the pixels exactly.
pub fn encode_for_upload(raster: &Raster) -> Result<Encoded, CmdError> {
    let (bytes, mime) = if raster.width <= WEBP_MAX_SIDE && raster.height <= WEBP_MAX_SIDE {
        let memory =
            webp::Encoder::from_rgba(&raster.pixels, raster.width, raster.height).encode_lossless();
        (memory.to_vec(), "image/webp")
    } else {
        (
            sc_engine::encode(raster, sc_engine::ExportFormat::Png)?,
            "image/png",
        )
    };
    Ok(Encoded {
        bytes,
        mime,
        width: raster.width,
        height: raster.height,
    })
}

/// Decodes the encoded file and checks that it holds exactly the verified pixels (the redactions included). Fully
/// transparent pixels may differ in color (the WebP encoder drops what cannot be seen); everything else must match.
pub fn verify_upload(encoded: &Encoded, raster: &Raster) -> Result<(), CmdError> {
    let format = if encoded.mime == "image/webp" {
        image::ImageFormat::WebP
    } else {
        image::ImageFormat::Png
    };
    let decoded = image::load_from_memory_with_format(&encoded.bytes, format)
        .map_err(|e| {
            CmdError::new(
                "redaction_failed",
                format!("the file to upload could not be read back: {e}"),
            )
        })?
        .to_rgba8();
    if decoded.width() != raster.width || decoded.height() != raster.height {
        return Err(CmdError::new(
            "redaction_failed",
            "the file to upload does not have the picture's size",
        ));
    }
    let same = decoded
        .as_raw()
        .as_chunks::<4>()
        .0
        .iter()
        .zip(raster.pixels.as_chunks::<4>().0)
        .all(|(a, b)| a == b || (a[3] == 0 && b[3] == 0));
    if !same {
        return Err(CmdError::new(
            "redaction_failed",
            "the file to upload differs from the verified picture; nothing was uploaded",
        ));
    }
    Ok(())
}

/// The upload limits of the service: the picture's bytes and pixels, the editable copy's bytes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Limits {
    pub max_bytes: u64,
    pub max_pixels: u64,
    pub max_document_bytes: u64,
}

/// The limits built in (the service's at the time of this build), used until the service gives its own.
const BUILT_IN_LIMITS: Limits = Limits {
    max_bytes: MAX_BYTES as u64,
    max_pixels: MAX_PIXELS,
    max_document_bytes: MAX_DOCUMENT_BYTES as u64,
};

/// The limits of the service's last configuration (`cloud_config`), so that a limit raised by the service is not
/// refused here first (C3: limits come from the service).
static SERVICE_LIMITS: std::sync::RwLock<Option<Limits>> = std::sync::RwLock::new(None);

/// The upload limits of a configuration answer; a limit missing or not a positive whole number keeps the built-in one.
pub(crate) fn limits_from_config(config: &serde_json::Value) -> Limits {
    let limits = &config["limits"];
    let read =
        |key: &str, fallback: u64| limits[key].as_u64().filter(|n| *n > 0).unwrap_or(fallback);
    Limits {
        max_bytes: read("max_bytes", BUILT_IN_LIMITS.max_bytes),
        max_pixels: read("max_pixels", BUILT_IN_LIMITS.max_pixels),
        max_document_bytes: read("max_document_bytes", BUILT_IN_LIMITS.max_document_bytes),
    }
}

/// Keeps the limits of a configuration the service just gave.
pub(crate) fn remember_limits(config: &serde_json::Value) {
    if let Ok(mut limits) = SERVICE_LIMITS.write() {
        *limits = Some(limits_from_config(config));
    }
}

/// The service's last limits, else the built-in ones.
pub(crate) fn current_limits() -> Limits {
    SERVICE_LIMITS
        .read()
        .ok()
        .and_then(|l| *l)
        .unwrap_or(BUILT_IN_LIMITS)
}

/// Checks the limits of the service before uploading: the last ones it gave, else the built-in ones.
#[cfg(test)]
pub fn check_limits(encoded: &Encoded) -> Result<(), CmdError> {
    check_limits_with(encoded, current_limits())
}

/// Checks the size of an editable copy before it is sent.
fn check_document_with(bytes: usize, limits: Limits) -> Result<(), CmdError> {
    if bytes as u64 > limits.max_document_bytes {
        return Err(CmdError::new("too_large", "document_too_large"));
    }
    Ok(())
}

fn check_limits_with(encoded: &Encoded, limits: Limits) -> Result<(), CmdError> {
    if u64::from(encoded.width) * u64::from(encoded.height) > limits.max_pixels {
        return Err(CmdError::new("too_large", "too_many_pixels"));
    }
    if encoded.bytes.len() as u64 > limits.max_bytes {
        return Err(CmdError::new("too_large", "too_large"));
    }
    Ok(())
}

// ---- the device key ----

/// 32 random bytes, base64url without padding (43 characters): what the server expects.
fn new_device_key() -> Result<String, CmdError> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes)
        .map_err(|e| CmdError::new("unavailable", format!("no random source: {e}")))?;
    Ok(base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes))
}

fn valid_key(key: &str) -> bool {
    key.len() == 43
        && key
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// The device key, created and stored the first time.
pub(crate) fn device_key(app: &AppHandle) -> Result<String, CmdError> {
    if let Some(key) = keystore::load(app)?.filter(|k| valid_key(k)) {
        return Ok(key);
    }
    let key = new_device_key()?;
    keystore::save(app, &key)?;
    Ok(key)
}

/// The device key if one exists (listing and deleting never create one).
pub(crate) fn existing_device_key(app: &AppHandle) -> Result<Option<String>, CmdError> {
    Ok(keystore::load(app)?.filter(|k| valid_key(k)))
}

#[cfg(target_os = "macos")]
pub(crate) mod keystore {
    use super::CmdError;
    use security_framework::passwords::{get_generic_password, set_generic_password};

    const SERVICE: &str = "com.skitchcraft.cloud";
    const ACCOUNT: &str = "device-key";
    // errSecItemNotFound
    const NOT_FOUND: i32 = -25300;

    pub fn load(_app: &tauri::AppHandle) -> Result<Option<String>, CmdError> {
        match get_generic_password(SERVICE, ACCOUNT) {
            Ok(bytes) => Ok(String::from_utf8(bytes).ok()),
            Err(e) if e.code() == NOT_FOUND => Ok(None),
            Err(e) => Err(CmdError::new(
                "unavailable",
                format!("keychain: {}", e.code()),
            )),
        }
    }

    pub fn save(_app: &tauri::AppHandle, key: &str) -> Result<(), CmdError> {
        set_generic_password(SERVICE, ACCOUNT, key.as_bytes())
            .map_err(|e| CmdError::new("unavailable", format!("keychain: {}", e.code())))
    }

    /// Forgets the key (after signing out: the next publish makes a new one).
    pub fn delete(_app: &tauri::AppHandle) -> Result<(), CmdError> {
        match security_framework::passwords::delete_generic_password(SERVICE, ACCOUNT) {
            Ok(()) => Ok(()),
            Err(e) if e.code() == NOT_FOUND => Ok(()),
            Err(e) => Err(CmdError::new(
                "unavailable",
                format!("keychain: {}", e.code()),
            )),
        }
    }
}

#[cfg(windows)]
pub(crate) mod keystore {
    use super::CmdError;
    use windows_sys::Win32::Foundation::{ERROR_NOT_FOUND, FILETIME, GetLastError};
    use windows_sys::Win32::Security::Credentials::{
        CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC, CREDENTIALW, CredDeleteW, CredFree,
        CredReadW, CredWriteW,
    };

    fn target() -> Vec<u16> {
        "SkitchCraft Cloud device key"
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect()
    }

    pub fn load(_app: &tauri::AppHandle) -> Result<Option<String>, CmdError> {
        let name = target();
        let mut found: *mut CREDENTIALW = std::ptr::null_mut();
        // SAFETY: `name` is NUL-terminated and outlives the call; `found` is freed with CredFree below.
        let ok = unsafe { CredReadW(name.as_ptr(), CRED_TYPE_GENERIC, 0, &mut found) };
        if ok == 0 || found.is_null() {
            // Only a missing key may be replaced by a new one: any other failure would lose the shared pictures.
            // SAFETY: reads the calling thread's last error, set by CredReadW.
            let error = unsafe { GetLastError() };
            if error == ERROR_NOT_FOUND {
                return Ok(None);
            }
            return Err(CmdError::new(
                "unavailable",
                format!("credential manager: {error}"),
            ));
        }
        // SAFETY: CredReadW succeeded, so `found` points to a credential whose blob has CredentialBlobSize bytes.
        let key = unsafe {
            let c = &*found;
            let blob = std::slice::from_raw_parts(c.CredentialBlob, c.CredentialBlobSize as usize);
            let key = String::from_utf8(blob.to_vec()).ok();
            CredFree(found as *const _);
            key
        };
        Ok(key)
    }

    pub fn save(_app: &tauri::AppHandle, key: &str) -> Result<(), CmdError> {
        let mut name = target();
        let mut blob = key.as_bytes().to_vec();
        let credential = CREDENTIALW {
            Flags: 0,
            Type: CRED_TYPE_GENERIC,
            TargetName: name.as_mut_ptr(),
            Comment: std::ptr::null_mut(),
            LastWritten: FILETIME {
                dwLowDateTime: 0,
                dwHighDateTime: 0,
            },
            CredentialBlobSize: blob.len() as u32,
            CredentialBlob: blob.as_mut_ptr(),
            Persist: CRED_PERSIST_LOCAL_MACHINE,
            AttributeCount: 0,
            Attributes: std::ptr::null_mut(),
            TargetAlias: std::ptr::null_mut(),
            UserName: std::ptr::null_mut(),
        };
        // SAFETY: every pointer in `credential` points into buffers that live until the call returns.
        let ok = unsafe { CredWriteW(&credential, 0) };
        if ok == 0 {
            return Err(CmdError::new(
                "unavailable",
                "credential manager refused the key",
            ));
        }
        Ok(())
    }

    /// Forgets the key (after signing out: the next publish makes a new one).
    pub fn delete(_app: &tauri::AppHandle) -> Result<(), CmdError> {
        let name = target();
        // SAFETY: `name` is NUL-terminated and outlives the call.
        let ok = unsafe { CredDeleteW(name.as_ptr(), CRED_TYPE_GENERIC, 0) };
        // SAFETY: reads the calling thread's last error, set by CredDeleteW.
        if ok == 0 && unsafe { GetLastError() } != ERROR_NOT_FOUND {
            return Err(CmdError::new(
                "unavailable",
                "credential manager kept the key",
            ));
        }
        Ok(())
    }
}

/// Linux (and any other system): a file only the user can read, in the app's private data folder. Not every
/// desktop has a running Secret Service, and the key only lists and deletes this device's shared pictures.
#[cfg(not(any(target_os = "macos", windows)))]
pub(crate) mod keystore {
    use super::CmdError;
    use std::path::PathBuf;
    use tauri::Manager;

    fn path(app: &tauri::AppHandle) -> Result<PathBuf, CmdError> {
        let dir = app
            .path()
            .app_data_dir()
            .map_err(|e| CmdError::new("unavailable", format!("no app data directory: {e}")))?;
        Ok(dir.join("cloud-device-key"))
    }

    pub fn load(app: &tauri::AppHandle) -> Result<Option<String>, CmdError> {
        match std::fs::read_to_string(path(app)?) {
            Ok(s) => Ok(Some(s.trim().to_owned())),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e.into()),
        }
    }

    /// Forgets the key (after signing out: the next publish makes a new one).
    pub fn delete(app: &tauri::AppHandle) -> Result<(), CmdError> {
        match std::fs::remove_file(path(app)?) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
            _ => Ok(()),
        }
    }

    pub fn save(app: &tauri::AppHandle, key: &str) -> Result<(), CmdError> {
        let file = path(app)?;
        if let Some(dir) = file.parent() {
            std::fs::create_dir_all(dir)?;
        }
        write_private(&file, key)
    }

    #[cfg(unix)]
    pub(super) fn write_private(file: &std::path::Path, key: &str) -> Result<(), CmdError> {
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;
        let tmp = file.with_extension("tmp");
        // A leftover temporary file may have a wider mode: remove it, and create the new one exclusively.
        match std::fs::remove_file(&tmp) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e.into()),
            _ => {}
        }
        let mut f = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&tmp)?;
        f.write_all(key.as_bytes())?;
        f.sync_all()?;
        std::fs::rename(&tmp, file)?;
        Ok(())
    }

    #[cfg(not(unix))]
    pub(super) fn write_private(file: &std::path::Path, key: &str) -> Result<(), CmdError> {
        std::fs::write(file, key)?;
        Ok(())
    }
}

// ---- the service ----

/// A publication as the service describes it (snake_case on the wire, camelCase for the UI). Read tolerantly (C1):
/// only `id` is required; every other field has a default, unknown fields are ignored, and an unknown `kind` is kept
/// as it is (the UI shows it as a generic card).
#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all(serialize = "camelCase"))]
pub struct Publication {
    pub id: String,
    /// `image` today; a later kind (video…) is kept as a string.
    #[serde(default = "default_kind", deserialize_with = "lenient_kind")]
    pub kind: String,
    #[serde(default, deserialize_with = "lenient")]
    pub title: String,
    #[serde(default, deserialize_with = "lenient")]
    pub status: String,
    #[serde(default, deserialize_with = "lenient")]
    pub url: String,
    #[serde(default, deserialize_with = "lenient")]
    pub raw_url: String,
    #[serde(default, deserialize_with = "lenient")]
    pub permanent_url: String,
    #[serde(default, deserialize_with = "lenient")]
    pub permanent_raw_url: String,
    /// The owner's thumbnail: a signed address, not counted as a view (5.3 F). Older services send none.
    #[serde(default, deserialize_with = "lenient")]
    pub thumb_url: Option<String>,
    #[serde(default, deserialize_with = "lenient")]
    pub format: String,
    #[serde(default, deserialize_with = "lenient")]
    pub width: u32,
    #[serde(default, deserialize_with = "lenient")]
    pub height: u32,
    #[serde(default, deserialize_with = "lenient")]
    pub bytes: u64,
    #[serde(default, deserialize_with = "lenient")]
    pub created_at: String,
    #[serde(default, deserialize_with = "lenient")]
    pub updated_at: Option<String>,
    #[serde(default, deserialize_with = "lenient")]
    pub last_viewed_at: Option<String>,
    #[serde(default, deserialize_with = "lenient")]
    pub expires_at: Option<String>,
    #[serde(default, deserialize_with = "lenient")]
    pub views: u64,
    /// Views of the share page and of the file, apart (`views` is their sum).
    #[serde(default, deserialize_with = "lenient")]
    pub page_views: u64,
    #[serde(default, deserialize_with = "lenient")]
    pub raw_hits: u64,
    /// Served with the "Made with SkitchCraft" strip under it (Free plan, stage 2).
    #[serde(default, deserialize_with = "lenient")]
    pub watermarked: bool,
    /// The file's version (a replaced picture, later).
    #[serde(default = "default_version", deserialize_with = "lenient_version")]
    pub version: u32,
    /// Full sync: its owner can download the editable document.
    #[serde(default, deserialize_with = "lenient")]
    pub editable: bool,
    #[serde(default, deserialize_with = "lenient")]
    pub document_bytes: u64,
    #[serde(default, deserialize_with = "lenient")]
    pub document_updated_at: Option<String>,
    /// The `.skitchcraft` version of the editable copy, or none.
    #[serde(default, deserialize_with = "lenient")]
    pub document_version: Option<u32>,
    /// Folders and tags (5.3 R): the folder's id, or none (the root).
    #[serde(default, deserialize_with = "lenient")]
    pub folder_id: Option<String>,
    /// Tag names; an entry that is not a string is dropped.
    #[serde(default, deserialize_with = "string_list")]
    pub tags: Vec<String>,
}

fn default_kind() -> String {
    "image".to_owned()
}

const fn default_version() -> u32 {
    1
}

/// A field of an odd type or `null` (a later service may send `width: null` for a kind without a size) gives its
/// default, never an error: one field never costs the whole publication (C1).
fn lenient<'de, D, T>(d: D) -> Result<T, D::Error>
where
    D: serde::Deserializer<'de>,
    T: serde::de::DeserializeOwned + Default,
{
    let value = serde_json::Value::deserialize(d)?;
    Ok(T::deserialize(value).unwrap_or_default())
}

fn lenient_kind<'de, D: serde::Deserializer<'de>>(d: D) -> Result<String, D::Error> {
    let kind: String = lenient(d)?;
    Ok(if kind.is_empty() {
        default_kind()
    } else {
        kind
    })
}

fn lenient_version<'de, D: serde::Deserializer<'de>>(d: D) -> Result<u32, D::Error> {
    let version: u32 = lenient(d)?;
    Ok(if version == 0 {
        default_version()
    } else {
        version
    })
}

/// The strings of a list; anything else (a null, an object of a later shape) gives what it can, never an error.
fn string_list<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Vec<String>, D::Error> {
    let value = serde_json::Value::deserialize(d)?;
    Ok(value
        .as_array()
        .map(|items| {
            items
                .iter()
                .filter_map(|v| v.as_str().map(str::to_owned))
                .collect()
        })
        .unwrap_or_default())
}

/// One page of `GET /api/share/exports` (5.3 G). A publication that cannot be read is skipped alone, so one odd entry
/// never empties the list (C1).
#[derive(Debug, Deserialize)]
struct ListAnswer {
    #[serde(default)]
    exports: Vec<serde_json::Value>,
    #[serde(default)]
    next_cursor: Option<String>,
    /// How many pictures the whole query holds (a newer service; None from an older one or an odd value).
    #[serde(default, deserialize_with = "lenient_total")]
    total: Option<u64>,
}

fn lenient_total<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<u64>, D::Error> {
    Ok(serde_json::Value::deserialize(d)?.as_u64())
}

/// One page of the library as the UI gets it (`cloud_list_page`): camelCase.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ListPage {
    exports: Vec<Publication>,
    next_cursor: Option<String>,
    total: Option<u64>,
}

/// The orders the service knows (`sort` of `GET /api/share/exports`).
const LIST_SORTS: [&str; 6] = ["newest", "oldest", "title", "views", "size", "expiry"];

impl ListAnswer {
    fn publications(&self) -> Vec<Publication> {
        self.exports
            .iter()
            .filter_map(|v| Publication::deserialize(v).ok())
            .collect()
    }
}

/// Pages read at most by `cloud_list` (500 each): a guard against a service that never ends its cursor.
const MAX_LIST_PAGES: usize = 100;

/// An error answer of the service (issue #287, 5.3 C): `{error, message?, action?: {label, url}, retry_after?,
/// docs_url?}`. Every field but `error` is optional, any other field is ignored, and a field of an unexpected type is
/// dropped alone (C1, C4).
#[derive(Debug, Default, Deserialize)]
struct ErrorAnswer {
    #[serde(default)]
    error: Option<serde_json::Value>,
    #[serde(default)]
    message: Option<serde_json::Value>,
    #[serde(default)]
    action: Option<serde_json::Value>,
    #[serde(default)]
    retry_after: Option<serde_json::Value>,
    #[serde(default)]
    docs_url: Option<serde_json::Value>,
}

/// The longest wait the app tells (a week): anything longer is a mistake of the answer.
const MAX_RETRY_AFTER: u64 = 7 * 24 * 3600;

/// A sentence of the service fit to show: no control characters, at most `max` characters, never empty.
fn clean_text(value: Option<&serde_json::Value>, max: usize) -> Option<String> {
    let text: String = value?
        .as_str()?
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .take(max)
        .collect();
    let text = text.trim();
    (!text.is_empty()).then(|| text.to_owned())
}

/// An https address of the answer (C2: the app opens the addresses the service gives, never one it builds).
fn clean_url(value: Option<&serde_json::Value>) -> Option<String> {
    let text = value?.as_str()?;
    let url = reqwest::Url::parse(text).ok()?;
    (url.scheme() == "https" && text.len() <= 2048 && url.username().is_empty())
        .then(|| text.to_owned())
}

/// Seconds from a `Retry-After` header (the HTTP-date form is ignored).
pub(crate) fn retry_after_header(response: &reqwest::Response) -> Option<String> {
    response
        .headers()
        .get(reqwest::header::RETRY_AFTER)
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned)
}

/// The error the UI shows for an answer of the service. `code` is `rejected` with the service's reason as message
/// (too_large, too_many_pixels, unsupported_format, malformed, rate_limited, busy, suspended, refused, key_revoked,
/// upgrade_required…); what the service said beside it (a sentence, an action, a delay) goes in `detail`.
pub(crate) fn service_error(status: u16, retry_after: Option<&str>, body: &[u8]) -> CmdError {
    let answer = serde_json::from_slice::<ErrorAnswer>(body).unwrap_or_default();
    let reason = answer
        .error
        .as_ref()
        .and_then(serde_json::Value::as_str)
        .map_or_else(|| format!("http_{status}"), str::to_owned);
    let reason: String = reason
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_')
        .take(40)
        .collect();
    let mut error = match status {
        400 | 401 | 403 | 409 | 413 | 415 | 422 | 426 | 429 => CmdError::new("rejected", reason),
        404 => CmdError::new("not_found", reason),
        _ => CmdError::new("unavailable", reason),
    };
    let action = answer.action.as_ref().and_then(|a| {
        Some(ServiceAction {
            url: clean_url(a.get("url"))?,
            label: clean_text(a.get("label"), 80).unwrap_or_default(),
        })
    });
    let seconds = |v: &serde_json::Value| {
        v.as_u64()
            .or_else(|| v.as_f64().filter(|f| *f > 0.0).map(|f| f.ceil() as u64))
    };
    let retry_after = answer
        .retry_after
        .as_ref()
        .and_then(seconds)
        .or_else(|| retry_after?.trim().parse::<u64>().ok())
        .filter(|s| *s > 0)
        .map(|s| s.min(MAX_RETRY_AFTER));
    let detail = ServiceDetail {
        service_message: clean_text(answer.message.as_ref(), 400),
        action,
        retry_after,
        docs_url: clean_url(answer.docs_url.as_ref()),
    };
    if detail != ServiceDetail::default() {
        error.detail = Some(Box::new(detail));
    }
    error
}

pub(crate) fn network_error(e: reqwest::Error) -> CmdError {
    if e.is_timeout() {
        CmdError::new("offline", "timeout")
    } else if e.is_connect() || e.is_request() {
        CmdError::new("offline", "no_connection")
    } else {
        CmdError::new("unavailable", "network")
    }
}

/// How this build is distributed, for the service's counts (issue #287, 5.3 A): `appstore` (the Mac App Store build,
/// built without `web-purchase`, docs/app-store.md), `flatpak`, `appimage`, else `direct`.
pub(crate) fn channel() -> &'static str {
    if crate::store_review::APP_STORE_BUILD {
        "appstore"
    } else if crate::support::in_flatpak() {
        "flatpak"
    } else if cfg!(target_os = "linux") && std::env::var_os("APPIMAGE").is_some() {
        "appimage"
    } else {
        "direct"
    }
}

/// `SkitchCraft/<version> (<system>; <arch>; <channel>)`, on every request to the service. It counts versions (the
/// support window, docs/cloud-compatibility.md section 5) and tells the service the app understands `426`.
pub(crate) fn user_agent() -> String {
    let system = if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(windows) {
        "windows"
    } else {
        "linux"
    };
    format!(
        "SkitchCraft/{} ({system}; {}; {})",
        env!("CARGO_PKG_VERSION"),
        std::env::consts::ARCH,
        channel()
    )
}

/// The interface language (set by the UI with `cloud_set_language`): the service writes its messages in it.
static UI_LANGUAGE: std::sync::RwLock<String> = std::sync::RwLock::new(String::new());

/// A language tag fit for `Accept-Language` ("fr", "pt-BR"), or None.
fn clean_language(tag: &str) -> Option<String> {
    let tag = tag.trim();
    let ok = (2..=16).contains(&tag.len())
        && tag.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
        && tag.as_bytes()[0].is_ascii_alphabetic();
    ok.then(|| tag.to_owned())
}

fn language_headers() -> reqwest::header::HeaderMap {
    let mut headers = reqwest::header::HeaderMap::new();
    let language = UI_LANGUAGE.read().map(|l| l.clone()).unwrap_or_default();
    if let Ok(value) =
        reqwest::header::HeaderValue::from_str(if language.is_empty() { "en" } else { &language })
    {
        headers.insert(reqwest::header::ACCEPT_LANGUAGE, value);
    }
    headers
}

/// The UI tells the interface language, at start and when it changes.
#[tauri::command]
pub fn cloud_set_language(language: String) {
    if let (Some(tag), Ok(mut current)) = (clean_language(&language), UI_LANGUAGE.write()) {
        *current = tag;
    }
}

pub(crate) fn client() -> Result<reqwest::Client, CmdError> {
    client_builder()
        .timeout(Duration::from_secs(180))
        .build()
        .map_err(|e| CmdError::new("unavailable", format!("http client: {e}")))
}

fn client_builder() -> reqwest::ClientBuilder {
    // reqwest is built without a TLS provider of its own: it uses the one `run()` installed (tls.rs).
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .user_agent(user_agent())
        .default_headers(language_headers())
}

/// The client of uploads: no time limit of its own, since theirs follows the progress (cloud_upload.rs).
fn upload_client() -> Result<reqwest::Client, CmdError> {
    client_builder()
        .build()
        .map_err(|e| CmdError::new("unavailable", format!("http client: {e}")))
}

/// The multipart body of an upload: the picture, then its title and sidecar as JSON. The editable copy is not in it: it
/// travels apart (5.3 N, `cloud_upload_document`).
pub fn multipart_body(boundary: &str, encoded: &Encoded, meta: &serde_json::Value) -> Vec<u8> {
    let ext = if encoded.mime == "image/webp" {
        "webp"
    } else {
        "png"
    };
    let mut body = Vec::with_capacity(encoded.bytes.len() + 4096);
    body.extend_from_slice(
        format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"image\"; filename=\"picture.{ext}\"\r\nContent-Type: {}\r\n\r\n",
            encoded.mime
        )
        .as_bytes(),
    );
    body.extend_from_slice(&encoded.bytes);
    body.extend_from_slice(
        format!("\r\n--{boundary}\r\nContent-Disposition: form-data; name=\"meta\"\r\nContent-Type: application/json\r\n\r\n").as_bytes(),
    );
    body.extend_from_slice(meta.to_string().as_bytes());
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    body
}

/// What the UI gets after publishing: the publication, whether this same picture had been published before, and
/// whether an editable copy waits to be sent (`cloud_upload_document`).
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Published {
    #[serde(flatten)]
    pub publication: Publication,
    pub reused: bool,
    pub copy_pending: bool,
}

/// The picture a share would upload, for the first-share sheet: a small PNG (data URL) of the same render as
/// `cloud_publish` (redactions burned in), and the size of the real picture. The strip is the service's: the sheet
/// draws it from that size.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SharePreview {
    pub url: String,
    pub width: u32,
    pub height: u32,
}

/// Longest side of the first-share preview: sharp on a 2× screen at the sheet's size.
const SHARE_PREVIEW_MAX: u32 = 800;

/// Renders the picture of a share as `cloud_publish` would, without uploading anything.
#[tauri::command]
pub async fn cloud_preview(
    state: Shared<'_>,
    doc_id: u64,
    annotations: Vec<Annotation>,
    crop: Option<Rect>,
    pad: Option<Padding>,
) -> Result<SharePreview, CmdError> {
    let state = state.inner().clone();
    blocking(move || {
        let rendered = render_pipeline(&state, doc_id, &annotations, crop.as_ref(), pad.as_ref())?;
        let small = crate::commands::preview(&rendered.raster, SHARE_PREVIEW_MAX);
        let png = sc_engine::encode(&small, sc_engine::ExportFormat::Png)?;
        Ok(SharePreview {
            url: format!(
                "data:image/png;base64,{}",
                base64::engine::general_purpose::STANDARD.encode(png)
            ),
            width: rendered.raster.width,
            height: rendered.raster.height,
        })
    })
    .await
}

/// Editable copies built with their picture and not sent yet, by upload id: kept for a retry until sent, cancelled
/// or pushed out by newer ones. A copy that could not be built keeps its error, given by `cloud_upload_document`.
static PENDING_COPIES: std::sync::Mutex<Vec<(String, Result<PendingCopy, CmdError>)>> =
    std::sync::Mutex::new(Vec::new());
/// An editable copy: the bytes of its `.skitchcraft` file and that file's version.
type PendingCopy = (bytes::Bytes, u32);
/// Copies kept at most (each up to `max_document_bytes`).
const PENDING_MAX: usize = 3;

fn keep_copy(upload: &str, copy: Result<PendingCopy, CmdError>) {
    if let Ok(mut pending) = PENDING_COPIES.lock() {
        pending.retain(|(id, _)| id != upload);
        pending.push((upload.to_owned(), copy));
        let extra = pending.len().saturating_sub(PENDING_MAX);
        pending.drain(..extra);
    }
}

fn pending_copy(upload: &str) -> Option<Result<PendingCopy, CmdError>> {
    let pending = PENDING_COPIES.lock().ok()?;
    pending
        .iter()
        .find(|(id, _)| id == upload)
        .map(|(_, c)| c.clone())
}

fn forget_copy(upload: &str) {
    if let Ok(mut pending) = PENDING_COPIES.lock() {
        pending.retain(|(id, _)| id != upload);
    }
}

fn check_upload_id(upload: &str) -> Result<(), CmdError> {
    if crate::cloud_upload::valid_upload_id(upload) {
        Ok(())
    } else {
        Err(CmdError::invalid("bad upload id"))
    }
}

/// The picture as it is uploaded: rendered with its redactions burned in, encoded, and the file verified again.
fn picture_for_upload(
    state: &crate::AppState,
    doc_id: u64,
    annotations: &[Annotation],
    crop: Option<&Rect>,
    pad: Option<&Padding>,
    limits: Limits,
) -> Result<Encoded, CmdError> {
    let rendered = render_pipeline(state, doc_id, annotations, crop, pad)?;
    if u64::from(rendered.raster.width) * u64::from(rendered.raster.height) > limits.max_pixels {
        return Err(CmdError::new("too_large", "too_many_pixels"));
    }
    let encoded = encode_for_upload(&rendered.raster)?;
    verify_upload(&encoded, &rendered.raster)?;
    check_limits_with(&encoded, limits)?;
    Ok(encoded)
}

/// Sends a picture and its facts as one form to `path` of the service; an answer that is not a success is an error.
async fn send_picture(
    app: &AppHandle,
    method: reqwest::Method,
    path: &str,
    encoded: Encoded,
    meta: serde_json::Value,
    upload: &str,
    cancel: &crate::cloud_upload::CancelGuard,
) -> Result<crate::cloud_upload::Answer, CmdError> {
    let key = {
        let app = app.clone();
        blocking(move || device_key(&app)).await?
    };
    let mut boundary = [0u8; 12];
    getrandom::fill(&mut boundary)
        .map_err(|e| CmdError::new("unavailable", format!("no random source: {e}")))?;
    let boundary = format!(
        "skitchcraft-{}",
        boundary
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>()
    );
    let body = bytes::Bytes::from(multipart_body(&boundary, &encoded, &meta));
    drop(encoded);
    let client = upload_client()?;
    let url = format!("{}{path}", origin());
    let content_type = format!("multipart/form-data; boundary={boundary}");
    let answer = crate::cloud_upload::Upload {
        app,
        id: upload,
        part: crate::cloud_upload::Part::Picture,
        data: body,
        cancel,
    }
    .send(|body| {
        client
            .request(method.clone(), &url)
            .bearer_auth(&key)
            .header(reqwest::header::CONTENT_TYPE, &content_type)
            .body(body)
    })
    .await?;
    if !(200..300).contains(&answer.status) {
        log::warn!("cloud publish refused: {}", answer.status);
        return Err(service_error(
            answer.status,
            answer.retry_after.as_deref(),
            &answer.body,
        ));
    }
    Ok(answer)
}

/// The languages of a picture (issue #258), as the service keeps them: the one of its texts and all the others.
#[derive(Debug, Deserialize)]
pub struct PictureLanguages {
    main: Option<String>,
    others: Vec<String>,
}

/// Publishes the picture (5.3 N: the picture and its facts only, one request) and answers as soon as its link is
/// ready. `document` (the annotations as the editor keeps them) asks for an editable copy: it is built now, from the
/// same state as the picture, and kept for `cloud_upload_document`. `upload` names this share for the progress events
/// and `cloud_cancel_upload`. `languages` tells the service the languages of the document; the versions it no longer
/// has end, the others are sent with `cloud_publish_language`.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn cloud_publish(
    app: AppHandle,
    state: Shared<'_>,
    doc_id: u64,
    annotations: Vec<Annotation>,
    crop: Option<Rect>,
    pad: Option<Padding>,
    title: String,
    sidecar: Option<serde_json::Value>,
    document: Option<serde_json::Value>,
    upload: String,
    languages: Option<PictureLanguages>,
) -> Result<Published, CmdError> {
    check_upload_id(&upload)?;
    let cancel = crate::cloud_upload::CancelGuard::register(&upload);
    let state = state.inner().clone();
    let limits = current_limits();
    // Render, verify, encode and verify the file again, off the main thread; the editable copy too, its redactions
    // burned in. A copy that cannot be built (too large) does not stop the picture: its error waits for the upload.
    let (encoded, copy) = blocking(move || {
        let encoded = picture_for_upload(
            &state,
            doc_id,
            &annotations,
            crop.as_ref(),
            pad.as_ref(),
            limits,
        )?;
        let copy = document.map(|objects| {
            crate::commands::cloud_document_bytes(
                &state,
                doc_id,
                &objects,
                crop.as_ref(),
                pad.as_ref().and_then(|p| p.backdrop.as_ref()),
            )
            .and_then(|copy| check_document_with(copy.0.len(), limits).map(|()| copy))
            .map(|(bytes, version)| (bytes::Bytes::from(bytes), version))
        });
        Ok((encoded, copy))
    })
    .await?;
    if cancel.cancelled() {
        return Err(CmdError::new("cancelled", "cancelled"));
    }
    let languages = languages.unwrap_or(PictureLanguages {
        main: None,
        others: Vec::new(),
    });
    let meta = serde_json::json!({
        "title": title.chars().take(120).collect::<String>(),
        "app_version": env!("CARGO_PKG_VERSION"),
        "sidecar": sidecar,
        "language": languages.main,
        "languages": languages.others,
    });
    let answer = send_picture(
        &app,
        reqwest::Method::POST,
        "/api/share/exports",
        encoded,
        meta,
        &upload,
        &cancel,
    )
    .await?;
    let publication: Publication = serde_json::from_slice(&answer.body)
        .map_err(|_| CmdError::new("unavailable", "bad_answer"))?;
    let copy_pending = copy.is_some();
    if let Some(copy) = copy {
        keep_copy(&upload, copy);
    }
    Ok(Published {
        publication,
        // A try that had sent everything may have published it: the 200 of the next one is then this share's own.
        reused: answer.status == 200 && !answer.retried_after_full_send,
        copy_pending,
    })
}

/// The path of the version of the publication `id` in `language`.
fn language_path(id: &str, language: &str) -> Result<String, CmdError> {
    let plain = |s: &str| {
        !s.is_empty() && s.len() <= 32 && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
    };
    if !plain(id) || !plain(language) {
        return Err(CmdError::invalid("bad publication or language"));
    }
    Ok(format!("/api/share/exports/{id}/languages/{language}"))
}

/// Publishes the version in `language` of the picture already published as `id` (issue #258): the share page shows it to
/// the people who read that language. The same render, checks and limits as `cloud_publish`.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn cloud_publish_language(
    app: AppHandle,
    state: Shared<'_>,
    id: String,
    language: String,
    doc_id: u64,
    annotations: Vec<Annotation>,
    crop: Option<Rect>,
    pad: Option<Padding>,
    sidecar: Option<serde_json::Value>,
    upload: String,
) -> Result<(), CmdError> {
    check_upload_id(&upload)?;
    let path = language_path(&id, &language)?;
    let cancel = crate::cloud_upload::CancelGuard::register(&upload);
    let state = state.inner().clone();
    let limits = current_limits();
    let encoded = blocking(move || {
        picture_for_upload(
            &state,
            doc_id,
            &annotations,
            crop.as_ref(),
            pad.as_ref(),
            limits,
        )
    })
    .await?;
    let meta = serde_json::json!({ "app_version": env!("CARGO_PKG_VERSION"), "sidecar": sidecar });
    send_picture(
        &app,
        reqwest::Method::PUT,
        &path,
        encoded,
        meta,
        &upload,
        &cancel,
    )
    .await?;
    Ok(())
}

/// The request of an editable copy: `PUT /api/share/exports/<id>/document`, the file as the raw body, with its
/// `.skitchcraft` version.
fn document_request(
    client: &reqwest::Client,
    origin: &str,
    key: &str,
    id: &str,
    version: u32,
    body: reqwest::Body,
) -> reqwest::RequestBuilder {
    client
        .put(format!("{origin}/api/share/exports/{id}/document"))
        .bearer_auth(key)
        .header(reqwest::header::CONTENT_TYPE, "application/x-skitchcraft")
        .header("X-SkitchCraft-Document-Version", version.to_string())
        .body(body)
}

/// Sends the editable copy kept by `cloud_publish` for `upload` to the publication `id` (5.3 N), with progress,
/// cancel and retries; again after a failure (Retry). Answers the publication with its copy. A copy that fails never
/// touches the picture's link.
#[tauri::command]
pub async fn cloud_upload_document(
    app: AppHandle,
    upload: String,
    id: String,
) -> Result<Publication, CmdError> {
    check_upload_id(&upload)?;
    if id.is_empty() || id.len() > 32 || !id.bytes().all(|b| b.is_ascii_alphanumeric()) {
        return Err(CmdError::invalid("bad id"));
    }
    let (data, version) =
        pending_copy(&upload).ok_or_else(|| CmdError::new("not_found", "no_copy"))??;
    let cancel = crate::cloud_upload::CancelGuard::register(&upload);
    let key = {
        let app = app.clone();
        blocking(move || existing_device_key(&app)).await?
    };
    let Some(key) = key else {
        return Err(CmdError::new("not_found", "not_found"));
    };
    let client = upload_client()?;
    let origin = origin();
    let result = crate::cloud_upload::Upload {
        app: &app,
        id: &upload,
        part: crate::cloud_upload::Part::Copy,
        data,
        cancel: &cancel,
    }
    .send(|body| document_request(&client, &origin, &key, &id, version, body))
    .await;
    let answer = match result {
        Err(e) if e.code == "cancelled" => {
            forget_copy(&upload);
            return Err(e);
        }
        other => other?,
    };
    if answer.status != 200 {
        log::warn!("cloud copy refused: {}", answer.status);
        let error = service_error(answer.status, answer.retry_after.as_deref(), &answer.body);
        // Kept for Retry only when trying again can help.
        if matches!(answer.status, 400 | 404 | 413) {
            forget_copy(&upload);
        }
        return Err(error);
    }
    forget_copy(&upload);
    serde_json::from_slice(&answer.body).map_err(|_| CmdError::new("unavailable", "bad_answer"))
}

/// One page of the library (5.3 G): `limit` pictures at most after `cursor`, found by `q`, in the order `sort`, in
/// `folder` (or "root") and with every `tag`. Empty without a device key (nothing was ever published from here).
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn cloud_list_page(
    app: AppHandle,
    limit: u32,
    cursor: Option<String>,
    q: Option<String>,
    sort: Option<String>,
    folder: Option<String>,
    tags: Option<Vec<String>>,
) -> Result<ListPage, CmdError> {
    let key = {
        let app = app.clone();
        blocking(move || existing_device_key(&app)).await?
    };
    let Some(key) = key else {
        return Ok(ListPage {
            exports: Vec::new(),
            next_cursor: None,
            total: Some(0),
        });
    };
    let url = list_url(
        &origin(),
        limit,
        cursor.as_deref(),
        q.as_deref(),
        sort.as_deref(),
        folder.as_deref(),
        tags.as_deref().unwrap_or(&[]),
    )?;
    let response = client()?
        .get(url)
        .bearer_auth(&key)
        .send()
        .await
        .map_err(network_error)?;
    let status = response.status().as_u16();
    let retry_after = retry_after_header(&response);
    let bytes = response.bytes().await.map_err(network_error)?;
    if status != 200 {
        return Err(service_error(status, retry_after.as_deref(), &bytes));
    }
    let page = serde_json::from_slice::<ListAnswer>(&bytes)
        .map_err(|_| CmdError::new("unavailable", "bad_answer"))?;
    Ok(ListPage {
        exports: page.publications(),
        next_cursor: page.next_cursor.filter(|c| !c.is_empty()),
        total: page.total,
    })
}

/// The address of one page of the list; a value the service would refuse is left out or bounded.
fn list_url(
    origin: &str,
    limit: u32,
    cursor: Option<&str>,
    q: Option<&str>,
    sort: Option<&str>,
    folder: Option<&str>,
    tags: &[String],
) -> Result<reqwest::Url, CmdError> {
    let mut url = reqwest::Url::parse(&format!("{origin}/api/share/exports"))
        .map_err(|e| CmdError::new("unavailable", format!("bad origin: {e}")))?;
    {
        let mut pairs = url.query_pairs_mut();
        pairs.append_pair("limit", &limit.clamp(1, 500).to_string());
        if let Some(c) = cursor.filter(|c| !c.is_empty() && c.len() <= 600) {
            pairs.append_pair("cursor", c);
        }
        if let Some(q) = q.map(str::trim).filter(|q| !q.is_empty()) {
            pairs.append_pair("q", &q.chars().take(200).collect::<String>());
        }
        if let Some(s) = sort.filter(|s| LIST_SORTS.contains(s)) {
            pairs.append_pair("sort", s);
        }
        if let Some(f) = folder.filter(|f| !f.is_empty()) {
            pairs.append_pair("folder", &f.chars().take(64).collect::<String>());
        }
        for t in tags.iter().filter(|t| !t.trim().is_empty()).take(20) {
            pairs.append_pair("tag", t);
        }
    }
    Ok(url)
}

#[tauri::command]
pub async fn cloud_list(app: AppHandle) -> Result<Vec<Publication>, CmdError> {
    let key = {
        let app = app.clone();
        blocking(move || existing_device_key(&app)).await?
    };
    let Some(key) = key else {
        return Ok(Vec::new()); // nothing was ever published from this device
    };
    // The whole list, page after page: the first request has no parameter (the newest first, as every service
    // answers), then each follows the cursor the service gave.
    let client = client()?;
    let mut all = Vec::new();
    let mut cursor: Option<String> = None;
    for _ in 0..MAX_LIST_PAGES {
        let mut url = reqwest::Url::parse(&format!("{}/api/share/exports", origin()))
            .map_err(|e| CmdError::new("unavailable", format!("bad origin: {e}")))?;
        if let Some(c) = &cursor {
            url.query_pairs_mut().append_pair("cursor", c);
        }
        let response = client
            .get(url)
            .bearer_auth(&key)
            .send()
            .await
            .map_err(network_error)?;
        let status = response.status().as_u16();
        let retry_after = retry_after_header(&response);
        let bytes = response.bytes().await.map_err(network_error)?;
        if status != 200 {
            return Err(service_error(status, retry_after.as_deref(), &bytes));
        }
        let page = serde_json::from_slice::<ListAnswer>(&bytes)
            .map_err(|_| CmdError::new("unavailable", "bad_answer"))?;
        all.extend(page.publications());
        match page.next_cursor {
            Some(next) if !next.is_empty() && cursor.as_ref() != Some(&next) => cursor = Some(next),
            _ => break,
        }
    }
    Ok(all)
}

/// Changes a picture's title (`PATCH /api/share/exports/<id>`): the service gives it a new address and keeps the
/// former one as a redirect. Answers the publication as it is now.
#[tauri::command]
pub async fn cloud_rename(
    app: AppHandle,
    id: String,
    title: String,
) -> Result<Publication, CmdError> {
    if id.is_empty() || id.len() > 32 || !id.bytes().all(|b| b.is_ascii_alphanumeric()) {
        return Err(CmdError::invalid("bad id"));
    }
    let key = {
        let app = app.clone();
        blocking(move || existing_device_key(&app)).await?
    };
    let Some(key) = key else {
        return Err(CmdError::new("not_found", "not_found"));
    };
    let response = client()?
        .patch(format!("{}/api/share/exports/{id}", origin()))
        .bearer_auth(&key)
        .header(reqwest::header::CONTENT_TYPE, "application/json")
        .body(
            serde_json::json!({ "title": title.chars().take(120).collect::<String>() }).to_string(),
        )
        .send()
        .await
        .map_err(network_error)?;
    let status = response.status().as_u16();
    let retry_after = retry_after_header(&response);
    let bytes = response.bytes().await.map_err(network_error)?;
    if status != 200 {
        return Err(service_error(status, retry_after.as_deref(), &bytes));
    }
    serde_json::from_slice(&bytes).map_err(|_| CmdError::new("unavailable", "bad_answer"))
}

#[tauri::command]
pub async fn cloud_delete(app: AppHandle, id: String) -> Result<(), CmdError> {
    if id.is_empty() || id.len() > 32 || !id.bytes().all(|b| b.is_ascii_alphanumeric()) {
        return Err(CmdError::invalid("bad id"));
    }
    let key = {
        let app = app.clone();
        blocking(move || existing_device_key(&app)).await?
    };
    let Some(key) = key else {
        return Err(CmdError::new("not_found", "not_found"));
    };
    let response = client()?
        .delete(format!("{}/api/share/exports/{id}", origin()))
        .bearer_auth(&key)
        .send()
        .await
        .map_err(network_error)?;
    let status = response.status().as_u16();
    if status == 204 || status == 404 {
        return Ok(()); // already gone counts as deleted
    }
    let retry_after = retry_after_header(&response);
    let bytes = response.bytes().await.map_err(network_error)?;
    Err(service_error(status, retry_after.as_deref(), &bytes))
}

/// A file name for a downloaded document: the title without the characters file systems refuse, never empty.
pub fn document_file_name(title: &str) -> String {
    let name: String = title
        .chars()
        .filter(|c| {
            !c.is_control() && !matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|')
        })
        .take(80)
        .collect();
    let name = name.trim().trim_matches('.').trim();
    format!(
        "{}.skitchcraft",
        if name.is_empty() { "document" } else { name }
    )
}

/// Downloads the editable document of a full-sync share and opens it: the picture and its annotations, as
/// `open_document` gives them. The downloaded file is removed once read; the person saves the drawing where they
/// want.
#[tauri::command]
pub async fn cloud_open_document(
    app: AppHandle,
    id: String,
    title: String,
) -> Result<crate::commands::OpenedDocument, CmdError> {
    if id.is_empty() || id.len() > 32 || !id.bytes().all(|b| b.is_ascii_alphanumeric()) {
        return Err(CmdError::invalid("bad id"));
    }
    let key = {
        let app = app.clone();
        blocking(move || existing_device_key(&app)).await?
    };
    let Some(key) = key else {
        return Err(CmdError::new("not_found", "not_found"));
    };
    let response = client()?
        .get(format!("{}/api/share/exports/{id}/document", origin()))
        .bearer_auth(&key)
        .send()
        .await
        .map_err(network_error)?;
    let status = response.status().as_u16();
    let retry_after = retry_after_header(&response);
    let bytes = response.bytes().await.map_err(network_error)?;
    if status != 200 {
        return Err(service_error(status, retry_after.as_deref(), &bytes));
    }
    // A copy sent under a higher limit of the past still opens.
    if bytes.len() as u64
        > current_limits()
            .max_document_bytes
            .max(MAX_DOCUMENT_BYTES as u64)
    {
        return Err(CmdError::new("too_large", "document_too_large"));
    }
    blocking(move || {
        let mut tag = [0u8; 8];
        getrandom::fill(&mut tag)
            .map_err(|e| CmdError::new("unavailable", format!("no random source: {e}")))?;
        let tag: String = tag.iter().map(|b| format!("{b:02x}")).collect();
        let dir = std::env::temp_dir().join(format!("skitchcraft-cloud-{tag}"));
        std::fs::create_dir_all(&dir)?;
        // named like the title, so the picture opens under that name
        let path = dir.join(document_file_name(&title));
        let opened = std::fs::write(&path, &bytes)
            .map_err(CmdError::from)
            .and_then(|()| crate::commands::open_document_impl(&path));
        let _ = std::fs::remove_dir_all(&dir);
        opened
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn raster(w: u32, h: u32) -> Raster {
        let mut pixels = Vec::with_capacity((w * h * 4) as usize);
        for y in 0..h {
            for x in 0..w {
                pixels.extend_from_slice(&[(x * 7) as u8, (y * 5) as u8, 200, 255]);
            }
        }
        Raster {
            width: w,
            height: h,
            pixels,
        }
    }

    #[test]
    fn upload_is_lossless_webp_and_verifies() {
        let r = raster(64, 48);
        let e = encode_for_upload(&r).unwrap();
        assert_eq!(e.mime, "image/webp");
        assert_eq!(&e.bytes[0..4], b"RIFF");
        verify_upload(&e, &r).unwrap();
        check_limits(&e).unwrap();
    }

    #[test]
    fn a_file_that_differs_from_the_redacted_pixels_is_refused() {
        let mut redacted = raster(32, 32);
        // A black redaction over a square: what the verified render holds.
        for y in 8..16 {
            for x in 8..16 {
                let i = ((y * 32 + x) * 4) as usize;
                redacted.pixels[i..i + 4].copy_from_slice(&[0, 0, 0, 255]);
            }
        }
        // A file made from the picture before the redaction must not pass.
        let leaked = encode_for_upload(&raster(32, 32)).unwrap();
        let err = verify_upload(&leaked, &redacted).unwrap_err();
        assert_eq!(err.code, "redaction_failed");
        // The redacted file passes, and its redacted pixels are black in the file itself.
        let ok = encode_for_upload(&redacted).unwrap();
        verify_upload(&ok, &redacted).unwrap();
        let back = image::load_from_memory(&ok.bytes).unwrap().to_rgba8();
        assert_eq!(back.get_pixel(10, 10).0, [0, 0, 0, 255]);
    }

    #[test]
    fn the_file_holds_no_metadata() {
        let e = encode_for_upload(&raster(16, 16)).unwrap();
        for marker in [&b"EXIF"[..], b"XMP ", b"Exif", b"ICCP"] {
            assert!(!e.bytes.windows(4).any(|w| w == marker), "{marker:?}");
        }
    }

    #[test]
    fn very_long_pictures_are_png() {
        let r = Raster {
            width: 16400,
            height: 1,
            pixels: vec![255; 16400 * 4],
        };
        let e = encode_for_upload(&r).unwrap();
        assert_eq!(e.mime, "image/png");
        verify_upload(&e, &r).unwrap();
    }

    #[test]
    fn limits() {
        let e = Encoded {
            bytes: vec![0; MAX_BYTES + 1],
            mime: "image/png",
            width: 10,
            height: 10,
        };
        assert_eq!(check_limits(&e).unwrap_err().message, "too_large");
        let e = Encoded {
            bytes: vec![],
            mime: "image/png",
            width: 20_000,
            height: 6_000,
        };
        assert_eq!(check_limits(&e).unwrap_err().message, "too_many_pixels");
    }

    #[test]
    fn limits_come_from_the_service_when_it_gives_them() {
        let big = Encoded {
            bytes: vec![0; MAX_BYTES + 1],
            mime: "image/png",
            width: 20_000,
            height: 6_000,
        };
        let raised = limits_from_config(&serde_json::json!({
            "limits": { "max_bytes": 64 * 1024 * 1024, "max_pixels": 200_000_000, "later": 1 }
        }));
        assert!(check_limits_with(&big, raised).is_ok());
        let lowered = limits_from_config(&serde_json::json!({ "limits": { "max_bytes": 10 } }));
        assert_eq!(lowered.max_pixels, MAX_PIXELS);
        assert_eq!(
            check_limits_with(&big, lowered).unwrap_err().message,
            "too_many_pixels"
        );
        // an older service (no limits), odd values: the built-in ones
        for config in [
            serde_json::json!({}),
            serde_json::json!({ "limits": { "max_bytes": "big", "max_pixels": -1 } }),
            serde_json::json!({ "limits": { "max_bytes": 0, "max_pixels": 1.5 } }),
        ] {
            assert_eq!(limits_from_config(&config), BUILT_IN_LIMITS);
        }
    }

    #[test]
    fn odd_or_null_fields_of_a_publication_give_their_default() {
        let p: Publication = serde_json::from_value(serde_json::json!({
            "id": "Ab3dEf7hJk", "kind": null, "title": 7, "width": null, "height": -3, "bytes": "12",
            "views": 1.5, "editable": "yes", "expires_at": 0, "thumb_url": false, "version": null,
            "document_version": "2", "folder_id": 12, "tags": "a", "status": ["active"],
            "open_url": "skitchcraft://cloud/open?id=Ab3dEf7hJk"
        }))
        .unwrap();
        assert_eq!(p.id, "Ab3dEf7hJk");
        assert_eq!(p.kind, "image");
        assert_eq!((p.title.as_str(), p.status.as_str()), ("", ""));
        assert_eq!((p.width, p.height, p.bytes, p.views), (0, 0, 0, 0));
        assert!(!p.editable);
        assert_eq!(p.version, 1);
        assert_eq!(p.expires_at, None);
        assert_eq!(p.thumb_url, None);
        assert_eq!(p.document_version, None);
        assert_eq!(p.folder_id, None);
        assert!(p.tags.is_empty());
    }

    #[test]
    fn only_https_or_this_computer_gets_the_key() {
        assert!(allowed_origin("https://skitchcraft.com/").is_some());
        assert!(allowed_origin("http://localhost:8787").is_some());
        assert!(allowed_origin("http://127.0.0.1:8787").is_some());
        assert!(allowed_origin("http://localhost.evil.example").is_none());
        assert!(allowed_origin("http://127.0.0.1.evil.example").is_none());
        assert!(allowed_origin("http://evil.example").is_none());
        assert!(allowed_origin("https://user:pw@skitchcraft.com").is_none());
    }

    #[test]
    fn device_keys_are_256_bits_base64url() {
        let a = new_device_key().unwrap();
        let b = new_device_key().unwrap();
        assert_ne!(a, b);
        assert!(valid_key(&a));
        assert_eq!(
            base64::engine::general_purpose::URL_SAFE_NO_PAD
                .decode(&a)
                .unwrap()
                .len(),
            32
        );
        assert!(!valid_key("short"));
    }

    #[test]
    fn service_errors_name_the_reason_only() {
        let e = service_error(413, None, br#"{"error":"too_large"}"#);
        assert_eq!((e.code, e.message.as_str()), ("rejected", "too_large"));
        assert_eq!(e.detail, None);
        let e = service_error(503, None, b"<html>oops</html>");
        assert_eq!((e.code, e.message.as_str()), ("unavailable", "http_503"));
        let e = service_error(429, None, br#"{"error":"rate_limited<script>"}"#);
        assert_eq!(e.message, "rate_limitedscript");
    }

    #[test]
    fn service_errors_keep_the_message_action_and_delay() {
        let body = br#"{"error":"rate_limited","message":"Too many\nrequests.","retry_after":3600,
            "action":{"label":"Plans","url":"https://skitchcraft.com/pricing","extra":1},
            "docs_url":"https://skitchcraft.com/help","future_field":{"a":[1,2]}}"#;
        let e = service_error(429, Some("60"), body);
        assert_eq!((e.code, e.message.as_str()), ("rejected", "rate_limited"));
        let d = e.detail.expect("detail");
        assert_eq!(d.service_message.as_deref(), Some("Too many requests."));
        assert_eq!(d.retry_after, Some(3600), "the body wins over the header");
        assert_eq!(
            d.action,
            Some(ServiceAction {
                label: "Plans".into(),
                url: "https://skitchcraft.com/pricing".into()
            })
        );
        assert_eq!(d.docs_url.as_deref(), Some("https://skitchcraft.com/help"));
    }

    #[test]
    fn service_errors_tolerate_unknown_and_odd_fields() {
        // an unknown code with a sentence: the sentence is kept for the UI
        let e = service_error(
            451,
            None,
            br#"{"error":"region_blocked","message":"Not here."}"#,
        );
        assert_eq!(
            (e.code, e.message.as_str()),
            ("unavailable", "region_blocked")
        );
        assert_eq!(
            e.detail.unwrap().service_message.as_deref(),
            Some("Not here.")
        );
        // fields of the wrong type are dropped one by one, never the whole answer
        let e = service_error(
            429,
            Some("120"),
            br#"{"error":"busy","message":42,"retry_after":"soon","action":{"url":"javascript:alert(1)"},"docs_url":"http://x"}"#,
        );
        assert_eq!(e.message, "busy");
        assert_eq!(e.detail.unwrap().retry_after, Some(120), "the header");
        // no `error`, or not a string: the status names it
        let e = service_error(400, None, br#"{"error":{"code":"x"}}"#);
        assert_eq!(e.message, "http_400");
        // 426 and 401 are refusals the UI explains
        let e = service_error(426, None, br#"{"error":"upgrade_required","action":{"label":"Update","url":"https://skitchcraft.com/"}}"#);
        assert_eq!(
            (e.code, e.message.as_str()),
            ("rejected", "upgrade_required")
        );
        assert_eq!(
            e.detail.unwrap().action.unwrap().url,
            "https://skitchcraft.com/"
        );
        let e = service_error(401, None, br#"{"error":"key_revoked"}"#);
        assert_eq!((e.code, e.message.as_str()), ("rejected", "key_revoked"));
        // a silly delay is capped, a date is ignored
        let e = service_error(429, None, br#"{"error":"busy","retry_after":1e12}"#);
        assert_eq!(e.detail.unwrap().retry_after, Some(MAX_RETRY_AFTER));
        let e = service_error(
            429,
            Some("Wed, 21 Oct 2026 07:28:00 GMT"),
            br#"{"error":"busy"}"#,
        );
        assert_eq!(e.detail, None);
    }

    #[test]
    fn the_user_agent_names_version_system_arch_and_channel() {
        let ua = user_agent();
        let rest = ua
            .strip_prefix(concat!("SkitchCraft/", env!("CARGO_PKG_VERSION"), " ("))
            .expect("prefix");
        let parts: Vec<&str> = rest.trim_end_matches(')').split("; ").collect();
        assert_eq!(parts.len(), 3, "{ua}");
        assert!(["macos", "windows", "linux"].contains(&parts[0]));
        assert_eq!(parts[1], std::env::consts::ARCH);
        assert!(["direct", "appstore", "flatpak", "appimage"].contains(&parts[2]));
    }

    #[test]
    fn only_language_tags_go_in_accept_language() {
        assert_eq!(clean_language("fr").as_deref(), Some("fr"));
        assert_eq!(clean_language("pt-BR").as_deref(), Some("pt-BR"));
        assert_eq!(clean_language("x"), None);
        assert_eq!(clean_language("fr\r\nX-Evil: 1"), None);
        assert_eq!(clean_language("1a"), None);
    }

    #[test]
    fn multipart_holds_the_file_and_the_meta() {
        let e = Encoded {
            bytes: b"RIFFxxxxWEBP".to_vec(),
            mime: "image/webp",
            width: 1,
            height: 1,
        };
        let body = multipart_body("b0", &e, &serde_json::json!({"title": "t"}));
        let text = String::from_utf8_lossy(&body);
        assert!(text.starts_with(
            "--b0\r\nContent-Disposition: form-data; name=\"image\"; filename=\"picture.webp\""
        ));
        assert!(text.contains("RIFFxxxxWEBP\r\n--b0\r\n"));
        assert!(text.contains("{\"title\":\"t\"}"));
        assert!(text.ends_with("--b0--\r\n"));
        assert!(
            !text.contains("name=\"document\""),
            "the copy travels apart (5.3 N)"
        );
    }

    #[test]
    fn a_language_goes_to_its_own_address() {
        assert_eq!(
            language_path("Ab3dEf7hJk", "fr").unwrap(),
            "/api/share/exports/Ab3dEf7hJk/languages/fr"
        );
        for (id, language) in [("", "fr"), ("Ab3dEf7hJk", ""), ("../x", "fr"), ("a", "f/r")] {
            assert!(language_path(id, language).is_err());
        }
    }

    #[test]
    fn the_copy_is_put_alone_with_its_version() {
        // what `run()` does first: a client cannot be built without a provider
        crate::tls::install_provider();
        let client = upload_client().unwrap();
        let request = document_request(
            &client,
            "https://skitchcraft.example",
            "k",
            "Ab3dEf7hJk",
            2,
            reqwest::Body::from(b"PK\x03\x04doc".to_vec()),
        )
        .build()
        .unwrap();
        assert_eq!(request.method(), reqwest::Method::PUT);
        assert_eq!(
            request.url().as_str(),
            "https://skitchcraft.example/api/share/exports/Ab3dEf7hJk/document"
        );
        let header = |name: &str| request.headers()[name].to_str().unwrap().to_owned();
        assert_eq!(header("content-type"), "application/x-skitchcraft");
        assert_eq!(header("authorization"), "Bearer k");
        assert_eq!(header("x-skitchcraft-document-version"), "2");
        assert_eq!(
            request.body().unwrap().as_bytes(),
            Some(&b"PK\x03\x04doc"[..])
        );
    }

    #[test]
    fn copies_wait_for_their_upload_and_only_a_few_are_kept() {
        keep_copy("t-a", Ok((bytes::Bytes::from_static(b"a"), 1)));
        keep_copy("t-b", Err(CmdError::new("too_large", "document_too_large")));
        assert_eq!(pending_copy("t-a").unwrap().unwrap().0, &b"a"[..]);
        assert_eq!(
            pending_copy("t-b").unwrap().unwrap_err().message,
            "document_too_large"
        );
        for i in 0..PENDING_MAX {
            keep_copy(&format!("t-x{i}"), Ok((bytes::Bytes::new(), 1)));
        }
        assert!(
            pending_copy("t-a").is_none(),
            "the oldest copies are let go"
        );
        forget_copy("t-x0");
        assert!(pending_copy("t-x0").is_none());
        let limits = Limits {
            max_document_bytes: 10,
            ..BUILT_IN_LIMITS
        };
        assert!(check_document_with(10, limits).is_ok());
        assert_eq!(
            check_document_with(11, limits).unwrap_err().message,
            "document_too_large"
        );
    }

    #[test]
    fn downloaded_documents_get_a_safe_name() {
        assert_eq!(
            document_file_name("Checkout redesign"),
            "Checkout redesign.skitchcraft"
        );
        assert_eq!(document_file_name("a/b:c*?"), "abc.skitchcraft");
        assert_eq!(document_file_name(" .. "), "document.skitchcraft");
        assert_eq!(document_file_name("../../etc"), "etc.skitchcraft");
        assert_eq!(document_file_name(""), "document.skitchcraft");
    }

    #[cfg(not(any(target_os = "macos", windows)))]
    #[test]
    fn the_linux_key_file_is_private() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("cloud-device-key");
        // A leftover temporary file readable by others must not pass its mode on.
        let tmp = file.with_extension("tmp");
        std::fs::write(&tmp, "old").unwrap();
        std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o644)).unwrap();
        keystore::write_private(&file, "k").unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "k");
        assert_eq!(
            std::fs::metadata(&file).unwrap().permissions().mode() & 0o777,
            0o600
        );
    }

    #[test]
    fn a_publication_is_read_with_defaults_for_missing_fields() {
        let p: Publication = serde_json::from_value(serde_json::json!({ "id": "abc" })).unwrap();
        assert_eq!(p.id, "abc");
        assert_eq!(p.kind, "image");
        assert_eq!((p.width, p.height, p.bytes, p.views), (0, 0, 0, 0));
        assert_eq!(p.version, 1);
        assert!(p.url.is_empty() && p.raw_url.is_empty() && p.created_at.is_empty());
        assert_eq!(p.thumb_url, None);
        assert!(p.tags.is_empty());
        assert!(
            serde_json::from_value::<Publication>(serde_json::json!({ "title": "no id" })).is_err()
        );
    }

    #[test]
    fn a_publication_keeps_new_fields_an_unknown_kind_and_ignores_extra_ones() {
        let p: Publication = serde_json::from_value(serde_json::json!({
            "id": "abc", "kind": "video", "thumb_url": "https://x.example/t", "page_views": 3, "raw_hits": 4,
            "updated_at": "2026-12-19T00:00:00.000Z", "version": 2, "document_version": 1, "folder_id": "f1",
            "tags": ["work", 3, null, { "name": "later" }, "Ünïcode"], "a_field_of_tomorrow": { "x": 1 }
        }))
        .unwrap();
        assert_eq!(p.kind, "video");
        assert_eq!(p.thumb_url.as_deref(), Some("https://x.example/t"));
        assert_eq!((p.page_views, p.raw_hits, p.version), (3, 4, 2));
        assert_eq!(p.document_version, Some(1));
        assert_eq!(p.folder_id.as_deref(), Some("f1"));
        assert_eq!(p.tags, vec!["work".to_owned(), "Ünïcode".to_owned()]);
        let tags: Publication =
            serde_json::from_value(serde_json::json!({ "id": "a", "tags": { "later": true } }))
                .unwrap();
        assert!(tags.tags.is_empty());
        // The UI gets camelCase.
        let ui = serde_json::to_value(&p).unwrap();
        assert_eq!(ui["thumbUrl"], "https://x.example/t");
        assert_eq!(ui["pageViews"], 3);
        assert_eq!(ui["documentVersion"], 1);
    }

    #[test]
    fn one_odd_publication_never_empties_the_list() {
        let page: ListAnswer = serde_json::from_slice(
            br#"{"exports": [{"id": "a"}, {"title": "no id"}, {"id": 5}, {"id": "b", "width": "wide"}, {"id": "c", "kind": "video"}],
                 "next_cursor": "xyz", "total": 4, "more": true}"#,
        )
        .unwrap();
        let ids: Vec<String> = page.publications().into_iter().map(|p| p.id).collect();
        // an entry without a string id is left out; an odd field only falls back to its default (1.9)
        assert_eq!(ids, vec!["a".to_owned(), "b".to_owned(), "c".to_owned()]);
        assert_eq!(page.next_cursor.as_deref(), Some("xyz"));
        assert_eq!(page.total, Some(4));
        // An older service: no cursor, no total.
        let old: ListAnswer = serde_json::from_slice(br#"{"exports": [{"id": "a"}]}"#).unwrap();
        assert_eq!(old.next_cursor, None);
        assert_eq!(old.total, None);
        let odd: ListAnswer =
            serde_json::from_slice(br#"{"exports": [], "total": "many"}"#).unwrap();
        assert_eq!(odd.total, None);
        assert_eq!(old.publications().len(), 1);
    }

    #[test]
    fn a_page_address_holds_only_what_the_service_takes() {
        let url = list_url(
            "https://x.example",
            9999,
            Some("abc"),
            Some("  login  "),
            Some("title"),
            Some("f1"),
            &["bug".to_owned(), " ".to_owned(), "ui x".to_owned()],
        )
        .unwrap();
        assert_eq!(
            url.as_str(),
            "https://x.example/api/share/exports?limit=500&cursor=abc&q=login&sort=title&folder=f1&tag=bug&tag=ui+x"
        );
        let bare = list_url(
            "https://x.example",
            0,
            Some(""),
            Some(" "),
            Some("random"),
            None,
            &[],
        )
        .unwrap();
        assert_eq!(bare.as_str(), "https://x.example/api/share/exports?limit=1");
    }

    #[test]
    fn future_samples_a_later_publication_and_page_are_read() {
        let sample = future_sample!("publication");
        let p: Publication = serde_json::from_value(sample["answer"].clone()).unwrap();
        assert_eq!(p.id, "Fu7urePc5k");
        assert_eq!(
            (p.kind.as_str(), p.status.as_str(), p.format.as_str()),
            ("video", "archived", "avif")
        );
        assert_eq!(
            (p.width, p.height, p.bytes),
            (0, 0, 0),
            "null or missing: the default"
        );
        assert_eq!(
            (p.views, p.page_views, p.raw_hits, p.version),
            (11, 5, 6, 3)
        );
        assert_eq!(p.document_version, Some(4));
        assert_eq!(p.folder_id.as_deref(), Some("f_later"));
        assert_eq!(p.tags, vec!["work".to_owned(), "Ünïcode".to_owned()]);
        assert!(!p.watermarked && !p.editable);
        assert_eq!(p.expires_at, None);
        assert!(p.permanent_url.is_empty());
        assert_eq!(
            p.thumb_url.as_deref(),
            Some("https://skitchcraft.com/api/share/thumb/Fu7urePc5k?e=1&s=sig")
        );

        let page: ListAnswer =
            serde_json::from_value(future_sample!("exports-page")["answer"].clone()).unwrap();
        let ids: Vec<String> = page.publications().into_iter().map(|p| p.id).collect();
        assert_eq!(ids, vec!["Ab3dEf7hJk".to_owned(), "Bc4eFg8jKm".to_owned()]);
        assert_eq!(page.next_cursor, None);
    }

    #[test]
    fn future_samples_an_unknown_refusal_keeps_its_sentence_action_and_delay() {
        let sample = future_sample!("error");
        let status = u16::try_from(sample["status"].as_u64().unwrap()).unwrap();
        let body = serde_json::to_vec(&sample["answer"]).unwrap();
        let e = service_error(status, sample["retry_after"].as_str(), &body);
        assert_eq!(
            (e.code, e.message.as_str()),
            ("unavailable", "region_blocked")
        );
        let d = e.detail.expect("detail");
        assert_eq!(
            d.service_message.as_deref(),
            Some("SkitchCraft Cloud is not available in this region.")
        );
        assert_eq!(d.retry_after, Some(3600));
        assert_eq!(
            d.action.map(|a| a.url),
            Some("https://skitchcraft.com/help/regions".to_owned())
        );
        assert_eq!(
            d.docs_url.as_deref(),
            Some("https://skitchcraft.com/help/regions")
        );
    }
}
