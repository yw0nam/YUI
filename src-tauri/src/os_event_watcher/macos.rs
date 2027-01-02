//! macOS OS polling — idle (CGEventSource FFI), window enumeration
//! (CGWindowList raw FFI), camera best-effort.

use super::{
    emit_os_event, epoch_ms, pure_helpers::idle_ms_from_secs, OsEventData, OsEventPayload,
    WindowAtPoint,
};
use block2::RcBlock;
use core_graphics::display::CGDisplay;
use core_graphics::geometry::{CGPoint, CGRect, CGSize};
use objc2::rc::Retained;
use objc2::runtime::{NSObjectProtocol, ProtocolObject};
use objc2_foundation::{NSDistributedNotificationCenter, NSNotification, NSString};
use std::cell::RefCell;
use std::ffi::c_void;
use std::ptr::NonNull;

// ─── Session lock probe ──────────────────────────────────────────────────────
//
// The distributed notifications the login session posts when it locks or unlocks.

const LOCK_NOTIFICATIONS: [(&str, &str); 2] = [
    ("com.apple.screenIsLocked", "os_screen_lock"),
    ("com.apple.screenIsUnlocked", "os_screen_unlock"),
];

type Observer = Retained<ProtocolObject<dyn NSObjectProtocol>>;

thread_local! {
    /// The lock observers, kept alive for the app's lifetime; registered on the main thread only.
    static LOCK_OBSERVERS: RefCell<Vec<Observer>> = const { RefCell::new(Vec::new()) };
}

/// Emits `os_screen_lock` / `os_screen_unlock` each time the session locks or unlocks.
pub(super) fn start_lock_probe(app: &super::AppHandle) {
    LOCK_OBSERVERS.with(|observers| {
        let mut observers = observers.borrow_mut();
        if !observers.is_empty() {
            return;
        }
        let center = NSDistributedNotificationCenter::defaultCenter();
        for (name, event_name) in LOCK_NOTIFICATIONS {
            let app = app.clone();
            let block = RcBlock::new(move |_: NonNull<NSNotification>| {
                let _ = emit_os_event(
                    &app,
                    OsEventPayload {
                        event_name: event_name.into(),
                        ts: epoch_ms(),
                        data: OsEventData::default(),
                    },
                );
            });
            let name = NSString::from_str(name);
            // SAFETY: registered on the main thread; with no queue the block runs on that thread's run loop, and the token lives for the app's lifetime.
            let token = unsafe {
                center.addObserverForName_object_queue_usingBlock(Some(&name), None, None, &block)
            };
            observers.push(token);
        }
    });
}

// ─── Raw Core Foundation + Core Graphics FFI ─────────────────────────────────

pub(crate) type CFTypeRef = *const c_void;
pub(crate) type CFArrayRef = *const c_void;
pub(crate) type CFDictionaryRef = *const c_void;
pub(crate) type CFStringRef = *const c_void;
type CFNumberRef = *const c_void;
pub(crate) type CFIndex = isize;

/// `CFDictionaryKeyCallBacks` layout of the linked `kCFTypeDictionaryKeyCallBacks` static.
#[repr(C)]
#[allow(dead_code)]
pub(crate) struct CFDictionaryKeyCallBacks {
    version: CFIndex,
    retain: Option<unsafe extern "C" fn(*const c_void, *const c_void) -> *const c_void>,
    release: Option<unsafe extern "C" fn(*const c_void, *const c_void)>,
    copy_description: Option<unsafe extern "C" fn(*const c_void) -> CFStringRef>,
    equal: Option<unsafe extern "C" fn(*const c_void, *const c_void) -> u8>,
    hash: Option<unsafe extern "C" fn(*const c_void) -> usize>,
}

/// `CFDictionaryValueCallBacks` layout of the linked `kCFTypeDictionaryValueCallBacks` static.
#[repr(C)]
#[allow(dead_code)]
pub(crate) struct CFDictionaryValueCallBacks {
    version: CFIndex,
    retain: Option<unsafe extern "C" fn(*const c_void, *const c_void) -> *const c_void>,
    release: Option<unsafe extern "C" fn(*const c_void, *const c_void)>,
    copy_description: Option<unsafe extern "C" fn(*const c_void) -> CFStringRef>,
    equal: Option<unsafe extern "C" fn(*const c_void, *const c_void) -> u8>,
}
type CGWindowID = u32;
type CGWindowListOption = u32;

