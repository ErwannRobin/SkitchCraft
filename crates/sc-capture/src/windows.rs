//! Windows: GDI capture for the whole screen; the system Snipping overlay plus the clipboard for
//! window and region captures.

use std::sync::atomic::AtomicBool;
use std::time::{Duration, Instant};

use image::RgbaImage;
use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE, POINT, RECT};
use windows_sys::Win32::Graphics::Gdi::{
    BI_RGB, BITMAPINFO, BITMAPINFOHEADER, BitBlt, CAPTUREBLT, CreateCompatibleBitmap,
    CreateCompatibleDC, DIB_RGB_COLORS, DeleteDC, DeleteObject, GetDC, GetDIBits, GetMonitorInfoW,
    MONITOR_DEFAULTTOPRIMARY, MONITORINFO, MonitorFromPoint, ReleaseDC, SRCCOPY, SelectObject,
};
use windows_sys::Win32::System::DataExchange::GetClipboardSequenceNumber;
use windows_sys::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
};
use windows_sys::Win32::UI::Shell::ShellExecuteW;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    GetCursorPos, GetWindowDisplayAffinity, SW_SHOWNORMAL, WDA_NONE,
};

use crate::record::Rect;
use crate::util::{
    OVERLAY_HARD_TIMEOUT, OverlayDecision, OverlayWatch, Step, bgra_to_rgba_opaque, poll_until,
    rgba_image, whole_rect,
};
use crate::{CaptureError, CaptureMode};

const POLL: Duration = Duration::from_millis(100);
/// Process name of the Windows 10/11 snipping overlay.
const OVERLAY_EXE: &str = "ScreenClippingHost.exe";

pub(crate) fn capture(
    mode: CaptureMode,
    cancel: &AtomicBool,
) -> Result<Option<RgbaImage>, CaptureError> {
    match mode {
        CaptureMode::Screen => screen().map(Some),
        CaptureMode::Window | CaptureMode::Region => snipping_overlay(cancel),
    }
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

/// Opens `ms-screenclip:` and waits for the clipboard to change; `Ok(None)` on timeout.
fn snipping_overlay(cancel: &AtomicBool) -> Result<Option<RgbaImage>, CaptureError> {
    // SAFETY: no arguments.
    let mut seq = unsafe { GetClipboardSequenceNumber() };
    let verb = wide("open");
    let target = wide("ms-screenclip:");
    // SAFETY: the strings are NUL-terminated and outlive the call; null pointers are allowed for the rest.
    let rc = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            target.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    } as usize;
    if rc <= 32 {
        return Err(CaptureError::Unavailable(format!(
            "cannot start the Windows snipping overlay (code {rc})"
        )));
    }
    let start = Instant::now();
    let mut watch = OverlayWatch::default();
    // Slightly above the hard limit; `OverlayWatch` decides first.
    let res = poll_until(cancel, POLL, Some(OVERLAY_HARD_TIMEOUT + POLL), || {
        // Sample the process before the clipboard (see `OverlayWatch`).
        let running = process_running(OVERLAY_EXE);
        // SAFETY: no arguments.
        let now = unsafe { GetClipboardSequenceNumber() };
        let changed = now != seq;
        match watch.decide(running, changed, start.elapsed()) {
            OverlayDecision::Wait => Ok(Step::Wait),
            OverlayDecision::Dismissed | OverlayDecision::TimedOut => Ok(Step::Done(None)),
            OverlayDecision::Clipboard => {
                seq = now;
                // The owner may still hold the clipboard; a failed read waits for the next change.
                match crate::clipboard::image() {
                    Ok(Some(img)) => Ok(Step::Done(Some(img))),
                    _ => Ok(Step::Wait),
                }
            }
        }
    })?;
    Ok(res.flatten())
}

/// True when a process with this executable name exists (case-insensitive).
fn process_running(exe: &str) -> bool {
    // SAFETY: the snapshot handle is closed on every path; PROCESSENTRY32W is plain data with dwSize set.
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap == INVALID_HANDLE_VALUE {
            return false;
        }
        let mut entry: PROCESSENTRY32W = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut found = false;
        let mut ok = Process32FirstW(snap, &mut entry) != 0;
        while ok {
            let len = entry
                .szExeFile
                .iter()
                .position(|&c| c == 0)
                .unwrap_or(entry.szExeFile.len());
            if String::from_utf16_lossy(&entry.szExeFile[..len]).eq_ignore_ascii_case(exe) {
                found = true;
                break;
            }
            ok = Process32NextW(snap, &mut entry) != 0;
        }
        CloseHandle(snap);
        found
    }
}

