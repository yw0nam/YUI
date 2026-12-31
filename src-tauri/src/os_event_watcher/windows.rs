//! Windows OS polling — idle (GetLastInputInfo), foreground window
//! (GetForegroundWindow), window enumeration (EnumWindows) for `list_windows`.
//!
//! Implements:
//!   - primary-button state reads for the drop-release probe and the push.
//!   - `platform_frontmost`: foreground window title + owning process name.
//!   - `platform_windows`: enumerates on-screen top-level windows for the
//!     `list_windows` command.
//!
//! All functions must not panic; degrade gracefully.

use super::{sanitise_window_title, WindowAtPoint};
use crate::activity_record::cap_text;
use std::ffi::c_void;
use std::sync::OnceLock;
use std::thread;
use std::time::Duration;
use windows::core::PWSTR;
use windows::Win32::{
    Foundation::{CloseHandle, HINSTANCE, HWND, LPARAM, LRESULT, RECT, WPARAM},
    Graphics::{
        Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS},
        Gdi::{
            GetMonitorInfoW, MonitorFromWindow, HMONITOR, MONITORINFO, MONITOR_DEFAULTTONEAREST,
        },
    },
    System::{
        LibraryLoader::GetModuleHandleW,
        RemoteDesktop::{WTSRegisterSessionNotification, NOTIFY_FOR_THIS_SESSION},
        SystemInformation::GetTickCount,
        Threading::{
            OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
            PROCESS_QUERY_LIMITED_INFORMATION,
        },
    },
    UI::{
        HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI},
        Input::KeyboardAndMouse::{
            GetAsyncKeyState, GetLastInputInfo, LASTINPUTINFO, VK_LBUTTON, VK_RBUTTON,
        },
        Shell::SHQueryUserNotificationState,
        WindowsAndMessaging::{
            CreateWindowExW, DefWindowProcW, DispatchMessageW, EnumWindows, GetAncestor,
            GetClassNameW, GetForegroundWindow, GetMessageW, GetSystemMetrics, GetWindowLongW,
            GetWindowRect, GetWindowTextW, GetWindowThreadProcessId, IsIconic, IsWindow,
            IsWindowVisible, RegisterClassW, TranslateMessage, GA_ROOTOWNER, GWL_EXSTYLE,
            HWND_MESSAGE, MSG, SM_SWAPBUTTON, WINDOW_EX_STYLE, WINDOW_STYLE, WM_WTSSESSION_CHANGE,
            WNDCLASSW, WS_EX_TOOLWINDOW,
        },
    },
};

// Shell chrome class names excluded from `platform_windows` (desktop + taskbars).
const SHELL_CLASS_BLOCKLIST: &[&str] = &[
    "Progman",
    "WorkerW",
    "Shell_TrayWnd",
    "Shell_SecondaryTrayWnd",
];

// ─── Primary mouse button state ──────────────────────────────────────────────

/// The `GetAsyncKeyState` virtual-key code for the logical primary mouse button when `swapped`.
fn primary_button_key(swapped: bool) -> i32 {
    if swapped {
        VK_RBUTTON.0 as i32
    } else {
        VK_LBUTTON.0 as i32
    }
}

/// Whether the logical primary mouse button is down (high-order bit of GetAsyncKeyState's i16).
pub(super) fn platform_primary_button_is_down() -> bool {
    // SAFETY: both calls are read-only queries that do not mutate state.
    let swapped = unsafe { GetSystemMetrics(SM_SWAPBUTTON) } != 0;
    let state = unsafe { GetAsyncKeyState(primary_button_key(swapped)) };
    (state as u16 & 0x8000u16) != 0
}

// ─── Pure helpers for the real Win32 watcher (FFI-free, unit-tested) ────────
//
// These back the idle / list_windows implementation that wires them to Win32
// FFI calls; kept FFI-free here so the arithmetic and filtering logic is
// directly unit-testable.

// Standard 96-DPI baseline used to derive the physical→logical scale factor.
const BASELINE_DPI: f64 = 96.0;