const K_CG_NULL_WINDOW_ID: CGWindowID = 0;
const K_CG_WINDOW_LIST_OPTION_ON_SCREEN_ONLY: CGWindowListOption = 1 << 0;
const K_CG_WINDOW_LIST_OPTION_INCLUDING_WINDOW: CGWindowListOption = 1 << 3;

#[repr(i32)]
enum CFNumberType {
    Int64 = 4,
    Int32 = 9,
    Double = 13,
}

#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    /// OS-wide idle time in seconds (HIDSystemState = 1, kCGAnyInputEventType = 14).
    fn CGEventSourceSecondsSinceLastEventType(stateID: i32, eventType: u32) -> f64;

    fn CGWindowListCopyWindowInfo(
        option: CGWindowListOption,
        relativeToWindow: CGWindowID,
    ) -> CFArrayRef;

    // Release detection — read the left mouse-button state.
    // `stateID` = kCGEventSourceStateCombinedSessionState (0); `button` = left (0).
    fn CGEventSourceButtonState(stateID: i32, button: u32) -> bool;
}

#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    pub(crate) fn CFGetTypeID(cf: CFTypeRef) -> usize;
    pub(crate) fn CFBooleanGetTypeID() -> usize;
    pub(crate) fn CFStringGetTypeID() -> usize;
    pub(crate) fn CFArrayGetTypeID() -> usize;
    pub(crate) fn CFArrayGetCount(theArray: CFArrayRef) -> CFIndex;
    pub(crate) fn CFArrayGetValueAtIndex(theArray: CFArrayRef, idx: CFIndex) -> CFTypeRef;
    #[cfg(test)]
    pub(crate) fn CFArrayCreate(
        allocator: *const c_void,
        values: *const *const c_void,
        numValues: CFIndex,
        callBacks: *const c_void,
    ) -> CFArrayRef;
    fn CFDictionaryGetValue(theDict: CFDictionaryRef, key: CFStringRef) -> CFTypeRef;
    pub(crate) fn CFDictionaryCreate(
        allocator: *const c_void,
        keys: *const *const c_void,
        values: *const *const c_void,
        numValues: CFIndex,
        keyCallBacks: *const CFDictionaryKeyCallBacks,
        valueCallBacks: *const CFDictionaryValueCallBacks,
    ) -> CFDictionaryRef;
    pub(crate) fn CFBooleanGetValue(boolean: CFTypeRef) -> u8;
    fn CFNumberGetValue(number: CFNumberRef, theType: i32, valuePtr: *mut c_void) -> bool;
    fn CFStringGetLength(theString: CFStringRef) -> CFIndex;
    fn CFStringGetCString(
        theString: CFStringRef,
        buffer: *mut u8,
        bufferSize: CFIndex,
        encoding: u32,
    ) -> bool;
    pub(crate) fn CFRelease(cf: CFTypeRef);
    pub(crate) static kCFBooleanTrue: CFTypeRef;
    pub(crate) static kCFTypeDictionaryKeyCallBacks: CFDictionaryKeyCallBacks;
    pub(crate) static kCFTypeDictionaryValueCallBacks: CFDictionaryValueCallBacks;
}

// Accessibility (HIServices) FFI: the permission and the window element calls.
#[link(name = "ApplicationServices", kind = "framework")]
extern "C" {
    pub(crate) fn AXIsProcessTrusted() -> u8;
    pub(crate) fn AXIsProcessTrustedWithOptions(options: CFDictionaryRef) -> u8;
    pub(crate) fn AXUIElementCreateApplication(pid: i32) -> CFTypeRef;
    pub(crate) fn AXUIElementSetMessagingTimeout(element: CFTypeRef, timeoutInSeconds: f32) -> i32;
    pub(crate) fn AXUIElementCopyAttributeValue(
        element: CFTypeRef,
        attribute: CFStringRef,
        value: *mut CFTypeRef,
    ) -> i32;
    pub(crate) fn AXUIElementSetAttributeValue(
        element: CFTypeRef,
        attribute: CFStringRef,
        value: CFTypeRef,
    ) -> i32;
    pub(crate) fn AXUIElementIsAttributeSettable(
        element: CFTypeRef,
        attribute: CFStringRef,
        settable: *mut u8,
    ) -> i32;
    pub(crate) fn AXValueGetTypeID() -> usize;
    pub(crate) fn AXValueCreate(valueType: u32, valuePtr: *const c_void) -> CFTypeRef;
    pub(crate) fn AXValueGetValue(value: CFTypeRef, valueType: u32, valuePtr: *mut c_void) -> u8;
    pub(crate) static kAXTrustedCheckOptionPrompt: CFStringRef;
}

