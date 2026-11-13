use super::*;

// ---- tiny TIFF / EXIF writer ------------------------------------------------

enum Val {
    Raw { ty: u16, count: u32, data: Vec<u8> },
    Sub(Vec<(u16, Val)>),
}

type Ifd = Vec<(u16, Val)>;

fn ascii(tag: u16, s: &str) -> (u16, Val) {
    let mut data = s.as_bytes().to_vec();
    data.push(0);
    (
        tag,
        Val::Raw {
            ty: 2,
            count: data.len() as u32,
            data,
        },
    )
}

fn short(tag: u16, v: u16) -> (u16, Val) {
    (
        tag,
        Val::Raw {
            ty: 3,
            count: 1,
            data: v.to_le_bytes().to_vec(),
        },
    )
}

fn byte(tag: u16, v: u8) -> (u16, Val) {
    (
        tag,
        Val::Raw {
            ty: 1,
            count: 1,
            data: vec![v],
        },
    )
}

fn rationals(tag: u16, v: &[(u32, u32)]) -> (u16, Val) {
    let data = v
        .iter()
        .flat_map(|(n, d)| n.to_le_bytes().into_iter().chain(d.to_le_bytes()))
        .collect();
    (
        tag,
        Val::Raw {
            ty: 5,
            count: v.len() as u32,
            data,
        },
    )
}

fn srational(tag: u16, n: i32, d: i32) -> (u16, Val) {
    let data = n.to_le_bytes().into_iter().chain(d.to_le_bytes()).collect();
    (
        tag,
        Val::Raw {
            ty: 10,
            count: 1,
            data,
        },
    )
}

fn undefined(tag: u16, data: Vec<u8>) -> (u16, Val) {
    (
        tag,
        Val::Raw {
            ty: 7,
            count: data.len() as u32,
            data,
        },
    )
}

fn write_ifd(buf: &mut Vec<u8>, entries: &Ifd) {
    let off = buf.len();
    let mut sorted: Vec<&(u16, Val)> = entries.iter().collect();
    sorted.sort_by_key(|e| e.0);
    let n = sorted.len();
    let data_start = off + 2 + 12 * n + 4;
    let mut table = (n as u16).to_le_bytes().to_vec();
    let mut data: Vec<u8> = Vec::new();
    let mut subs: Vec<(usize, &Ifd)> = Vec::new();
    for (i, (tag, val)) in sorted.iter().map(|e| (e.0, &e.1)).enumerate() {
        table.extend(tag.to_le_bytes());
        match val {
            Val::Raw { ty, count, data: d } => {
                table.extend(ty.to_le_bytes());
                table.extend(count.to_le_bytes());
                if d.len() <= 4 {
                    let mut inline = d.clone();
                    inline.resize(4, 0);
                    table.extend(inline);
                } else {
                    table.extend(((data_start + data.len()) as u32).to_le_bytes());
                    data.extend(d);
                    if data.len() % 2 == 1 {
                        data.push(0);
                    }
                }
            }
            Val::Sub(sub) => {
                table.extend(4u16.to_le_bytes());
                table.extend(1u32.to_le_bytes());
                table.extend(0u32.to_le_bytes());
                subs.push((off + 2 + 12 * i + 8, sub));
            }
        }
    }
    table.extend(0u32.to_le_bytes());
    buf.extend(table);
    buf.extend(data);
    for (pos, sub) in subs {
        let sub_off = buf.len() as u32;
        buf[pos..pos + 4].copy_from_slice(&sub_off.to_le_bytes());
        write_ifd(buf, &sub_entries(sub));
    }
}

fn sub_entries(sub: &Ifd) -> Ifd {
    sub.iter()
        .map(|(t, v)| {
            let v = match v {
                Val::Raw { ty, count, data } => Val::Raw {
                    ty: *ty,
                    count: *count,
                    data: data.clone(),
                },
                Val::Sub(s) => Val::Sub(sub_entries(s)),
            };
            (*t, v)
        })
        .collect()
}

fn tiff(ifd0: &Ifd) -> Vec<u8> {
    let mut buf = b"II*\0".to_vec();
    buf.extend(8u32.to_le_bytes());
    write_ifd(&mut buf, ifd0);
    buf
}

fn jpeg(tiff: &[u8]) -> Vec<u8> {
    let mut out = vec![0xFF, 0xD8, 0xFF, 0xE1];
    out.extend(((tiff.len() + 8) as u16).to_be_bytes());
    out.extend(b"Exif\0\0");
    out.extend(tiff);
    out.extend([0xFF, 0xD9]);
    out
}

