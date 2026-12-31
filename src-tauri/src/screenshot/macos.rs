//! macOS front-window capture over ScreenCaptureKit (macOS 14+).
//!
//! # Responsibilities
//! - `capture_window`: grabs one on-screen window as RGBA with a white matte.
//! - Resolves ScreenCaptureKit classes at runtime so macOS 12/13 stays supported.

use block2::RcBlock;
use objc2::msg_send;
use objc2::rc::{Allocated, Retained};
use objc2::runtime::{AnyClass, AnyObject};
use objc2_foundation::{NSPoint, NSRect, NSSize};
use std::ffi::c_void;
use std::ptr::NonNull;
use std::sync::mpsc;
use std::time::Duration;
use xcap::image::{ImageBuffer, Rgba};

/// Upper bound on a shareable-content query or screenshot delivery.
const WINDOW_CAPTURE_TIMEOUT: Duration = Duration::from_secs(5);

/// `kCVPixelFormatType_32BGRA`.
const PIXEL_FORMAT_BGRA: u32 = 0x4247_5241;

/// `kCGImageAlphaPremultipliedLast` in a big-endian 32-bit word.
const BITMAP_INFO_RGBA: u32 = 1 | (4 << 12);

// ─── CoreGraphics FFI ─────────────────────────────────────────────────────────

#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGImageRetain(image: *mut c_void) -> *mut c_void;
    fn CGImageRelease(image: *mut c_void);
    fn CGImageGetWidth(image: *mut c_void) -> usize;
    fn CGImageGetHeight(image: *mut c_void) -> usize;
    fn CGColorSpaceCreateDeviceRGB() -> *mut c_void;
    fn CGColorSpaceRelease(space: *mut c_void);
    fn CGBitmapContextCreate(
        data: *mut c_void,
        width: usize,
        height: usize,
        bits_per_component: usize,
        bytes_per_row: usize,
        space: *mut c_void,
        bitmap_info: u32,
    ) -> *mut c_void;
    fn CGContextRelease(context: *mut c_void);
    fn CGContextSetRGBFillColor(context: *mut c_void, red: f64, green: f64, blue: f64, alpha: f64);
    fn CGContextFillRect(context: *mut c_void, rect: NSRect);
    fn CGContextDrawImage(context: *mut c_void, rect: NSRect, image: *mut c_void);
    fn CGBitmapContextGetData(context: *mut c_void) -> *mut c_void;
}

/// A retained `CGImageRef` that releases itself on drop.
struct RetainedCgImage(*mut c_void);

// SAFETY: the retained CGImageRef is immutable and only released on drop.
unsafe impl Send for RetainedCgImage {}

impl Drop for RetainedCgImage {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { CGImageRelease(self.0) };
        }
    }
}

/// A CoreGraphics object released by its matching function on drop.
struct CgHandle {
    ptr: *mut c_void,
    release: unsafe extern "C" fn(*mut c_void),
}

impl Drop for CgHandle {
    fn drop(&mut self) {
        unsafe { (self.release)(self.ptr) };
    }
}

/// A retained Objective-C object pointer carried from a callback thread over a channel.
struct SendObjectPtr(Option<*mut AnyObject>);

// SAFETY: the pointer is a +1 retained immutable snapshot handed over once.
unsafe impl Send for SendObjectPtr {}

impl SendObjectPtr {
    fn new(ptr: *mut AnyObject) -> Self {
        Self(Some(ptr))
    }

    fn take(mut self) -> Option<*mut AnyObject> {
        self.0.take()
    }
}

impl Drop for SendObjectPtr {
    fn drop(&mut self) {
        if let Some(ptr) = self.0.take() {
            drop(unsafe { Retained::from_raw(ptr) });
        }
    }
}

// ─── Capture ──────────────────────────────────────────────────────────────────