// Static CGWindowList property keys (declared in CoreGraphics).
#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    static kCGWindowNumber: CFStringRef;
    static kCGWindowOwnerPID: CFStringRef;
    static kCGWindowOwnerName: CFStringRef;
    static kCGWindowName: CFStringRef;
    static kCGWindowLayer: CFStringRef;
    static kCGWindowBounds: CFStringRef;
}

const K_CF_STRING_ENCODING_UTF8: u32 = 0x08000100;

// ─── libproc — non-localized executable name ─────────────────────────────────
//
// `kCGWindowOwnerName` is the localized display name, so it cannot identify an
// app across locales. libproc is plain C and thread-safe, unlike AppKit.

extern "C" {
    /// Writes the absolute executable path of `pid`; returns the byte length,
    /// or 0 on failure.
    fn proc_pidpath(pid: i32, buffer: *mut c_void, buffersize: u32) -> i32;
}

/// `PROC_PIDPATHINFO_MAXSIZE` (4 × MAXPATHLEN).
const PROC_PIDPATHINFO_MAXSIZE: usize = 4 * 1024;

/// Executable base name of `pid`, read via `proc_pidpath`.
fn process_base_name(pid: i32) -> Option<String> {
    if pid <= 0 {
        return None;
    }
    let mut buf = vec![0u8; PROC_PIDPATHINFO_MAXSIZE];
    let len = unsafe { proc_pidpath(pid, buf.as_mut_ptr() as *mut c_void, buf.len() as u32) };
    if len <= 0 {
        return None;
    }
    executable_base_name(&String::from_utf8_lossy(&buf[..len as usize]))
}

/// Strips the directory from an executable path.
fn executable_base_name(path: &str) -> Option<String> {
    super::sanitise_window_title(path.rsplit('/').next()?)
}

// ─── idle time ────────────────────────────────────────────────────────────────

// CGEventSourceStateID 1 = HIDSystemState; 14 = kCGAnyInputEventType.
const HID_SYSTEM_STATE: i32 = 1;
const K_CG_ANY_INPUT_EVENT_TYPE: u32 = 14;

/// OS-wide idle milliseconds.
pub fn os_idle_ms() -> u64 {
    let secs = unsafe {
        CGEventSourceSecondsSinceLastEventType(HID_SYSTEM_STATE, K_CG_ANY_INPUT_EVENT_TYPE)
    };
    idle_ms_from_secs(secs)
}

// ─── CFString → String ────────────────────────────────────────────────────────

/// Copies a CFStringRef into a Rust String. Returns None on failure.
///
/// # Safety
/// `s` must be a valid CFStringRef (non-null).
pub(crate) unsafe fn cfstring_to_string(s: CFStringRef) -> Option<String> {
    if s.is_null() {
        return None;
    }
    let len = CFStringGetLength(s);
    // 3 bytes per char for UTF-8 (max expansion) + null.
    let buf_size = (len * 4 + 1) as usize;
    let mut buf = vec![0u8; buf_size];
    let ok = CFStringGetCString(
        s,
        buf.as_mut_ptr(),
        buf_size as CFIndex,
        K_CF_STRING_ENCODING_UTF8,
    );
    if !ok {
        return None;
    }
    let nul = buf.iter().position(|&b| b == 0).unwrap_or(buf.len());
    String::from_utf8(buf[..nul].to_vec()).ok()
}

/// Reads a name CFString and returns it trimmed, `None` when absent or blank.
unsafe fn cfstring_name(value: CFStringRef) -> Option<String> {
    if value.is_null() {
        None
    } else {
        cfstring_to_string(value).and_then(|s| super::sanitise_window_title(&s))
    }
}

