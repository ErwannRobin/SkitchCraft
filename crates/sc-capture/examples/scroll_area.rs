//! scroll_area x y w h out.png [cssBlock=8]: captures and checks the marker column (blocks of 8 css px, base-5 colours).
use sc_capture::{record::Rect, scroll};
use std::sync::atomic::AtomicBool;
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let n = |i: usize| a[i].parse::<f64>().unwrap();
    println!(
        "screen permission {:?} post events {}",
        sc_capture::permission(),
        sc_capture::sized::allowed()
    );
    let (done, cancel) = (
        std::sync::Arc::new(AtomicBool::new(false)),
        AtomicBool::new(false),
    );
    let d = done.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(40));
        d.store(true, std::sync::atomic::Ordering::SeqCst);
        println!("TIMEOUT -> done");
    });
    let t = std::time::Instant::now();
    let mut modes = vec![];
    let shot = scroll::capture(
        Rect {
            x: n(1),
            y: n(2),
            w: n(3),
            h: n(4),
        },
        &done,
        &cancel,
        &mut |s, st| {
            println!(
                "{:>6} ms {}x{} {:?} bands {:?}",
                t.elapsed().as_millis(),
                s.width(),
                s.height(),
                st,
                s.bands()
            );
            modes.push(st);
        },
    );
    let shot = match shot {
        Ok(Some(s)) => s,
        e => {
            println!("RESULT error {e:?}");
            std::process::exit(1)
        }
    };
    shot.image.save(&a[5]).unwrap();
    let img = shot.image;
    let scale = img.width() as f64 / n(3);
    let step = (8.0 * scale).round() as u32;
    let lv = |v: u8| (v as f64 / 63.75).round() as u32;
    let codes: Vec<u32> = (0..img.height() / step)
        .map(|i| {
            let p = img.get_pixel((10.0 * scale) as u32, i * step + step / 2).0;
            lv(p[0]) * 25 + lv(p[1]) * 5 + lv(p[2])
        })
        .collect();
    let breaks: Vec<_> = codes
        .windows(2)
        .enumerate()
        .filter(|(_, w)| (w[0] + 1) % 125 != w[1])
        .map(|(i, w)| (i, w[0], w[1]))
        .collect();
    let auto = modes.iter().all(|m| m.mode == scroll::Mode::Auto);
    println!(
        "RESULT {}x{} css height {} scale {scale} in {:?} complete {} auto {auto} blocks {} breaks {} {:?}",
        img.width(),
        img.height(),
        img.height() as f64 / scale,
        t.elapsed(),
        shot.complete,
        codes.len(),
        breaks.len(),
        &breaks[..breaks.len().min(12)]
    );
}
