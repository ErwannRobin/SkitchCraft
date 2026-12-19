//! Uploads to SkitchCraft Cloud with progress, cancel, retry and a time limit that follows the progress (issue #287,
//! 3.3 and 5.3 N). The picture goes in one `POST /api/share/exports`; the editable copy then travels apart, as the raw
//! body of `PUT /api/share/exports/<id>/document`. Both bodies are sent in chunks from memory (the bytes are already
//! there: the picture was verified pixel by pixel, the copy built with its redactions burned in), so the service
//! sees a stream and the app can tell how far it went.
//!
//! - **Progress**: `cloud-upload-progress` events `{upload, part: "picture" | "copy", sent, total}`, a few a second.
//! - **Cancel**: `cloud_cancel_upload(upload)` stops the request at once (`cancelled`).
//! - **Time limit**: an upload fails only when no byte moved for [`STALL_WAIT`] (or no answer came [`ANSWER_WAIT`]
//!   after the last byte), however long it takes as a whole.
//! - **Retry**: a network failure or a 502/503/504 is tried again, up to [`MAX_ATTEMPTS`] times. Both requests are
//!   idempotent: the same picture published again answers `200` with the same link, and the same copy sent again
//!   replaces itself.

use std::collections::HashMap;
use std::pin::Pin;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::task::{Context, Poll};
use std::time::{Duration, Instant};

use bytes::Bytes;
use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::error::CmdError;

/// No byte moved for this long while sending: the upload has stalled.
pub const STALL_WAIT: Duration = Duration::from_secs(30);
/// Every byte is sent and no answer came for this long (the service checks the copy once stored).
pub const ANSWER_WAIT: Duration = Duration::from_secs(120);
/// Tries of one request, the first included.
pub const MAX_ATTEMPTS: u32 = 3;
/// How often the watch looks at the progress, the cancel and the time limit.
const TICK: Duration = Duration::from_millis(250);
/// Bytes per chunk of a body.
const CHUNK: usize = 64 * 1024;

/// Which upload of a share: the picture, or its editable copy.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Part {
    Picture,
    Copy,
}

/// What the UI hears while an upload goes.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct ProgressEvent {
    pub upload: String,
    pub part: Part,
    pub sent: u64,
    pub total: u64,
}

pub const PROGRESS_EVENT: &str = "cloud-upload-progress";

// ---- the time limit and the retry, as plain decisions ----

/// Whether an upload that has been idle for `idle` has stalled: no byte moved for [`STALL_WAIT`] while sending, or no
/// answer for [`ANSWER_WAIT`] once everything is sent.
pub fn stalled(idle: Duration, all_sent: bool) -> bool {
    idle > if all_sent { ANSWER_WAIT } else { STALL_WAIT }
}

/// How one try ended, as far as retrying goes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    /// The service answered with this status.
    Answered(u16),
    /// The connection failed or was cut.
    Network,
    /// No progress within the time limit.
    Stalled,
    /// The person cancelled.
    Cancelled,
}

/// The wait before trying again after try number `attempt` (0 for the first), or None to stop. Only what may pass by
/// itself is retried: the network, a stall, and the service's 502, 503 and 504. A refusal (4xx), success or a cancel
/// never is.
pub fn retry_delay(attempt: u32, outcome: Outcome) -> Option<Duration> {
    let transient = match outcome {
        Outcome::Network | Outcome::Stalled => true,
        Outcome::Answered(status) => matches!(status, 502..=504),
        Outcome::Cancelled => false,
    };
    (transient && attempt + 1 < MAX_ATTEMPTS).then(|| Duration::from_secs(2u64 << attempt))
}

// ---- the body ----

/// What the body tells the watch: bytes sent and when a byte last moved (milliseconds since `start`).
#[derive(Debug)]
pub struct Progress {
    start: Instant,
    sent: AtomicU64,
    moved_ms: AtomicU64,
}

impl Progress {
    pub fn new() -> Self {
        Self {
            start: Instant::now(),
            sent: AtomicU64::new(0),
            moved_ms: AtomicU64::new(0),
        }
    }
    fn moved(&self, sent: u64) {
        self.sent.store(sent, Ordering::Relaxed);
        let ms = u64::try_from(self.start.elapsed().as_millis()).unwrap_or(u64::MAX);
        self.moved_ms.store(ms, Ordering::Relaxed);
    }
    pub fn sent(&self) -> u64 {
        self.sent.load(Ordering::Relaxed)
    }
    /// Time since a byte last moved (or since the start).
    pub fn idle(&self) -> Duration {
        self.start
            .elapsed()
            .saturating_sub(Duration::from_millis(self.moved_ms.load(Ordering::Relaxed)))
    }
}

/// A body sent in chunks of the same bytes (no copy: each chunk is a slice of `data`), noting its progress.
pub struct ProgressBody {
    data: Bytes,
    at: usize,
    progress: Arc<Progress>,
}