/// Reads a f64 from a nested CFDictionary by UTF-8 key.
unsafe fn dict_get_f64(dict: CFDictionaryRef, key: &str) -> Option<f64> {
    let key_cf = make_cfstring(key);
    if key_cf.is_null() {
        return None;
    }
    let v = CFDictionaryGetValue(dict, key_cf);
    CFRelease(key_cf);
    if v.is_null() {
        return None;
    }
    let mut out: f64 = 0.0;
    if CFNumberGetValue(
        v,
        CFNumberType::Double as i32,
        &mut out as *mut f64 as *mut c_void,
    ) {
        Some(out)
    } else {
        None
    }
}

/// Creates a CFStringRef from a Rust &str (must be CFRelease'd by caller).
pub(crate) unsafe fn make_cfstring(s: &str) -> CFStringRef {
    use std::ffi::CString;
    // Use CoreFoundation CFStringCreateWithCString.
    extern "C" {
        fn CFStringCreateWithCString(
            alloc: *const c_void,
            cStr: *const i8,
            encoding: u32,
        ) -> CFStringRef;
    }
    let cs = CString::new(s).unwrap_or_default();
    CFStringCreateWithCString(std::ptr::null(), cs.as_ptr(), K_CF_STRING_ENCODING_UTF8)
}

// ─── Drop-release detection + window enumeration ─────────────────────────────
//
// After `start_dragging()` hands control to the OS-modal drag loop, a poll
// thread detects the mouse release and emits `window_drop_release` with the
// dragged window's label; `platform_windows` enumerates the on-screen windows.

// kCGEventSourceStateCombinedSessionState = 0; left mouse button = 0.
const CG_EVENT_SOURCE_STATE_COMBINED: i32 = 0;
const CG_MOUSE_BUTTON_LEFT: u32 = 0;

pub(super) fn platform_primary_button_is_down() -> bool {
    unsafe { CGEventSourceButtonState(CG_EVENT_SOURCE_STATE_COMBINED, CG_MOUSE_BUTTON_LEFT) }
}

/// Axis-aligned screen rect in CGWindowBounds space (points, top-left origin).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ScreenRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// One enumerated on-screen window: rect (points), layer, owner pid/name, optional window name.
#[derive(Debug, Clone, PartialEq)]
pub struct WindowRect {
    pub rect: ScreenRect,
    pub layer: i32,
    pub pid: i32,
    pub name: Option<String>,
    pub owner_name: Option<String>,
    pub window_number: u32,
}

/// Reads a bounds CFDictionary (`kCGWindowBounds`) into a ScreenRect.
///
/// # Safety
/// `bounds_dict` must be a valid CGWindowBounds dictionary.
unsafe fn bounds_to_rect(bounds_dict: CFDictionaryRef) -> Option<ScreenRect> {
    let x = dict_get_f64(bounds_dict, "X")?;
    let y = dict_get_f64(bounds_dict, "Y")?;
    let width = dict_get_f64(bounds_dict, "Width")?;
    let height = dict_get_f64(bounds_dict, "Height")?;
    Some(ScreenRect {
        x,
        y,
        width,
        height,
    })
}

/// Every on-screen window, YUI's own included, in front-to-back order.
pub(super) fn platform_windows() -> Vec<WindowAtPoint> {
    enumerate_windows()
        .into_iter()
        .map(window_rect_to_at_point)
        .collect()
}

/// One window's current bounds in points, `None` when `window_number` no longer exists.
pub fn window_bounds(window_number: u32) -> Option<WindowAtPoint> {
    enumerate(K_CG_WINDOW_LIST_OPTION_INCLUDING_WINDOW, window_number)
        .into_iter()
        .find(|w| w.layer == 0)
        .map(window_rect_to_at_point)
}

/// Maps an enumerated `WindowRect` into the serializable `WindowAtPoint`.
fn window_rect_to_at_point(w: WindowRect) -> WindowAtPoint {
    WindowAtPoint {
        x: w.rect.x,
        y: w.rect.y,
        width: w.rect.width,
        height: w.rect.height,
        name: w.name,
        owner_name: w.owner_name,
        pid: w.pid,
        window_number: w.window_number,
        own_label: None,
    }
}