/// Idle milliseconds from a `GetTickCount()` reading and the last-input tick.
///
/// `dwTime` is not guaranteed to be <= the current tick (SendInput can supply
/// a future tick, or raw-input/desktop thread timing can gap); a wrapped
/// "huge" diff (> i32::MAX as u32) is treated as 0 rather than as ~49 days.
fn idle_ms_from_ticks(now_tick: u32, last_tick: u32) -> u64 {
    let diff = now_tick.wrapping_sub(last_tick);
    if diff > i32::MAX as u32 {
        0
    } else {
        diff as u64
    }
}

/// One enumerated top-level window in physical-pixel screen space.
/// `dpi` is the effective DPI of the window's monitor — not the window's own
/// DPI, which diverges for system-aware/unaware apps on mixed-DPI setups.
#[derive(Debug, Clone, PartialEq)]
struct PhysicalWindow {
    rect: RECT,
    pid: i32,
    name: Option<String>,
    window_number: u32,
    dpi: u32,
}

/// Converts a physical-pixel window rect into the logical-point
/// `WindowAtPoint` the frontend expects (Tauri logical =
/// physical / scale_factor, scale_factor = monitor effective dpi / 96).
/// The owner name is passed in so the conversion itself makes no FFI calls.
fn physical_window_to_at_point(
    w: &PhysicalWindow,
    owner_name: Option<String>,
) -> Option<WindowAtPoint> {
    if w.dpi == 0 {
        return None;
    }
    let scale = w.dpi as f64 / BASELINE_DPI;
    let x = w.rect.left as f64 / scale;
    let y = w.rect.top as f64 / scale;
    let width = (w.rect.right - w.rect.left) as f64 / scale;
    let height = (w.rect.bottom - w.rect.top) as f64 / scale;
    Some(WindowAtPoint {
        x,
        y,
        width,
        height,
        name: w.name.clone(),
        owner_name,
        pid: w.pid,
        window_number: w.window_number,
        own_label: None,
    })
}

// ─── idle time ────────────────────────────────────────────────────────────────

/// OS-wide idle milliseconds via `GetLastInputInfo` + `GetTickCount`.
fn os_idle_ms() -> Option<u64> {
    let mut lii = LASTINPUTINFO {
        cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
        dwTime: 0,
    };
    let ok = unsafe { GetLastInputInfo(&mut lii) };
    if !ok.as_bool() {
        log::debug!("get_last_input_info_failed skipped=true");
        return None;
    }
    let now_tick = unsafe { GetTickCount() };
    Some(idle_ms_from_ticks(now_tick, lii.dwTime))
}

pub(super) fn platform_idle_ms() -> Option<u64> {
    os_idle_ms()
}

// ─── window title ────────────────────────────────────────────────────────────

/// Reads the window title of `hwnd` via `GetWindowTextW`.
fn window_title(hwnd: HWND) -> Option<String> {
    let mut buf = [0u16; 512];
    let len = unsafe { GetWindowTextW(hwnd, &mut buf) };
    if len <= 0 {
        return None;
    }
    sanitise_window_title(&String::from_utf16_lossy(&buf[..len as usize]))
}

// ─── foreground window ───────────────────────────────────────────────────────

/// The foreground window and its process, `None` when there is none, when it is shell chrome, or when it is YUI itself.
fn foreground_window() -> Option<(HWND, u32)> {
    let hwnd = unsafe { GetForegroundWindow() };
    if hwnd.0.is_null() || is_shell_chrome(hwnd) {
        return None;
    }
    let mut pid: u32 = 0;
    unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
    if pid == std::process::id() {
        return None;
    }
    Some((hwnd, pid))
}

// ─── front window target ────────────────────────────────────────────────────

/// One window identity considered for the frontmost target.
#[derive(Debug, Clone, PartialEq, Eq)]
struct TargetCandidate {
    pid: u32,
    window_number: u32,
}

