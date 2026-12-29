//! macOS: the Accessibility (AXUIElement) check and sideways move of another app's window.

use std::ffi::{c_char, c_void};
use std::sync::OnceLock;

use core_graphics::geometry::CGPoint;

use super::{verdict, Target, Verdict, WindowFacts};
use crate::os_event_watcher::macos::{
    cfstring_to_string, kAXTrustedCheckOptionPrompt, kCFBooleanTrue, kCFTypeDictionaryKeyCallBacks,
    kCFTypeDictionaryValueCallBacks, make_cfstring, AXIsProcessTrusted,
    AXIsProcessTrustedWithOptions, AXUIElementCopyAttributeValue, AXUIElementCreateApplication,
    AXUIElementIsAttributeSettable, AXUIElementSetAttributeValue, AXUIElementSetMessagingTimeout,
    AXValueCreate, AXValueGetTypeID, AXValueGetValue, CFArrayGetCount, CFArrayGetTypeID,
    CFArrayGetValueAtIndex, CFBooleanGetTypeID, CFBooleanGetValue, CFDictionaryCreate, CFGetTypeID,
    CFIndex, CFRelease, CFStringGetTypeID, CFTypeRef,
};

const AX_ERROR_SUCCESS: i32 = 0;
const AX_ERROR_CANNOT_COMPLETE: i32 = -25204;
/// A slide step's messaging timeout: a slow app is skipped as busy (`kAXErrorCannotComplete`).
const AX_STEP_TIMEOUT: f32 = 0.05;
/// The check's messaging timeout: a first call to an app takes 54 to 113 ms, so 0.05 s marks slow apps fixed.
const AX_CHECK_TIMEOUT: f32 = 0.25;
const AX_VALUE_CG_POINT: u32 = 1;

#[link(name = "ApplicationServices", kind = "framework")]
extern "C" {
    fn AXUIElementGetTypeID() -> usize;
}

type GetWindowFn = unsafe extern "C" fn(CFTypeRef, *mut u32) -> i32;

/// `_AXUIElementGetWindow` looked up once with `dlsym`; `None` when this macOS lacks it.
fn get_window_fn() -> Option<GetWindowFn> {
    static FN: OnceLock<Option<GetWindowFn>> = OnceLock::new();
    *FN.get_or_init(|| {
        extern "C" {
            fn dlsym(handle: *mut c_void, symbol: *const c_char) -> *mut c_void;
        }
        // RTLD_DEFAULT on Darwin is (void *)-2.
        const RTLD_DEFAULT: *mut c_void = -2isize as *mut c_void;
        let ptr = unsafe { dlsym(RTLD_DEFAULT, c"_AXUIElementGetWindow".as_ptr()) };
        if ptr.is_null() {
            log::warn!("ax_get_window_symbol_missing");
            None
        } else {
            Some(unsafe { std::mem::transmute::<*mut c_void, GetWindowFn>(ptr) })
        }
    })
}

/// A held Core Foundation reference released on drop.
struct Owned(CFTypeRef);

impl Drop for Owned {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { CFRelease(self.0) };
        }
    }
}

enum AxFailure {
    Missing,
    Busy,
    Moved,
    Error(i32),
    Shape,
}

fn ax_failure(code: i32) -> AxFailure {
    if code == AX_ERROR_CANNOT_COMPLETE {
        AxFailure::Busy
    } else {
        AxFailure::Error(code)
    }
}

/// Whether a CF value is an `AXUIElement`.
fn is_ax_element(value: CFTypeRef) -> bool {
    !value.is_null() && unsafe { CFGetTypeID(value) } == unsafe { AXUIElementGetTypeID() }
}

