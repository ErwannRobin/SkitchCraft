//! SkitchCraft Cloud, stage 2 (issue #243): the account behind the shared links. Sign-in is by e-mail link, with no
//! password: the server mails a link, the person confirms it on the web page, and the app (which polls) is signed in.
//! The device key (publish.rs) stays the only credential: once signed in, it acts for the account. Signing out revokes
//! it on the server and forgets it here; the next publish makes a new one.
//!
//! The Mac App Store build has no purchase: it is built without the `web-purchase` feature (docs/app-store.md), so it
//! never offers Pro nor opens the payment pages. A Pro plan bought elsewhere still applies once signed in.

use serde_json::Value;
use tauri::AppHandle;

use crate::commands::blocking;
use crate::error::CmdError;
use crate::publish::{
    client, device_key, existing_device_key, keystore, network_error, origin, retry_after_header,
    service_error,
};

/// What this build may sell: the payment pages are left out of the Mac App Store build.
const PURCHASES_IN_THIS_BUILD: bool = cfg!(feature = "web-purchase");

fn device_label() -> &'static str {
    if cfg!(target_os = "macos") {
        "macOS"
    } else if cfg!(windows) {
        "Windows"
    } else {
        "Linux"
    }
}

async fn existing_key(app: &AppHandle) -> Result<Option<String>, CmdError> {
    let app = app.clone();
    blocking(move || existing_device_key(&app)).await
}

/// A JSON call to the account API with the device key; the answer's JSON (null for an empty answer).
async fn call(
    key: &str,
    method: reqwest::Method,
    path: &str,
    body: Option<Value>,
) -> Result<Value, CmdError> {
    let mut request = client()?
        .request(method, format!("{}{path}", origin()))
        .bearer_auth(key);
    if let Some(body) = body {
        request = request
            .header("Content-Type", "application/json")
            .body(body.to_string());
    }
    let response = request.send().await.map_err(network_error)?;
    let status = response.status().as_u16();
    let retry_after = retry_after_header(&response);
    let bytes = response.bytes().await.map_err(network_error)?;
    if !(200..300).contains(&status) {
        return Err(service_error(status, retry_after.as_deref(), &bytes));
    }
    if bytes.is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_slice(&bytes).map_err(|_| CmdError::new("unavailable", "bad_answer"))
}

/// Adds what this build allows to the account the server describes.
fn with_build(mut account: Value) -> Value {
    if let Some(o) = account.as_object_mut() {
        let offered = o.get("purchases").and_then(Value::as_bool).unwrap_or(false);
        o.insert(
            "purchases".into(),
            Value::Bool(offered && PURCHASES_IN_THIS_BUILD),
        );
    }
    account
}

/// The account (or this device, signed out): plan, storage, subscription. Null when nothing was ever shared from this
/// device and it never signed in (no key: nothing to ask).
#[tauri::command]
pub async fn cloud_account(app: AppHandle) -> Result<Value, CmdError> {
    let Some(key) = existing_key(&app).await? else {
        return Ok(Value::Null);
    };
    Ok(with_build(
        call(&key, reqwest::Method::GET, "/api/account", None).await?,
    ))
}

/// Mails a sign-in link to `email`. Answers `{ request, code, expires_at }`: the app shows the code and polls.
#[tauri::command]
pub async fn cloud_sign_in(
    app: AppHandle,
    email: String,
    locale: String,
) -> Result<Value, CmdError> {
    if email.trim().is_empty() || email.len() > 254 {
        return Err(CmdError::new("rejected", "invalid_email"));
    }
    let key = {
        let app = app.clone();
        blocking(move || device_key(&app)).await?
    };
    let locale: String = locale
        .chars()
        .filter(char::is_ascii_alphabetic)
        .take(2)
        .collect();
    call(
        &key,
        reqwest::Method::POST,
        "/api/account/sign-in",
        Some(serde_json::json!({ "email": email.trim(), "device": device_label(), "locale": locale })),
    )
    .await
}

fn valid_request(id: &str) -> bool {
    id.len() == 24 && id.bytes().all(|b| b.is_ascii_alphanumeric())
}

/// The state of a sign-in: `{ status: pending | done | expired | cancelled, account? }`.
#[tauri::command]
pub async fn cloud_sign_in_status(app: AppHandle, request: String) -> Result<Value, CmdError> {
    if !valid_request(&request) {
        return Err(CmdError::invalid("bad request id"));
    }
    let Some(key) = existing_key(&app).await? else {
        return Err(CmdError::new("not_found", "not_found"));
    };
    let mut answer = call(
        &key,
        reqwest::Method::GET,
        &format!("/api/account/sign-in/{request}"),
        None,
    )
    .await?;
    if let Some(account) = answer.get_mut("account") {
        *account = with_build(account.take());
    }
    Ok(answer)
}