/// Enumerates on-screen windows into `WindowRect`s in CGWindowBounds space
/// (points, top-left origin), preserving CGWindowList front-to-back order.
///
/// Keeps only layer-0 app windows; system chrome sits at other layers.
fn enumerate_windows() -> Vec<WindowRect> {
    enumerate(K_CG_WINDOW_LIST_OPTION_ON_SCREEN_ONLY, K_CG_NULL_WINDOW_ID)
        .into_iter()
        .filter(|w| w.layer == 0)
        .collect()
}

/// `enumerate_windows` for any `CGWindowListCopyWindowInfo` option and reference window.
/// Returns every on-screen layer; callers filter layer 0 for app windows or layer 24 for the menu bar.
fn enumerate(option: CGWindowListOption, relative_to: CGWindowID) -> Vec<WindowRect> {
    let windows = unsafe { CGWindowListCopyWindowInfo(option, relative_to) };
    if windows.is_null() {
        log::debug!("enumerate_windows_null skipped=true");
        return Vec::new();
    }

    let count = unsafe { CFArrayGetCount(windows) };
    let mut collected: Vec<WindowRect> = Vec::new();

    for i in 0..count {
        let dict = unsafe { CFArrayGetValueAtIndex(windows, i) };
        if dict.is_null() {
            continue;
        }

        // Layer: normal app windows are at 0; the menu bar is at 24.
        let layer = unsafe {
            let v = CFDictionaryGetValue(dict, kCGWindowLayer);
            if v.is_null() {
                continue;
            }
            let mut out: i32 = 0;
            if !CFNumberGetValue(
                v,
                CFNumberType::Int32 as i32,
                &mut out as *mut i32 as *mut c_void,
            ) {
                continue;
            }
            out
        };

        // Owner pid.
        let pid = unsafe {
            let v = CFDictionaryGetValue(dict, kCGWindowOwnerPID);
            if v.is_null() {
                continue;
            }
            let mut out: i32 = 0;
            if !CFNumberGetValue(
                v,
                CFNumberType::Int32 as i32,
                &mut out as *mut i32 as *mut c_void,
            ) {
                continue;
            }
            out
        };

        // Window number: stable CGWindowID identity (read i64, cast u32).
        let window_number = unsafe {
            let v = CFDictionaryGetValue(dict, kCGWindowNumber);
            if v.is_null() {
                continue;
            }
            let mut out: i64 = 0;
            if !CFNumberGetValue(
                v,
                CFNumberType::Int64 as i32,
                &mut out as *mut i64 as *mut c_void,
            ) {
                continue;
            }
            out as u32
        };

        // Bounds rect.
        let rect = unsafe {
            let bounds_dict = CFDictionaryGetValue(dict, kCGWindowBounds);
            if bounds_dict.is_null() {
                continue;
            }
            match bounds_to_rect(bounds_dict) {
                Some(r) => r,
                None => continue,
            }
        };

        // Name (optional — many windows report none).
        let name = unsafe { cfstring_name(CFDictionaryGetValue(dict, kCGWindowName)) };

        let owner_name = unsafe { cfstring_name(CFDictionaryGetValue(dict, kCGWindowOwnerName)) };

        collected.push(WindowRect {
            rect,
            layer,
            pid,
            name,
            owner_name,
            window_number,
        });
    }

    unsafe { CFRelease(windows) };

    collected
}

pub(super) fn platform_idle_ms() -> Option<u64> {
    Some(os_idle_ms())
}

/// Tolerance in points between a window rect and its display's bounds.
const FULLSCREEN_TOLERANCE: f64 = 2.0;

/// CoreGraphics window layer of the menu bar.
const MENU_BAR_WINDOW_LAYER: i32 = 24;

/// Topmost user window in a window-list snapshot, by the picker that names the front app.
fn frontmost_user_window(windows: &[WindowRect]) -> Option<WindowAtPoint> {
    let own_pid = std::process::id() as i32;
    let listed = super::pure_helpers::filter_listed(
        windows
            .iter()
            .filter(|w| w.layer == 0)
            .cloned()
            .map(window_rect_to_at_point)
            .collect(),
        own_pid,
        None,
        &[],
    );
    super::pure_helpers::first_user_window(listed, process_base_name)
}