/// Picks the frontmost foreign window: a foreign foreground window, else the topmost foreign enumerated window.
fn pick_frontmost_target(
    foreground: Option<TargetCandidate>,
    own_pid: u32,
    enumerated: &[TargetCandidate],
) -> Option<TargetCandidate> {
    foreground
        .filter(|w| w.pid != 0 && w.pid != own_pid)
        .or_else(|| {
            enumerated
                .iter()
                .find(|w| w.pid != 0 && w.pid != own_pid)
                .cloned()
        })
}

/// Owner app and title of the foreground window, `(None, None)` when there is
/// none, when it is YUI itself, or when it is shell chrome (Start / taskbar).
pub(super) fn platform_frontmost() -> (Option<String>, Option<String>) {
    let Some((hwnd, pid)) = foreground_window() else {
        return (None, None);
    };
    (process_base_name(pid), window_title(hwnd))
}

/// True when the OS reports a full-screen app or presentation mode.
pub fn is_frontmost_fullscreen() -> bool {
    match unsafe { SHQueryUserNotificationState() } {
        Ok(state) => super::pure_helpers::is_fullscreen_quns(state.0),
        Err(_) => false,
    }
}

/// Frontmost foreground window and full-screen state for one poll.
pub(super) fn sample_frontmost_and_fullscreen() -> super::FrontmostSample {
    let (app, title) = platform_frontmost();
    super::FrontmostSample {
        app,
        title,
        fullscreen: is_frontmost_fullscreen(),
    }
}

/// Executable base name of `pid`, read via `QueryFullProcessImageNameW`.
fn process_base_name(pid: u32) -> Option<String> {
    if pid == 0 {
        return None;
    }
    let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }.ok()?;
    let mut buf = [0u16; 260];
    let mut len = buf.len() as u32;
    let queried = unsafe {
        QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_WIN32,
            PWSTR(buf.as_mut_ptr()),
            &mut len,
        )
    };
    let _ = unsafe { CloseHandle(handle) };
    queried.ok()?;
    executable_base_name(&String::from_utf16_lossy(&buf[..len as usize]))
}

/// Strips the directory and the `.exe` suffix from a full image path.
fn executable_base_name(path: &str) -> Option<String> {
    let file = path.rsplit(['\\', '/']).next()?;
    let stem = file
        .strip_suffix(".exe")
        .or_else(|| file.strip_suffix(".EXE"))
        .unwrap_or(file);
    sanitise_window_title(stem)
}

// ─── window enumeration (list_windows) ──────────────────────────────────────

/// Every on-screen top-level window, YUI's own included, in front-to-back order.
pub(super) fn platform_windows() -> Vec<WindowAtPoint> {
    enumerate_windows()
        .iter()
        .filter_map(|w| physical_window_to_at_point(w, process_base_name(w.pid as u32)))
        .collect()
}

/// HWNDs are 32-bit significant and sign-extended on 64-bit Windows, so a `u32` number widens through `i32`.
fn hwnd_from_number(window_number: u32) -> isize {
    window_number as i32 as isize
}

/// The HWND a `window_bounds` window number names.
pub(crate) fn window_handle(window_number: u32) -> HWND {
    HWND(hwnd_from_number(window_number) as *mut c_void)
}

/// One window's current bounds in logical points, `None` when it is gone, hidden or minimised.
pub fn window_bounds(window_number: u32) -> Option<WindowAtPoint> {
    let hwnd = window_handle(window_number);
    if !unsafe { IsWindow(Some(hwnd)) }.as_bool()
        || !unsafe { IsWindowVisible(hwnd) }.as_bool()
        || unsafe { IsIconic(hwnd) }.as_bool()
    {
        return None;
    }
    let mut pid: u32 = 0;
    unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
    let window = PhysicalWindow {
        rect: extended_frame_bounds(hwnd)?,
        pid: pid as i32,
        name: window_title(hwnd),
        window_number,
        dpi: window_monitor_dpi(hwnd),
    };
    physical_window_to_at_point(&window, process_base_name(pid))
}