impl ProgressBody {
    pub fn new(data: Bytes, progress: Arc<Progress>) -> Self {
        Self {
            data,
            at: 0,
            progress,
        }
    }
}

impl http_body::Body for ProgressBody {
    type Data = Bytes;
    type Error = std::io::Error;

    fn poll_frame(
        mut self: Pin<&mut Self>,
        _cx: &mut Context<'_>,
    ) -> Poll<Option<Result<http_body::Frame<Bytes>, Self::Error>>> {
        if self.at >= self.data.len() {
            return Poll::Ready(None);
        }
        let end = (self.at + CHUNK).min(self.data.len());
        let chunk = self.data.slice(self.at..end);
        self.at = end;
        self.progress.moved(end as u64);
        Poll::Ready(Some(Ok(http_body::Frame::data(chunk))))
    }

    fn is_end_stream(&self) -> bool {
        self.at >= self.data.len()
    }

    fn size_hint(&self) -> http_body::SizeHint {
        http_body::SizeHint::with_exact((self.data.len() - self.at) as u64)
    }
}

// ---- cancel ----

static CANCELS: Mutex<Option<HashMap<String, Arc<AtomicBool>>>> = Mutex::new(None);

/// An upload id the UI may give: letters, digits and dashes, 1 to 64 of them.
pub fn valid_upload_id(id: &str) -> bool {
    (1..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

/// The cancel flag of an upload, kept while it runs (dropped with the guard).
pub struct CancelGuard {
    id: String,
    pub flag: Arc<AtomicBool>,
}

impl CancelGuard {
    pub fn register(id: &str) -> Self {
        let flag = Arc::new(AtomicBool::new(false));
        if let Ok(mut map) = CANCELS.lock() {
            map.get_or_insert_with(HashMap::new)
                .insert(id.to_owned(), flag.clone());
        }
        Self {
            id: id.to_owned(),
            flag,
        }
    }
    pub fn cancelled(&self) -> bool {
        self.flag.load(Ordering::Relaxed)
    }
}

impl Drop for CancelGuard {
    fn drop(&mut self) {
        if let Ok(mut map) = CANCELS.lock()
            && let Some(map) = map.as_mut()
            && map
                .get(&self.id)
                .is_some_and(|f| Arc::ptr_eq(f, &self.flag))
        {
            map.remove(&self.id);
        }
    }
}

/// Stops the upload `upload` (the picture or the copy that is going): it ends with `cancelled`.
#[tauri::command]
pub fn cloud_cancel_upload(upload: String) {
    if let Ok(map) = CANCELS.lock()
        && let Some(flag) = map.as_ref().and_then(|m| m.get(&upload))
    {
        flag.store(true, Ordering::Relaxed);
    }
}

// ---- one upload ----

/// A request whose body is `data`; the rest (method, address, headers) is built by the caller for each try.
pub struct Upload<'a> {
    pub app: &'a AppHandle,
    pub id: &'a str,
    pub part: Part,
    pub data: Bytes,
    pub cancel: &'a CancelGuard,
}

/// The answer of a successful exchange (any status): the status, its Retry-After, its body, and whether an earlier
/// try had sent every byte (the service may have acted on it).
pub struct Answer {
    pub status: u16,
    pub retry_after: Option<String>,
    pub body: Bytes,
    pub retried_after_full_send: bool,
}

impl Upload<'_> {
    fn emit(&self, sent: u64) {
        let _ = self.app.emit(
            PROGRESS_EVENT,
            ProgressEvent {
                upload: self.id.to_owned(),
                part: self.part,
                sent,
                total: self.data.len() as u64,
            },
        );
    }

    /// Sends the request built by `build` (given the body), with progress, cancel, the time limit and retries.
    pub async fn send(
        &self,
        build: impl Fn(reqwest::Body) -> reqwest::RequestBuilder,
    ) -> Result<Answer, CmdError> {
        let mut full_send_before = false;
        let mut attempt = 0;
        loop {
            let progress = Arc::new(Progress::new());
            let body = reqwest::Body::wrap(ProgressBody::new(self.data.clone(), progress.clone()));
            let request = build(body).header(reqwest::header::CONTENT_LENGTH, self.data.len());
            let result = self.watch(&progress, request.send()).await;
            let all_sent = progress.sent() >= self.data.len() as u64;
            let (outcome, error) = match result {
                Ok(Ok(response)) => {
                    let status = response.status().as_u16();
                    let retry_after = crate::publish::retry_after_header(&response);
                    match self.watch(&progress, response.bytes()).await {
                        Ok(Ok(body)) => {
                            if retry_delay(attempt, Outcome::Answered(status)).is_none() {
                                return Ok(Answer {
                                    status,
                                    retry_after,
                                    body,
                                    retried_after_full_send: full_send_before,
                                });
                            }
                            let error = crate::publish::service_error(
                                status,
                                retry_after.as_deref(),
                                &body,
                            );
                            (Outcome::Answered(status), error)
                        }
                        Ok(Err(e)) => (Outcome::Network, crate::publish::network_error(e)),
                        Err(outcome) => (outcome, watch_error(outcome)),
                    }
                }
                Ok(Err(e)) => (Outcome::Network, crate::publish::network_error(e)),
                Err(outcome) => (outcome, watch_error(outcome)),
            };
            full_send_before |= all_sent;
            let Some(delay) = retry_delay(attempt, outcome) else {
                return Err(error);
            };
            log::info!(
                "cloud upload: try {} failed, again in {delay:?}",
                attempt + 1
            );
            self.emit(0);
            // The wait before the next try can be cancelled too.
            let until = Instant::now() + delay;
            while Instant::now() < until {
                if self.cancel.cancelled() {
                    return Err(watch_error(Outcome::Cancelled));
                }
                tokio::time::sleep(TICK).await;
            }
            attempt += 1;
        }
    }

    /// Runs `future` while watching the cancel flag and the time limit, and telling the progress.
    async fn watch<T>(
        &self,
        progress: &Progress,
        future: impl Future<Output = T>,
    ) -> Result<T, Outcome> {
        let mut future = std::pin::pin!(future);
        let mut told = u64::MAX;
        loop {
            if let Ok(done) = tokio::time::timeout(TICK, future.as_mut()).await {
                return Ok(done);
            }
            if self.cancel.cancelled() {
                return Err(Outcome::Cancelled);
            }
            let sent = progress.sent();
            if sent != told {
                self.emit(sent);
                told = sent;
            }
            if stalled(progress.idle(), sent >= self.data.len() as u64) {
                return Err(Outcome::Stalled);
            }
        }
    }
}