pub(super) fn capture_window(
    target: &crate::os_event_watcher::FrontWindowTarget,
) -> Result<ImageBuffer<Rgba<u8>, Vec<u8>>, String> {
    let (Some(screenshot_cls), Some(shareable_cls), Some(filter_cls), Some(config_cls)) = (
        AnyClass::get(c"SCScreenshotManager"),
        AnyClass::get(c"SCShareableContent"),
        AnyClass::get(c"SCContentFilter"),
        AnyClass::get(c"SCStreamConfiguration"),
    ) else {
        return Err("unsupported_platform".into());
    };

    let content = shareable_content(shareable_cls)?;
    let window = find_window(&content, target)?;
    let filter = build_filter(filter_cls, &window)?;

    let content_rect: NSRect = unsafe { msg_send![&*filter, contentRect] };
    let scale: f32 = unsafe { msg_send![&*filter, pointPixelScale] };
    let width = content_rect.size.width * f64::from(scale);
    let height = content_rect.size.height * f64::from(scale);
    if !(width > 0.0 && height > 0.0) {
        return Err("window_capture_failed".into());
    }
    let width = width.round().max(1.0) as usize;
    let height = height.round().max(1.0) as usize;

    let config: Option<Retained<AnyObject>> = unsafe { msg_send![config_cls, new] };
    let config = config.ok_or_else(|| "window_capture_failed".to_string())?;
    unsafe {
        let _: () = msg_send![&*config, setWidth: width];
        let _: () = msg_send![&*config, setHeight: height];
        let _: () = msg_send![&*config, setShowsCursor: false];
        let _: () = msg_send![&*config, setIgnoreShadowsSingleWindow: true];
        let _: () = msg_send![&*config, setShouldBeOpaque: true];
        let _: () = msg_send![&*config, setPixelFormat: PIXEL_FORMAT_BGRA];
    }

    let image = capture_image(screenshot_cls, &filter, &config)?;
    rasterize(&image)
}

/// Asks ScreenCaptureKit for the shareable content, retaining it inside the callback.
fn shareable_content(shareable_cls: &'static AnyClass) -> Result<Retained<AnyObject>, String> {
    let (tx, rx) = mpsc::sync_channel::<Option<SendObjectPtr>>(1);
    let block = RcBlock::new(
        move |content: Option<NonNull<AnyObject>>, error: Option<NonNull<AnyObject>>| {
            let delivered = match (content, error) {
                (Some(content), None) => unsafe { Retained::retain(content.as_ptr()) }
                    .map(|content| SendObjectPtr::new(Retained::into_raw(content))),
                _ => None,
            };
            let _ = tx.send(delivered);
        },
    );
    let _: () = unsafe {
        msg_send![
            shareable_cls,
            getShareableContentExcludingDesktopWindows: true,
            onScreenWindowsOnly: true,
            completionHandler: &*block
        ]
    };
    let ptr = rx
        .recv_timeout(WINDOW_CAPTURE_TIMEOUT)
        .map_err(|_| "window_capture_failed".to_string())?
        .ok_or_else(|| "window_capture_failed".to_string())?;
    let raw = ptr
        .take()
        .ok_or_else(|| "window_capture_failed".to_string())?;
    unsafe { Retained::from_raw(raw) }.ok_or_else(|| "window_capture_failed".to_string())
}

/// Finds the shareable window matching the target's window number and owning PID.
fn find_window(
    content: &Retained<AnyObject>,
    target: &crate::os_event_watcher::FrontWindowTarget,
) -> Result<Retained<AnyObject>, String> {
    let windows: *mut AnyObject = unsafe { msg_send![&**content, windows] };
    if windows.is_null() {
        return Err("no_user_window".into());
    }
    let count: usize = unsafe { msg_send![windows, count] };
    for index in 0..count {
        let window: *mut AnyObject = unsafe { msg_send![windows, objectAtIndex: index] };
        if window.is_null() {
            continue;
        }
        let window_id: u32 = unsafe { msg_send![window, windowID] };
        if window_id != target.window_number {
            continue;
        }
        let owning: *mut AnyObject = unsafe { msg_send![window, owningApplication] };
        if owning.is_null() {
            continue;
        }
        let pid: i32 = unsafe { msg_send![owning, processID] };
        if pid == target.pid {
            return unsafe { Retained::retain(window) }.ok_or_else(|| "no_user_window".to_string());
        }
    }
    Err("no_user_window".into())
}

/// Builds a desktop-independent content filter for one window.
fn build_filter(
    filter_cls: &'static AnyClass,
    window: &Retained<AnyObject>,
) -> Result<Retained<AnyObject>, String> {
    let allocated: Allocated<AnyObject> = unsafe { msg_send![filter_cls, alloc] };
    let filter: Option<Retained<AnyObject>> =
        unsafe { msg_send![allocated, initWithDesktopIndependentWindow: &**window] };
    filter.ok_or_else(|| "window_capture_failed".to_string())
}