/// `(pid, window number)` of the foreground window, as `GetForegroundWindow` names it.
pub(crate) fn foreground_window_identity() -> Option<(i32, u32)> {
    let (hwnd, pid) = foreground_window()?;
    if pid == 0 {
        return None;
    }
    Some((pid as i32, hwnd.0 as usize as u32))
}

/// The foreground window candidate, `None` when there is none or it is shell chrome.
fn foreground_candidate() -> Option<TargetCandidate> {
    let hwnd = unsafe { GetForegroundWindow() };
    if hwnd.0.is_null() || is_shell_chrome(hwnd) {
        return None;
    }
    let mut pid: u32 = 0;
    unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
    Some(TargetCandidate {
        pid,
        window_number: hwnd.0 as usize as u32,
    })
}

/// The frontmost foreign window's identity and names, with own windows skipped.
pub(crate) fn frontmost_window_target() -> Option<super::FrontWindowTarget> {
    let enumerated: Vec<TargetCandidate> = enumerate_windows()
        .into_iter()
        .map(|w| TargetCandidate {
            pid: w.pid as u32,
            window_number: w.window_number,
        })
        .collect();
    let picked = pick_frontmost_target(foreground_candidate(), std::process::id(), &enumerated)?;
    let hwnd = window_handle(picked.window_number);
    let executable = process_base_name(picked.pid);
    Some(super::FrontWindowTarget {
        pid: picked.pid as i32,
        window_number: picked.window_number,
        owner_name: cap_text(executable.clone()),
        executable_name: executable,
        title: cap_text(window_title(hwnd)),
    })
}

/// The root owner of the foreground window, `None` when there is no foreground window.
pub(crate) fn foreground_root_owner() -> Option<u32> {
    let (hwnd, _) = foreground_window()?;
    let owner = unsafe { GetAncestor(hwnd, GA_ROOTOWNER) };
    if owner.0.is_null() {
        None
    } else {
        Some(owner.0 as usize as u32)
    }
}

/// Tolerance in physical pixels between a window's visible frame and its monitor's rect.
const FULLSCREEN_TOLERANCE: f64 = 2.0;

/// True when the window's visible frame covers its monitor's whole rect.
pub(crate) fn window_covers_its_display(window_number: u32) -> bool {
    let hwnd = window_handle(window_number);
    let Some(rect) = extended_frame_bounds(hwnd) else {
        return false;
    };
    let monitor = unsafe { MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST) };
    let mut info = MONITORINFO {
        cbSize: std::mem::size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    if !unsafe { GetMonitorInfoW(monitor, &mut info) }.as_bool() {
        return false;
    }
    super::pure_helpers::is_rect_covering_display(
        (
            rect.left as f64,
            rect.top as f64,
            (rect.right - rect.left) as f64,
            (rect.bottom - rect.top) as f64,
        ),
        (
            info.rcMonitor.left as f64,
            info.rcMonitor.top as f64,
            (info.rcMonitor.right - info.rcMonitor.left) as f64,
            (info.rcMonitor.bottom - info.rcMonitor.top) as f64,
        ),
        FULLSCREEN_TOLERANCE,
        true,
    )
}

/// A window's listed logical x and its monitor's scale factor, `None` when gone, hidden or minimised.
pub(crate) fn listed_x_scale(window_number: u32) -> Option<(f64, f64)> {
    let hwnd = window_handle(window_number);
    if !unsafe { IsWindow(Some(hwnd)) }.as_bool()
        || !unsafe { IsWindowVisible(hwnd) }.as_bool()
        || unsafe { IsIconic(hwnd) }.as_bool()
    {
        return None;
    }
    let rect = extended_frame_bounds(hwnd)?;
    let dpi = window_monitor_dpi(hwnd);
    if dpi == 0 {
        return None;
    }
    let scale = dpi as f64 / BASELINE_DPI;
    Some((rect.left as f64 / scale, scale))
}