/// Whether the app of this window blocks screenshots of it (`SetWindowDisplayAffinity`): GDI then draws it black, or
/// leaves it out.
pub(crate) fn blocks_capture(id: u64) -> bool {
    let mut affinity = WDA_NONE;
    // SAFETY: `affinity` is a valid out pointer; a bad handle makes the call fail.
    let ok = unsafe { GetWindowDisplayAffinity(id as usize as _, &mut affinity) };
    ok != 0 && affinity != WDA_NONE
}

/// GDI capture of the monitor under the cursor, in physical pixels.
fn screen() -> Result<RgbaImage, CaptureError> {
    grab_rect(&screen_rect()?)
}

/// The monitor under the cursor, in physical pixels.
pub(crate) fn screen_rect() -> Result<RECT, CaptureError> {
    let mut pt = POINT { x: 0, y: 0 };
    // SAFETY: `pt` is a valid out pointer. On failure (0,0) selects the primary monitor.
    unsafe { GetCursorPos(&mut pt) };
    // SAFETY: MONITORINFO is plain data; cbSize is set before the call.
    unsafe {
        let monitor = MonitorFromPoint(pt, MONITOR_DEFAULTTOPRIMARY);
        let mut info: MONITORINFO = std::mem::zeroed();
        info.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
        if GetMonitorInfoW(monitor, &mut info) == 0 {
            return Err(CaptureError::Failed("cannot query the monitor".into()));
        }
        Ok(info.rcMonitor)
    }
}

/// GDI capture of a rectangle picked on the app's own overlays (physical pixels).
pub(crate) fn capture_rect(rect: Rect) -> Result<RgbaImage, CaptureError> {
    let (x, y, w, h) = whole_rect(rect);
    grab_rect(&RECT {
        left: x,
        top: y,
        right: x + w as i32,
        bottom: y + h as i32,
    })
}

/// GDI capture of a rectangle of the desktop (physical pixels), as it shows on screen now.
pub(crate) fn grab_rect(rect: &RECT) -> Result<RgbaImage, CaptureError> {
    let (w, h) = (rect.right - rect.left, rect.bottom - rect.top);
    if w <= 0 || h <= 0 {
        return Err(CaptureError::Failed(
            "nothing to capture: the area is empty".into(),
        ));
    }
    let mut buf = vec![0u8; w as usize * h as usize * 4];
    // SAFETY: every GDI object created here is released on all paths below.
    let ok = unsafe {
        let screen_dc = GetDC(std::ptr::null_mut());
        if screen_dc.is_null() {
            return Err(CaptureError::Failed("cannot get the screen".into()));
        }
        let mem_dc = CreateCompatibleDC(screen_dc);
        let bitmap = CreateCompatibleBitmap(screen_dc, w, h);
        let mut ok = false;
        if !mem_dc.is_null() && !bitmap.is_null() {
            let old = SelectObject(mem_dc, bitmap);
            let copied = BitBlt(
                mem_dc,
                0,
                0,
                w,
                h,
                screen_dc,
                rect.left,
                rect.top,
                SRCCOPY | CAPTUREBLT,
            );
            // The bitmap must not be selected into a DC while GetDIBits reads it or when deleted.
            if !old.is_null() {
                SelectObject(mem_dc, old);
            }
            if copied != 0 {
                let mut bmi: BITMAPINFO = std::mem::zeroed();
                bmi.bmiHeader = BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: w,
                    biHeight: -h, // top-down
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB,
                    biSizeImage: 0,
                    biXPelsPerMeter: 0,
                    biYPelsPerMeter: 0,
                    biClrUsed: 0,
                    biClrImportant: 0,
                };
                let lines = GetDIBits(
                    mem_dc,
                    bitmap,
                    0,
                    h as u32,
                    buf.as_mut_ptr().cast(),
                    &mut bmi,
                    DIB_RGB_COLORS,
                );
                ok = lines != 0;
            }
        }
        if !bitmap.is_null() {
            DeleteObject(bitmap);
        }
        if !mem_dc.is_null() {
            DeleteDC(mem_dc);
        }
        ReleaseDC(std::ptr::null_mut(), screen_dc);
        ok
    };
    if !ok {
        return Err(CaptureError::Failed("GDI capture failed".into()));
    }
    bgra_to_rgba_opaque(&mut buf);
    rgba_image(w as u32, h as u32, buf)
}
