//! The studio's extras (drawings, redactions, camera bubble, big pointer) of a recording that follows a window where
//! the recorder sees that window alone (docs/window-follow-recording.md): [`Extras`] logs them while
//! recording, each with its time, and a [`Painter`] draws them on the frames once the recording is stopped.
//!
//! Places are in physical pixels from the window's top left corner; the drawings are in CSS pixels of the overlay, which
//! covers the window. Times are the system clock's, the one that dates the recorder's first frame.

use std::fs::File;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, SystemTime};

use sc_annotate::{Annotation, FontSet, RedactionMethod};
use sc_capture::record::Rect;
use sc_engine::RgbaImage;

/// The drawings fade out this long when they are cleared (`CLEAR_FADE_MS` of LiveDraw.tsx).
const FADE: Duration = Duration::from_millis(250);
/// A drawing that goes by itself ("Fade out") fades this long (`FADE_OUT_MS` of fade.ts).
const FADE_ALONE: Duration = Duration::from_millis(500);
/// A redaction covers this much more time than it was on screen, before and after: the clocks of the frames and of the
/// drawings do not agree to the frame, and what it hides must not show in between.
const COVER_BEFORE: Duration = Duration::from_millis(250);
const COVER_AFTER: Duration = Duration::from_millis(150);
/// The big pointer, as `BigPointer` of LiveDraw.tsx draws it: an outline (its first point is the tip), this many CSS
/// pixels a unit, with a black line.
const ARROW: [(f64, f64); 7] = [
    (2.0, 2.0),
    (2.0, 25.0),
    (7.6, 19.6),
    (11.6, 29.0),
    (15.9, 27.1),
    (11.9, 17.9),
    (19.7, 17.6),
];
const ARROW_UNIT: f64 = 3.0;
const ARROW_LINE: f64 = 1.3;

/// Things with the time they came, in order.
#[derive(Debug)]
struct Track<T>(Vec<(SystemTime, T)>);

impl<T> Default for Track<T> {
    fn default() -> Self {
        Self(Vec::new())
    }
}

impl<T> Track<T> {
    fn add(&mut self, at: SystemTime, v: T) {
        let i = self.0.partition_point(|(t, _)| *t <= at);
        self.0.insert(i, (at, v));
    }

    /// The index of the last one at `t` or before.
    fn index(&self, t: SystemTime) -> Option<usize> {
        self.0.partition_point(|(at, _)| *at <= t).checked_sub(1)
    }

    fn at(&self, t: SystemTime) -> Option<&T> {
        self.index(t).map(|i| &self.0[i].1)
    }

    /// Everything that was there at some time in `from ..= to`.
    fn between(&self, from: SystemTime, to: SystemTime) -> impl Iterator<Item = &T> {
        let end = self.0.partition_point(|(at, _)| *at <= to);
        let start = self.index(from).unwrap_or(0).min(end);
        self.0[start..end].iter().map(|(_, v)| v)
    }
}

/// The window: its size, and the scale of the screen it is on.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Place {
    w: f64,
    h: f64,
    scale: f64,
}

/// The drawings on the overlay.
#[derive(Debug, Default)]
struct Scene {
    /// Shared with the scene before where they did not change.
    list: Vec<Arc<Annotation>>,
    /// They were cleared: they fade out from now on.
    fading: bool,
    /// The ones that go by themselves (their ids), since when.
    going: Vec<(String, SystemTime)>,
}

/// How the camera shows.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CameraLook {
    /// The disc (an oval inside this rectangle), in the window.
    pub disc: Rect,
    /// It fills the window instead, under the drawings.
    pub full: bool,
    /// Width of the border around the disc (physical pixels), and its color.
    pub ring: f64,
    pub color: [u8; 3],
}

/// A picture of the camera.
#[derive(Debug, Clone, Copy)]
struct Shot {
    look: CameraLook,
    /// Where its JPEG is in the file of pictures.
    offset: u64,
    len: usize,
}

#[derive(Debug, Default)]
struct Log {
    places: Track<Place>,
    scenes: Track<Scene>,
    camera: Track<Option<Shot>>,
    pointer: Track<Option<(f64, f64)>>,
    /// The camera's pictures, one after the other.
    file: Option<File>,
    len: u64,
}

/// What the studio showed over the followed window, and when.
#[derive(Debug)]
pub struct Extras {
    pictures: PathBuf,
    log: Mutex<Log>,
}