/// Stops waiting for a sign-in: its link no longer works.
#[tauri::command]
pub async fn cloud_sign_in_cancel(app: AppHandle, request: String) -> Result<(), CmdError> {
    if !valid_request(&request) {
        return Err(CmdError::invalid("bad request id"));
    }
    if let Some(key) = existing_key(&app).await? {
        call(
            &key,
            reqwest::Method::DELETE,
            &format!("/api/account/sign-in/{request}"),
            None,
        )
        .await?;
    }
    Ok(())
}

/// Signs this device out: its key is revoked on the server, then forgotten here. The pictures stay with the account.
#[tauri::command]
pub async fn cloud_sign_out(app: AppHandle) -> Result<(), CmdError> {
    let Some(key) = existing_key(&app).await? else {
        return Ok(());
    };
    match call(&key, reqwest::Method::POST, "/api/account/sign-out", None).await {
        // Already revoked or unknown: forget it all the same. This is also how the app reconnects a device whose key
        // was revoked (key_revoked): the next sign-in or publish makes a new key.
        Ok(_) => {}
        Err(e) if e.code == "not_found" || e.message == "key_revoked" => {}
        Err(e) => return Err(e),
    }
    blocking(move || keystore::delete(&app)).await
}

/// The address of a page to pay for Pro (`interval`: month or year), or of the customer portal (`interval`: none).
/// Not in the Mac App Store build.
#[tauri::command]
pub async fn cloud_billing_page(
    app: AppHandle,
    interval: Option<String>,
) -> Result<String, CmdError> {
    if !PURCHASES_IN_THIS_BUILD {
        return Err(CmdError::new("unavailable", "no purchase in this build"));
    }
    let Some(key) = existing_key(&app).await? else {
        return Err(CmdError::new("rejected", "sign_in_required"));
    };
    let answer = match interval.as_deref() {
        Some(i @ ("month" | "year")) => {
            call(
                &key,
                reqwest::Method::POST,
                "/api/account/checkout",
                Some(serde_json::json!({ "interval": i })),
            )
            .await?
        }
        Some(_) => return Err(CmdError::invalid("bad interval")),
        None => call(&key, reqwest::Method::POST, "/api/account/portal", None).await?,
    };
    let url = answer
        .get("url")
        .and_then(Value::as_str)
        .unwrap_or_default();
    // Only Stripe's own pages are opened.
    match reqwest::Url::parse(url) {
        Ok(u)
            if u.scheme() == "https"
                && u.host_str()
                    .is_some_and(|h| h == "stripe.com" || h.ends_with(".stripe.com")) =>
        {
            Ok(url.to_owned())
        }
        _ => Err(CmdError::new("unavailable", "bad_answer")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn purchases_follow_the_build() {
        let account = with_build(serde_json::json!({ "plan": "free", "purchases": true }));
        assert_eq!(account["purchases"], Value::Bool(PURCHASES_IN_THIS_BUILD));
        let off = with_build(serde_json::json!({ "purchases": false }));
        assert_eq!(off["purchases"], Value::Bool(false));
    }

    #[test]
    fn request_ids_are_checked() {
        assert!(valid_request("ABCDEFGHJKMNPQRSTUVWXYZ2"));
        assert!(!valid_request("../../api/share/exports/1"));
        assert!(!valid_request("short"));
    }
}

/// A one-time link (a few minutes) that signs the browser in to this device's library on skitchcraft.com: the whole
/// list, with every detail and action (docs/decisions.md D22). The app opens it in the browser.
#[tauri::command]
pub async fn cloud_web_link(app: AppHandle) -> Result<String, CmdError> {
    let Some(key) = existing_key(&app).await? else {
        return Err(CmdError::new("not_found", "not_found")); // nothing was ever shared from this device
    };
    let answer = call(&key, reqwest::Method::POST, "/api/account/web-link", None).await?;
    let url = answer["url"].as_str().unwrap_or_default();
    // only a page of the service itself
    if !url.starts_with(&format!("{}/library/open?t=", origin())) {
        return Err(CmdError::new("unavailable", "bad_answer"));
    }
    Ok(url.to_owned())
}