/// The frontmost user window's identity and names, from one window-list snapshot.
#[allow(dead_code)] // read by native screenshot capture paths
pub(crate) fn frontmost_window_target() -> Option<super::FrontWindowTarget> {
    let windows = enumerate(K_CG_WINDOW_LIST_OPTION_ON_SCREEN_ONLY, K_CG_NULL_WINDOW_ID);
    let window = frontmost_user_window(&windows)?;
    Some(front_window_target_from(
        &window,
        process_base_name(window.pid),
    ))
}

/// Builds a front-window target from a picked window and its executable name.
#[allow(dead_code)] // called by frontmost_window_target, consumed in native capture
fn front_window_target_from(
    window: &WindowAtPoint,
    executable_name: Option<String>,
) -> super::FrontWindowTarget {
    let owner_name = window
        .owner_name
        .as_deref()
        .and_then(super::sanitise_window_title);
    let title = window
        .name
        .as_deref()
        .and_then(super::sanitise_window_title);
    super::FrontWindowTarget {
        pid: window.pid,
        window_number: window.window_number,
        owner_name: crate::activity_record::cap_text(owner_name),
        executable_name,
        title: crate::activity_record::cap_text(title),
    }
}

/// `(pid, window number)` of the topmost user window, by the same picker that names the front app.
pub(crate) fn front_window_identity() -> Option<(i32, u32)> {
    let windows = enumerate(K_CG_WINDOW_LIST_OPTION_ON_SCREEN_ONLY, K_CG_NULL_WINDOW_ID);
    frontmost_user_window(&windows).map(|w| (w.pid, w.window_number))
}

/// True when the on-screen layer-0 window `window_number` covers its display.
pub(crate) fn window_covers_its_display(window_number: u32) -> bool {
    let windows = enumerate(K_CG_WINDOW_LIST_OPTION_ON_SCREEN_ONLY, K_CG_NULL_WINDOW_ID);
    windows
        .iter()
        .find(|w| w.layer == 0 && w.window_number == window_number)
        .is_some_and(|w| window_covers_display(&window_rect_to_at_point(w.clone()), &windows))
}

/// Frontmost user window and whether it covers its display, from one window-list snapshot.
pub(super) fn sample_frontmost_and_fullscreen() -> super::FrontmostSample {
    let windows = enumerate(K_CG_WINDOW_LIST_OPTION_ON_SCREEN_ONLY, K_CG_NULL_WINDOW_ID);
    let Some(frontmost) = frontmost_user_window(&windows) else {
        return super::FrontmostSample {
            app: None,
            title: None,
            fullscreen: false,
        };
    };
    let fullscreen = window_covers_display(&frontmost, &windows);
    super::FrontmostSample {
        app: frontmost.owner_name,
        title: frontmost.name,
        fullscreen,
    }
}

/// True when the frontmost window covers the display it intersects.
fn window_covers_display(window: &WindowAtPoint, windows: &[WindowRect]) -> bool {
    // The display query needs CGDisplay::main() to initialise the window-server connection.
    let _ = CGDisplay::main();
    let rect = CGRect::new(
        &CGPoint::new(window.x, window.y),
        &CGSize::new(window.width, window.height),
    );
    let Ok((displays, count)) = CGDisplay::displays_with_rect(rect, 1) else {
        return false;
    };
    if count == 0 {
        return false;
    }
    let bounds = CGDisplay::new(displays[0]).bounds();
    let display = (
        bounds.origin.x,
        bounds.origin.y,
        bounds.size.width,
        bounds.size.height,
    );
    super::pure_helpers::is_rect_covering_display(
        (window.x, window.y, window.width, window.height),
        display,
        FULLSCREEN_TOLERANCE,
        menu_bar_present_on(windows, display),
    )
}

/// True when a layer-24 menu-bar window overlaps the display's top strip.
fn menu_bar_present_on(windows: &[WindowRect], display: (f64, f64, f64, f64)) -> bool {
    let (disp_x, disp_y, disp_w, _) = display;
    let strip_bottom = disp_y + super::pure_helpers::FULLSCREEN_TOP_ALLOWANCE;
    windows.iter().any(|w| {
        w.layer == MENU_BAR_WINDOW_LAYER
            && w.rect.x < disp_x + disp_w
            && w.rect.x + w.rect.width > disp_x
            && w.rect.y < strip_bottom
            && w.rect.y + w.rect.height > disp_y
    })
}

