use std::path::Path;
use vw_engine::{DecodeOptions, ImageStore, Raster, TILE_SIZE};

fn raster(w: u32, h: u32) -> Raster {
    let mut pixels = Vec::new();
    for y in 0..h {
        for x in 0..w {
            pixels.extend_from_slice(&[x as u8, y as u8, 7, (x ^ y) as u8]);
        }
    }
    Raster {
        width: w,
        height: h,
        pixels,
    }
}

#[test]
fn derived_document_lifecycle() {
    let store = ImageStore::new(1 << 30, DecodeOptions::default());
    let src = raster(700, 300);
    let summary = store.insert_derived(src.clone(), "photo.jpg").unwrap();
    assert!(summary.derived);
    assert_eq!(summary.file_name, "photo.jpg");
    assert_eq!((summary.width, summary.height), (700, 300));
    assert_eq!(summary.tile_size, TILE_SIZE);

    let img = store.get(summary.doc_id).unwrap();
    let tile = img.pyramid.tile_rgba(0, 0, 0).unwrap();
    assert_eq!(&tile[..4], &src.pixels[..4]);
    assert_eq!(store.full_image(summary.doc_id).unwrap().pixels, src.pixels);

    let temp = Path::new(&summary.path);
    assert!(temp.exists());
    store.close(summary.doc_id);
    assert!(!temp.exists());
    assert!(store.get(summary.doc_id).is_none());
}
