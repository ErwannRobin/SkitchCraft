//! SkitchCraft Cloud (issue #287, 5.3 R and H): folders and tags of the owner's pictures, and changes of a picture's
//! facts, one at a time or for a selection. Folders and tags live on the service, so every device and the web library
//! show the same arrangement. Answers are read tolerantly (C1): an entry that cannot be read is left out alone, and an
//! odd field falls back to its default.
//!
//! A tag is known by its name (decision 1): the name is percent-encoded in the path by the URL builder, never by hand.

use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{Value, json};
use tauri::AppHandle;

use crate::commands::blocking;
use crate::error::CmdError;
use crate::publish::{
    Publication, client, existing_device_key, network_error, origin, retry_after_header,
    service_error,
};

/// Ids a batch request takes at most (`limits.batch_max` of the configuration, decision 9): a larger selection is sent
/// in several requests.
const BATCH_MAX: usize = 500;

/// A folder (`GET /api/share/folders`): `parent_id` none is the root.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CloudFolder {
    pub id: String,
    pub name: String,
    pub parent_id: Option<String>,
    pub count: u64,
    pub updated_at: Option<String>,
}

/// A tag (`GET /api/share/tags`): its name, its colour (`#rrggbb`, none when the answer has no usable one) and how
/// many pictures have it.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CloudTag {
    pub name: String,
    pub color: Option<String>,
    pub count: u64,
}

/// The result of one id of a batch.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BatchResult {
    pub id: String,
    pub ok: bool,
    pub error: Option<String>,
}

/// A change of a picture's facts, as the UI sends it. A field left out is not touched; `folderId: null` is the root.
#[derive(Debug, Clone, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FactsChange {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default, deserialize_with = "present")]
    pub folder_id: Option<Option<String>>,
    #[serde(default)]
    pub tags: Option<Vec<String>>,
    /// Batch only: delete the pictures.
    #[serde(default)]
    pub delete: bool,
}

/// A field that is there, even as null (`Some(None)`), apart from one left out (`None`).
fn present<'de, D: Deserializer<'de>>(d: D) -> Result<Option<Option<String>>, D::Error> {
    Option::<String>::deserialize(d).map(Some)
}

fn text(v: &Value, key: &str) -> Option<String> {
    v.get(key).and_then(Value::as_str).map(str::to_owned)
}

fn count(v: &Value) -> u64 {
    v.get("count").and_then(Value::as_u64).unwrap_or(0)
}

/// The folders of an answer `{folders: [...]}`; an entry without an id is left out.
pub fn folders_from(answer: &Value) -> Vec<CloudFolder> {
    list(answer, "folders")
        .iter()
        .filter_map(folder_from)
        .collect()
}

fn folder_from(v: &Value) -> Option<CloudFolder> {
    let id = text(v, "id").filter(|s| !s.is_empty())?;
    Some(CloudFolder {
        name: text(v, "name").unwrap_or_default(),
        parent_id: text(v, "parent_id").filter(|s| !s.is_empty()),
        count: count(v),
        updated_at: text(v, "updated_at"),
        id,
    })
}

/// The tags of an answer `{tags: [...]}`; an entry without a name is left out.
pub fn tags_from(answer: &Value) -> Vec<CloudTag> {
    list(answer, "tags").iter().filter_map(tag_from).collect()
}

fn tag_from(v: &Value) -> Option<CloudTag> {
    let name = text(v, "name").filter(|s| !s.is_empty())?;
    let color = text(v, "color").filter(|c| {
        c.len() == 7 && c.starts_with('#') && c[1..].bytes().all(|b| b.is_ascii_hexdigit())
    });
    Some(CloudTag {
        name,
        color,
        count: count(v),
    })
}

