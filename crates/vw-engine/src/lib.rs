//! Decode, orientation, color management, tile pyramid, image store, thumbnails.
//! Contract: docs/phase0/prototype-architecture.md

mod decode;
mod encode;
mod error;
mod media;
mod pyramid;
mod store;
mod svg;

pub use decode::{DecodeOptions, DecodeTimings, Raster, SourceInfo, decode_bytes, decode_file};
pub use encode::{EncodedImage, ExportFormat, encode, export_format_for_path, thumbnail};
pub use error::EngineError;
pub use media::{
    MediaKind, MediaProbe, MediaTransform, find_ffmpeg, probe_media, save_media_transformed,
};
pub use pyramid::{LevelInfo, Pyramid, TILE_SIZE, TileRect};
pub use store::{
    DocId, ImageStore, ImageSummary, OpenImage, OpenTimings, StoreStats, SummaryTimings,
};
