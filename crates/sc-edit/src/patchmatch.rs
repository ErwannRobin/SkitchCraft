//! PatchMatch over the margins of an extended canvas.
//!
//! The canvas is the original image (the "source", never modified) surrounded by margins (the
//! "targets"). Every target pixel owns one match: the centre of a patch inside the source. Searching
//! minimises the squared colour distance between the patch around the target pixel (current canvas
//! content, known or estimated) and the matched source patch; voting then rewrites the target
//! pixels from the matched source patches.

use rayon::prelude::*;

use crate::EditError;
use crate::raster::{Px, Work};

/// Largest supported patch radius (7x7 patches).
pub(crate) const MAX_RADIUS: i32 = 3;
const MAX_PATCH: usize = ((2 * MAX_RADIUS + 1) * (2 * MAX_RADIUS + 1)) as usize;

/// Centre of a source patch, in source pixel coordinates.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct Match {
    pub x: i32,
    pub y: i32,
}

/// Canvas geometry at one pyramid level: a `sw x sh` source with margins around it.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Geom {
    pub sw: u32,
    pub sh: u32,
    pub l: u32,
    pub t: u32,
    pub r: u32,
    pub b: u32,
}

impl Geom {
    pub(crate) fn cw(&self) -> u32 {
        self.l + self.sw + self.r
    }

    pub(crate) fn ch(&self) -> u32 {
        self.t + self.sh + self.b
    }

    /// The same layout one pyramid level coarser (every length rounded up).
    pub(crate) fn halved(&self) -> Geom {
        let h = |v: u32| v.div_ceil(2);
        Geom {
            sw: h(self.sw),
            sh: h(self.sh),
            l: h(self.l),
            t: h(self.t),
            r: h(self.r),
            b: h(self.b),
        }
    }

    /// Range of source-pixel centres whose patch of `radius` lies inside the source.
    fn valid(&self, radius: i32) -> (i32, i32, i32, i32) {
        (
            radius,
            radius,
            self.sw as i32 - 1 - radius,
            self.sh as i32 - 1 - radius,
        )
    }
}

/// Compact index of the target pixels (everything outside the source rectangle), row-major.
pub(crate) struct Targets {
    pub geom: Geom,
    row_base: Vec<usize>,
}

impl Targets {
    pub(crate) fn new(geom: Geom) -> Self {
        let ch = geom.ch() as usize;
        let mut row_base = Vec::with_capacity(ch + 1);
        let mut total = 0usize;
        for y in 0..ch as u32 {
            row_base.push(total);
            total += Self::spans_of(&geom, y)
                .iter()
                .map(|&(a, b)| (b - a) as usize)
                .sum::<usize>();
        }
        row_base.push(total);
        Self { geom, row_base }
    }

    fn spans_of(g: &Geom, y: u32) -> [(u32, u32); 2] {
        if y >= g.t && y < g.t + g.sh {
            [(0, g.l), (g.l + g.sw, g.cw())]
        } else {
            [(0, g.cw()), (0, 0)]
        }
    }

    /// Target x-ranges of row `y`.
    pub(crate) fn spans(&self, y: u32) -> [(u32, u32); 2] {
        Self::spans_of(&self.geom, y)
    }

    pub(crate) fn len(&self) -> usize {
        self.row_base[self.row_base.len() - 1]
    }

    /// Index of the target pixel `(x, y)`, or `None` for source pixels and positions outside the canvas.
    pub(crate) fn index(&self, x: i32, y: i32) -> Option<usize> {
        let g = &self.geom;
        if x < 0 || y < 0 || x >= g.cw() as i32 || y >= g.ch() as i32 {
            return None;
        }
        let (xu, yu) = (x as u32, y as u32);
        let base = self.row_base[yu as usize];
        if yu >= g.t && yu < g.t + g.sh {
            if xu < g.l {
                Some(base + xu as usize)
            } else if xu >= g.l + g.sw {
                Some(base + (g.l + xu - g.l - g.sw) as usize)
            } else {
                None
            }
        } else {
            Some(base + xu as usize)
        }
    }

