use crate::decode::Raster;
use rayon::prelude::*;
use serde::Serialize;

/// Tile edge length in pixels.
pub const TILE_SIZE: u32 = 512;

/// Size and tile grid of one pyramid level.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LevelInfo {
    /// Level width in pixels.
    pub width: u32,
    /// Level height in pixels.
    pub height: u32,
    /// Tile columns.
    pub cols: u32,
    /// Tile rows.
    pub rows: u32,
}

/// Pixel rectangle of a tile within its level.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TileRect {
    /// Left edge.
    pub x: u32,
    /// Top edge.
    pub y: u32,
    /// Width (smaller at the right edge).
    pub width: u32,
    /// Height (smaller at the bottom edge).
    pub height: u32,
}

/// Full-resolution image plus successively halved levels.
#[derive(Debug)]
pub struct Pyramid {
    infos: Vec<LevelInfo>,
    rasters: Vec<Raster>,
}

fn info_for(r: &Raster) -> LevelInfo {
    LevelInfo {
        width: r.width,
        height: r.height,
        cols: r.width.div_ceil(TILE_SIZE),
        rows: r.height.div_ceil(TILE_SIZE),
    }
}

/// Alpha-weighted 2x2 box downsample to `ceil(w/2) x ceil(h/2)`.
fn downsample(src: &Raster) -> Raster {
    let (w, h) = (src.width as usize, src.height as usize);
    let (nw, nh) = (w.div_ceil(2), h.div_ceil(2));
    let mut out = vec![0u8; nw * nh * 4];
    if nw > 0 {
        out.par_chunks_mut(nw * 4)
            .enumerate()
            .for_each(|(oy, row)| {
                let y0 = oy * 2;
                let y1 = (y0 + 2).min(h);
                for ox in 0..nw {
                    let x0 = ox * 2;
                    let x1 = (x0 + 2).min(w);
                    let (mut sr, mut sg, mut sb, mut sa, mut n) = (0u32, 0u32, 0u32, 0u32, 0u32);
                    for y in y0..y1 {
                        for x in x0..x1 {
                            let i = (y * w + x) * 4;
                            let a = u32::from(src.pixels[i + 3]);
                            sr += u32::from(src.pixels[i]) * a;
                            sg += u32::from(src.pixels[i + 1]) * a;
                            sb += u32::from(src.pixels[i + 2]) * a;
                            sa += a;
                            n += 1;
                        }
                    }
                    let o = ox * 4;
                    if sa == 0 {
                        continue;
                    }
                    row[o] = ((sr + sa / 2) / sa) as u8;
                    row[o + 1] = ((sg + sa / 2) / sa) as u8;
                    row[o + 2] = ((sb + sa / 2) / sa) as u8;
                    row[o + 3] = ((sa + n / 2) / n) as u8;
                }
            });
    }
    Raster {
        width: nw as u32,
        height: nh as u32,
        pixels: out,
    }
}

impl Pyramid {
    /// Build all levels (rayon-parallel) until the last fits in one tile.
    pub fn build(base: Raster) -> Pyramid {
        let mut rasters = vec![base];
        while let Some(last) = rasters.last() {
            if last.width <= TILE_SIZE && last.height <= TILE_SIZE {
                break;
            }
            let next = downsample(last);
            rasters.push(next);
        }
        let infos = rasters.iter().map(info_for).collect();
        Pyramid { infos, rasters }
    }

    /// Level descriptions; index 0 is full resolution.
    pub fn levels(&self) -> &[LevelInfo] {
        &self.infos
    }

    /// Pixels of a level.
    pub fn level(&self, level: usize) -> Option<&Raster> {
        self.rasters.get(level)
    }

    /// Rectangle covered by a tile, or `None` when out of range.
    pub fn tile_rect(&self, level: usize, col: u32, row: u32) -> Option<TileRect> {
        let l = self.infos.get(level)?;
        if col >= l.cols || row >= l.rows {
            return None;
        }
        let x = col * TILE_SIZE;
        let y = row * TILE_SIZE;
        Some(TileRect {
            x,
            y,
            width: TILE_SIZE.min(l.width - x),
            height: TILE_SIZE.min(l.height - y),
        })
    }

    /// Copy a tile's pixels, tightly packed `width * height * 4`.
    pub fn tile_rgba(&self, level: usize, col: u32, row: u32) -> Option<Vec<u8>> {
        let rect = self.tile_rect(level, col, row)?;
        let r = self.rasters.get(level)?;
        let rw = rect.width as usize * 4;
        let mut out = Vec::with_capacity(rw * rect.height as usize);
        for y in rect.y..rect.y + rect.height {
            let start = (y as usize * r.width as usize + rect.x as usize) * 4;
            out.extend_from_slice(r.pixels.get(start..start + rw)?);
        }
        Some(out)
    }