/// `hwnd`'s window class name, `None` when Windows names none.
pub(crate) fn window_class(hwnd: HWND) -> Option<String> {
    let mut buf = [0u16; 256];
    let len = unsafe { GetClassNameW(hwnd, &mut buf) };
    if len <= 0 {
        return None;
    }
    Some(String::from_utf16_lossy(&buf[..len as usize]))
}

/// True when `hwnd`'s window class matches the shell-chrome blocklist.
fn is_shell_chrome(hwnd: HWND) -> bool {
    window_class(hwnd)
        .is_some_and(|class_name| SHELL_CLASS_BLOCKLIST.contains(&class_name.as_str()))
}

/// True when DWM reports `hwnd` as cloaked (suspended UWP ghost window).
pub(crate) fn is_cloaked(hwnd: HWND) -> bool {
    let mut cloaked: u32 = 0;
    let result = unsafe {
        DwmGetWindowAttribute(
            hwnd,
            DWMWA_CLOAKED,
            &mut cloaked as *mut u32 as *mut c_void,
            std::mem::size_of::<u32>() as u32,
        )
    };
    result.is_ok() && cloaked != 0
}

/// Effective DPI of the monitor hosting `hwnd` (0 when unresolvable).
///
/// The MONITOR effective DPI — not `GetDpiForWindow` — is what maps the
/// physical screen-space rect into Tauri's logical frame: the webview compares
/// these rects against `outerPosition()/scaleFactor()`, and Tauri's scale
/// factor is the monitor's, regardless of the foreign window's own DPI
/// awareness (a system-aware app on a 100% monitor reports its internal 120
/// DPI, but its on-screen rect is still in that monitor's physical space).
fn window_monitor_dpi(hwnd: HWND) -> u32 {
    let hmonitor: HMONITOR = unsafe { MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST) };
    let (mut dpi_x, mut dpi_y) = (0u32, 0u32);
    if unsafe { GetDpiForMonitor(hmonitor, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y) }.is_err() {
        log::debug!("get_dpi_for_monitor_failed skipped=true");
        return 0;
    }
    dpi_x
}

/// Extended-frame-bounds rect (excludes Win10 invisible resize borders),
/// falling back to `GetWindowRect` when the DWM call fails.
pub(crate) fn extended_frame_bounds(hwnd: HWND) -> Option<RECT> {
    let mut rect = RECT::default();
    let result = unsafe {
        DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS,
            &mut rect as *mut RECT as *mut c_void,
            std::mem::size_of::<RECT>() as u32,
        )
    };
    if result.is_ok() {
        return Some(rect);
    }
    let mut fallback = RECT::default();
    unsafe { GetWindowRect(hwnd, &mut fallback) }.ok()?;
    Some(fallback)
}

/// `EnumWindows` callback: applies the visibility/style/cloak/chrome/rect
/// filters (cheapest first) and appends surviving windows to the out `Vec`.
unsafe extern "system" fn enum_windows_proc(hwnd: HWND, lparam: LPARAM) -> windows::core::BOOL {
    let out = &mut *(lparam.0 as *mut Vec<PhysicalWindow>);

    if !IsWindowVisible(hwnd).as_bool() {
        return windows::core::BOOL(1);
    }
    if IsIconic(hwnd).as_bool() {
        return windows::core::BOOL(1);
    }

    let ex_style = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
    if ex_style & WS_EX_TOOLWINDOW.0 != 0 {
        return windows::core::BOOL(1);
    }

    if is_cloaked(hwnd) {
        return windows::core::BOOL(1);
    }

    if is_shell_chrome(hwnd) {
        return windows::core::BOOL(1);
    }

    let Some(rect) = extended_frame_bounds(hwnd) else {
        return windows::core::BOOL(1);
    };
    if rect.right <= rect.left || rect.bottom <= rect.top {
        return windows::core::BOOL(1);
    }

    let mut pid: u32 = 0;
    GetWindowThreadProcessId(hwnd, Some(&mut pid));

    let dpi = window_monitor_dpi(hwnd);
    let name = window_title(hwnd);

    out.push(PhysicalWindow {
        rect,
        pid: pid as i32,
        name,
        window_number: hwnd.0 as usize as u32,
        dpi,
    });

    windows::core::BOOL(1)
}