    /// Splits per-target data into row bands of `rows` rows: `(y0, y1, slice)`.
    pub(crate) fn bands<'a, T>(
        &self,
        data: &'a mut [T],
        rows: u32,
    ) -> Vec<(u32, u32, &'a mut [T])> {
        let ch = self.geom.ch();
        let mut rest = data;
        let mut out = Vec::new();
        let mut y0 = 0;
        while y0 < ch {
            let y1 = (y0 + rows).min(ch);
            let n = self.row_base[y1 as usize] - self.row_base[y0 as usize];
            let (head, tail) = rest.split_at_mut(n);
            out.push((y0, y1, head));
            rest = tail;
            y0 = y1;
        }
        out
    }
}

/// Deterministic xorshift64* generator.
pub(crate) struct Rng(u64);

impl Rng {
    pub(crate) fn new(seed: u64) -> Self {
        // splitmix64 scrambles small seeds into well-spread states.
        let mut z = seed.wrapping_add(0x9E37_79B9_7F4A_7C15);
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        Self((z ^ (z >> 31)) | 1)
    }

    fn next_u32(&mut self) -> u32 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        (self.0.wrapping_mul(0x2545_F491_4F6C_DD1D) >> 32) as u32
    }

    /// Uniform in `0..n` (n > 0).
    fn below(&mut self, n: u32) -> u32 {
        ((u64::from(self.next_u32()) * u64::from(n)) >> 32) as u32
    }
}

/// Seed for a (level, pass, band) triple.
pub(crate) fn seed(level: usize, pass: u32, band: u32) -> u64 {
    ((level as u64) << 48) ^ (u64::from(pass) << 32) ^ u64::from(band)
}

fn random_match(rng: &mut Rng, valid: (i32, i32, i32, i32)) -> Match {
    let (x0, y0, x1, y1) = valid;
    Match {
        x: x0 + rng.below((x1 - x0 + 1) as u32) as i32,
        y: y0 + rng.below((y1 - y0 + 1) as u32) as i32,
    }
}

/// Random initial matches for every target pixel.
pub(crate) fn random_matches(targets: &Targets, radius: i32, level: usize) -> Vec<Match> {
    let valid = targets.geom.valid(radius);
    let mut rng = Rng::new(seed(level, 0xFFFF, 0));
    (0..targets.len())
        .map(|_| random_match(&mut rng, valid))
        .collect()
}

/// Matches for a finer level derived from the next coarser one: offsets double, pixels with no
/// coarse parent get a random match.
pub(crate) fn upsample_matches(
    coarse: &[Match],
    coarse_targets: &Targets,
    fine: &Targets,
    radius: i32,
    level: usize,
) -> Vec<Match> {
    let valid = fine.geom.valid(radius);
    let clamp = |m: Match| Match {
        x: m.x.clamp(valid.0, valid.2),
        y: m.y.clamp(valid.1, valid.3),
    };
    let mut out = vec![Match::default(); fine.len()];
    fine.bands(&mut out, 16)
        .into_par_iter()
        .for_each(|(y0, y1, chunk)| {
            let mut rng = Rng::new(seed(level, 0xFFFE, y0));
            let mut i = 0;
            for y in y0..y1 {
                for (xa, xb) in fine.spans(y) {
                    for x in xa..xb {
                        let parent = coarse_targets.index(x as i32 / 2, y as i32 / 2);
                        chunk[i] = match parent {
                            Some(p) => clamp(Match {
                                x: coarse[p].x * 2 + (x & 1) as i32,
                                y: coarse[p].y * 2 + (y & 1) as i32,
                            }),
                            None => random_match(&mut rng, valid),
                        };
                        i += 1;
                    }
                }
            }
        });
    out
}

/// Read-only inputs of a search or vote pass.
pub(crate) struct Field<'a> {
    pub targets: &'a Targets,
    pub source: &'a [Px],
    pub radius: i32,
}

