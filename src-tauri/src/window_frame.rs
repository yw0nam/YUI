//! Lifts AppKit's `constrainFrameRect:toScreen:` on the pet window (macOS only), the same
//! way Electron's frameless-window NSWindow subclass does — otherwise a move whose frame
//! still overlaps the monitor it started on is clamped there, however far off-screen the
//! target actually is, which stalls a screen-edge climb right at the menu bar.
//!
//! Also owns `set_frame_logical`, which applies a window's global logical top-left and
//! outer size in one OS call — on macOS a single `setFrame:display:`, so a window
//! straddling two displays with different backing scale changes scale once, not twice —
//! `window_frame_logical`, which reads a window's frames back in one native read, and
//! `window_number`, a window's native window number by label.

use serde::Serialize;
#[cfg(any(target_os = "macos", target_os = "windows"))]
use tauri::{AppHandle, Runtime};

/// A window frame in screen points: global logical top-left, y down, and size.
#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
pub struct LogicalRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// A window's outer and content frames in screen points.
#[derive(Serialize)]
pub struct WindowFrames {
    pub outer: LogicalRect,
    pub content: LogicalRect,
}

/// The native window number of the window labelled `label`, `None` when it does not exist or has none yet.
#[cfg(any(target_os = "macos", target_os = "windows"))]
pub(crate) fn window_number<R: Runtime>(app: &AppHandle<R>, label: &str) -> Option<u32> {
    use tauri::Manager;
    let window = app.get_webview_window(label)?;
    #[cfg(target_os = "macos")]
    {
        crate::threads_window::with_ns_window(&window, |ns| Ok(ns.windowNumber()))
            .ok()
            .filter(|n| *n > 0)
            .map(|n| n as u32)
    }
    #[cfg(target_os = "windows")]
    {
        window.hwnd().ok().map(|hwnd| hwnd.0 as usize as u32)
    }
}

#[cfg(target_os = "macos")]
mod macos {
    use std::ffi::CString;
    use std::sync::mpsc;
    use std::sync::OnceLock;

    use objc2::ffi::{class_addMethod, class_getInstanceMethod, method_setImplementation};
    use objc2::runtime::{AnyObject, Imp, Sel};
    use objc2::{sel, MainThreadMarker, MainThreadOnly};
    use objc2_app_kit::{NSScreen, NSWindow};
    use objc2_foundation::{NSPoint, NSRect, NSSize};
    use tauri::{Runtime, WebviewWindow};

    use super::{LogicalRect, WindowFrames};

    /// Returns the incoming frame unchanged, so the window is never constrained to a screen.
    extern "C-unwind" fn constrain_frame_rect_to_screen(
        _this: &AnyObject,
        _sel: Sel,
        frame: NSRect,
        _screen: *const NSScreen,
    ) -> NSRect {
        frame
    }

    /// Objective-C type encoding of `- (NSRect)constrainFrameRect:(NSRect)r toScreen:(NSScreen *)s`.
    const TYPES: &str = "{CGRect={CGPoint=dd}{CGSize=dd}}@:{CGRect={CGPoint=dd}{CGSize=dd}}@";

