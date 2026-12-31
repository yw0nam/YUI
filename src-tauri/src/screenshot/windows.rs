//! Windows front-window capture with `PrintWindow` and GDI.

use std::ffi::c_void;
use windows::Win32::{
    Foundation::{CloseHandle, HANDLE, HWND, RECT},
    Graphics::Gdi::{
        CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDIBits, GetWindowDC,
        ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HBITMAP,
        HDC, HGDIOBJ,
    },
    Security::{
        GetSidSubAuthority, GetSidSubAuthorityCount, GetTokenInformation, TokenIntegrityLevel,
        TOKEN_MANDATORY_LABEL, TOKEN_QUERY,
    },
    Storage::Xps::{PrintWindow, PRINT_WINDOW_FLAGS},
    System::Threading::{
        GetCurrentProcess, OpenProcess, OpenProcessToken, PROCESS_QUERY_LIMITED_INFORMATION,
    },
    UI::WindowsAndMessaging::{
        GetWindowRect, GetWindowThreadProcessId, IsHungAppWindow, IsIconic, IsWindow,
        IsWindowVisible,
    },
};
use xcap::image::{ImageBuffer, Rgba};

use super::{is_all_black_bgra, visible_crop_rect};

/// `PW_RENDERFULLCONTENT`: captures DirectComposition-rendered windows.
const PW_RENDERFULLCONTENT: PRINT_WINDOW_FLAGS = PRINT_WINDOW_FLAGS(2);

/// Releases a window DC with the window it came from.
struct WindowDc {
    hwnd: HWND,
    hdc: HDC,
}

impl Drop for WindowDc {
    fn drop(&mut self) {
        unsafe { ReleaseDC(Some(self.hwnd), self.hdc) };
    }
}

/// Deletes a memory DC.
struct MemoryDc(HDC);

impl Drop for MemoryDc {
    fn drop(&mut self) {
        let _ = unsafe { DeleteDC(self.0) };
    }
}

/// Deletes a GDI bitmap.
struct Bitmap(HBITMAP);

impl Drop for Bitmap {
    fn drop(&mut self) {
        let _ = unsafe { DeleteObject(HGDIOBJ::from(self.0)) };
    }
}

/// Restores the object a memory DC had selected before the bitmap.
struct SelectedObject {
    hdc: HDC,
    previous: HGDIOBJ,
}

impl Drop for SelectedObject {
    fn drop(&mut self) {
        if !self.previous.is_invalid() {
            unsafe { SelectObject(self.hdc, self.previous) };
        }
    }
}

pub(super) fn capture_window(
    target: &crate::os_event_watcher::FrontWindowTarget,
) -> Result<ImageBuffer<Rgba<u8>, Vec<u8>>, String> {
    let hwnd = crate::os_event_watcher::windows::window_handle(target.window_number);
    if !unsafe { IsWindow(Some(hwnd)) }.as_bool() || !unsafe { IsWindowVisible(hwnd) }.as_bool() {
        return Err("no_user_window".into());
    }
    let mut pid = 0u32;
    unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
    if pid != target.pid as u32 {
        return Err("no_user_window".into());
    }
    if unsafe { IsIconic(hwnd) }.as_bool() {
        return Err("window_minimized".into());
    }
    if crate::os_event_watcher::windows::is_cloaked(hwnd) {
        return Err("window_cloaked".into());
    }
    if unsafe { IsHungAppWindow(hwnd) }.as_bool() {
        return Err("window_hung".into());
    }
    if higher_or_unaskable(target.pid) {
        return Err("window_access_denied".into());
    }

    let mut rc_win = RECT::default();
    unsafe { GetWindowRect(hwnd, &mut rc_win) }.map_err(|_| "window_capture_failed".to_string())?;
    let width = rc_win.right - rc_win.left;
    let height = rc_win.bottom - rc_win.top;
    if width <= 0 || height <= 0 {
        return Err("window_capture_failed".into());
    }

    let window_dc = unsafe { GetWindowDC(Some(hwnd)) };
    if window_dc.is_invalid() {
        return Err("window_capture_failed".into());
    }
    let window_dc = WindowDc {
        hwnd,
        hdc: window_dc,
    };
    let memory_dc = unsafe { CreateCompatibleDC(None) };
    if memory_dc.is_invalid() {
        return Err("window_capture_failed".into());
    }
    let memory_dc = MemoryDc(memory_dc);
    let bitmap = unsafe { CreateCompatibleBitmap(window_dc.hdc, width, height) };
    if bitmap.is_invalid() {
        return Err("window_capture_failed".into());
    }
    let bitmap = Bitmap(bitmap);

    let bytes = print_window(hwnd, memory_dc.0, bitmap.0, width, height)
        .ok_or_else(|| "window_capture_failed".to_string())?;

    let mut rgba = Vec::with_capacity(bytes.len());
    for pixel in bytes.chunks_exact(4) {
        rgba.extend_from_slice(&[pixel[2], pixel[1], pixel[0], 255]);
    }
    let image = ImageBuffer::from_raw(width as u32, height as u32, rgba)
        .ok_or_else(|| "window_capture_failed".to_string())?;

    if let Some(ext) = crate::os_event_watcher::windows::extended_frame_bounds(hwnd) {
        if let Some((x, y, w, h)) = visible_crop_rect(
            (rc_win.left, rc_win.top, rc_win.right, rc_win.bottom),
            (ext.left, ext.top, ext.right, ext.bottom),
        ) {
            return Ok(image::imageops::crop_imm(&image, x, y, w, h).to_image());
        }
    }
    Ok(image)
}