impl Extras {
    /// `folder`: a private one, that is removed with the recording.
    pub fn new(folder: &Path) -> Self {
        Self {
            pictures: folder.join("camera.bin"),
            log: Mutex::default(),
        }
    }

    fn log(&self) -> MutexGuard<'_, Log> {
        self.log.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The window has this size (physical pixels) now, on a screen of `scale`.
    pub fn window(&self, w: f64, h: f64, scale: f64) {
        let place = Place { w, h, scale };
        let mut log = self.log();
        if log.places.0.last().is_none_or(|(_, p)| *p != place) {
            log.places.add(SystemTime::now(), place);
        }
    }

    /// The drawings on the overlay now, or (`fading`) that begin to fade out. `going`: the ids of those that fade out by
    /// themselves.
    pub fn drawings(&self, list: Vec<Annotation>, fading: bool, going: Vec<String>) {
        let now = SystemTime::now();
        let mut log = self.log();
        let last = log.scenes.0.last().map(|(_, s)| (&s.list, &s.going));
        let (before, went) = last
            .map(|(l, g)| (l.clone(), g.clone()))
            .unwrap_or_default();
        if before.is_empty() && list.is_empty() {
            return;
        }
        let list = list
            .into_iter()
            .enumerate()
            .map(|(i, a)| match before.get(i) {
                Some(b) if **b == a => b.clone(),
                _ => Arc::new(a),
            })
            .collect();
        // each one goes on from when it began
        let going = going
            .into_iter()
            .map(|id| {
                let since = went.iter().find(|(i, _)| *i == id).map_or(now, |(_, t)| *t);
                (id, since)
            })
            .collect();
        let scene = Scene {
            list,
            fading,
            going,
        };
        log.scenes.add(now, scene);
    }

    /// The camera's picture `jpeg`, taken at `at`.
    pub fn camera(&self, at: SystemTime, look: CameraLook, jpeg: &[u8]) -> std::io::Result<()> {
        let mut log = self.log();
        if log.file.is_none() {
            log.file = Some(File::create(&self.pictures)?);
        }
        let offset = log.len;
        if let Some(f) = &mut log.file {
            f.write_all(jpeg)?;
        }
        log.len += jpeg.len() as u64;
        let len = jpeg.len();
        log.camera.add(at, Some(Shot { look, offset, len }));
        Ok(())
    }

    /// The camera was turned off.
    pub fn no_camera(&self) {
        let mut log = self.log();
        if log.camera.0.last().is_some_and(|(_, c)| c.is_some()) {
            log.camera.add(SystemTime::now(), None);
        }
    }

    /// The big pointer's place (CSS pixels of the overlay), `None` when it does not show.
    pub fn pointer(&self, at: Option<(f64, f64)>) {
        let mut log = self.log();
        if at.is_some() || !log.pointer.0.is_empty() {
            log.pointer.add(SystemTime::now(), at);
        }
    }

    /// True when there is something to draw on the video.
    pub fn any(&self) -> bool {
        let log = self.log();
        log.scenes.0.iter().any(|(_, s)| !s.list.is_empty())
            || log.camera.0.iter().any(|(_, c)| c.is_some())
            || log.pointer.0.iter().any(|(_, p)| p.is_some())
    }

    /// Draws them on the frames, the text with `fonts`. The recording must be over.
    pub fn painter<'a>(&'a self, fonts: &'a FontSet) -> Painter<'a> {
        Painter {
            log: self.log(),
            pictures: File::open(&self.pictures).ok(),
            fonts,
            drawn: None,
            photo: None,
        }
    }
}

/// How the window's pixels go on a frame: `x * k + dx`, `y * k + dy`.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Fit {
    k: f64,
    dx: f64,
    dy: f64,
}

/// A window of `place` in a frame of `w` x `h`: as it is, less an odd pixel, or, once it was resized, as big as fits, in
/// the middle (as the recorders do: `fit_window` and `gfx_graph` of sc-capture), or where the recorder said that it is
/// (`shown`, see `Take::shown`).
fn fit(place: Place, (w, h): (u32, u32), shown: Option<Rect>) -> Fit {
    let (w, h) = (f64::from(w), f64::from(h));
    if let Some(r) = shown.filter(|r| r.w > 0.0 && r.h > 0.0) {
        // as big as fits: this gives the size of the recorder's unit
        let unit = (w / r.w).min(h / r.h);
        return Fit {
            k: r.w * unit / place.w.max(1.0),
            dx: r.x * unit,
            dy: r.y * unit,
        };
    }
    if (0.0..2.0).contains(&(place.w - w)) && (0.0..2.0).contains(&(place.h - h)) {
        return Fit {
            k: 1.0,
            dx: 0.0,
            dy: 0.0,
        };
    }
    let k = (w / place.w.max(1.0)).min(h / place.h.max(1.0));
    Fit {
        k,
        dx: (w - place.w * k) / 2.0,
        dy: (h - place.h * k) / 2.0,
    }
}