    /// Installs the no-op override on the window's own class. The class is shared by every
    /// tao window in the process, so the message window loses the constraint too; it keeps
    /// its own keep-on-screen guard, so losing AppKit's is harmless there. Swapping the
    /// instance's class instead breaks KVO's hidden subclass.
    pub fn allow_unconstrained_frame(window: &tauri::WebviewWindow) -> tauri::Result<()> {
        static INSTALLED: OnceLock<()> = OnceLock::new();
        let ns_window = match window.ns_window() {
            Ok(ptr) => ptr,
            Err(err) => {
                log::warn!("allow_unconstrained_frame: no NSWindow: {err}");
                return Ok(());
            }
        };
        INSTALLED.get_or_init(|| {
            // SAFETY: `ns_window` is the live pet window; `-class` yields its real class
            // (KVO hides its dynamic subclass), and the replacement has the exact signature
            // AppKit declares for `constrainFrameRect:toScreen:`.
            unsafe {
                let obj = &*(ns_window as *const AnyObject);
                let class = obj.class() as *const _ as *mut objc2::runtime::AnyClass;
                let sel = sel!(constrainFrameRect:toScreen:);
                let imp: Imp = std::mem::transmute(
                    constrain_frame_rect_to_screen
                        as extern "C-unwind" fn(&AnyObject, Sel, NSRect, *const NSScreen) -> NSRect,
                );
                let types = CString::new(TYPES).expect("static encoding");
                // Adding fails only when the class itself already declares the method;
                // then it is replaced in place.
                if class_addMethod(class, sel, imp, types.as_ptr()) == false.into() {
                    let method = class_getInstanceMethod(class, sel);
                    if method.is_null() {
                        log::warn!(
                            "allow_unconstrained_frame: constrainFrameRect:toScreen: not found"
                        );
                    } else {
                        method_setImplementation(method, imp);
                    }
                }
            }
        });
        Ok(())
    }

    /// Converts a top-left-origin, y-down logical frame into Cocoa's bottom-left, y-up
    /// `NSRect`. `primary_height` is `NSScreen::screens()[0]`'s logical height — Cocoa's
    /// origin is that screen's bottom-left corner, whichever screen the window is on.
    pub fn cocoa_frame(x: f64, y: f64, width: f64, height: f64, primary_height: f64) -> NSRect {
        NSRect::new(
            NSPoint::new(x, primary_height - y - height),
            NSSize::new(width, height),
        )
    }

    /// Converts Cocoa's bottom-left, y-up `NSRect` into the top-left-origin, y-down logical
    /// frame `cocoa_frame` takes, against the same `primary_height`.
    pub fn top_left_rect(rect: NSRect, primary_height: f64) -> LogicalRect {
        LogicalRect {
            x: rect.origin.x,
            y: primary_height - rect.origin.y - rect.size.height,
            width: rect.size.width,
            height: rect.size.height,
        }
    }

    /// The primary screen's logical height, the origin of Cocoa's y-up screen space.
    fn primary_height(mtm: MainThreadMarker) -> f64 {
        NSScreen::screens(mtm)
            .to_vec()
            .first()
            .map(|s| s.frame().size.height)
            .unwrap_or(0.0)
    }

    /// Reads the window's outer and content frames in one read on the main thread.
    pub(super) fn read_frames(ns_window: &NSWindow) -> WindowFrames {
        let primary_height = primary_height(ns_window.mtm());
        let frame = ns_window.frame();
        WindowFrames {
            outer: top_left_rect(frame, primary_height),
            content: top_left_rect(ns_window.contentRectForFrameRect(frame), primary_height),
        }
    }

    /// Applies `(x, y, width, height)` — global logical top-left and outer size, `LogicalPosition`/
    /// `LogicalSize`'s own space — as one `setFrame:display:` call, so a window straddling two
    /// displays changes backing scale once instead of twice.
    fn apply_frame<R: Runtime>(
        window: &WebviewWindow<R>,
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        _mtm: MainThreadMarker,
    ) -> Result<(), String> {
        let ns_window = window.ns_window().map_err(|e| e.to_string())?;
        // SAFETY: `_mtm` proves we are on the main thread, and `ns_window` is the live pet
        // window's NSWindow*, valid for the lifetime of this call.
        let win = unsafe { &*(ns_window as *const NSWindow) };
        let frame = cocoa_frame(x, y, width, height, primary_height(_mtm));
        win.setFrame_display(frame, true);
        Ok(())
    }