/// The results of a batch answer, in the order of `ids`: an id the answer does not name failed.
pub fn batch_results_from(ids: &[String], answer: &Value) -> Vec<BatchResult> {
    let given: Vec<(String, bool, Option<String>)> = list(answer, "results")
        .iter()
        .filter_map(|r| {
            let id = text(r, "id")?;
            let ok = r.get("ok").and_then(Value::as_bool).unwrap_or(false);
            Some((id, ok, text(r, "error")))
        })
        .collect();
    ids.iter()
        .map(|id| match given.iter().find(|(g, _, _)| g == id) {
            Some((_, true, _)) => BatchResult {
                id: id.clone(),
                ok: true,
                error: None,
            },
            Some((_, false, error)) => BatchResult {
                id: id.clone(),
                ok: false,
                error: Some(error.clone().unwrap_or_else(|| "not_found".to_owned())),
            },
            None => BatchResult {
                id: id.clone(),
                ok: false,
                error: Some("unavailable".to_owned()),
            },
        })
        .collect()
}

fn list<'a>(answer: &'a Value, key: &str) -> &'a [Value] {
    answer
        .get(key)
        .and_then(Value::as_array)
        .map_or(&[], Vec::as_slice)
}

/// The body of a change: only the fields given; `delete` alone when it deletes.
pub fn change_body(change: &FactsChange) -> Result<Value, CmdError> {
    if change.delete {
        return Ok(json!({ "delete": true }));
    }
    let mut body = serde_json::Map::new();
    if let Some(title) = &change.title {
        body.insert(
            "title".into(),
            json!(title.chars().take(120).collect::<String>()),
        );
    }
    if let Some(folder) = &change.folder_id {
        if let Some(id) = folder {
            check_folder_id(id)?;
        }
        body.insert("folder_id".into(), json!(folder));
    }
    if let Some(tags) = &change.tags {
        let tags: Vec<&str> = tags
            .iter()
            .map(|t| t.trim())
            .filter(|t| !t.is_empty())
            .collect();
        body.insert("tags".into(), json!(tags));
    }
    Ok(Value::Object(body))
}

fn check_picture_id(id: &str) -> Result<(), CmdError> {
    if id.is_empty() || id.len() > 32 || !id.bytes().all(|b| b.is_ascii_alphanumeric()) {
        return Err(CmdError::invalid("bad id"));
    }
    Ok(())
}

fn check_folder_id(id: &str) -> Result<(), CmdError> {
    if id.is_empty()
        || id.len() > 64
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return Err(CmdError::invalid("bad folder id"));
    }
    Ok(())
}

fn check_tag_name(name: &str) -> Result<(), CmdError> {
    if name.trim().is_empty() || name.chars().count() > 200 {
        return Err(CmdError::invalid("bad tag name"));
    }
    Ok(())
}

/// The service address of `segments` under `/api/share`, each percent-encoded (a tag's name may hold `/`, `%`, spaces).
pub fn api_url(segments: &[&str]) -> Result<reqwest::Url, CmdError> {
    let mut url = reqwest::Url::parse(&format!("{}/api/share", origin()))
        .map_err(|e| CmdError::new("unavailable", format!("bad origin: {e}")))?;
    url.path_segments_mut()
        .map_err(|()| CmdError::new("unavailable", "bad origin"))?
        .extend(segments);
    Ok(url)
}

/// A JSON call with the device key: the answer's JSON (null for an empty answer). None when this device never used
/// the service (it has no key, so nothing of its own there).
async fn call(
    app: &AppHandle,
    method: reqwest::Method,
    url: reqwest::Url,
    body: Option<Value>,
) -> Result<Option<Value>, CmdError> {
    let key = {
        let app = app.clone();
        blocking(move || existing_device_key(&app)).await?
    };
    let Some(key) = key else {
        return Ok(None);
    };
    let mut request = client()?.request(method, url).bearer_auth(&key);
    if let Some(body) = body {
        request = request
            .header(reqwest::header::CONTENT_TYPE, "application/json")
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
        return Ok(Some(Value::Null));
    }
    serde_json::from_slice(&bytes)
        .map(Some)
        .map_err(|_| CmdError::new("unavailable", "bad_answer"))
}

/// A call that needs this device to be known by the service.
async fn call_known(
    app: &AppHandle,
    method: reqwest::Method,
    url: reqwest::Url,
    body: Option<Value>,
) -> Result<Value, CmdError> {
    call(app, method, url, body)
        .await?
        .ok_or_else(|| CmdError::new("not_found", "not_found"))
}