/// The integrity RID in a process token.
fn token_integrity_rid(token: HANDLE) -> Option<u32> {
    let mut needed = 0u32;
    let _ = unsafe { GetTokenInformation(token, TokenIntegrityLevel, None, 0, &mut needed) };
    if needed == 0 {
        return None;
    }
    let words = (needed as usize).div_ceil(std::mem::size_of::<u64>());
    let mut buffer = vec![0u64; words];
    unsafe {
        GetTokenInformation(
            token,
            TokenIntegrityLevel,
            Some(buffer.as_mut_ptr() as *mut c_void),
            needed,
            &mut needed,
        )
    }
    .ok()?;
    let label = unsafe { &*(buffer.as_ptr() as *const TOKEN_MANDATORY_LABEL) };
    let sid = label.Label.Sid;
    if sid.is_invalid() {
        return None;
    }
    let count_ptr = unsafe { GetSidSubAuthorityCount(sid) };
    if count_ptr.is_null() {
        return None;
    }
    let count = unsafe { *count_ptr };
    if count == 0 {
        return None;
    }
    let rid_ptr = unsafe { GetSidSubAuthority(sid, (count - 1) as u32) };
    if rid_ptr.is_null() {
        return None;
    }
    Some(unsafe { *rid_ptr })
}

/// The integrity RID of `pid`'s process token.
fn process_integrity_rid(pid: u32) -> Option<u32> {
    let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }.ok()?;
    let mut token = HANDLE::default();
    let opened = unsafe { OpenProcessToken(process, TOKEN_QUERY, &mut token) };
    let _ = unsafe { CloseHandle(process) };
    opened.ok()?;
    let rid = token_integrity_rid(token);
    let _ = unsafe { CloseHandle(token) };
    rid
}

/// YUI's own integrity RID.
fn own_integrity_rid() -> Option<u32> {
    let mut token = HANDLE::default();
    unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) }.ok()?;
    let rid = token_integrity_rid(token);
    let _ = unsafe { CloseHandle(token) };
    rid
}

/// True when the app runs higher than YUI, or its token cannot be read.
fn higher_or_unaskable(pid: i32) -> bool {
    let Some(target) = process_integrity_rid(pid as u32) else {
        return true;
    };
    let Some(own) = own_integrity_rid() else {
        return true;
    };
    target > own
}

/// Captures the window into the bitmap with `PrintWindow`, retrying without
/// `PW_RENDERFULLCONTENT` when the first pass fails or comes back black.
fn print_window(hwnd: HWND, hdc: HDC, bitmap: HBITMAP, width: i32, height: i32) -> Option<Vec<u8>> {
    for flags in [PW_RENDERFULLCONTENT, PRINT_WINDOW_FLAGS(0)] {
        // GetDIBits requires the bitmap to be deselected again after drawing.
        let captured = {
            let previous = unsafe { SelectObject(hdc, HGDIOBJ::from(bitmap)) };
            let selected = !previous.is_invalid();
            let _selected = SelectedObject { hdc, previous };
            selected && unsafe { PrintWindow(hwnd, hdc, flags) }.as_bool()
        };
        if !captured {
            continue;
        }
        let Some(bytes) = read_dib(hdc, bitmap, width, height) else {
            continue;
        };
        if !is_all_black_bgra(&bytes) {
            return Some(bytes);
        }
    }
    None
}

/// Copies a top-down 32-bit BGRA DIB from the bitmap into `bytes`.
fn read_dib(hdc: HDC, bitmap: HBITMAP, width: i32, height: i32) -> Option<Vec<u8>> {
    let mut bytes = vec![
        0u8;
        (width as usize)
            .checked_mul(height as usize)?
            .checked_mul(4)?
    ];
    let mut info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width,
            biHeight: -height,
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };
    let lines = unsafe {
        GetDIBits(
            hdc,
            bitmap,
            0,
            height as u32,
            Some(bytes.as_mut_ptr().cast::<c_void>()),
            &mut info,
            DIB_RGB_COLORS,
        )
    };
    (lines == height).then_some(bytes)
}