impl Fit {
    fn rect(&self, r: Rect) -> Rect {
        Rect {
            x: r.x * self.k + self.dx,
            y: r.y * self.k + self.dy,
            w: r.w * self.k,
            h: r.h * self.k,
        }
    }
}

/// The drawings as last drawn: which ones, how, and their picture.
struct Drawn {
    scene: usize,
    fit: Fit,
    scale: f64,
    picture: RgbaImage,
}

/// Draws the extras on the frames of the recording.
pub struct Painter<'a> {
    log: MutexGuard<'a, Log>,
    pictures: Option<File>,
    fonts: &'a FontSet,
    drawn: Option<Drawn>,
    /// The camera's picture last read, by its offset.
    photo: Option<(u64, RgbaImage)>,
}

impl Painter<'_> {
    /// Draws on `frame`, the picture of the time `t`, what was over the window then. `shown`: where the recorder said that
    /// the window is in the frame.
    pub fn paint(
        &mut self,
        frame: &mut RgbaImage,
        t: SystemTime,
        shown: Option<Rect>,
    ) -> Result<(), String> {
        let size = frame.dimensions();
        // a window that has not moved since the start is in the log once
        let place = self
            .log
            .places
            .at(t)
            .or(self.log.places.0.first().map(|(_, p)| p));
        let place = *place.ok_or("the size of the window is not known")?;
        let fit = fit(place, size, shown);
        let shot = self.log.camera.at(t).copied().flatten();
        if let Some(shot) = shot.filter(|s| s.look.full) {
            self.camera(frame, shot, place, fit)?;
        }
        self.redactions(frame, t, place, fit)?;
        self.drawings(frame, t, place, fit)?;
        if let Some((x, y)) = self.log.pointer.at(t).copied().flatten() {
            let k = place.scale * fit.k;
            arrow(frame, (x * k + fit.dx, y * k + fit.dy), k);
        }
        if let Some(shot) = shot.filter(|s| !s.look.full) {
            self.camera(frame, shot, place, fit)?;
        }
        Ok(())
    }

    fn redactions(
        &self,
        frame: &mut RgbaImage,
        t: SystemTime,
        place: Place,
        fit: Fit,
    ) -> Result<(), String> {
        let mut done: Vec<&Arc<Annotation>> = Vec::new();
        for scene in self.log.scenes.between(t - COVER_AFTER, t + COVER_BEFORE) {
            for a in &scene.list {
                if matches!(**a, Annotation::Redaction { .. })
                    && !done.iter().any(|d| Arc::ptr_eq(d, a))
                {
                    done.push(a);
                }
            }
        }
        for a in done {
            let placed = a.placed(place.scale * fit.k, (fit.dx, fit.dy));
            let Annotation::Redaction { bounds: b, .. } = &placed else {
                continue;
            };
            // the part of the frame under it alone: quick on a big frame
            let (w, h) = (f64::from(frame.width()), f64::from(frame.height()));
            let (x0, y0) = (b.x.floor().clamp(0.0, w), b.y.floor().clamp(0.0, h));
            let x1 = (b.x + b.width).ceil().clamp(x0, w);
            let y1 = (b.y + b.height).ceil().clamp(y0, h);
            let (x, y, pw, ph) = (x0 as u32, y0 as u32, (x1 - x0) as u32, (y1 - y0) as u32);
            if pw == 0 || ph == 0 {
                continue;
            }
            let part = image::imageops::crop_imm(frame, x, y, pw, ph).to_image();
            let blur = Annotation::Redaction {
                id: "live".into(),
                bounds: sc_annotate::Rect {
                    x: 0.0,
                    y: 0.0,
                    width: f64::from(pw),
                    height: f64::from(ph),
                },
                method: RedactionMethod::Pixelate,
                shape: Default::default(),
            };
            let mut pixels = part.into_raw();
            let report = sc_annotate::render(pw, ph, &mut pixels, &[blur], self.fonts)
                .map_err(|e| e.to_string())?;
            if report.drawn != 1 {
                return Err("a redaction could not be drawn".into());
            }
            let part = RgbaImage::from_raw(pw, ph, pixels).ok_or("a redaction lost its size")?;
            image::imageops::replace(frame, &part, i64::from(x), i64::from(y));
        }
        Ok(())
    }

    fn drawings(
        &mut self,
        frame: &mut RgbaImage,
        t: SystemTime,
        place: Place,
        fit: Fit,
    ) -> Result<(), String> {
        let Some(n) = self.log.scenes.index(t) else {
            return Ok(());
        };
        let (since, scene) = &self.log.scenes.0[n];
        let shown = if scene.fading {
            let gone = t.duration_since(*since).unwrap_or_default();
            1.0 - (gone.as_secs_f64() / FADE.as_secs_f64()).min(1.0)
        } else {
            1.0
        };
        if shown <= 0.0 {
            return Ok(());
        }
        let (w, h) = frame.dimensions();
        let mut list = Vec::new();
        for a in &scene.list {
            if matches!(**a, Annotation::Redaction { .. }) {
                continue;
            }
            let placed = a.placed(place.scale * fit.k, (fit.dx, fit.dy));
            let Some((_, since)) = scene.going.iter().find(|(id, _)| id == a.id()) else {
                list.push(placed);
                continue;
            };
            // it fades alone, under the others
            let gone = t.duration_since(*since).unwrap_or_default();
            let left = 1.0 - gone.as_secs_f64() / FADE_ALONE.as_secs_f64();
            if left > 0.0 {
                let picture = render(&[placed], (w, h), self.fonts)?;
                blend_part(frame, &picture, left * shown);
            }
        }
        if list.is_empty() {
            return Ok(());
        }
        let known = self.drawn.as_ref().is_some_and(|d| {
            d.scene == n
                && d.fit == fit
                && d.scale == place.scale
                && d.picture.dimensions() == (w, h)
        });
        if !known {
            let picture = render(&list, (w, h), self.fonts)?;
            self.drawn = Some(Drawn {
                scene: n,
                fit,
                scale: place.scale,
                picture,
            });
        }
        let Some(drawn) = &self.drawn else {
            return Ok(());
        };
        blend_part(frame, &drawn.picture, shown);
        Ok(())
    }

    fn camera(
        &mut self,
        frame: &mut RgbaImage,
        shot: Shot,
        place: Place,
        fit: Fit,
    ) -> Result<(), String> {
        if self.photo.as_ref().is_none_or(|(o, _)| *o != shot.offset) {
            let file = self.pictures.as_mut();
            let jpeg = read_at(file.ok_or("the camera's pictures are gone")?, shot)
                .map_err(|e| e.to_string())?;
            match image::load_from_memory_with_format(&jpeg, image::ImageFormat::Jpeg) {
                Ok(img) => self.photo = Some((shot.offset, img.to_rgba8())),
                // one bad picture: the one before stays
                Err(e) => log::warn!("a picture of the camera: {e}"),
            }
        }
        let Some((_, photo)) = &self.photo else {
            return Ok(());
        };
        if shot.look.full {
            let all = Rect {
                x: 0.0,
                y: 0.0,
                w: place.w,
                h: place.h,
            };
            paint_photo(frame, photo, fit.rect(all), None);
        } else {
            let ring = (shot.look.ring * fit.k, shot.look.color);
            let shadow = place.scale * fit.k;
            paint_photo(
                frame,
                photo,
                fit.rect(shot.look.disc),
                Some((ring.0, ring.1, shadow)),
            );
        }
        Ok(())
    }
}

