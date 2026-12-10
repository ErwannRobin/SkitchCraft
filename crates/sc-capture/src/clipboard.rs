//! Clipboard image input through `arboard`.

use image::RgbaImage;

use crate::CaptureError;
use crate::util::rgba_image;

/// The clipboard image as RGBA8; `Ok(None)` when the clipboard holds no image.
pub(crate) fn image() -> Result<Option<RgbaImage>, CaptureError> {
    let mut clipboard = arboard::Clipboard::new()
        .map_err(|e| CaptureError::Failed(format!("clipboard unavailable: {e}")))?;
    match clipboard.get_image() {
        Ok(img) => {
            rgba_image(img.width as u32, img.height as u32, img.bytes.into_owned()).map(Some)
        }
        Err(arboard::Error::ContentNotAvailable) => Ok(None),
        Err(e) => Err(CaptureError::Failed(format!("clipboard read failed: {e}"))),
    }
}

/// The files on the clipboard (a file copied in the Finder or Explorer); empty when it holds none.
pub(crate) fn files() -> Result<Vec<std::path::PathBuf>, CaptureError> {
    let mut clipboard = arboard::Clipboard::new()
        .map_err(|e| CaptureError::Failed(format!("clipboard unavailable: {e}")))?;
    match clipboard.get().file_list() {
        Ok(files) => Ok(files),
        Err(arboard::Error::ContentNotAvailable | arboard::Error::ConversionFailure) => {
            Ok(Vec::new())
        }
        Err(e) => Err(CaptureError::Failed(format!("clipboard read failed: {e}"))),
    }
}
