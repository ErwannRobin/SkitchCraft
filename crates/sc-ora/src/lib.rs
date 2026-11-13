//! OpenRaster (`.ora`) reading, writing and compositing.
//!
//! The crate follows `docs/openraster-compatibility.md`. All pixel data is
//! straight-alpha 8-bit sRGB (`image::RgbaImage`).

mod composite;
mod error;
mod model;
mod reader;
mod stack;
mod writer;

pub use composite::{composite, thumbnail};
pub use error::OraError;
pub use model::{Blend, Document, Layer, Limits, ReadResult};
pub use reader::{canvas_size, read, read_extra, read_merged};
pub use writer::{write, write_with_extras};

#[cfg(test)]
mod tests;