fn watch_error(outcome: Outcome) -> CmdError {
    match outcome {
        Outcome::Cancelled => CmdError::new("cancelled", "cancelled"),
        _ => CmdError::new("offline", "timeout"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use http_body::Body as _;

    #[test]
    fn the_time_limit_follows_the_progress() {
        assert!(!stalled(Duration::from_secs(29), false));
        assert!(stalled(Duration::from_secs(31), false));
        // once every byte is sent, the service has longer to answer (it checks the copy)
        assert!(!stalled(Duration::from_secs(31), true));
        assert!(!stalled(Duration::from_secs(119), true));
        assert!(stalled(Duration::from_secs(121), true));
    }

    #[test]
    fn only_what_may_pass_by_itself_is_retried() {
        assert_eq!(
            retry_delay(0, Outcome::Network),
            Some(Duration::from_secs(2))
        );
        assert_eq!(
            retry_delay(1, Outcome::Stalled),
            Some(Duration::from_secs(4))
        );
        assert_eq!(
            retry_delay(2, Outcome::Network),
            None,
            "three tries at most"
        );
        for status in [502, 503, 504] {
            assert!(
                retry_delay(0, Outcome::Answered(status)).is_some(),
                "{status}"
            );
        }
        for status in [200, 201, 204, 400, 401, 403, 404, 411, 413, 426, 429, 500] {
            assert_eq!(retry_delay(0, Outcome::Answered(status)), None, "{status}");
        }
        assert_eq!(retry_delay(0, Outcome::Cancelled), None);
    }

    #[test]
    fn the_body_goes_in_slices_and_notes_its_progress() {
        let data = Bytes::from(vec![7u8; CHUNK * 2 + 10]);
        let progress = Arc::new(Progress::new());
        let mut body = ProgressBody::new(data.clone(), progress.clone());
        assert_eq!(body.size_hint().exact(), Some(data.len() as u64));
        let waker = std::task::Waker::noop();
        let mut cx = Context::from_waker(waker);
        let mut got = Vec::new();
        while let Poll::Ready(Some(Ok(frame))) = Pin::new(&mut body).poll_frame(&mut cx) {
            let chunk = frame.into_data().unwrap();
            assert!(chunk.len() <= CHUNK);
            got.extend_from_slice(&chunk);
            assert_eq!(progress.sent(), got.len() as u64);
        }
        assert_eq!(got, data);
        assert!(body.is_end_stream());
        assert!(progress.idle() < Duration::from_secs(5));
    }

    #[test]
    fn upload_ids_and_cancel() {
        assert!(valid_upload_id("u-1a2b"));
        for bad in ["", "a b", "../x", &"x".repeat(65)] {
            assert!(!valid_upload_id(bad), "{bad}");
        }
        let guard = CancelGuard::register("test-cancel");
        assert!(!guard.cancelled());
        cloud_cancel_upload("other".to_owned());
        assert!(!guard.cancelled());
        cloud_cancel_upload("test-cancel".to_owned());
        assert!(guard.cancelled());
        drop(guard);
        let again = CancelGuard::register("test-cancel");
        assert!(
            !again.cancelled(),
            "a finished upload's cancel does not reach the next"
        );
    }
}
