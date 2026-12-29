//! Windows: the check and sideways move of another app's window over Win32.

use std::ffi::c_void;

use windows::Win32::{
    Foundation::{CloseHandle, HANDLE, HWND, RECT},
    Security::{
        GetSidSubAuthority, GetSidSubAuthorityCount, GetTokenInformation, TokenIntegrityLevel,
        TOKEN_MANDATORY_LABEL, TOKEN_QUERY,
    },
    System::Threading::{
        GetCurrentProcess, OpenProcess, OpenProcessToken, PROCESS_QUERY_LIMITED_INFORMATION,
    },
    UI::WindowsAndMessaging::{
        GetWindow, GetWindowLongW, GetWindowRect, GetWindowThreadProcessId, IsHungAppWindow,
        IsIconic, IsWindow, IsWindowVisible, IsZoomed, SetWindowPos, GWL_EXSTYLE, GW_OWNER,
        SWP_ASYNCWINDOWPOS, SWP_NOACTIVATE, SWP_NOSIZE, SWP_NOZORDER, WS_EX_TOPMOST,
    },
};

use super::{verdict, windows_not_standard, Target, Verdict, WindowFacts};
use crate::os_event_watcher::windows::{foreground_root_owner, window_class, window_handle};

/// Whether `hwnd` is a live window owned by `pid`.
fn window_of_pid(pid: i32, hwnd: HWND) -> bool {
    if pid <= 0 || !unsafe { IsWindow(Some(hwnd)) }.as_bool() {
        return false;
    }
    let mut window_pid = 0u32;
    unsafe { GetWindowThreadProcessId(hwnd, Some(&mut window_pid)) };
    window_pid == pid as u32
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

/// The verdict for a foreign window from the facts read natively.
pub(crate) fn check(pid: i32, window_number: u32) -> Verdict {
    let target = Target { pid, window_number };
    let foreground = crate::os_event_watcher::front_window_identity();
    let front = foreground.map(|(pid, window_number)| Target { pid, window_number });
    let root_owner = foreground_root_owner();
    if front == Some(target) {
        return verdict(
            target,
            &WindowFacts {
                front,
                ..Default::default()
            },
        );
    }
    let mut facts = WindowFacts {
        front,
        ..Default::default()
    };
    let hwnd = window_handle(window_number);
    if !window_of_pid(pid, hwnd) || !unsafe { IsWindowVisible(hwnd) }.as_bool() {
        facts.no_element = true;
    } else {
        facts.front_parent = foreground.is_some_and(|(_, foreground_number)| {
            root_owner == Some(window_number) && foreground_number != window_number
        });
        facts.minimized = unsafe { IsIconic(hwnd) }.as_bool();
        let class = window_class(hwnd);
        let topmost = unsafe { GetWindowLongW(hwnd, GWL_EXSTYLE) } as u32 & WS_EX_TOPMOST.0 != 0;
        facts.not_standard_window = windows_not_standard(
            unsafe { GetWindow(hwnd, GW_OWNER) }.is_ok(),
            class.as_deref(),
            topmost,
        );
        facts.hung = unsafe { IsHungAppWindow(hwnd) }.as_bool();
        facts.maximized = unsafe { IsZoomed(hwnd) }.as_bool();
        facts.fullscreen = crate::os_event_watcher::window_covers_its_display(window_number);
        facts.higher_integrity = higher_or_unaskable(pid);
    }
    verdict(target, &facts)
}

/// Moves the window's left edge to `x` in `window_bounds` points and keeps its y.
pub(crate) fn move_window(
    pid: i32,
    window_number: u32,
    from_x: f64,
    x: f64,
) -> Result<(), String> {
    let hwnd = window_handle(window_number);
    if !window_of_pid(pid, hwnd) {
        return Err("foreign window not found".into());
    }
    let mut before = RECT::default();
    unsafe { GetWindowRect(hwnd, &mut before) }.map_err(|e| e.to_string())?;
    let (listed_x, scale) = crate::os_event_watcher::window_listed_x_scale(window_number)
        .ok_or_else(|| "foreign window not found".to_string())?;
    let mut after = RECT::default();
    unsafe { GetWindowRect(hwnd, &mut after) }.map_err(|e| e.to_string())?;
    if before != after {
        return Ok(());
    }
    if !super::x_in_step(from_x, x, listed_x) {
        return Err("foreign window moved".into());
    }
    let new_left = after.left + ((x - listed_x) * scale).round() as i32;
    unsafe {
        SetWindowPos(
            hwnd,
            None,
            new_left,
            after.top,
            0,
            0,
            SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS,
        )
    }
    .map_err(|e| e.to_string())?;
    Ok(())
}