impl Field<'_> {
    fn geom(&self) -> &Geom {
        &self.targets.geom
    }

    fn side(&self) -> usize {
        (2 * self.radius + 1) as usize
    }

    /// Copies the canvas patch around `(x, y)` (edge pixels replicated) into `out`.
    fn load_target(&self, canvas: &[Px], x: i32, y: i32, out: &mut [[i32; 4]; MAX_PATCH]) {
        let (cw, ch) = (self.geom().cw() as i32, self.geom().ch() as i32);
        let r = self.radius;
        let mut k = 0;
        for dy in -r..=r {
            let yy = (y + dy).clamp(0, ch - 1);
            for dx in -r..=r {
                let p = canvas[(yy * cw + (x + dx).clamp(0, cw - 1)) as usize];
                out[k] = [
                    i32::from(p[0]),
                    i32::from(p[1]),
                    i32::from(p[2]),
                    i32::from(p[3]),
                ];
                k += 1;
            }
        }
    }

    /// Squared distance between the loaded target patch and the source patch at `m`; stops early
    /// (returning a value >= `bound`) once the sum reaches `bound`.
    fn dist(&self, target: &[[i32; 4]; MAX_PATCH], m: Match, bound: u32) -> u32 {
        let side = self.side();
        let sw = self.geom().sw as usize;
        let mut sum = 0u32;
        for dy in 0..side {
            let start = (m.y - self.radius) as usize + dy;
            let start = start * sw + (m.x - self.radius) as usize;
            for (t, s) in target[dy * side..(dy + 1) * side]
                .iter()
                .zip(&self.source[start..start + side])
            {
                for c in 0..4 {
                    let d = t[c] - i32::from(s[c]);
                    sum += (d * d) as u32;
                }
            }
            if sum >= bound {
                return sum;
            }
        }
        sum
    }
}

/// Rows of neighbouring bands as they were before the pass (read-only snapshot).
struct Band<'a> {
    y0: u32,
    y1: u32,
    above: &'a [Match],
    below: &'a [Match],
}

impl Band<'_> {
    fn get(&self, field: &Field, chunk: &[Match], x: i32, y: i32) -> Option<Match> {
        let idx = field.targets.index(x, y)?;
        let base = |row: u32| field.targets.row_base[row as usize];
        if y < self.y0 as i32 {
            (y + 1 == self.y0 as i32).then(|| self.above[idx - base(self.y0 - 1)])
        } else if y >= self.y1 as i32 {
            (y == self.y1 as i32).then(|| self.below[idx - base(self.y1)])
        } else {
            Some(chunk[idx - base(self.y0)])
        }
    }
}

/// Identifies one search pass: pyramid level, pass number (odd passes scan backwards), widest random jump.
pub(crate) struct Pass<'a> {
    pub level: usize,
    pub index: u32,
    pub max_jump: i32,
    pub stage: &'a str,
}

/// One PatchMatch pass (propagation plus random search) over every target pixel.
///
/// Bands of rows run in parallel; inside a band pixels are visited in scan order (reversed on
/// odd passes) and read their already-updated neighbours, while rows owned by another band are
/// read from a snapshot, so the result does not depend on thread scheduling.
pub(crate) fn search_pass(
    field: &Field,
    canvas: &[Px],
    matches: &mut [Match],
    pass: &Pass,
    work: &Work,
) -> Result<(), EditError> {
    let Pass {
        level,
        index: pass,
        max_jump,
        stage,
    } = *pass;
    let targets = field.targets;
    let band_rows = band_rows(&targets.geom);
    let row = |y: u32| targets.row_base[y as usize]..targets.row_base[y as usize + 1];
    let ch = targets.geom.ch();
    let snapshots: Vec<(Vec<Match>, Vec<Match>)> = (0..ch)
        .step_by(band_rows as usize)
        .map(|y0| {
            let y1 = (y0 + band_rows).min(ch);
            let above = if y0 > 0 {
                matches[row(y0 - 1)].to_vec()
            } else {
                Vec::new()
            };
            let below = if y1 < ch {
                matches[row(y1)].to_vec()
            } else {
                Vec::new()
            };
            (above, below)
        })
        .collect();
    let forward = pass.is_multiple_of(2);
    targets
        .bands(matches, band_rows)
        .into_par_iter()
        .zip(snapshots.par_iter())
        .try_for_each(|((y0, y1, chunk), (above, below))| {
            let band = Band {
                y0,
                y1,
                above,
                below,
            };
            let mut rng = Rng::new(seed(level, pass, y0));
            process_band(field, canvas, &band, chunk, forward, max_jump, &mut rng);
            work.advance(chunk.len() as u64, stage)
        })
}

fn band_rows(g: &Geom) -> u32 {
    (16_384 / g.cw().max(1)).clamp(2, 64)
}