/// Finds the AX window with `window_number` for `pid` and runs `f` while the windows array is held.
/// The app element and the array are released; array members are not retained by this code.
fn find_window<T>(
    pid: i32,
    window_number: u32,
    timeout: f32,
    f: impl FnOnce(CFTypeRef) -> T,
) -> Result<T, AxFailure> {
    let get_window = get_window_fn().ok_or(AxFailure::Missing)?;
    let app = Owned(unsafe { AXUIElementCreateApplication(pid) });
    if app.0.is_null() {
        return Err(AxFailure::Missing);
    }
    unsafe { AXUIElementSetMessagingTimeout(app.0, timeout) };
    let windows_attr = Owned(unsafe { make_cfstring("AXWindows") });
    if windows_attr.0.is_null() {
        return Err(AxFailure::Missing);
    }
    let mut windows_ptr: CFTypeRef = std::ptr::null();
    let code = unsafe { AXUIElementCopyAttributeValue(app.0, windows_attr.0, &mut windows_ptr) };
    if code != AX_ERROR_SUCCESS {
        return Err(ax_failure(code));
    }
    if windows_ptr.is_null() {
        return Err(AxFailure::Missing);
    }
    let windows = Owned(windows_ptr);
    let Some(count) = array_count(windows.0) else {
        return Err(AxFailure::Missing);
    };
    for index in 0..count {
        let element = unsafe { CFArrayGetValueAtIndex(windows.0, index) };
        if !is_ax_element(element) {
            continue;
        }
        unsafe { AXUIElementSetMessagingTimeout(element, timeout) };
        let mut number = 0u32;
        let code = unsafe { get_window(element, &mut number) };
        if code != AX_ERROR_SUCCESS || number != window_number {
            continue;
        }
        return Ok(f(element));
    }
    Err(AxFailure::Missing)
}

/// A copied attribute value read only when its CF type is `type_id`.
fn typed<T>(value: CFTypeRef, type_id: usize, read: impl FnOnce(CFTypeRef) -> T) -> Option<T> {
    if value.is_null() || unsafe { CFGetTypeID(value) } != type_id {
        return None;
    }
    Some(read(value))
}

fn boolean_value(value: CFTypeRef) -> Option<bool> {
    typed(value, unsafe { CFBooleanGetTypeID() }, |v| unsafe {
        CFBooleanGetValue(v) != 0
    })
}

fn string_value(value: CFTypeRef) -> Option<String> {
    typed(value, unsafe { CFStringGetTypeID() }, |v| unsafe {
        cfstring_to_string(v)
    })
    .flatten()
}

fn array_count(value: CFTypeRef) -> Option<CFIndex> {
    typed(value, unsafe { CFArrayGetTypeID() }, |v| unsafe {
        CFArrayGetCount(v)
    })
}

fn cg_point_value(value: CFTypeRef) -> Option<CGPoint> {
    typed(value, unsafe { AXValueGetTypeID() }, |v| {
        let mut point = CGPoint::new(0.0, 0.0);
        let ok = unsafe {
            AXValueGetValue(
                v,
                AX_VALUE_CG_POINT,
                &mut point as *mut CGPoint as *mut c_void,
            )
        };
        (ok != 0).then_some(point)
    })
    .flatten()
}

/// Copies a string attribute, releasing the copied value.
fn copy_string_attribute(element: CFTypeRef, name: &str) -> Option<String> {
    let attr = Owned(unsafe { make_cfstring(name) });
    if attr.0.is_null() {
        return None;
    }
    let mut value: CFTypeRef = std::ptr::null();
    let code = unsafe { AXUIElementCopyAttributeValue(element, attr.0, &mut value) };
    if code != AX_ERROR_SUCCESS || value.is_null() {
        return None;
    }
    let value = Owned(value);
    string_value(value.0)
}

/// Copies a boolean attribute, releasing the copied value.
fn copy_boolean_attribute(element: CFTypeRef, name: &str) -> Option<bool> {
    let attr = Owned(unsafe { make_cfstring(name) });
    if attr.0.is_null() {
        return None;
    }
    let mut value: CFTypeRef = std::ptr::null();
    let code = unsafe { AXUIElementCopyAttributeValue(element, attr.0, &mut value) };
    if code != AX_ERROR_SUCCESS || value.is_null() {
        return None;
    }
    let value = Owned(value);
    boolean_value(value.0)
}

fn position_settable(element: CFTypeRef) -> bool {
    let attr = Owned(unsafe { make_cfstring("AXPosition") });
    if attr.0.is_null() {
        return false;
    }
    let mut settable: u8 = 0;
    let code = unsafe { AXUIElementIsAttributeSettable(element, attr.0, &mut settable) };
    code == AX_ERROR_SUCCESS && settable != 0
}