fn crc32(data: &[u8]) -> u32 {
    let mut crc = !0u32;
    for &b in data {
        crc ^= u32::from(b);
        for _ in 0..8 {
            crc = if crc & 1 != 0 {
                (crc >> 1) ^ 0xEDB8_8320
            } else {
                crc >> 1
            };
        }
    }
    !crc
}

fn chunk(out: &mut Vec<u8>, kind: &[u8; 4], body: &[u8]) {
    out.extend((body.len() as u32).to_be_bytes());
    let mut c = kind.to_vec();
    c.extend(body);
    out.extend(&c);
    out.extend(crc32(&c).to_be_bytes());
}

fn png(tiff: &[u8]) -> Vec<u8> {
    let mut out = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
    let mut ihdr = Vec::new();
    ihdr.extend(1u32.to_be_bytes());
    ihdr.extend(1u32.to_be_bytes());
    ihdr.extend([8, 0, 0, 0, 0]);
    chunk(&mut out, b"IHDR", &ihdr);
    chunk(&mut out, b"eXIf", tiff);
    chunk(&mut out, b"IEND", &[]);
    out
}

// ---- fixtures -----------------------------------------------------------------

fn full_ifd() -> Ifd {
    let exif = vec![
        rationals(0x829A, &[(1, 125)]),
        rationals(0x829D, &[(28, 10)]),
        short(0x8827, 400),
        ascii(0x9003, "2024:06:15 14:30:05"),
        ascii(0x9011, "+02:00"),
        srational(0x9204, -2, 3),
        short(0x9209, 0x19),
        rationals(0x920A, &[(50, 1)]),
        short(0xA403, 0),
        short(0xA405, 75),
        ascii(0xA434, "RF50mm F1.8"),
        undefined(0x927C, vec![1; 40]),
    ];
    let gps = vec![
        ascii(0x0001, "S"),
        rationals(0x0002, &[(33, 1), (52, 1), (3600, 100)]),
        ascii(0x0003, "W"),
        rationals(0x0004, &[(151, 1), (12, 1), (0, 1)]),
        byte(0x0005, 1),
        rationals(0x0006, &[(125, 10)]),
    ];
    vec![
        ascii(0x010F, "ACME "),
        ascii(0x0110, "Cam 1"),
        short(0x0112, 6),
        rationals(0x011A, &[(72, 1)]),
        rationals(0x011B, &[(72, 1)]),
        short(0x0128, 2),
        ascii(0x0131, "sc 1.0"),
        ascii(0x013B, "Ann"),
        ascii(0x010E, "A view"),
        ascii(0x8298, "(c) Ann"),
        (0x8769, Val::Sub(exif)),
        (0x8825, Val::Sub(gps)),
    ]
}

fn approx(a: f64, b: f64) -> bool {
    (a - b).abs() < 1e-6
}

// ---- tests --------------------------------------------------------------------

#[test]
fn reads_curated_fields_from_jpeg() {
    let m = read_bytes(&jpeg(&tiff(&full_ifd()))).unwrap();
    assert_eq!(m.camera_make.as_deref(), Some("ACME"));
    assert_eq!(m.camera_model.as_deref(), Some("Cam 1"));
    assert_eq!(m.lens.as_deref(), Some("RF50mm F1.8"));
    assert_eq!(m.exposure_time.as_deref(), Some("1/125 s"));
    assert_eq!(m.f_number, Some(2.8));
    assert_eq!(m.iso, Some(400));
    assert_eq!(m.focal_length_mm, Some(50.0));
    assert_eq!(m.focal_length_35mm, Some(75));
    assert!((m.exposure_bias_ev.unwrap() + 2.0 / 3.0).abs() < 1e-6);
    assert_eq!(m.flash.as_deref(), Some("Fired, auto"));
    assert_eq!(m.white_balance.as_deref(), Some("Auto"));
    assert_eq!(m.date_taken.as_deref(), Some("2024-06-15T14:30:05+02:00"));
    assert_eq!(m.orientation, Some(6));
    assert_eq!(m.software.as_deref(), Some("sc 1.0"));
    assert_eq!(m.artist.as_deref(), Some("Ann"));
    assert_eq!(m.copyright.as_deref(), Some("(c) Ann"));
    assert_eq!(m.description.as_deref(), Some("A view"));
    assert_eq!(m.dpi, Some((72.0, 72.0)));
    let gps = m.gps.unwrap();
    assert!(approx(gps.latitude, -(33.0 + 52.0 / 60.0 + 36.0 / 3600.0)));
    assert!(approx(gps.longitude, -(151.0 + 12.0 / 60.0)));
    assert!(approx(gps.altitude_m.unwrap(), -12.5));
}

