//! Decode, orientation, color management, tile pyramid, image store, thumbnails.
//! Contract: docs/phase0/prototype-architecture.md

mod decode;
mod encode;
mod error;
mod formats;
mod gif_video;
mod media;
mod pyramid;
mod store;
mod svg;
mod video;
#[cfg(target_os = "macos")]
mod video_mac;
mod xcf;

pub use decode::{DecodeOptions, DecodeTimings, Raster, SourceInfo, decode_bytes, decode_file};
pub use encode::{EncodedImage, ExportFormat, encode, export_format_for_path, thumbnail};
pub use error::EngineError;
pub use formats::{HEIF_EXTENSIONS, RAW_EXTENSIONS};
pub use gif_video::{GifOptions, VideoPart, estimate_video_gif, video_to_gif};
/// Frame type used by [`rewrite_animation`].
pub use image::RgbaImage;
pub use media::{
    DecodedAnimation, FrameFn, MediaKind, MediaProbe, MediaTransform, decode_animation,
    probe_media, rewrite_animation, save_media_transformed,
};
pub use pyramid::{LevelInfo, Pyramid, TILE_SIZE, TileRect};
pub use store::{
    DocId, ImageStore, ImageSummary, OpenImage, OpenTimings, StoreStats, SummaryTimings,
};
pub use video::{
    blend_over, concat_videos, crop_video, is_annotatable_video, rewrite_video, trim_video,
    video_poster,
};
