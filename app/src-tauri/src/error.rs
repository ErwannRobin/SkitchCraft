//! Serializable command error (`CmdError` in the contract).

use serde::Serialize;
use vw_engine::EngineError;

/// Error returned to the UI when a command fails.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct CmdError {
    /// Machine-readable code: `not_found | unsupported | too_large | decode_failed | io | invalid | redaction_failed`.
    pub code: &'static str,
    /// Human-readable message.
    pub message: String,
}

impl CmdError {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }
    pub fn invalid(message: impl Into<String>) -> Self {
        Self::new("invalid", message)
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
    fn serializes_code_and_message() {
        let v = serde_json::to_value(CmdError::invalid("bad")).unwrap();
        assert_eq!(v, serde_json::json!({"code": "invalid", "message": "bad"}));
    }
}