#[test]
fn entries_list_every_tag_with_groups() {
    let m = read_bytes(&jpeg(&tiff(&full_ifd()))).unwrap();
    let find = |group: &str, tag: &str| {
        m.entries
            .iter()
            .find(|e| e.group == group && e.tag == tag)
            .map(|e| e.value.clone())
    };
    assert_eq!(find("Image", "Make").as_deref(), Some("ACME"));
    assert_eq!(find("Photo", "LensModel").as_deref(), Some("RF50mm F1.8"));
    assert_eq!(find("Photo", "MakerNote").as_deref(), Some("(40 bytes)"));
    assert!(find("GPS", "GPSLatitudeRef").is_some());
    assert!(
        m.entries
            .iter()
            .all(|e| e.value.chars().count() <= MAX_VALUE_CHARS)
    );
}

#[test]
fn png_exif_chunk_matches_jpeg() {
    let t = tiff(&full_ifd());
    let from_png = read_bytes(&png(&t)).unwrap();
    let from_jpeg = read_bytes(&jpeg(&t)).unwrap();
    assert_eq!(from_png, from_jpeg);
    assert_eq!(from_png.camera_model.as_deref(), Some("Cam 1"));
}

#[test]
fn gps_hemispheres_and_degrees_minutes_seconds() {
    let gps_ifd = |lat_ref: &str, lon_ref: &str| -> Vec<u8> {
        let gps = vec![
            ascii(0x0001, lat_ref),
            rationals(0x0002, &[(48, 1), (51, 1), (30, 1)]),
            ascii(0x0003, lon_ref),
            rationals(0x0004, &[(2, 1), (21, 1), (72, 10)]),
        ];
        jpeg(&tiff(&vec![(0x8825, Val::Sub(gps))]))
    };
    let north_east = read_bytes(&gps_ifd("N", "E")).unwrap().gps.unwrap();
    assert!(approx(
        north_east.latitude,
        48.0 + 51.0 / 60.0 + 30.0 / 3600.0
    ));
    assert!(approx(
        north_east.longitude,
        2.0 + 21.0 / 60.0 + 7.2 / 3600.0
    ));
    assert_eq!(north_east.altitude_m, None);
    let south_west = read_bytes(&gps_ifd("S", "W")).unwrap().gps.unwrap();
    assert!(approx(south_west.latitude, -north_east.latitude));
    assert!(approx(south_west.longitude, -north_east.longitude));
}

#[test]
fn gps_out_of_range_or_zero_denominator_is_dropped() {
    let make = |lat: (u32, u32)| {
        let gps = vec![
            ascii(0x0001, "N"),
            rationals(0x0002, &[lat, (0, 1), (0, 1)]),
            ascii(0x0003, "E"),
            rationals(0x0004, &[(10, 1), (0, 1), (0, 1)]),
        ];
        read_bytes(&jpeg(&tiff(&vec![(0x8825, Val::Sub(gps))]))).unwrap()
    };
    assert!(make((95, 1)).gps.is_none());
    assert!(make((10, 0)).gps.is_none());
    assert!(make((10, 1)).gps.is_some());
}

#[test]
fn exposure_time_formatting() {
    assert_eq!(format_exposure(1, 125).as_deref(), Some("1/125 s"));
    assert_eq!(format_exposure(10, 600).as_deref(), Some("1/60 s"));
    assert_eq!(format_exposure(1, 3).as_deref(), Some("1/3 s"));
    assert_eq!(format_exposure(2, 1).as_deref(), Some("2 s"));
    assert_eq!(format_exposure(3, 2).as_deref(), Some("1.5 s"));
    assert_eq!(format_exposure(30, 1).as_deref(), Some("30 s"));
    assert_eq!(format_exposure(1, 0), None);
    assert_eq!(format_exposure(0, 5), None);

    let ifd = vec![(0x8769, Val::Sub(vec![rationals(0x829A, &[(1, 4000)])]))];
    let m = read_bytes(&jpeg(&tiff(&ifd))).unwrap();
    assert_eq!(m.exposure_time.as_deref(), Some("1/4000 s"));
}

#[test]
fn flash_and_white_balance_words() {
    assert_eq!(flash_text(0), "Did not fire");
    assert_eq!(flash_text(1), "Fired");
    assert_eq!(flash_text(0x10), "Did not fire, suppressed");
    assert_eq!(flash_text(0x20), "No flash function");
    assert_eq!(flash_text(0x41), "Fired, red-eye reduction");
    assert_eq!(white_balance_text(1).as_deref(), Some("Manual"));
    assert_eq!(white_balance_text(7), None);
}