fn process_band(
    field: &Field,
    canvas: &[Px],
    band: &Band,
    chunk: &mut [Match],
    forward: bool,
    max_jump: i32,
    rng: &mut Rng,
) {
    let valid = field.geom().valid(field.radius);
    let in_valid = |m: Match| m.x >= valid.0 && m.x <= valid.2 && m.y >= valid.1 && m.y <= valid.3;
    let neighbours: [(i32, i32); 2] = if forward {
        [(-1, 0), (0, -1)]
    } else {
        [(1, 0), (0, 1)]
    };
    let base0 = field.targets.row_base[band.y0 as usize];
    let mut target = [[0i32; 4]; MAX_PATCH];
    let rows: Vec<u32> = if forward {
        (band.y0..band.y1).collect()
    } else {
        (band.y0..band.y1).rev().collect()
    };
    for y in rows {
        let spans = field.targets.spans(y);
        let spans = if forward { spans } else { [spans[1], spans[0]] };
        for (xa, xb) in spans {
            for k in 0..xb - xa {
                let x = if forward { xa + k } else { xb - 1 - k };
                let (xi, yi) = (x as i32, y as i32);
                let Some(idx) = field.targets.index(xi, yi) else {
                    continue;
                };
                field.load_target(canvas, xi, yi, &mut target);
                let mut best = chunk[idx - base0];
                let mut best_d = field.dist(&target, best, u32::MAX);
                for (dx, dy) in neighbours {
                    if let Some(n) = band.get(field, chunk, xi + dx, yi + dy) {
                        let cand = Match {
                            x: n.x - dx,
                            y: n.y - dy,
                        };
                        if cand != best && in_valid(cand) {
                            let d = field.dist(&target, cand, best_d);
                            if d < best_d {
                                best = cand;
                                best_d = d;
                            }
                        }
                    }
                }
                let mut radius = max_jump;
                while radius >= 1 {
                    let span = (2 * radius + 1) as u32;
                    let cand = Match {
                        x: (best.x + rng.below(span) as i32 - radius).clamp(valid.0, valid.2),
                        y: (best.y + rng.below(span) as i32 - radius).clamp(valid.1, valid.3),
                    };
                    if cand != best {
                        let d = field.dist(&target, cand, best_d);
                        if d < best_d {
                            best = cand;
                            best_d = d;
                        }
                    }
                    radius /= 2;
                }
                chunk[idx - base0] = best;
            }
        }
    }
}

/// Rewrites every target pixel of `canvas` as the mean of the source pixels that the patches
/// overlapping it (within `vote_radius`) map onto it.
pub(crate) fn vote(
    field: &Field,
    matches: &[Match],
    canvas: &mut [Px],
    vote_radius: i32,
    work: &Work,
) -> Result<(), EditError> {
    let g = *field.geom();
    let (cw, ch) = (g.cw() as usize, g.ch() as i32);
    let sw = g.sw as usize;
    let rows = band_rows(&g) as usize;
    canvas
        .par_chunks_mut(cw * rows)
        .enumerate()
        .try_for_each(|(band, chunk)| {
            work.check()?;
            let y0 = band * rows;
            for (r, line) in chunk.chunks_exact_mut(cw).enumerate() {
                let y = (y0 + r) as u32;
                for (xa, xb) in field.targets.spans(y) {
                    for x in xa..xb {
                        let mut sum = [0u32; 4];
                        let mut n = 0u32;
                        for dy in -vote_radius..=vote_radius {
                            let py = y as i32 + dy;
                            if py < 0 || py >= ch {
                                continue;
                            }
                            for dx in -vote_radius..=vote_radius {
                                let Some(i) = field.targets.index(x as i32 + dx, py) else {
                                    continue;
                                };
                                let m = matches[i];
                                let s =
                                    field.source[(m.y - dy) as usize * sw + (m.x - dx) as usize];
                                for c in 0..4 {
                                    sum[c] += u32::from(s[c]);
                                }
                                n += 1;
                            }
                        }
                        if n > 0 {
                            let avg = |c: usize| ((sum[c] + n / 2) / n) as u8;
                            line[x as usize] = [avg(0), avg(1), avg(2), avg(3)];
                        }
                    }
                }
            }
            Ok(())
        })
}
