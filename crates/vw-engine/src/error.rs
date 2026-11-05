/// Errors produced by the engine.
#[derive(Debug, thiserror::Error)]
pub enum EngineError {
    /// File system error.
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    /// The file format is not supported.
    #[error("unsupported format: {0}")]
    Unsupported(String),
    /// The file is corrupt or could not be decoded.
    #[error("decode failed: {0}")]
    Decode(String),
    /// The image exceeds the configured pixel cap.
    #[error("image too large: {width}x{height} exceeds {max_pixels} pixels")]
    TooLarge {
        /// Image width in pixels.
        width: u32,
        /// Image height in pixels.
        height: u32,
        /// Configured limit.
        max_pixels: u64,
    },
    /// Encoding failed.
    #[error("encode failed: {0}")]
    Encode(String),
}

impl From<image::ImageError> for EngineError {
    fn from(e: image::ImageError) -> Self {
        match e {
            image::ImageError::Unsupported(u) => EngineError::Unsupported(u.to_string()),
            image::ImageError::IoError(io) => EngineError::Io(io),
            image::ImageError::Encoding(e) => EngineError::Encode(e.to_string()),
            other => EngineError::Decode(other.to_string()),
        }
    }
}
