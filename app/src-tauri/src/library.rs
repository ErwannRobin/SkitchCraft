//! Library commands: image metadata for the inspector.

use std::path::Path;

use crate::commands::blocking;
use crate::error::CmdError;

/// Reads EXIF and related metadata. A missing file is `not_found`; an unreadable or
/// unsupported file yields the empty metadata instead of an error.
#[tauri::command]
pub async fn image_metadata(path: String) -> Result<sc_meta::Metadata, CmdError> {
    blocking(move || metadata_of(Path::new(&path))).await
}

fn metadata_of(path: &Path) -> Result<sc_meta::Metadata, CmdError> {
    if !path.exists() {
        return Err(CmdError::new(
            "not_found",
            format!("{} does not exist", path.display()),
        ));
    }
    Ok(sc_meta::read_file(path).unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_file_is_not_found() {
        let dir = tempfile::tempdir().unwrap();
        let err = metadata_of(&dir.path().join("nope.jpg")).unwrap_err();
        assert_eq!(err.code, "not_found");
    }

    #[test]
    fn unreadable_file_gives_default() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("a.png");
        std::fs::write(&p, b"not an image").unwrap();
        assert_eq!(metadata_of(&p).unwrap(), sc_meta::Metadata::default());
        let folder = metadata_of(dir.path()).unwrap();
        assert_eq!(folder, sc_meta::Metadata::default());
    }
}