/// Enumerates top-level windows via `EnumWindows`, front-to-back (topmost
/// first, matching `EnumWindows` Z-order) into `PhysicalWindow`s.
fn enumerate_windows() -> Vec<PhysicalWindow> {
    let mut collected: Vec<PhysicalWindow> = Vec::new();
    let lparam = LPARAM(&mut collected as *mut Vec<PhysicalWindow> as isize);
    if unsafe { EnumWindows(Some(enum_windows_proc), lparam) }.is_err() {
        log::debug!("enum_windows_failed skipped=true");
    }
    collected
}

// ─── Session lock and presentation probes ────────────────────────────────────

const SESSION_CLASS_NAME: windows::core::PCWSTR = windows::core::w!("YuiSessionWatcher");
const PRESENTATION_POLL: Duration = Duration::from_secs(1);

/// The app the session-window procedure emits through; set once when the probe starts.
static LOCK_APP: OnceLock<super::AppHandle> = OnceLock::new();

fn emit_session_event(code: u32) {
    let Some(event_name) = super::pure_helpers::session_event_name(code) else {
        return;
    };
    let Some(app) = LOCK_APP.get() else {
        return;
    };
    let _ = super::emit_os_event(
        app,
        super::OsEventPayload {
            event_name: event_name.into(),
            ts: super::epoch_ms(),
            data: Default::default(),
        },
    );
}

/// `WM_WTSSESSION_CHANGE` handler for the message-only window.
unsafe extern "system" fn session_window_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match msg {
        WM_WTSSESSION_CHANGE => {
            emit_session_event(wparam.0 as u32);
            LRESULT(0)
        }
        _ => DefWindowProcW(hwnd, msg, wparam, lparam),
    }
}

