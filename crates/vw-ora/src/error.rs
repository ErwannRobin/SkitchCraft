use thiserror::Error;

/// Everything that can go wrong while reading or writing an `.ora` file.
#[derive(Debug, Error)]
pub enum OraError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("ZIP error: {0}")]
    Zip(#[from] zip::result::ZipError),
    #[error("PNG error: {0}")]
    Png(#[from] image::ImageError),
    #[error("invalid stack.xml: {0}")]
    Xml(String),
    #[error("invalid OpenRaster file: {0}")]
    Invalid(String),
    #[error("unsafe entry path in stack.xml: {0:?}")]
    UnsafePath(String),
    #[error("limit exceeded: {0}")]
    LimitExceeded(String),
}
