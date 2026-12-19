//! Serializable command error (`CmdError` in the contract).

use sc_engine::EngineError;
use serde::Serialize;

/// Error returned to the UI when a command fails.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct CmdError {
    /// Machine-readable code: `not_found | unsupported | too_large | decode_failed | io | invalid | redaction_failed | cancelled | busy | unavailable | permission_denied`.
    pub code: &'static str,
    /// Human-readable message.
    pub message: String,
    /// What SkitchCraft Cloud said with a refusal (publish.rs, `service_error`): sent to the UI as `serviceMessage`,
    /// `action`, `retryAfter` and `docsUrl` next to `code` and `message`. Boxed: most errors have none.
    #[serde(flatten, skip_serializing_if = "Option::is_none")]
    pub detail: Option<Box<ServiceDetail>>,
}

/// The readable part of an error answer of SkitchCraft Cloud (issue #287, 5.3 C), already checked.
#[derive(Debug, Clone, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ServiceDetail {
    /// A sentence written by the service, in the language the app asked for when it has it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub service_message: Option<String>,
    /// A next step: a label and an https address.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub action: Option<ServiceAction>,
    /// Seconds to wait before trying again (the body's `retry_after`, else the `Retry-After` header).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub retry_after: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub docs_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct ServiceAction {
    pub label: String,
    pub url: String,
}

impl CmdError {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            detail: None,
        }
    }
    pub fn invalid(message: impl Into<String>) -> Self {
        Self::new("invalid", message)
    }
}

impl From<sc_edit::EditError> for CmdError {
    fn from(e: sc_edit::EditError) -> Self {
        use sc_edit::EditError;
        let message = match &e {
            // Keep the framework's own text without the "edit failed:" prefix.
            EditError::Failed(m) => m.clone(),
            other => other.to_string(),
        };
        let code = match e {
            EditError::Invalid(_) => "invalid",
            EditError::TooLarge { .. } => "too_large",
            EditError::Cancelled => "cancelled",
            EditError::Unavailable(_) => "unavailable",
            EditError::Failed(_) => "io",
        };
        Self::new(code, message)
    }
}

impl From<std::io::Error> for CmdError {
    fn from(e: std::io::Error) -> Self {
        let code = if e.kind() == std::io::ErrorKind::NotFound {
            "not_found"
        } else {
            "io"
        };
        Self::new(code, e.to_string())
    }
}

impl From<EngineError> for CmdError {
    fn from(e: EngineError) -> Self {
        let message = e.to_string();
        match e {
            EngineError::Io(io) => {
                let mut c = CmdError::from(io);
                c.message = message;
                c
            }
            EngineError::Unsupported(_) => Self::new("unsupported", message),
            EngineError::Decode(_) => Self::new("decode_failed", message),
            EngineError::TooLarge { .. } => Self::new("too_large", message),
            EngineError::Encode(_) => Self::new("io", message),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Error, ErrorKind};

    #[test]
    fn maps_engine_errors() {
        let code = |e: EngineError| CmdError::from(e).code;
        assert_eq!(
            code(EngineError::Io(Error::from(ErrorKind::NotFound))),
            "not_found"
        );
        assert_eq!(
            code(EngineError::Io(Error::from(ErrorKind::PermissionDenied))),
            "io"
        );
        assert_eq!(code(EngineError::Unsupported("x".into())), "unsupported");
        assert_eq!(code(EngineError::Decode("x".into())), "decode_failed");
        assert_eq!(
            code(EngineError::TooLarge {
                width: 1,
                height: 1,
                max_pixels: 0
            }),
            "too_large"
        );
        assert_eq!(code(EngineError::Encode("x".into())), "io");
    }

    #[test]
    fn maps_edit_errors() {
        use sc_edit::EditError;
        let map = |e: EditError| CmdError::from(e);
        assert_eq!(map(EditError::Invalid("x".into())).code, "invalid");
        assert_eq!(map(EditError::Cancelled).code, "cancelled");
        assert_eq!(map(EditError::Unavailable("x".into())).code, "unavailable");
        let big = EditError::TooLarge {
            width: 1,
            height: 1,
            max_pixels: 0,
        };
        assert_eq!(map(big).code, "too_large");
        let failed = map(EditError::Failed("No foreground subject found".into()));
        assert_eq!(
            (failed.code, failed.message.as_str()),
            ("io", "No foreground subject found")
        );
    }

    #[test]
    fn serializes_code_and_message() {
        let v = serde_json::to_value(CmdError::invalid("bad")).unwrap();
        assert_eq!(v, serde_json::json!({"code": "invalid", "message": "bad"}));
    }

    #[test]
    fn serializes_what_the_service_said_next_to_the_code() {
        let mut e = CmdError::new("rejected", "rate_limited");
        e.detail = Some(Box::new(ServiceDetail {
            service_message: Some("Try later.".into()),
            action: Some(ServiceAction {
                label: "Help".into(),
                url: "https://skitchcraft.com/".into(),
            }),
            retry_after: Some(60),
            docs_url: None,
        }));
        let v = serde_json::to_value(e).unwrap();
        assert_eq!(
            v,
            serde_json::json!({"code": "rejected", "message": "rate_limited", "serviceMessage": "Try later.",
                "action": {"label": "Help", "url": "https://skitchcraft.com/"}, "retryAfter": 60})
        );
    }
}