/// The picture of `list` alone.
fn render(list: &[Annotation], (w, h): (u32, u32), fonts: &FontSet) -> Result<RgbaImage, String> {
    let mut pixels = vec![0u8; w as usize * h as usize * 4];
    sc_annotate::render(w, h, &mut pixels, list, fonts).map_err(|e| e.to_string())?;
    RgbaImage::from_raw(w, h, pixels).ok_or_else(|| "the drawings lost their size".into())
}

/// `picture` over `frame`, `part` (0 ..= 1) of it.
fn blend_part(frame: &mut RgbaImage, picture: &RgbaImage, part: f64) {
    if part >= 1.0 {
        sc_engine::blend_over(frame, picture);
        return;
    }
    let mut faded = picture.clone();
    for p in faded.pixels_mut() {
        p[3] = (f64::from(p[3]) * part).round() as u8;
    }
    sc_engine::blend_over(frame, &faded);
}

fn read_at(file: &mut File, shot: Shot) -> std::io::Result<Vec<u8>> {
    use std::io::{Read, Seek, SeekFrom};
    file.seek(SeekFrom::Start(shot.offset))?;
    let mut buf = vec![0; shot.len];
    file.read_exact(&mut buf)?;
    Ok(buf)
}

/// `color` over the opaque pixel `d`, `a` (0 ..= 1) of it.
fn mix(d: &mut image::Rgba<u8>, color: [f64; 3], a: f64) {
    for (d, c) in d.0.iter_mut().zip(color) {
        *d = (c * a + f64::from(*d) * (1.0 - a)).round() as u8;
    }
}