// ─── Tests ────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        /// The current window-server session, or null when the process has none (a sandbox).
        fn CGSessionCopyCurrentDictionary() -> CFDictionaryRef;
    }

    #[test]
    fn os_idle_ms_returns_plausible_value() {
        // Without a window-server session (a sandbox) CGEventSource blocks instead of answering.
        let session = unsafe { CGSessionCopyCurrentDictionary() };
        if session.is_null() {
            return;
        }
        unsafe { CFRelease(session) };
        let ms = os_idle_ms();
        // Must not panic and must be within 24 h.
        assert!(ms < 86_400_000);
    }

    #[test]
    fn cfstring_roundtrip() {
        unsafe {
            let s = make_cfstring("Hello, macOS!");
            assert!(!s.is_null());
            let result = cfstring_to_string(s);
            CFRelease(s);
            assert_eq!(result, Some("Hello, macOS!".into()));
        }
    }

    #[test]
    fn cfstring_empty() {
        unsafe {
            let s = make_cfstring("");
            let result = cfstring_to_string(s);
            CFRelease(s);
            // Empty string still round-trips through CFString itself.
            assert_eq!(result, Some("".into()));
        }
    }

    // ── executable name resolution (proc_pidpath) ──────────────────────────

    #[test]
    fn executable_base_name_strips_the_bundle_path() {
        assert_eq!(
            executable_base_name(
                "/System/Library/CoreServices/ControlCenter.app/Contents/MacOS/ControlCenter"
            ),
            Some("ControlCenter".into())
        );
    }

    #[test]
    fn executable_base_name_keeps_a_bare_name() {
        assert_eq!(executable_base_name("Spotlight"), Some("Spotlight".into()));
    }

    #[test]
    fn executable_base_name_rejects_a_pathless_input() {
        assert_eq!(executable_base_name(""), None);
        assert_eq!(executable_base_name("/usr/bin/"), None);
    }

    #[test]
    fn process_base_name_resolves_the_running_process() {
        let own = process_base_name(std::process::id() as i32);
        assert!(own.is_some_and(|n| !n.is_empty()), "own pid must resolve");
    }

    #[test]
    fn process_base_name_rejects_an_unreadable_pid() {
        assert_eq!(process_base_name(0), None);
        assert_eq!(process_base_name(-1), None);
    }

    // ── front-window target construction ────────────────────────────────────

    fn target_window(owner: Option<&str>, title: Option<&str>) -> WindowAtPoint {
        WindowAtPoint {
            x: 0.0,
            y: 0.0,
            width: 100.0,
            height: 100.0,
            name: title.map(str::to_string),
            owner_name: owner.map(str::to_string),
            pid: 4321,
            window_number: 99,
            own_label: None,
        }
    }

    #[test]
    fn front_target_drops_a_whitespace_only_owner_name_and_trims_names() {
        let blank = front_window_target_from(
            &target_window(Some("   "), Some("Doc")),
            Some("Safari".into()),
        );
        assert_eq!(blank.owner_name, None);
        assert_eq!(blank.pid, 4321);
        assert_eq!(blank.window_number, 99);
        assert_eq!(blank.executable_name, Some("Safari".into()));
        assert_eq!(blank.title, Some("Doc".into()));

        let padded = front_window_target_from(
            &target_window(Some("  Safari  "), Some("  Start Page  ")),
            Some("Safari".into()),
        );
        assert_eq!(padded.owner_name, Some("Safari".into()));
        assert_eq!(padded.title, Some("Start Page".into()));
    }

    #[test]
    fn front_target_keeps_an_untitled_window_with_none_title() {
        let target =
            front_window_target_from(&target_window(Some("Notes"), None), Some("Notes".into()));
        assert_eq!(target.title, None);
        assert_eq!(target.owner_name, Some("Notes".into()));
    }

    #[test]
    fn front_target_caps_owner_name_and_title() {
        let long = "x".repeat(300);
        let target = front_window_target_from(&target_window(Some(&long), Some(&long)), None);
        assert_eq!(target.owner_name, Some("x".repeat(256)));
        assert_eq!(target.title, Some("x".repeat(256)));
    }
}