fn one<T>(value: Option<T>) -> Result<T, CmdError> {
    value.ok_or_else(|| CmdError::new("unavailable", "bad_answer"))
}

// ---- folders ----

/// A list a service may not have (an older one, a rollback): its `404` or `405` reads as an empty list, so the feature
/// is hidden rather than failing (C6).
fn missing_is_empty(answer: Result<Option<Value>, CmdError>) -> Result<Option<Value>, CmdError> {
    match answer {
        Err(e) if missing_endpoint(&e) => Ok(None),
        other => other,
    }
}

/// An error that says the endpoint is not there: `404` (`not_found`, the reason this app gives a bare `404`
/// `http_404`) or `405`.
fn missing_endpoint(e: &CmdError) -> bool {
    (e.code == "not_found" && matches!(e.message.as_str(), "not_found" | "http_404"))
        || e.message == "method_not_allowed"
        || e.message == "http_405"
}

#[tauri::command]
pub async fn cloud_library_folders(app: AppHandle) -> Result<Vec<CloudFolder>, CmdError> {
    let answer =
        missing_is_empty(call(&app, reqwest::Method::GET, api_url(&["folders"])?, None).await)?;
    Ok(answer.map(|a| folders_from(&a)).unwrap_or_default())
}

/// Creates a folder in `parent_id` (none: the root).
#[tauri::command]
pub async fn cloud_folder_create(
    app: AppHandle,
    name: String,
    parent_id: Option<String>,
) -> Result<CloudFolder, CmdError> {
    if let Some(p) = &parent_id {
        check_folder_id(p)?;
    }
    let body = json!({ "name": name, "parent_id": parent_id });
    let answer = call_known(
        &app,
        reqwest::Method::POST,
        api_url(&["folders"])?,
        Some(body),
    )
    .await?;
    one(folder_from(&answer))
}

#[tauri::command]
pub async fn cloud_folder_rename(
    app: AppHandle,
    id: String,
    name: String,
) -> Result<CloudFolder, CmdError> {
    check_folder_id(&id)?;
    let body = json!({ "name": name });
    let answer = call_known(
        &app,
        reqwest::Method::PATCH,
        api_url(&["folders", &id])?,
        Some(body),
    )
    .await?;
    one(folder_from(&answer))
}

/// Moves a folder into `parent_id` (none: the root).
#[tauri::command]
pub async fn cloud_folder_move(
    app: AppHandle,
    id: String,
    parent_id: Option<String>,
) -> Result<CloudFolder, CmdError> {
    check_folder_id(&id)?;
    if let Some(p) = &parent_id {
        check_folder_id(p)?;
    }
    let body = json!({ "parent_id": parent_id });
    let answer = call_known(
        &app,
        reqwest::Method::PATCH,
        api_url(&["folders", &id])?,
        Some(body),
    )
    .await?;
    one(folder_from(&answer))
}

/// Deletes a folder: what it holds moves to its parent, unless `with_pictures` (then its folders and pictures go too).
#[tauri::command]
pub async fn cloud_folder_delete(
    app: AppHandle,
    id: String,
    with_pictures: bool,
) -> Result<(), CmdError> {
    check_folder_id(&id)?;
    let mut url = api_url(&["folders", &id])?;
    if with_pictures {
        url.query_pairs_mut().append_pair("with_pictures", "1");
    }
    call(&app, reqwest::Method::DELETE, url, None).await?;
    Ok(())
}

// ---- tags ----

#[tauri::command]
pub async fn cloud_library_tags(app: AppHandle) -> Result<Vec<CloudTag>, CmdError> {
    let answer =
        missing_is_empty(call(&app, reqwest::Method::GET, api_url(&["tags"])?, None).await)?;
    Ok(answer.map(|a| tags_from(&a)).unwrap_or_default())
}