fn read_fixed_facts(
    element: CFTypeRef,
    pid: i32,
    window_number: u32,
    front: Option<Target>,
) -> WindowFacts {
    let mut facts = WindowFacts {
        front,
        ..Default::default()
    };
    facts.front_parent = front.is_some_and(|f| f.pid == pid)
        && copy_boolean_attribute(element, "AXMain") == Some(true);
    match copy_string_attribute(element, "AXSubrole") {
        Some(subrole) if subrole == "AXStandardWindow" => {}
        _ => facts.not_standard_window = true,
    }
    if copy_boolean_attribute(element, "AXMinimized") != Some(false) {
        facts.minimized = true;
    }
    let ax_fullscreen = copy_boolean_attribute(element, "AXFullScreen").unwrap_or(false);
    if ax_fullscreen || crate::os_event_watcher::window_covers_its_display(window_number) {
        facts.fullscreen = true;
    }
    if !position_settable(element) {
        facts.position_not_settable = true;
    }
    facts
}

/// `granted` when this process has the Accessibility permission, `denied` otherwise.
pub(crate) fn permission() -> &'static str {
    if unsafe { AXIsProcessTrusted() } != 0 {
        "granted"
    } else {
        "denied"
    }
}

/// Asks macOS for the Accessibility permission, showing its prompt.
pub(crate) fn request_permission() {
    let keys = [unsafe { kAXTrustedCheckOptionPrompt }];
    let values = [unsafe { kCFBooleanTrue }];
    let options = unsafe {
        CFDictionaryCreate(
            std::ptr::null(),
            keys.as_ptr(),
            values.as_ptr(),
            1,
            &kCFTypeDictionaryKeyCallBacks,
            &kCFTypeDictionaryValueCallBacks,
        )
    };
    if options.is_null() {
        return;
    }
    unsafe { AXIsProcessTrustedWithOptions(options) };
    unsafe { CFRelease(options) };
}

/// The verdict for a foreign window from the facts read natively.
pub(crate) fn check(pid: i32, window_number: u32) -> Verdict {
    let target = Target { pid, window_number };
    let front = crate::os_event_watcher::front_window_identity()
        .map(|(pid, window_number)| Target { pid, window_number });
    if front == Some(target) {
        return verdict(
            target,
            &WindowFacts {
                front,
                ..Default::default()
            },
        );
    }
    let facts = find_window(pid, window_number, AX_CHECK_TIMEOUT, |element| {
        read_fixed_facts(element, pid, window_number, front)
    })
    .unwrap_or(WindowFacts {
        front,
        no_element: true,
        ..Default::default()
    });
    verdict(target, &facts)
}

fn set_x(element: CFTypeRef, from_x: f64, x: f64) -> Result<(), AxFailure> {
    let position = Owned(unsafe { make_cfstring("AXPosition") });
    if position.0.is_null() {
        return Err(AxFailure::Missing);
    }
    let mut value_ptr: CFTypeRef = std::ptr::null();
    let code = unsafe { AXUIElementCopyAttributeValue(element, position.0, &mut value_ptr) };
    if code != AX_ERROR_SUCCESS {
        return Err(ax_failure(code));
    }
    if value_ptr.is_null() {
        return Err(AxFailure::Missing);
    }
    let value = Owned(value_ptr);
    let Some(point) = cg_point_value(value.0) else {
        return Err(AxFailure::Shape);
    };
    if !super::x_in_step(from_x, x, point.x) {
        return Err(AxFailure::Moved);
    }
    let moved = CGPoint::new(x, point.y);
    let new_value = Owned(unsafe {
        AXValueCreate(AX_VALUE_CG_POINT, &moved as *const CGPoint as *const c_void)
    });
    if new_value.0.is_null() {
        return Err(AxFailure::Shape);
    }
    let code = unsafe { AXUIElementSetAttributeValue(element, position.0, new_value.0) };
    if code == AX_ERROR_SUCCESS {
        Ok(())
    } else {
        Err(ax_failure(code))
    }
}