/// `photo` stretched over `r` of the frame. `disc`: cut to the oval inside `r`, with a border this wide around it, of
/// this color, and a soft shadow (at this scale), as the camera bubble shows it (`cam-disc` of record.css).
fn paint_photo(
    frame: &mut RgbaImage,
    photo: &RgbaImage,
    r: Rect,
    disc: Option<(f64, [u8; 3], f64)>,
) {
    if r.w < 1.0 || r.h < 1.0 || photo.width() == 0 || photo.height() == 0 {
        return;
    }
    let room = disc.map_or(0.0, |(ring, _, s)| ring + 22.0 * s);
    let (w, h) = (f64::from(frame.width()), f64::from(frame.height()));
    let clip = |a: f64, max: f64| a.clamp(0.0, max) as u32;
    let (x0, x1) = (
        clip((r.x - room).floor(), w),
        clip((r.x + r.w + room).ceil(), w),
    );
    let (y0, y1) = (
        clip((r.y - room).floor(), h),
        clip((r.y + r.h + room).ceil(), h),
    );
    let (cx, cy) = (r.x + r.w / 2.0, r.y + r.h / 2.0);
    let from_edge = |x: f64, y: f64| to_oval(x - cx, y - cy, r.w / 2.0, r.h / 2.0);
    for py in y0..y1 {
        for px in x0..x1 {
            let (x, y) = (f64::from(px) + 0.5, f64::from(py) + 0.5);
            let d = frame.get_pixel_mut(px, py);
            let mut inside = 1.0;
            if let Some((ring, color, s)) = disc {
                let edge = from_edge(x, y);
                inside = (0.5 - edge).clamp(0.0, 1.0);
                if inside < 1.0 {
                    // the shadow: 1 px lower, blurred over 14 px
                    let far = from_edge(x, y - s) / (7.0 * s);
                    mix(d, [0.0; 3], 0.35 / (1.0 + (1.7 * far).exp()));
                    mix(
                        d,
                        color.map(f64::from),
                        (ring + 0.5 - edge).clamp(0.0, 1.0) * ring.min(1.0),
                    );
                }
            } else if x < r.x || y < r.y || x > r.x + r.w || y > r.y + r.h {
                continue;
            }
            if inside > 0.0 {
                let c = sample(photo, (x - r.x) / r.w, (y - r.y) / r.h);
                mix(d, c, inside);
            }
        }
    }
}

/// About how far `(x, y)` is from the edge of the oval of radii `a` and `b` around 0 (negative inside).
fn to_oval(x: f64, y: f64, a: f64, b: f64) -> f64 {
    let k0 = (x / a).hypot(y / b);
    let k1 = (x / (a * a)).hypot(y / (b * b));
    if k1 == 0.0 {
        return -a.min(b);
    }
    k0 * (k0 - 1.0) / k1
}

/// The color of `img` at `(u, v)` (0 ..= 1), between its four nearest pixels.
fn sample(img: &RgbaImage, u: f64, v: f64) -> [f64; 3] {
    let (w, h) = img.dimensions();
    let x = (u * f64::from(w) - 0.5).clamp(0.0, f64::from(w - 1));
    let y = (v * f64::from(h) - 0.5).clamp(0.0, f64::from(h - 1));
    let (x0, y0) = (x as u32, y as u32);
    let (x1, y1) = ((x0 + 1).min(w - 1), (y0 + 1).min(h - 1));
    let (fx, fy) = (x - f64::from(x0), y - f64::from(y0));
    let [a, b, c, d] = [(x0, y0), (x1, y0), (x0, y1), (x1, y1)].map(|(x, y)| img.get_pixel(x, y).0);
    std::array::from_fn(|i| {
        let top = f64::from(a[i]) * (1.0 - fx) + f64::from(b[i]) * fx;
        let low = f64::from(c[i]) * (1.0 - fx) + f64::from(d[i]) * fx;
        top * (1.0 - fy) + low * fy
    })
}