/// Renames (onto an existing name: the two become one) or recolours a tag on every picture.
#[tauri::command]
pub async fn cloud_tag_update(
    app: AppHandle,
    name: String,
    new_name: Option<String>,
    color: Option<String>,
) -> Result<CloudTag, CmdError> {
    check_tag_name(&name)?;
    let mut body = serde_json::Map::new();
    if let Some(n) = new_name {
        check_tag_name(&n)?;
        body.insert("name".into(), json!(n));
    }
    if let Some(c) = color {
        body.insert("color".into(), json!(c));
    }
    let answer = call_known(
        &app,
        reqwest::Method::PATCH,
        api_url(&["tags", name.trim()])?,
        Some(Value::Object(body)),
    )
    .await?;
    one(tag_from(&answer))
}

/// Removes a tag from every picture.
#[tauri::command]
pub async fn cloud_tag_delete(app: AppHandle, name: String) -> Result<(), CmdError> {
    check_tag_name(&name)?;
    call(
        &app,
        reqwest::Method::DELETE,
        api_url(&["tags", name.trim()])?,
        None,
    )
    .await?;
    Ok(())
}

// ---- a picture's facts ----

/// Changes a picture's title, folder or tags (`PATCH /api/share/exports/<id>`); answers the publication as it is now.
#[tauri::command]
pub async fn cloud_update_picture(
    app: AppHandle,
    id: String,
    change: FactsChange,
) -> Result<Publication, CmdError> {
    check_picture_id(&id)?;
    if change.delete {
        return Err(CmdError::invalid("use cloud_delete"));
    }
    let body = change_body(&change)?;
    let answer = call_known(
        &app,
        reqwest::Method::PATCH,
        api_url(&["exports", &id])?,
        Some(body),
    )
    .await?;
    Publication::deserialize(&answer).map_err(|_| CmdError::new("unavailable", "bad_answer"))
}