/// Creates the message-only window, registers it for session changes, and pumps its messages for the process's lifetime.
fn session_thread() {
    let Ok(module) = (unsafe { GetModuleHandleW(None) }) else {
        log::warn!("session_module_handle_failed skipped=true");
        return;
    };
    let instance = HINSTANCE::from(module);
    let class = WNDCLASSW {
        lpfnWndProc: Some(session_window_proc),
        hInstance: instance,
        lpszClassName: SESSION_CLASS_NAME,
        ..Default::default()
    };
    if unsafe { RegisterClassW(&class) } == 0 {
        log::warn!("session_window_class_register_failed skipped=true");
        return;
    }
    let hwnd = match unsafe {
        CreateWindowExW(
            WINDOW_EX_STYLE::default(),
            SESSION_CLASS_NAME,
            windows::core::w!("YUI session watcher"),
            WINDOW_STYLE::default(),
            0,
            0,
            0,
            0,
            Some(HWND_MESSAGE),
            None,
            Some(instance),
            None,
        )
    } {
        Ok(hwnd) => hwnd,
        Err(e) => {
            log::warn!("session_window_create_failed error={e}");
            return;
        }
    };
    if let Err(e) = unsafe { WTSRegisterSessionNotification(hwnd, NOTIFY_FOR_THIS_SESSION) } {
        log::warn!("wts_register_session_notification_failed error={e}");
        return;
    }
    let mut msg = MSG::default();
    while unsafe { GetMessageW(&mut msg, None, 0, 0) }.0 > 0 {
        unsafe {
            let _ = TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }
}

/// Emits `os_screen_lock` / `os_screen_unlock` from the session's change notifications.
pub(super) fn start_lock_probe(app: &super::AppHandle) {
    let _ = LOCK_APP.set(app.clone());
    thread::Builder::new()
        .name("os_session_watcher".into())
        .spawn(session_thread)
        .unwrap_or_else(|e| panic!("failed to spawn os_session_watcher thread: {e}"));
}

/// Polls `SHQueryUserNotificationState` once a second and emits each presentation change and repeat.
pub(super) fn start_presentation_probe(app: &super::AppHandle) {
    let app = app.clone();
    thread::Builder::new()
        .name("os_presentation_watcher".into())
        .spawn(move || {
            let mut previous = None;
            let mut polls_since_emit = 0u32;
            let mut failure_logged = false;
            loop {
                match unsafe { SHQueryUserNotificationState() } {
                    Ok(state) => {
                        let current = super::pure_helpers::presenting_from_query_state(state.0);
                        polls_since_emit += 1;
                        if let Some(payload) = super::pure_helpers::presentation_event(
                            previous,
                            polls_since_emit,
                            current,
                        ) {
                            let _ = super::emit_os_event(&app, payload);
                            polls_since_emit = 0;
                        }
                        previous = Some(current);
                    }
                    Err(e) => {
                        if !failure_logged {
                            log::warn!("sh_query_user_notification_state_failed error={e}");
                            failure_logged = true;
                        }
                    }
                }
                thread::sleep(PRESENTATION_POLL);
            }
        })
        .unwrap_or_else(|e| panic!("failed to spawn os_presentation_watcher thread: {e}"));
}

// ─── Tests ────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;

    // ── idle_ms_from_ticks ───────────────────────────────────────────────────

    #[test]
    fn idle_ms_from_ticks_normal_diff() {
        assert_eq!(idle_ms_from_ticks(10_000, 7_500), 2_500);
    }

    #[test]
    fn idle_ms_from_ticks_equal_ticks() {
        assert_eq!(idle_ms_from_ticks(5_000, 5_000), 0);
    }

    #[test]
    fn idle_ms_from_ticks_wrap_around_gives_small_diff() {
        // GetTickCount wraps every ~49.7 days (u32::MAX ms). now < last_tick
        // right after a wrap should still yield a small, correct diff via
        // wrapping_sub — not a huge underflowed number.
        let last_tick = u32::MAX - 100; // just before wrap
        let now_tick = 50u32; // just after wrap
        assert_eq!(idle_ms_from_ticks(now_tick, last_tick), 151);
    }

    #[test]
    fn idle_ms_from_ticks_future_tick_clamps_to_zero() {
        // dwTime ahead of "now" (SendInput/raw-input timing gap) is not a
        // real ~49-day idle — clamp to 0 instead of returning a huge value.
        assert_eq!(idle_ms_from_ticks(1_000, 5_000), 0);
    }

    fn rect(left: i32, top: i32, right: i32, bottom: i32) -> RECT {
        RECT {
            left,
            top,
            right,
            bottom,
        }
    }

    // ── executable_base_name ─────────────────────────────────────────────────

    #[test]
    fn executable_base_name_strips_directory_and_extension() {
        assert_eq!(
            executable_base_name("C:\\Program Files\\Notepad++\\notepad++.exe"),
            Some("notepad++".into())
        );
    }

    #[test]
    fn executable_base_name_accepts_upper_case_extension() {
        assert_eq!(
            executable_base_name("C:\\Windows\\EXPLORER.EXE"),
            Some("EXPLORER".into())
        );
    }

    #[test]
    fn executable_base_name_keeps_a_name_without_extension() {
        assert_eq!(executable_base_name("C:\\bin\\tool"), Some("tool".into()));
    }

    #[test]
    fn executable_base_name_rejects_an_empty_path() {
        assert_eq!(executable_base_name(""), None);
    }

    // ── physical_window_to_at_point (physical → logical) ─────────────────────

    fn phys_window(left: i32, top: i32, right: i32, bottom: i32, dpi: u32) -> PhysicalWindow {
        PhysicalWindow {
            rect: rect(left, top, right, bottom),
            pid: 1234,
            name: Some("Notepad".into()),
            window_number: 42,
            dpi,
        }
    }

    #[test]
    fn physical_to_at_point_96_dpi_identity() {
        let w = phys_window(100, 200, 900, 800, 96);
        let p = physical_window_to_at_point(&w, None).unwrap();
        assert!((p.x - 100.0).abs() < 1e-9);
        assert!((p.y - 200.0).abs() < 1e-9);
        assert!((p.width - 800.0).abs() < 1e-9);
        assert!((p.height - 600.0).abs() < 1e-9);
    }

    #[test]
    fn physical_to_at_point_144_dpi_is_1_5x_scale() {
        let w = phys_window(0, 0, 1200, 900, 144);
        let p = physical_window_to_at_point(&w, None).unwrap();
        assert!((p.width - 800.0).abs() < 1e-9);
        assert!((p.height - 600.0).abs() < 1e-9);
    }

    #[test]
    fn physical_to_at_point_192_dpi_is_2x_scale() {
        let w = phys_window(0, 0, 1600, 1200, 192);
        let p = physical_window_to_at_point(&w, None).unwrap();
        assert!((p.width - 800.0).abs() < 1e-9);
        assert!((p.height - 600.0).abs() < 1e-9);
    }

    #[test]
    fn physical_to_at_point_zero_dpi_returns_none() {
        let w = phys_window(0, 0, 100, 100, 0);
        assert!(physical_window_to_at_point(&w, None).is_none());
    }

    #[test]
    fn physical_to_at_point_preserves_name_owner_pid_window_number() {
        let w = phys_window(0, 0, 100, 100, 96);
        let p = physical_window_to_at_point(&w, Some("notepad".into())).unwrap();
        assert_eq!(p.name, Some("Notepad".into()));
        assert_eq!(p.owner_name, Some("notepad".into()));
        assert_eq!(p.pid, 1234);
        assert_eq!(p.window_number, 42);
    }

    // ── hwnd_from_number (u32 window number → sign-extended handle value) ────

    #[test]
    fn hwnd_from_number_sign_extends_the_32_bit_handle() {
        assert_eq!(hwnd_from_number(0x0001_0002), 0x10002);
        assert_eq!(hwnd_from_number(0xFFFF_FFF0), -16);
    }

    // ── pick_frontmost_target ────────────────────────────────────────────────

    const OWN_PID: u32 = 5;

    fn candidate(pid: u32, window_number: u32) -> TargetCandidate {
        TargetCandidate { pid, window_number }
    }

    #[test]
    fn pick_frontmost_target_takes_a_foreign_foreground_window() {
        let picked = pick_frontmost_target(
            Some(candidate(10, 100)),
            OWN_PID,
            &[candidate(20, 200), candidate(10, 100)],
        );
        assert_eq!(picked, Some(candidate(10, 100)));
    }

    #[test]
    fn pick_frontmost_target_falls_back_from_own_foreground_to_topmost_foreign_window() {
        let picked = pick_frontmost_target(
            Some(candidate(OWN_PID, 100)),
            OWN_PID,
            &[
                candidate(0, 1),
                candidate(OWN_PID, 2),
                candidate(20, 200),
                candidate(30, 300),
            ],
        );
        assert_eq!(picked, Some(candidate(20, 200)));
    }

    #[test]
    fn pick_frontmost_target_skips_a_zero_pid_foreground_window() {
        assert_eq!(
            pick_frontmost_target(Some(candidate(0, 100)), OWN_PID, &[candidate(20, 200)]),
            Some(candidate(20, 200))
        );
        assert_eq!(
            pick_frontmost_target(Some(candidate(0, 100)), OWN_PID, &[]),
            None
        );
    }

    #[test]
    fn pick_frontmost_target_is_none_when_only_own_windows_remain() {
        assert_eq!(
            pick_frontmost_target(
                Some(candidate(OWN_PID, 100)),
                OWN_PID,
                &[candidate(OWN_PID, 200)]
            ),
            None
        );
        assert_eq!(
            pick_frontmost_target(None, OWN_PID, &[candidate(OWN_PID, 1), candidate(0, 2)]),
            None
        );
    }
}