/// The big pointer with its tip at `tip` (pixels of the frame), `k` pixels a CSS pixel.
fn arrow(frame: &mut RgbaImage, tip: (f64, f64), k: f64) {
    let unit = ARROW_UNIT * k;
    let shape = ARROW.map(|(x, y)| {
        (
            tip.0 + (x - ARROW[0].0) * unit,
            tip.1 + (y - ARROW[0].1) * unit,
        )
    });
    let line = ARROW_LINE * unit / 2.0;
    let (w, h) = (f64::from(frame.width()), f64::from(frame.height()));
    let span = |v: [f64; 7], max: f64| {
        let lo = v.iter().copied().fold(f64::MAX, f64::min) - line - 1.0;
        let hi = v.iter().copied().fold(f64::MIN, f64::max) + line + 1.0;
        lo.clamp(0.0, max) as u32..hi.ceil().clamp(0.0, max) as u32
    };
    for py in span(shape.map(|p| p.1), h) {
        for px in span(shape.map(|p| p.0), w) {
            let edge = to_outline(f64::from(px) + 0.5, f64::from(py) + 0.5, &shape);
            let d = frame.get_pixel_mut(px, py);
            mix(d, [0.0; 3], (line + 0.5 - edge).clamp(0.0, 1.0));
            mix(d, [255.0; 3], (0.5 - line - edge).clamp(0.0, 1.0));
        }
    }
}

/// How far `(x, y)` is from the outline `p` (negative inside).
fn to_outline(x: f64, y: f64, p: &[(f64, f64)]) -> f64 {
    let mut near = f64::MAX;
    let mut inside = false;
    for (i, &(ax, ay)) in p.iter().enumerate() {
        let (bx, by) = p[(i + 1) % p.len()];
        let (ex, ey) = (bx - ax, by - ay);
        let along = ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey);
        let along = along.clamp(0.0, 1.0);
        near = near.min((x - ax - ex * along).hypot(y - ay - ey * along));
        if (ay > y) != (by > y) && x < ax + ex * (y - ay) / ey {
            inside = !inside;
        }
    }
    if inside { -near } else { near }
}

#[cfg(test)]
mod tests {
    use image::Rgba;

    use super::*;

    const RED: [u8; 4] = [200, 0, 0, 255];

    fn secs(s: f64) -> SystemTime {
        SystemTime::UNIX_EPOCH + Duration::from_secs_f64(1000.0 + s)
    }

    fn of(json: &str) -> Annotation {
        serde_json::from_str(json).unwrap()
    }