/// Captures one filtered window and retains its delivered `CGImageRef` in the callback.
fn capture_image(
    screenshot_cls: &'static AnyClass,
    filter: &Retained<AnyObject>,
    config: &Retained<AnyObject>,
) -> Result<RetainedCgImage, String> {
    let (tx, rx) = mpsc::sync_channel::<Option<RetainedCgImage>>(1);
    let block = RcBlock::new(
        move |image: Option<NonNull<c_void>>, error: Option<NonNull<AnyObject>>| {
            let delivered = match (image, error) {
                (Some(image), None) => {
                    let retained = unsafe { CGImageRetain(image.as_ptr()) };
                    if retained.is_null() {
                        None
                    } else {
                        Some(RetainedCgImage(retained))
                    }
                }
                _ => None,
            };
            let _ = tx.send(delivered);
        },
    );
    let _: () = unsafe {
        msg_send![
            screenshot_cls,
            captureImageWithFilter: &**filter,
            configuration: &**config,
            completionHandler: &*block
        ]
    };
    rx.recv_timeout(WINDOW_CAPTURE_TIMEOUT)
        .map_err(|_| "window_capture_failed".to_string())?
        .ok_or_else(|| "window_capture_failed".to_string())
}

/// Draws a `CGImageRef` onto an opaque white RGBA bitmap and copies out straight pixels.
fn rasterize(image: &RetainedCgImage) -> Result<ImageBuffer<Rgba<u8>, Vec<u8>>, String> {
    let width = unsafe { CGImageGetWidth(image.0) };
    let height = unsafe { CGImageGetHeight(image.0) };
    if width == 0 || height == 0 {
        return Err("window_capture_failed".into());
    }
    let space = unsafe { CGColorSpaceCreateDeviceRGB() };
    if space.is_null() {
        return Err("window_capture_failed".into());
    }
    let space = CgHandle {
        ptr: space,
        release: CGColorSpaceRelease,
    };
    let context = unsafe {
        CGBitmapContextCreate(
            std::ptr::null_mut(),
            width,
            height,
            8,
            width * 4,
            space.ptr,
            BITMAP_INFO_RGBA,
        )
    };
    if context.is_null() {
        return Err("window_capture_failed".into());
    }
    let context = CgHandle {
        ptr: context,
        release: CGContextRelease,
    };
    let rect = NSRect {
        origin: NSPoint { x: 0.0, y: 0.0 },
        size: NSSize {
            width: width as f64,
            height: height as f64,
        },
    };
    unsafe {
        CGContextSetRGBFillColor(context.ptr, 1.0, 1.0, 1.0, 1.0);
        CGContextFillRect(context.ptr, rect);
        CGContextDrawImage(context.ptr, rect, image.0);
    }
    let data = unsafe { CGBitmapContextGetData(context.ptr) };
    if data.is_null() {
        return Err("window_capture_failed".into());
    }
    let bytes = unsafe { std::slice::from_raw_parts(data.cast::<u8>(), width * height * 4) };
    let mut pixels = Vec::with_capacity(width * height * 4);
    for pixel in bytes.chunks_exact(4) {
        pixels.extend_from_slice(&[pixel[0], pixel[1], pixel[2], 255]);
    }
    ImageBuffer::from_raw(width as u32, height as u32, pixels)
        .ok_or_else(|| "window_capture_failed".to_string())
}

// ─── Tests ────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use crate::image_encode::encode_capture;
    use base64::Engine as _;

    #[test]
    fn live_front_window_smoke() {
        if std::env::var_os("YUI_LIVE_CAPTURE").is_none() {
            return;
        }
        let preflight = crate::screenshot::screen_capture_preflight();
        println!("preflight={preflight:?}");
        let Some(target) = crate::os_event_watcher::frontmost_window_target() else {
            println!("frontmost_window_target=None result=no_user_window");
            return;
        };
        println!("frontmost_window_target={target:?}");
        if let Err(error) = crate::screenshot::capture_gate(preflight) {
            println!("result={error}");
            return;
        }
        match capture_window(&target) {
            Ok(raw) => {
                let (width, height) = raw.dimensions();
                match encode_capture(raw, 1280) {
                    Ok(data_url) => {
                        let encoded = data_url
                            .strip_prefix("data:image/jpeg;base64,")
                            .expect("jpeg data url prefix");
                        let bytes = base64::engine::general_purpose::STANDARD
                            .decode(encoded)
                            .expect("base64 jpeg");
                        let decoded = image::load_from_memory(&bytes)
                            .expect("decode jpeg")
                            .to_rgb8();
                        let corner = decoded.get_pixel(0, 0).0;
                        println!(
                            "result=ok dimensions={width}x{height} jpeg={}x{} corner={corner:?}",
                            decoded.width(),
                            decoded.height()
                        );
                    }
                    Err(error) => println!("result={error}"),
                }
            }
            Err(error) => println!("result={error}"),
        }
    }
}