/// Moves the window's left edge to `x` screen points and keeps its y; `Err` when refused, moved out of the step, or gone.
pub(crate) fn move_window(pid: i32, window_number: u32, from_x: f64, x: f64) -> Result<(), String> {
    let result = find_window(pid, window_number, AX_STEP_TIMEOUT, |element| {
        set_x(element, from_x, x)
    })
    .and_then(|inner| inner);
    match result {
        // A busy app skips this step; the next step writes again.
        Ok(()) | Err(AxFailure::Busy) => Ok(()),
        Err(AxFailure::Missing) => Err("foreign window not found".into()),
        Err(AxFailure::Moved) => Err("foreign window moved".into()),
        Err(AxFailure::Error(code)) => Err(format!("accessibility error {code}")),
        Err(AxFailure::Shape) => Err("accessibility position is not a point".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::foreign_window::{check_target, move_target};
    use crate::os_event_watcher::macos::{window_bounds, CFArrayCreate};
    use std::io::{BufRead, BufReader};
    use std::process::{Child, Command, Stdio};
    use std::time::{Duration, Instant};

    /// A normal-level window near the bottom right, never activated by the helper.
    const HELPER_SOURCE: &str = r#"
#import <Cocoa/Cocoa.h>

int main(void) {
    @autoreleasepool {
        NSApplication *app = [NSApplication sharedApplication];
        [app setActivationPolicy:NSApplicationActivationPolicyAccessory];
        [app finishLaunching];
        NSRect screen = [[NSScreen mainScreen] visibleFrame];
        NSRect content = NSMakeRect(screen.origin.x + screen.size.width - 320.0 - 40.0,
                                    screen.origin.y + 40.0, 320.0, 220.0);
        NSWindow *window = [[NSWindow alloc] initWithContentRect:content
            styleMask:(NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskResizable)
            backing:NSBackingStoreBuffered defer:NO];
        [window orderBack:nil];
        printf("%ld\n", (long)[window windowNumber]);
        fflush(stdout);
        [app run];
    }
    return 0;
}
"#;

    struct Helper(Option<Child>);

    impl Helper {
        fn kill_and_wait(&mut self) {
            if let Some(mut child) = self.0.take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }

    impl Drop for Helper {
        fn drop(&mut self) {
            self.kill_and_wait();
        }
    }

    #[test]
    fn attribute_reads_refuse_a_value_of_another_type() {
        unsafe {
            let string = Owned(make_cfstring("not a boolean"));
            assert_eq!(string_value(string.0).as_deref(), Some("not a boolean"));
            assert_eq!(boolean_value(string.0), None);
            assert_eq!(array_count(string.0), None);
            assert_eq!(cg_point_value(string.0).map(|p| (p.x, p.y)), None);

            assert_eq!(boolean_value(kCFBooleanTrue), Some(true));
            assert_eq!(string_value(kCFBooleanTrue), None);
            assert_eq!(array_count(kCFBooleanTrue), None);
            assert_eq!(cg_point_value(kCFBooleanTrue).map(|p| (p.x, p.y)), None);

            let items = [kCFBooleanTrue];
            let array = Owned(CFArrayCreate(
                std::ptr::null(),
                items.as_ptr(),
                items.len() as CFIndex,
                std::ptr::null(),
            ));
            assert_eq!(array_count(array.0), Some(1));
            assert_eq!(boolean_value(array.0), None);
            assert_eq!(string_value(array.0), None);
            assert_eq!(cg_point_value(array.0).map(|p| (p.x, p.y)), None);

            let point = CGPoint::new(12.5, -4.0);
            let value = Owned(AXValueCreate(
                AX_VALUE_CG_POINT,
                &point as *const CGPoint as *const c_void,
            ));
            let read = cg_point_value(value.0).expect("a point AXValue reads as a point");
            assert_eq!((read.x, read.y), (12.5, -4.0));
            assert_eq!(boolean_value(value.0), None);
            assert_eq!(string_value(value.0), None);
            assert_eq!(array_count(value.0), None);

            assert_eq!(boolean_value(std::ptr::null()), None);
            assert_eq!(string_value(std::ptr::null()), None);
            assert_eq!(array_count(std::ptr::null()), None);
            assert_eq!(cg_point_value(std::ptr::null()).map(|p| (p.x, p.y)), None);
        }
    }

    #[test]
    fn ax_elements_are_recognized_by_their_type_id() {
        unsafe {
            let string = Owned(make_cfstring("AX"));
            assert!(!is_ax_element(string.0));
            assert!(!is_ax_element(std::ptr::null()));
            let element = Owned(AXUIElementCreateApplication(std::process::id() as i32));
            assert!(is_ax_element(element.0));
        }
    }

    #[test]
    #[ignore = "moves a window; needs the Accessibility permission"]
    fn moves_a_helper_window_and_measures_the_cost() {
        if permission() != "granted" {
            eprintln!("accessibility permission not granted; not running");
            return;
        }

        let dir = tempfile::tempdir().expect("temp dir");
        let source = dir.path().join("helper.m");
        let binary = dir.path().join("helper");
        std::fs::write(&source, HELPER_SOURCE).expect("write helper source");
        let built = Command::new("clang")
            .args(["-fobjc-arc", "-framework", "Cocoa", "-o"])
            .arg(&binary)
            .arg(&source)
            .status()
            .expect("clang runs");
        assert!(built.success(), "helper compiles");

        let mut helper = Helper(Some(
            Command::new(&binary)
                .stdout(Stdio::piped())
                .spawn()
                .expect("helper starts"),
        ));
        let child = helper.0.as_mut().expect("helper child");
        let pid = child.id() as i32;
        let stdout = child.stdout.take().expect("helper stdout");
        let mut line = String::new();
        BufReader::new(stdout)
            .read_line(&mut line)
            .expect("read window number");
        let window_number: u32 = line.trim().parse().expect("window number");
        assert_ne!(window_number, 0, "helper window has a number");

        let deadline = Instant::now() + Duration::from_secs(5);
        let start = loop {
            if let Some(bounds) = window_bounds(window_number) {
                break bounds;
            }
            assert!(
                Instant::now() < deadline,
                "helper window appears in window_bounds"
            );
            std::thread::sleep(Duration::from_millis(20));
        };
        eprintln!(
            "helper window {window_number} starts at x={:.1} y={:.1}",
            start.x, start.y
        );

        let check_start = Instant::now();
        let verdict = check_target(pid, window_number);
        let check_cost = check_start.elapsed();
        eprintln!("check verdict={verdict:?} cost={check_cost:?}");
        assert_eq!(verdict, Verdict::Movable);

        const STEPS: usize = 20;
        const DISTANCE: f64 = 100.0;
        let step = DISTANCE / STEPS as f64;
        let mut writes = Vec::with_capacity(STEPS);
        let mut lags = Vec::with_capacity(STEPS);
        let mut last_target = start.x;
        let mut from_x = start.x;
        for i in 1..=STEPS {
            last_target = start.x + step * i as f64;
            let write_start = Instant::now();
            move_target(pid, window_number, from_x, last_target).expect("step written");
            writes.push(write_start.elapsed());
            let bounds = window_bounds(window_number).expect("bounds after step");
            from_x = bounds.x;
            let lag = ((last_target - bounds.x) / step).round() as i64;
            lags.push(lag.max(0));
        }
        writes.sort();
        let median = writes[writes.len() / 2];
        let p90_index = ((writes.len() as f64 * 0.9).ceil() as usize).saturating_sub(1);
        eprintln!(
            "write cost median={median:?} p90={:?} max={:?}",
            writes[p90_index],
            writes[writes.len() - 1]
        );
        eprintln!("window_bounds lag in steps after each write: {lags:?}");

        let settle_start = Instant::now();
        let mut settle_polls = 0u32;
        let rest = loop {
            let bounds = window_bounds(window_number).expect("bounds while settling");
            if (bounds.x - last_target).abs() <= 0.5
                || settle_start.elapsed() > Duration::from_secs(2)
            {
                break bounds;
            }
            settle_polls += 1;
            std::thread::sleep(Duration::from_millis(2));
        };
        eprintln!(
            "settle polls={settle_polls} rest x={:.2} target x={:.2} y={:.2} start y={:.2}",
            rest.x, last_target, rest.y, start.y
        );
        assert!(
            (rest.x - last_target).abs() <= 1.0,
            "window rests at the last x"
        );
        assert!((rest.y - start.y).abs() <= 1.0, "y is unchanged");

        helper.kill_and_wait();
        let gone_deadline = Instant::now() + Duration::from_secs(2);
        let mut gone = false;
        while Instant::now() < gone_deadline {
            if window_bounds(window_number).is_none() {
                gone = true;
                break;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        eprintln!("helper pid={pid} reaped; window {window_number} gone={gone}");
        assert!(gone, "helper window is gone");
    }
}