    /// A box of one color, without a halo.
    fn plain(x: f64, y: f64, w: f64, h: f64) -> Annotation {
        of(&format!(
            r#"{{"kind":"rect","id":"a","bounds":{{"x":{x},"y":{y},"width":{w},"height":{h}}},"stroke":null,
                "fill":{{"r":0,"g":255,"b":0,"a":255}},"outline":{{"r":0,"g":0,"b":0,"a":0}}}}"#
        ))
    }

    fn cover(x: f64, y: f64, w: f64, h: f64) -> Annotation {
        of(&format!(
            r#"{{"kind":"redaction","id":"r","method":"solid","bounds":{{"x":{x},"y":{y},"width":{w},"height":{h}}}}}"#
        ))
    }

    /// A 200 x 100 window from the start on, on a screen of `scale`.
    fn extras(dir: &Path, scale: f64) -> Extras {
        let e = Extras::new(dir);
        let (w, h) = (200.0, 100.0);
        e.log().places.add(secs(0.0), Place { w, h, scale });
        e
    }

    fn scene(e: &Extras, t: f64, list: Vec<Annotation>, fading: bool) {
        let list = list.into_iter().map(Arc::new).collect();
        let going = Vec::new();
        let scene = Scene {
            list,
            fading,
            going,
        };
        e.log().scenes.add(secs(t), scene);
    }

    fn painted(e: &Extras, t: f64, size: (u32, u32)) -> RgbaImage {
        let mut frame = RgbaImage::from_pixel(size.0, size.1, Rgba(RED));
        e.painter(&FontSet::default())
            .paint(&mut frame, secs(t), None)
            .unwrap();
        frame
    }

    fn jpeg(color: [u8; 3]) -> Vec<u8> {
        let img = image::RgbImage::from_pixel(32, 32, image::Rgb(color));
        let mut out = std::io::Cursor::new(Vec::new());
        img.write_to(&mut out, image::ImageFormat::Jpeg).unwrap();
        out.into_inner()
    }

    fn near(a: [u8; 4], b: [u8; 3]) -> bool {
        a.iter().zip(b).all(|(a, b)| a.abs_diff(b) <= 6)
    }

    #[test]
    fn a_track_answers_for_any_time() {
        let mut t = Track::default();
        t.add(secs(2.0), 'b');
        t.add(secs(1.0), 'a');
        t.add(secs(3.0), 'c');
        assert_eq!(t.at(secs(0.5)), None);
        assert_eq!(t.at(secs(1.0)), Some(&'a'));
        assert_eq!(t.at(secs(9.0)), Some(&'c'));
        let all = |from, to| t.between(secs(from), secs(to)).collect::<String>();
        assert_eq!(all(0.0, 0.5), "");
        assert_eq!(all(0.5, 1.5), "a");
        assert_eq!(all(1.5, 2.5), "ab");
        assert_eq!(all(5.0, 6.0), "c");
    }

    #[test]
    fn a_resized_window_is_drawn_in_the_middle() {
        let place = |w, h| Place { w, h, scale: 1.0 };
        let is = |k, dx, dy| Fit { k, dx, dy };
        let fit = |place, size| fit(place, size, None);
        assert_eq!(fit(place(301.0, 200.0), (300, 200)), is(1.0, 0.0, 0.0));
        assert_eq!(fit(place(600.0, 200.0), (300, 200)), is(0.5, 0.0, 50.0));
        assert_eq!(fit(place(150.0, 200.0), (300, 200)), is(1.0, 75.0, 0.0));
    }

    #[test]
    fn a_window_is_drawn_where_the_recorder_says() {
        let place = |w, h| Place { w, h, scale: 2.0 };
        let r = |x, y, w, h| Some(Rect { x, y, w, h });
        let is = |k, dx, dy| Fit { k, dx, dy };
        // the recorder's units: half pixels here, whole ones below
        assert_eq!(
            fit(place(600.0, 200.0), (300, 200), r(0.0, 0.0, 150.0, 50.0)),
            is(0.5, 0.0, 0.0)
        );
        assert_eq!(
            fit(place(150.0, 200.0), (300, 200), r(75.0, 0.0, 150.0, 200.0)),
            is(1.0, 75.0, 0.0)
        );
        // smaller than the video: it grew
        assert_eq!(
            fit(place(150.0, 100.0), (300, 200), r(0.0, 0.0, 150.0, 100.0)),
            is(2.0, 0.0, 0.0)
        );
    }

    #[test]
    fn a_drawing_fades_alone() {
        let dir = tempfile::tempdir().unwrap();
        let e = extras(dir.path(), 1.0);
        let list = vec![Arc::new(plain(10.0, 10.0, 20.0, 20.0))];
        let going = vec![("a".to_string(), secs(1.0))];
        // told again meanwhile: it goes on from when it began
        for t in [1.0, 1.2] {
            let scene = Scene {
                list: list.clone(),
                fading: false,
                going: going.clone(),
            };
            e.log().scenes.add(secs(t), scene);
        }
        let at = |t| painted(&e, t, (200, 100)).get_pixel(20, 20).0;
        assert!(near(at(1.0), [0, 255, 0]));
        let half = at(1.25);
        assert!((90..110).contains(&half[0]) && (115..140).contains(&half[1]));
        assert_eq!(at(1.6), RED);
    }

    #[test]
    fn a_drawing_goes_on_from_when_it_began_to_fade() {
        let dir = tempfile::tempdir().unwrap();
        let e = extras(dir.path(), 1.0);
        let a = || plain(10.0, 10.0, 20.0, 20.0);
        e.drawings(vec![a()], false, vec!["a".into()]);
        std::thread::sleep(Duration::from_millis(5));
        e.drawings(vec![a()], false, vec!["a".into()]);
        let log = e.log();
        assert_eq!(log.scenes.0[0].1.going, log.scenes.0[1].1.going);
    }

    #[test]
    fn drawings_show_from_their_time_on_and_fade() {
        let dir = tempfile::tempdir().unwrap();
        // 2 pixels a CSS pixel
        let e = extras(dir.path(), 2.0);
        assert!(!e.any());
        scene(&e, 1.0, vec![plain(10.0, 10.0, 20.0, 20.0)], false);
        scene(&e, 2.0, vec![plain(10.0, 10.0, 20.0, 20.0)], true);
        assert!(e.any());
        let at = |t| painted(&e, t, (200, 100)).get_pixel(40, 40).0;
        assert_eq!(at(0.9), RED);
        assert!(near(at(1.0), [0, 255, 0]));
        assert!(near(at(1.9), [0, 255, 0]));
        let half = at(2.125);
        assert!((90..110).contains(&half[0]) && (115..140).contains(&half[1]));
        assert_eq!(at(2.3), RED);
        // CSS 10..30 is 20..60 in pixels
        let f = painted(&e, 1.5, (200, 100));
        assert_eq!(f.get_pixel(15, 40).0, RED);
        assert!(near(f.get_pixel(57, 57).0, [0, 255, 0]));
        assert_eq!(f.get_pixel(70, 40).0, RED);
    }

    #[test]
    fn a_redaction_hides_a_little_before_and_after() {
        let dir = tempfile::tempdir().unwrap();
        let e = extras(dir.path(), 1.0);
        scene(&e, 1.0, vec![cover(-10.0, 20.0, 60.0, 30.0)], false);
        scene(&e, 2.0, vec![], false);
        // black and white columns: averaged where they are hidden
        let gray = |t| {
            let mut f = RgbaImage::from_fn(200, 100, |x, _| {
                Rgba(if x % 2 == 0 { [0, 0, 0, 255] } else { [255; 4] })
            });
            let fonts = FontSet::default();
            e.painter(&fonts).paint(&mut f, secs(t), None).unwrap();
            assert_eq!(f.get_pixel(60, 30).0, [0, 0, 0, 255]);
            (60..200).contains(&f.get_pixel(30, 30).0[0])
        };
        assert!(!gray(0.7) && gray(0.8) && gray(1.5) && gray(2.1) && !gray(2.2));
    }

    #[test]
    fn the_camera_is_a_disc_with_a_border() {
        let dir = tempfile::tempdir().unwrap();
        let e = extras(dir.path(), 1.0);
        let look = |full| CameraLook {
            disc: Rect {
                x: 20.0,
                y: 20.0,
                w: 60.0,
                h: 60.0,
            },
            full,
            ring: 4.0,
            color: [250, 250, 0],
        };
        e.camera(secs(1.0), look(false), &jpeg([0, 0, 220]))
            .unwrap();
        e.camera(secs(2.0), look(true), &jpeg([0, 200, 200]))
            .unwrap();
        e.log().camera.add(secs(3.0), None);
        let f = painted(&e, 1.5, (200, 100));
        assert!(near(f.get_pixel(50, 50).0, [0, 0, 220]));
        assert!(near(f.get_pixel(17, 50).0, [250, 250, 0]));
        // a shadow around it, nothing further away; the corner of its box is not covered
        assert!(f.get_pixel(12, 50).0[0] < 200 && !near(f.get_pixel(22, 22).0, [0, 0, 220]));
        assert_eq!(f.get_pixel(150, 50).0, RED);
        let f = painted(&e, 2.5, (200, 100));
        assert!(
            near(f.get_pixel(0, 0).0, [0, 200, 200]) && near(f.get_pixel(199, 99).0, [0, 200, 200])
        );
        assert_eq!(painted(&e, 3.5, (200, 100)).get_pixel(50, 50).0, RED);
    }

    #[test]
    fn the_big_pointer_has_its_tip_on_the_place() {
        let dir = tempfile::tempdir().unwrap();
        let e = extras(dir.path(), 1.0);
        e.log().pointer.add(secs(0.0), Some((50.0, 10.0)));
        e.log().pointer.add(secs(1.0), None);
        let f = painted(&e, 0.5, (200, 100));
        assert!(near(f.get_pixel(50, 10).0, [0, 0, 0]));
        assert_eq!(f.get_pixel(60, 40).0, [255; 4]);
        assert_eq!(f.get_pixel(44, 10).0, RED);
        assert_eq!(painted(&e, 1.5, (200, 100)).get_pixel(60, 40).0, RED);
    }
}