    /// Total pixel bytes across all levels.
    pub fn memory_bytes(&self) -> u64 {
        self.rasters.iter().map(|r| r.pixels.len() as u64).sum()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn solid(w: u32, h: u32, px: [u8; 4]) -> Raster {
        Raster {
            width: w,
            height: h,
            pixels: px
                .iter()
                .copied()
                .cycle()
                .take((w * h * 4) as usize)
                .collect(),
        }
    }

    #[test]
    fn level_sizes_8000x6000() {
        let p = Pyramid::build(solid(8000, 6000, [10, 20, 30, 255]));
        let w: Vec<u32> = p.levels().iter().map(|l| l.width).collect();
        let h: Vec<u32> = p.levels().iter().map(|l| l.height).collect();
        assert_eq!(w, [8000, 4000, 2000, 1000, 500]);
        assert_eq!(h, [6000, 3000, 1500, 750, 375]);
        assert_eq!((p.levels()[0].cols, p.levels()[0].rows), (16, 12));
        assert_eq!(p.levels()[4].cols, 1);
    }

    #[test]
    fn tiny_image_has_one_level() {
        let p = Pyramid::build(solid(3, 2, [1, 2, 3, 4]));
        assert_eq!(p.levels().len(), 1);
    }

    #[test]
    fn odd_sizes_round_up() {
        let p = Pyramid::build(solid(1025, 513, [0, 0, 0, 255]));
        assert_eq!((p.levels()[1].width, p.levels()[1].height), (513, 257));
        assert_eq!((p.levels()[2].width, p.levels()[2].height), (257, 129));
    }

    #[test]
    fn tile_rects_including_edges() {
        let p = Pyramid::build(solid(1100, 600, [0, 0, 0, 255]));
        assert_eq!(p.levels()[0].cols, 3);
        assert_eq!(p.levels()[0].rows, 2);
        let r = p.tile_rect(0, 2, 1).unwrap();
        assert_eq!(
            r,
            TileRect {
                x: 1024,
                y: 512,
                width: 76,
                height: 88
            }
        );
        assert_eq!(p.tile_rect(0, 0, 0).unwrap().width, 512);
        assert!(p.tile_rect(0, 3, 0).is_none());
        assert!(p.tile_rect(9, 0, 0).is_none());
        assert_eq!(p.tile_rgba(0, 2, 1).unwrap().len(), 76 * 88 * 4);
    }

    #[test]
    fn tile_bytes_match_source() {
        let (w, h) = (700u32, 530u32);
        let mut pixels = Vec::new();
        for y in 0..h {
            for x in 0..w {
                pixels.extend_from_slice(&[
                    (x % 251) as u8,
                    (y % 241) as u8,
                    ((x + y) % 13) as u8,
                    255,
                ]);
            }
        }
        let p = Pyramid::build(Raster {
            width: w,
            height: h,
            pixels: pixels.clone(),
        });
        let tile = p.tile_rgba(0, 1, 1).unwrap();
        let rect = p.tile_rect(0, 1, 1).unwrap();
        for ty in 0..rect.height {
            for tx in 0..rect.width {
                let s = (((rect.y + ty) * w + rect.x + tx) * 4) as usize;
                let t = ((ty * rect.width + tx) * 4) as usize;
                assert_eq!(tile[t..t + 4], pixels[s..s + 4]);
            }
        }
    }

    #[test]
    fn box_filter_averages_opaque() {
        let r = Raster {
            width: 2,
            height: 2,
            pixels: vec![
                0, 0, 0, 255, 100, 100, 100, 255, 200, 200, 200, 255, 100, 100, 100, 255,
            ],
        };
        let d = downsample(&r);
        assert_eq!(d.pixels, vec![100, 100, 100, 255]);
    }

    #[test]
    fn box_filter_alpha_weighted() {
        // Opaque red + fully transparent green: result must be red at alpha 128, not a brown mix.
        let r = Raster {
            width: 2,
            height: 1,
            pixels: vec![255, 0, 0, 255, 0, 255, 0, 0],
        };
        let d = downsample(&r);
        assert_eq!(d.pixels, vec![255, 0, 0, 128]);
    }

    #[test]
    fn box_filter_transparent_block_is_zero_and_odd_edge() {
        let r = Raster {
            width: 3,
            height: 1,
            pixels: vec![9, 9, 9, 0, 9, 9, 9, 0, 40, 50, 60, 200],
        };
        let d = downsample(&r);
        assert_eq!(d.width, 2);
        assert_eq!(d.pixels[..4], [0, 0, 0, 0]);
        assert_eq!(d.pixels[4..], [40, 50, 60, 200]);
    }
}