/// One change for many pictures (`POST /api/share/exports/batch`), sent in requests of at most `BATCH_MAX` ids.
/// Answers each id's result, in order.
#[tauri::command]
pub async fn cloud_batch(
    app: AppHandle,
    ids: Vec<String>,
    change: FactsChange,
) -> Result<Vec<BatchResult>, CmdError> {
    let body = change_body(&change)?;
    let mut results = Vec::with_capacity(ids.len());
    for chunk in ids.chunks(BATCH_MAX) {
        let request = json!({ "ids": chunk, "change": body });
        let answer = call(
            &app,
            reqwest::Method::POST,
            api_url(&["exports", "batch"])?,
            Some(request),
        )
        .await?;
        match answer {
            Some(a) => results.extend(batch_results_from(chunk, &a)),
            None => results.extend(chunk.iter().map(|id| BatchResult {
                id: id.clone(),
                ok: false,
                error: Some("not_found".to_owned()),
            })),
        }
    }
    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folders_are_read_tolerantly() {
        let answer = json!({ "folders": [
            { "id": "f_1", "name": "Work", "parent_id": null, "count": 3, "updated_at": "2026-12-19T00:00:00.000Z", "later": 1 },
            { "id": "f_2", "name": 7, "parent_id": "f_1", "count": "x" },
            { "name": "no id" },
            "odd",
        ], "more": true });
        let folders = folders_from(&answer);
        assert_eq!(folders.len(), 2);
        assert_eq!(folders[0].name, "Work");
        assert_eq!(folders[0].count, 3);
        assert_eq!(folders[1].name, "");
        assert_eq!(folders[1].parent_id.as_deref(), Some("f_1"));
        assert_eq!(folders[1].count, 0);
        assert!(folders_from(&json!({ "folders": "nope" })).is_empty());
        assert!(folders_from(&Value::Null).is_empty());
        let wire = serde_json::to_value(&folders[1]).unwrap();
        assert_eq!(wire["parentId"], "f_1");
    }

    #[test]
    fn tags_are_read_tolerantly() {
        let tags = tags_from(&json!({ "tags": [
            { "name": "Café", "color": "#D42A62", "count": 2 },
            { "name": "x", "color": "red" },
            { "name": "" },
            { "color": "#000000" },
        ] }));
        assert_eq!(tags.len(), 2);
        assert_eq!(tags[0].color.as_deref(), Some("#D42A62"));
        assert_eq!(tags[1].color, None);
        assert_eq!(tags[1].count, 0);
    }

    #[test]
    fn batch_results_follow_the_ids() {
        let ids: Vec<String> = ["a", "b", "c"].iter().map(|s| (*s).to_owned()).collect();
        let r = batch_results_from(
            &ids,
            &json!({ "results": [{ "id": "b", "ok": false, "error": "not_found" }, { "id": "a", "ok": true }, { "ok": true }] }),
        );
        assert!(r[0].ok);
        assert_eq!(r[1].error.as_deref(), Some("not_found"));
        assert_eq!(r[2].error.as_deref(), Some("unavailable"));
    }

    #[test]
    fn a_change_sends_only_its_fields() {
        let c: FactsChange = serde_json::from_value(json!({ "folderId": null })).unwrap();
        assert_eq!(c.folder_id, Some(None));
        assert_eq!(change_body(&c).unwrap(), json!({ "folder_id": null }));
        let c: FactsChange =
            serde_json::from_value(json!({ "tags": [" Work ", "", "Café"], "title": "T" }))
                .unwrap();
        assert_eq!(c.folder_id, None);
        assert_eq!(
            change_body(&c).unwrap(),
            json!({ "title": "T", "tags": ["Work", "Café"] })
        );
        let c: FactsChange =
            serde_json::from_value(json!({ "delete": true, "title": "x" })).unwrap();
        assert_eq!(change_body(&c).unwrap(), json!({ "delete": true }));
        let c: FactsChange = serde_json::from_value(json!({ "folderId": "../x" })).unwrap();
        assert!(change_body(&c).is_err());
    }

    #[test]
    fn tag_names_are_percent_encoded_in_the_path() {
        for (name, encoded) in [
            ("To do", "To%20do"),
            ("a/b", "a%2Fb"),
            ("100%", "100%25"),
            ("عمل", "%D8%B9%D9%85%D9%84"),
            ("a?b#c", "a%3Fb%23c"),
        ] {
            let url = api_url(&["tags", name]).unwrap();
            assert!(
                url.as_str()
                    .ends_with(&format!("/api/share/tags/{encoded}")),
                "{url}"
            );
        }
    }

    #[test]
    fn a_missing_list_endpoint_reads_as_empty() {
        use crate::publish::service_error;
        let older = service_error(404, None, br#"{"error":"not_found"}"#);
        assert!(matches!(missing_is_empty(Err(older)), Ok(None)));
        let bare = service_error(404, None, b"<html>Not found</html>");
        assert!(matches!(missing_is_empty(Err(bare)), Ok(None)));
        let method = service_error(405, None, br#"{"error":"method_not_allowed"}"#);
        assert!(matches!(missing_is_empty(Err(method)), Ok(None)));
        // other refusals stay errors
        let limited = service_error(429, Some("30"), br#"{"error":"rate_limited"}"#);
        assert!(missing_is_empty(Err(limited)).is_err());
        let down = service_error(503, None, b"");
        assert!(missing_is_empty(Err(down)).is_err());
    }

    #[test]
    fn future_samples_folders_tags_and_batch_results_are_read() {
        let folders = folders_from(&future_sample!("folders")["answer"]);
        assert_eq!(folders.len(), 2);
        assert_eq!((folders[0].id.as_str(), folders[0].count), ("f_1", 3));
        assert_eq!((folders[1].name.as_str(), folders[1].count), ("", 0));
        assert_eq!(folders[1].parent_id.as_deref(), Some("f_1"));

        let tags = tags_from(&future_sample!("tags")["answer"]);
        assert_eq!(tags.len(), 2);
        assert_eq!(tags[0].color.as_deref(), Some("#D42A62"));
        assert_eq!(tags[1].color, None, "a colour of another form is not used");

        let sample = future_sample!("batch");
        let ids: Vec<String> = serde_json::from_value(sample["ids"].clone()).unwrap();
        let r = batch_results_from(&ids, &sample["answer"]);
        assert_eq!(r.len(), 3, "one result per id asked, in order");
        assert!(r[0].ok);
        assert_eq!(
            (r[1].ok, r[1].error.as_deref()),
            (false, Some("locked_by_team"))
        );
        assert_eq!(
            (r[2].ok, r[2].error.as_deref()),
            (false, Some("unavailable"))
        );
    }
}
