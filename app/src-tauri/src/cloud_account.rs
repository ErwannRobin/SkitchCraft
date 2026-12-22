//! SkitchCraft Cloud, stage 2 (issue #243): the account behind the shared links. Sign-in is by e-mail, with no
//! password: the server mails a link and a secret 6-digit code (issue #287, 5.3 J). Either the person confirms the
//! link on the web page, and the app (which polls at the pace the service asks) is signed in, or they type the code
//! here. The app never receives nor shows a code: it only sends the one the person typed.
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

/// An answer of the account API, not read yet: its status, `Retry-After` header and body.
struct Answer {
    status: u16,
    retry_after: Option<String>,
    bytes: Vec<u8>,
}

/// A JSON request to the account API with the device key.
async fn send(
    key: &str,
    method: reqwest::Method,
    path: &str,
    body: Option<Value>,
) -> Result<Answer, CmdError> {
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
    let bytes = response.bytes().await.map_err(network_error)?.to_vec();
    Ok(Answer {
        status,
        retry_after,
        bytes,
    })
}

/// The JSON of a successful answer (null for an empty one), or the service's refusal.
fn read(answer: &Answer) -> Result<Value, CmdError> {
    if !(200..300).contains(&answer.status) {
        return Err(service_error(
            answer.status,
            answer.retry_after.as_deref(),
            &answer.bytes,
        ));
    }
    if answer.bytes.is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_slice(&answer.bytes).map_err(|_| CmdError::new("unavailable", "bad_answer"))
}

/// A JSON call to the account API with the device key; the answer's JSON (null for an empty answer).
async fn call(
    key: &str,
    method: reqwest::Method,
    path: &str,
    body: Option<Value>,
) -> Result<Value, CmdError> {
    read(&send(key, method, path, body).await?)
}

/// The service configuration (issue #287, 5.3 B: limits, plans, features, addresses, notices), with what this build
/// allows: `features.purchases` is false in the Mac App Store build. Public: no device key is sent.
#[tauri::command]
pub async fn cloud_config() -> Result<Value, CmdError> {
    let response = client()?
        .get(format!("{}/api/share/config", origin()))
        .send()
        .await
        .map_err(network_error)?;
    let status = response.status().as_u16();
    let retry_after = retry_after_header(&response);
    let bytes = response.bytes().await.map_err(network_error)?;
    if !(200..300).contains(&status) {
        return Err(service_error(status, retry_after.as_deref(), &bytes));
    }
    let config: Value =
        serde_json::from_slice(&bytes).map_err(|_| CmdError::new("unavailable", "bad_answer"))?;
    if config.is_object() {
        crate::publish::remember_limits(&config);
    }
    Ok(config_with_build(config))
}

/// Turns off the purchases this build may not offer (the UI reads the rest tolerantly).
fn config_with_build(mut config: Value) -> Value {
    if !config.is_object() {
        return Value::Null;
    }
    if let Some(features) = config.get_mut("features").and_then(Value::as_object_mut) {
        let offered = features
            .get("purchases")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        features.insert(
            "purchases".into(),
            Value::Bool(offered && PURCHASES_IN_THIS_BUILD),
        );
    }
    config
}

/// A plan id as the service writes them (`pro`, `studio`): sent back only in that form.
fn valid_plan(id: &str) -> bool {
    (1..=32).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || b == b'-')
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

/// Mails a sign-in link and code to `email`. Answers `{ request, expires_at, poll_after?, resend_after? }`: the app
/// polls, and the person may type the mailed code (`cloud_sign_in_code`).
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

/// The state of a sign-in: `{ status: pending | done | expired | cancelled, account?, poll_after? }` (an unknown status
/// is passed on: the UI stops waiting).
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

/// The code the person typed, as the service reads it: 6 digits, spaces and dashes left out (a pasted code). None when
/// it cannot be one.
fn typed_code(code: &str) -> Option<String> {
    let digits: String = code
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '-')
        .collect();
    (digits.len() == 6 && digits.bytes().all(|b| b.is_ascii_digit())).then_some(digits)
}

/// The answer to a typed code, for the UI: the poll's answer once signed in (`{ status: done, account }`), or
/// `{ status: wrong_code, attempts_left }`, or `{ status: expired }` (too old, cancelled, or no tries left). Any other
/// refusal (rate_limited…) is an error, as elsewhere.
fn code_answer(answer: &Answer) -> Result<Value, CmdError> {
    if answer.status == 400 || answer.status == 410 {
        let body: Value = serde_json::from_slice(&answer.bytes).unwrap_or(Value::Null);
        match body.get("error").and_then(Value::as_str) {
            Some("wrong_code") => {
                let left = body
                    .get("attempts_left")
                    .and_then(Value::as_u64)
                    .unwrap_or(0)
                    .min(99);
                return Ok(serde_json::json!({ "status": "wrong_code", "attempts_left": left }));
            }
            Some("expired") => return Ok(serde_json::json!({ "status": "expired" })),
            _ => {}
        }
    }
    let mut value = read(answer)?;
    if let Some(account) = value.get_mut("account") {
        *account = with_build(account.take());
    }
    Ok(value)
}