#[test]
fn date_without_offset_and_invalid_dates() {
    let make = |d: &str| {
        let ifd = vec![(0x8769, Val::Sub(vec![ascii(0x9003, d)]))];
        read_bytes(&jpeg(&tiff(&ifd))).unwrap().date_taken
    };
    assert_eq!(
        make("2023:01:02 03:04:05").as_deref(),
        Some("2023-01-02T03:04:05")
    );
    assert_eq!(make("0000:00:00 00:00:00"), None);
    assert_eq!(make("yesterday"), None);
}

#[test]
fn dpi_in_centimeters_converts_to_inches() {
    let ifd = vec![
        rationals(0x011A, &[(100, 1)]),
        rationals(0x011B, &[(200, 1)]),
        short(0x0128, 3),
    ];
    let m = read_bytes(&jpeg(&tiff(&ifd))).unwrap();
    let (x, y) = m.dpi.unwrap();
    assert!((x - 254.0).abs() < 1e-3 && (y - 508.0).abs() < 1e-3);
}

#[test]
fn very_long_values_are_summarized() {
    let long = "x".repeat(300);
    let ifd = vec![ascii(0x010E, &long)];
    let m = read_bytes(&jpeg(&tiff(&ifd))).unwrap();
    let e = m
        .entries
        .iter()
        .find(|e| e.tag == "ImageDescription")
        .unwrap();
    assert_eq!(e.value, "(301 bytes)");
}

#[test]
fn files_without_metadata_give_default() {
    assert_eq!(
        read_bytes(&[0xFF, 0xD8, 0xFF, 0xD9]).unwrap(),
        Metadata::default()
    );
    assert_eq!(read_bytes(&[]).unwrap(), Metadata::default());
    assert_eq!(
        read_bytes(b"not an image at all").unwrap(),
        Metadata::default()
    );
}

#[test]
fn malformed_and_truncated_input_never_panics() {
    let good = jpeg(&tiff(&full_ifd()));
    for len in 0..good.len() {
        let _ = read_bytes(&good[..len]);
    }
    let good_png = png(&tiff(&full_ifd()));
    for len in 0..good_png.len() {
        let _ = read_bytes(&good_png[..len]);
    }
    // Corrupt every byte in turn.
    for i in 0..good.len() {
        let mut bad = good.clone();
        bad[i] ^= 0xFF;
        let _ = read_bytes(&bad);
        bad[i] = 0;
        let _ = read_bytes(&bad);
    }
    // Zero denominators and an absurd count must not panic or yield NaN/inf.
    let ifd = vec![(
        0x8769,
        Val::Sub(vec![
            rationals(0x829A, &[(1, 0)]),
            rationals(0x829D, &[(5, 0)]),
            rationals(0x920A, &[(5, 0)]),
            srational(0x9204, 1, 0),
        ]),
    )];
    let m = read_bytes(&jpeg(&tiff(&ifd))).unwrap();
    assert_eq!(m.exposure_time, None);
    assert_eq!(m.f_number, None);
    assert_eq!(m.focal_length_mm, None);
    assert_eq!(m.exposure_bias_ev, None);
    let mut huge = tiff(&vec![ascii(0x010F, "ACME")]);
    huge[18..22].copy_from_slice(&u32::MAX.to_le_bytes());
    let _ = read_bytes(&jpeg(&huge));
}

#[test]
fn read_file_reports_io_errors_and_reads_files() {
    let dir = std::env::temp_dir().join(format!("sc-meta-test-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let missing = dir.join("missing.jpg");
    assert!(matches!(read_file(&missing), Err(MetaError::Io(_))));
    let path = dir.join("a.jpg");
    std::fs::write(&path, jpeg(&tiff(&full_ifd()))).unwrap();
    assert_eq!(
        read_file(&path).unwrap().camera_model.as_deref(),
        Some("Cam 1")
    );
    let truncated = dir.join("b.jpg");
    std::fs::write(&truncated, &jpeg(&tiff(&full_ifd()))[..30]).unwrap();
    assert!(read_file(&truncated).is_ok());
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn serializes_camel_case() {
    let m = read_bytes(&jpeg(&tiff(&full_ifd()))).unwrap();
    let v = serde_json::to_value(&m).unwrap();
    assert_eq!(v["cameraMake"], "ACME");
    assert_eq!(v["exposureTime"], "1/125 s");
    assert_eq!(v["focalLength35mm"], 75);
    assert!(v["gps"]["altitudeM"].is_number());
    assert!(v["entries"][0]["group"].is_string());
    assert!(v["exposureBiasEv"].is_number());
}