    /// `set_frame_logical` — see the doc comment on the cross-platform re-export below.
    pub fn set_frame_logical<R: Runtime>(
        window: WebviewWindow<R>,
        x: f64,
        y: f64,
        width: f64,
        height: f64,
    ) -> Result<(), String> {
        if let Some(mtm) = MainThreadMarker::new() {
            return apply_frame(&window, x, y, width, height, mtm);
        }
        // Off the main thread: hop over and block until AppKit has actually applied the
        // frame, so the command only resolves once the caller's next read sees it.
        let (tx, rx) = mpsc::channel();
        let on_main = window.clone();
        window
            .run_on_main_thread(move || {
                // SAFETY: `run_on_main_thread` runs the closure on the main thread.
                let mtm = unsafe { MainThreadMarker::new_unchecked() };
                let result = apply_frame(&on_main, x, y, width, height, mtm);
                let _ = tx.send(result);
            })
            .map_err(|e| e.to_string())?;
        rx.recv().map_err(|e| e.to_string())?
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn cocoa_frame_converts_a_window_above_the_primary_screen() {
            let frame = cocoa_frame(100.0, -1080.0, 400.0, 600.0, 1117.0);
            assert_eq!(
                frame,
                NSRect::new(NSPoint::new(100.0, 1597.0), NSSize::new(400.0, 600.0))
            );
        }

        #[test]
        fn cocoa_frame_converts_a_window_on_the_primary_screen() {
            let frame = cocoa_frame(100.0, 517.0, 400.0, 600.0, 1117.0);
            assert_eq!(
                frame,
                NSRect::new(NSPoint::new(100.0, 0.0), NSSize::new(400.0, 600.0))
            );
        }

        #[test]
        fn top_left_rect_converts_a_window_above_the_primary_screen() {
            let rect = NSRect::new(NSPoint::new(1018.0, 1877.5), NSSize::new(400.0, 600.0));

            assert_eq!(
                top_left_rect(rect, 1117.0),
                LogicalRect {
                    x: 1018.0,
                    y: -1360.5,
                    width: 400.0,
                    height: 600.0,
                }
            );
        }

        #[test]
        fn top_left_rect_round_trips_cocoa_frame() {
            let primary_height = 1117.0;

            assert_eq!(
                top_left_rect(
                    cocoa_frame(100.0, 517.0, 400.0, 600.0, primary_height),
                    primary_height
                ),
                LogicalRect {
                    x: 100.0,
                    y: 517.0,
                    width: 400.0,
                    height: 600.0,
                }
            );
        }
    }
}

#[cfg(target_os = "macos")]
pub use macos::allow_unconstrained_frame;

/// No-op off macOS — AppKit's frame constraint has no equivalent elsewhere.
#[cfg(not(target_os = "macos"))]
pub fn allow_unconstrained_frame(_window: &tauri::WebviewWindow) -> tauri::Result<()> {
    Ok(())
}

/// Sets the window's global logical top-left `(x, y)` and logical outer size
/// `(width, height)` — `LogicalPosition`/`LogicalSize`'s own coordinate space — in one
/// step. On macOS this is a single `setFrame:display:` call, so a window straddling two
/// displays with different backing scale changes scale once instead of twice; elsewhere
/// there is no combined frame call, so size and position are set separately.
#[tauri::command]
pub fn set_frame_logical<R: tauri::Runtime>(
    window: tauri::WebviewWindow<R>,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        macos::set_frame_logical(window, x, y, width, height)
    }
    #[cfg(not(target_os = "macos"))]
    {
        window
            .set_size(tauri::LogicalSize::new(width, height))
            .map_err(|e| e.to_string())?;
        window
            .set_position(tauri::LogicalPosition::new(x, y))
            .map_err(|e| e.to_string())
    }
}

/// Reads a window's outer and content frames in screen points in one main-thread read.
#[tauri::command]
pub fn window_frame_logical<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    label: String,
) -> Result<WindowFrames, String> {
    #[cfg(target_os = "macos")]
    {
        use tauri::Manager;
        let window = app
            .get_webview_window(&label)
            .ok_or_else(|| format!("no window {label}"))?;
        crate::threads_window::with_ns_window(&window, |ns| Ok(macos::read_frames(ns)))
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, label);
        Err("window_frame_logical is macOS only".into())
    }
}