/// Signs in with the code of the sign-in mail, typed by the person: see `code_answer`.
#[tauri::command]
pub async fn cloud_sign_in_code(
    app: AppHandle,
    request: String,
    code: String,
) -> Result<Value, CmdError> {
    if !valid_request(&request) {
        return Err(CmdError::invalid("bad request id"));
    }
    let Some(code) = typed_code(&code) else {
        return Ok(serde_json::json!({ "status": "wrong_code", "attempts_left": Value::Null }));
    };
    let Some(key) = existing_key(&app).await? else {
        return Err(CmdError::new("not_found", "not_found"));
    };
    let answer = send(
        &key,
        reqwest::Method::POST,
        &format!("/api/account/sign-in/{request}/code"),
        Some(serde_json::json!({ "code": code })),
    )
    .await?;
    code_answer(&answer)
}

/// Deletes the account this device is signed in to (issue #287, 5.3 K): the service cancels the subscription and erases
/// the pictures, folders, tags and devices; then the key, revoked by the deletion, is forgotten here.
#[tauri::command]
pub async fn cloud_delete_account(app: AppHandle) -> Result<(), CmdError> {
    let Some(key) = existing_key(&app).await? else {
        return Err(CmdError::new("rejected", "not_signed_in"));
    };
    call(&key, reqwest::Method::DELETE, "/api/account", None).await?;
    blocking(move || keystore::delete(&app)).await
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

/// The devices signed in to the account: `{ devices: [{ id, label, last_used_at, current }] }`. Null when this device
/// never used the service, or when the service does not list them (an older one).
#[tauri::command]
pub async fn cloud_devices(app: AppHandle) -> Result<Value, CmdError> {
    let Some(key) = existing_key(&app).await? else {
        return Ok(Value::Null);
    };
    devices_answer(&send(&key, reqwest::Method::GET, "/api/account/devices", None).await?)
}

fn devices_answer(answer: &Answer) -> Result<Value, CmdError> {
    if matches!(answer.status, 404 | 405) {
        return Ok(Value::Null);
    }
    read(answer)
}

/// A device id as the service gives it: opaque, but only what fits in a path.
fn valid_device(id: &str) -> bool {
    (1..=64).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// Signs another device of the account out. Its pictures stay with the account.
#[tauri::command]
pub async fn cloud_device_sign_out(app: AppHandle, id: String) -> Result<(), CmdError> {
    if !valid_device(&id) {
        return Err(CmdError::invalid("bad device id"));
    }
    let Some(key) = existing_key(&app).await? else {
        return Err(CmdError::new("rejected", "not_signed_in"));
    };
    let path = format!("/api/account/devices/{id}");
    match call(&key, reqwest::Method::DELETE, &path, None).await {
        // already signed out, from there or elsewhere
        Err(e) if e.code == "not_found" => Ok(()),
        answer => answer.map(|_| ()),
    }
}

/// Whether a sign-out that failed with `e` still forgets the key here.
fn key_is_done(e: &CmdError, forget: bool) -> bool {
    e.code == "not_found"
        || e.message == "key_revoked"
        || (forget && matches!(e.code, "offline" | "unavailable"))
}

/// Signs this device out: its key is revoked on the server, then forgotten here. The pictures stay with the account.
/// `forget`: the app knows this device is signed in, so the key goes even when the service does not answer (only this
/// device ever held it). Without it the key stays: the key of a device with no account is all that owns its pictures.
#[tauri::command]
pub async fn cloud_sign_out(app: AppHandle, forget: Option<bool>) -> Result<(), CmdError> {
    let Some(key) = existing_key(&app).await? else {
        return Ok(());
    };
    match call(&key, reqwest::Method::POST, "/api/account/sign-out", None).await {
        // Already revoked or unknown: forget it all the same. This is also how the app reconnects a device whose key
        // was revoked (key_revoked): the next sign-in or publish makes a new key.
        Ok(_) => {}
        Err(e) if key_is_done(&e, forget.unwrap_or(false)) => {}
        Err(e) => return Err(e),
    }
    blocking(move || keystore::delete(&app)).await
}

/// The address of a page to pay for a plan (`interval`: month or year; `plan`: an id of the configuration, none for
/// Pro), or of the customer portal (`interval`: none). Not in the Mac App Store build.
#[tauri::command]
pub async fn cloud_billing_page(
    app: AppHandle,
    interval: Option<String>,
    plan: Option<String>,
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
                Some(checkout_body(i, plan.as_deref())?),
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

/// The checkout request: no `plan` means Pro (what the service assumes for the first apps).
fn checkout_body(interval: &str, plan: Option<&str>) -> Result<Value, CmdError> {
    match plan {
        None => Ok(serde_json::json!({ "interval": interval })),
        Some(p) if valid_plan(p) => Ok(serde_json::json!({ "interval": interval, "plan": p })),
        Some(_) => Err(CmdError::invalid("bad plan")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sign_out_keeps_a_key_the_service_did_not_answer_for() {
        let offline = CmdError::new("offline", "timeout");
        assert!(!key_is_done(&offline, false), "it may own pictures");
        assert!(key_is_done(&offline, true));
        assert!(key_is_done(&CmdError::new("unavailable", "x"), true));
        assert!(!key_is_done(&CmdError::new("rejected", "x"), true));
        assert!(key_is_done(
            &CmdError::new("rejected", "key_revoked"),
            false
        ));
    }

    #[test]
    fn devices_of_an_older_service_are_null() {
        let answer = |status, body: &str| Answer {
            status,
            retry_after: None,
            bytes: body.as_bytes().to_vec(),
        };
        for status in [404, 405] {
            assert_eq!(devices_answer(&answer(status, "{}")).unwrap(), Value::Null);
        }
        assert_eq!(
            devices_answer(&answer(200, r#"{"devices":[]}"#)).unwrap(),
            serde_json::json!({ "devices": [] })
        );
        assert!(devices_answer(&answer(503, "{}")).is_err());
    }

    #[test]
    fn device_ids_fit_in_a_path() {
        assert!(valid_device("0123456789abcdef"));
        for bad in ["", "a/b", "..", "a?b", "é", &"a".repeat(65)] {
            assert!(!valid_device(bad), "{bad}");
        }
    }

    #[test]
    fn config_purchases_follow_the_build() {
        let config = config_with_build(serde_json::json!({
            "api": 1, "features": { "purchases": true, "publish": true }, "future": [1]
        }));
        assert_eq!(
            config["features"]["purchases"],
            Value::Bool(PURCHASES_IN_THIS_BUILD)
        );
        assert_eq!(config["features"]["publish"], Value::Bool(true));
        assert_eq!(
            config["future"],
            serde_json::json!([1]),
            "unknown fields kept"
        );
        assert_eq!(config_with_build(serde_json::json!([1, 2])), Value::Null);
        assert_eq!(
            config_with_build(serde_json::json!({ "api": 1 }))["api"],
            1,
            "no features: left as is"
        );
    }

    #[test]
    fn checkout_names_a_plan_only_when_asked() {
        assert_eq!(
            checkout_body("year", None).unwrap(),
            serde_json::json!({ "interval": "year" })
        );
        assert_eq!(
            checkout_body("month", Some("studio")).unwrap(),
            serde_json::json!({ "interval": "month", "plan": "studio" })
        );
        assert!(checkout_body("month", Some("../x")).is_err());
        assert!(checkout_body("month", Some("")).is_err());
        assert!(checkout_body("month", Some("Pro")).is_err());
    }

    #[test]
    fn purchases_follow_the_build() {
        let account = with_build(serde_json::json!({ "plan": "free", "purchases": true }));
        assert_eq!(account["purchases"], Value::Bool(PURCHASES_IN_THIS_BUILD));
        let off = with_build(serde_json::json!({ "purchases": false }));
        assert_eq!(off["purchases"], Value::Bool(false));
    }

    fn answer(status: u16, body: &str) -> Answer {
        Answer {
            status,
            retry_after: None,
            bytes: body.as_bytes().to_vec(),
        }
    }

    #[test]
    fn typed_codes_are_six_digits_pasted_or_typed() {
        assert_eq!(typed_code("042917").as_deref(), Some("042917"));
        assert_eq!(typed_code(" 042 917\n").as_deref(), Some("042917"));
        assert_eq!(typed_code("042-917").as_deref(), Some("042917"));
        assert_eq!(typed_code("04291"), None);
        assert_eq!(typed_code("0429177"), None);
        assert_eq!(typed_code("04291a"), None);
        assert_eq!(
            typed_code("０４２９１７"),
            None,
            "full-width digits are not sent"
        );
    }

    #[test]
    fn code_answers_name_the_outcome() {
        let wrong = code_answer(&answer(
            400,
            r#"{"error":"wrong_code","message":"x","attempts_left":3}"#,
        ))
        .unwrap();
        assert_eq!(
            wrong,
            serde_json::json!({ "status": "wrong_code", "attempts_left": 3 })
        );
        let expired = code_answer(&answer(410, r#"{"error":"expired"}"#)).unwrap();
        assert_eq!(expired, serde_json::json!({ "status": "expired" }));
        let done = code_answer(&answer(
            200,
            r#"{"status":"done","account":{"purchases":true},"poll_after":3}"#,
        ))
        .unwrap();
        assert_eq!(done["status"], "done");
        assert_eq!(
            done["account"]["purchases"],
            Value::Bool(PURCHASES_IN_THIS_BUILD)
        );
        let limited = code_answer(&answer(429, r#"{"error":"rate_limited"}"#)).unwrap_err();
        assert_eq!(limited.message, "rate_limited");
        let bad = code_answer(&answer(400, r#"{"error":"bad_request"}"#)).unwrap_err();
        assert_eq!(bad.message, "bad_request");
    }

    #[test]
    fn request_ids_are_checked() {
        assert!(valid_request("ABCDEFGHJKMNPQRSTUVWXYZ2"));
        assert!(!valid_request("../../api/share/exports/1"));
        assert!(!valid_request("short"));
    }
    #[test]
    fn future_samples_pass_through_with_what_this_build_allows() {
        // The configuration and the account go to the UI as the service wrote them (cloud.ts reads them): every
        // unknown field and value stays, only `purchases` follows the build.
        let config = config_with_build(future_sample!("config")["answer"].clone());
        assert_eq!(config["api"], 2);
        assert_eq!(config["plans"][2]["id"], "team");
        assert_eq!(config["features"]["teleport"], true);
        assert_eq!(
            config["features"]["purchases"],
            Value::Bool(PURCHASES_IN_THIS_BUILD)
        );
        let account = with_build(future_sample!("account")["answer"].clone());
        assert_eq!(account["plan"], "team");
        assert_eq!(account["subscription"]["status"], "on_hold");
        assert_eq!(account["team"]["name"], "Studio Ada");
        assert_eq!(account["purchases"], Value::Bool(PURCHASES_IN_THIS_BUILD));
    }

    #[test]
    fn future_samples_a_wrong_code_with_new_fields_is_read() {
        let sample = future_sample!("wrong-code");
        let status = u16::try_from(sample["status"].as_u64().unwrap()).unwrap();
        let wrong = code_answer(&answer(status, &sample["answer"].to_string())).unwrap();
        assert_eq!(
            wrong,
            serde_json::json!({ "status": "wrong_code", "attempts_left": 2 })
        );
        // a sign-in status this version does not know is passed on as it is (the UI stops waiting)
        let status = future_sample!("sign-in-status");
        let read = code_answer(&answer(200, &status["answer"].to_string())).unwrap();
        assert_eq!(read["status"], "needs_approval");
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
    // only a page of the service itself; its path is the service's to choose (C2)
    if !is_service_page(url, &origin()) {
        return Err(CmdError::new("unavailable", "bad_answer"));
    }
    Ok(url.to_owned())
}

/// Whether `url` is a page of the service at `origin` (same scheme, host and port; no user name).
fn is_service_page(url: &str, origin: &str) -> bool {
    match (reqwest::Url::parse(url), reqwest::Url::parse(origin)) {
        (Ok(u), Ok(o)) => {
            u.origin() == o.origin()
                && u.username().is_empty()
                && u.password().is_none()
                && url.len() <= 2048
        }
        _ => false,
    }
}

#[cfg(test)]
mod web_link_tests {
    use super::is_service_page;

    #[test]
    fn the_web_link_may_be_any_page_of_the_service_only() {
        let o = "https://skitchcraft.com";
        assert!(is_service_page(
            "https://skitchcraft.com/library/open?t=abc",
            o
        ));
        assert!(is_service_page(
            "https://skitchcraft.com/library/v2/enter?token=abc",
            o
        ));
        for bad in [
            "https://skitchcraft.com.evil.example/library/open?t=abc",
            "https://evil.example/https://skitchcraft.com/",
            "http://skitchcraft.com/library/open?t=abc",
            "https://me@skitchcraft.com/library",
            "javascript:alert(1)",
            "",
        ] {
            assert!(!is_service_page(bad, o), "{bad}");
        }
        assert!(is_service_page(
            "http://localhost:8787/library/open?t=a",
            "http://localhost:8787"
        ));
    }
}
