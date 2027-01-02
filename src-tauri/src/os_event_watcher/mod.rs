//! OS event watcher — Tauri main(Rust) side OS API access.
//!
//! Polls OS-wide idle state and the frontmost window, watches screen lock and
//! presentation mode, feeds the activity record, then emits `os_event` IPC
//! events to the webview.
//!
//! Platform support:
//!   macOS  — fully implemented (CGEventSource, CGWindowList)
//!   Windows — fully implemented (GetLastInputInfo, EnumWindows)
//!   other  — idle-source error emitted, no panic

#[cfg(any(target_os = "macos", target_os = "windows"))]
use crate::activity_record::{cap_text, Sample};
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
#[cfg(any(target_os = "macos", target_os = "windows"))]
use std::{thread, time::Duration};
#[cfg(any(target_os = "macos", target_os = "windows"))]
use tauri::Manager;
use tauri::{command, AppHandle, Emitter};

pub const OS_EVENT_CHANNEL: &str = "os_event";

/// Channel for the drag-drop release signal emitted after `start_dragging()`.
#[allow(dead_code)] // consumed by platform drop-release probes; dead on unsupported targets
pub const WINDOW_DROP_RELEASE_CHANNEL: &str = "window_drop_release";

/// The screen lock as last heard from the OS; false until the lock is heard.
static SCREEN_LOCKED: AtomicBool = AtomicBool::new(false);

#[cfg(any(target_os = "macos", target_os = "windows"))]
const POLL_INTERVAL: Duration = Duration::from_secs(5);

/// `os_event` channel payload — "Rust → Webview" handoff.
#[derive(Debug, Clone, Serialize)]
pub struct OsEventPayload {
    /// "os_idle_tick", "os_screen_lock", "os_screen_unlock" or "os_presentation_mode"
    pub event_name: String,
    /// client epoch ms
    pub ts: i64,
    pub data: OsEventData,
}

/// `data` block — all fields optional; each event_name populates different fields.
#[derive(Debug, Clone, Default, Serialize)]
pub struct OsEventData {
    /// OS-wide idle (ms). macOS `CGEventSourceSecondsSinceLastEventType`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub os_idle_ms: Option<u64>,
    /// Owner app of the frontmost window (process base name on Windows).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub frontmost_app: Option<String>,
    /// Title of the frontmost window.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub frontmost_title: Option<String>,
    /// Presentation mode reported by the OS (Windows).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub presenting: Option<bool>,
    /// True when the frontmost user window covers its display (macOS) or Windows
    /// reports a fullscreen/busy/presentation notification state (`QUNS 2|3|4`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fullscreen: Option<bool>,
}

/// Returns current epoch milliseconds.
pub fn epoch_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Sanitises a raw window title: trims, returns None if empty.
#[allow(dead_code)] // used by platform watchers; dead on unsupported targets
pub fn sanitise_window_title(raw: &str) -> Option<String> {
    let s = raw.trim().to_string();
    if s.is_empty() {
        None
    } else {
        Some(s)
    }
}

/// Emits one OS event to the webview (fire-and-forget).
pub fn emit_os_event(app: &AppHandle, payload: OsEventPayload) -> tauri::Result<()> {
    if let Some(locked) = pure_helpers::lock_state_of(&payload.event_name) {
        SCREEN_LOCKED.store(locked, Ordering::Relaxed);
    }
    let result = app.emit(OS_EVENT_CHANNEL, payload);
    if let Err(e) = &result {
        log::warn!("os_event_emit_failed error={e}");
    }
    result
}

/// The screen lock as last heard from the OS, false at start.
#[command]
pub fn screen_lock_state() -> bool {
    SCREEN_LOCKED.load(Ordering::Relaxed)
}

/// Whether the primary mouse button is down, `false` where the platform cannot read it.
#[command]
pub fn primary_button_is_down() -> bool {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
        platform_primary_button_is_down()
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        false
    }
}

// ─── Window-sit drop: release signal + window list ───────────────────────────

/// One on-screen window, all measurements in points (top-left origin).
#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct WindowAtPoint {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub name: Option<String>,
    pub owner_name: Option<String>,
    pub pid: i32,
    /// Stable CoreGraphics window identity (`kCGWindowNumber`).
    pub window_number: u32,
    /// The Tauri label when `list_windows` kept and named this YUI window; null for foreign windows.
    pub own_label: Option<String>,
}

/// Lists every foreign on-screen window, plus YUI's own Threads window (as its
/// visible panel) while it is on screen, in front-to-back (topmost first) order, each in logical points
/// (top-left origin). With `own_windows` true it also keeps YUI's visible
/// Settings windows, each named by its Tauri label.
///
/// Excludes YUI's other windows and platform chrome (menu bar / Dock / wallpaper
/// on macOS; taskbar / desktop on Windows). The frontend uses the full list for
/// the perch top-edge catch zone, whose U-band lies outside the window bounds
/// and so cannot be resolved by a point-in-rect hit-test. Platforms without an
/// enumeration implementation return `Ok(Vec::new())`.
#[command]
pub fn list_windows(
    app: AppHandle,
    own_windows: Option<bool>,
) -> Result<Vec<WindowAtPoint>, String> {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
        let named_own = if own_windows.unwrap_or(false) {
            settings_window_numbers(&app)
        } else {
            Vec::new()
        };
        Ok(pure_helpers::filter_listed(
            platform_windows(),
            std::process::id() as i32,
            crate::window_frame::window_number(&app, crate::threads_window::LABEL),
            &named_own,
        ))
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = (app, own_windows);
        Ok(Vec::new())
    }
}

/// Window number and Tauri label of each visible Settings window.
#[cfg(any(target_os = "macos", target_os = "windows"))]
fn settings_window_numbers(app: &AppHandle) -> Vec<(u32, String)> {
    app.webview_windows()
        .into_iter()
        .filter(|(label, _)| crate::window_dock::is_settings(label))
        .filter(|(_, window)| window.is_visible().unwrap_or(false))
        .filter_map(|(label, _)| {
            let number = crate::window_frame::window_number(app, &label)?;
            Some((number, label))
        })
        .collect()
}

/// One window's current bounds in logical points, or `None` when the platform cannot read it.
/// `None` also means the window no longer exists, and on Windows that it is minimised.
/// macOS still returns the bounds of a minimised window.
#[command]
pub async fn window_bounds(window_number: u32) -> Option<WindowAtPoint> {
    #[cfg(target_os = "macos")]
    {
        macos::window_bounds(window_number)
    }
    #[cfg(target_os = "windows")]
    {
        windows::window_bounds(window_number)
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = window_number;
        None
    }
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
pub(crate) mod drop_release;
mod pure_helpers;
#[cfg(test)]
pub(crate) use pure_helpers::first_user_window;

/// The window the user has in front, `(pid, window number)` by the platform's own rule.
#[cfg_attr(not(any(target_os = "macos", target_os = "windows")), allow(dead_code))]
pub(crate) fn front_window_identity() -> Option<(i32, u32)> {
    #[cfg(target_os = "macos")]
    {
        macos::front_window_identity()
    }
    #[cfg(target_os = "windows")]
    {
        windows::foreground_window_identity()
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        None
    }
}

/// The front window's identity and names, taken from one platform snapshot.
#[allow(dead_code)] // read by native screenshot capture paths
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct FrontWindowTarget {
    pub pid: i32,
    pub window_number: u32,
    pub owner_name: Option<String>,
    pub executable_name: Option<String>,
    pub title: Option<String>,
}

/// The frontmost window the user is looking at, with its names.
#[allow(dead_code)] // read by native screenshot capture paths
pub(crate) fn frontmost_window_target() -> Option<FrontWindowTarget> {
    #[cfg(target_os = "macos")]
    {
        macos::frontmost_window_target()
    }
    #[cfg(target_os = "windows")]
    {
        windows::frontmost_window_target()
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        None
    }
}

/// True when the on-screen window covers its display by the macOS fullscreen rule.
#[cfg(target_os = "macos")]
pub(crate) fn window_covers_its_display(window_number: u32) -> bool {
    macos::window_covers_its_display(window_number)
}

/// True when the on-screen window covers its display by the Windows fullscreen rule.
#[cfg(target_os = "windows")]
pub(crate) fn window_covers_its_display(window_number: u32) -> bool {
    windows::window_covers_its_display(window_number)
}

/// A window's listed logical x and its monitor's scale factor, on Windows.
#[cfg(target_os = "windows")]
pub(crate) fn window_listed_x_scale(window_number: u32) -> Option<(f64, f64)> {
    windows::listed_x_scale(window_number)
}

// ─── Platform-specific OS polling ────────────────────────────────────────────

#[cfg(target_os = "macos")]
pub(crate) mod macos;

#[cfg(target_os = "windows")]
pub(crate) mod windows;

#[cfg(target_os = "macos")]
use macos::{
    platform_idle_ms, platform_primary_button_is_down, platform_windows,
    sample_frontmost_and_fullscreen,
};

#[cfg(target_os = "windows")]
use windows::{
    platform_idle_ms, platform_primary_button_is_down, platform_windows,
    sample_frontmost_and_fullscreen,
};

/// One poll's frontmost user window and full-screen state.
#[cfg(any(target_os = "macos", target_os = "windows"))]
pub(super) struct FrontmostSample {
    pub app: Option<String>,
    pub title: Option<String>,
    pub fullscreen: bool,
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
fn polling_loop(app: AppHandle) {
    let activity = app
        .try_state::<std::sync::Arc<crate::activity_record::ActivityStore>>()
        .map(|store| store.inner().clone());
    // The permission for titles has no event, so each poll of a running record compares it.
    let mut titles_told = None;

    loop {
        let now = epoch_ms();

        // Idle tick, emitted every poll interval.
        let idle = platform_idle_ms();
        let frontmost = sample_frontmost_and_fullscreen();
        let fullscreen = frontmost.fullscreen;
        // Cap at the sampler so the IPC payload and the activity record share one bound.
        let frontmost_app = cap_text(frontmost.app);
        let frontmost_title = cap_text(frontmost.title);
        let sample = Sample {
            app: frontmost_app.clone(),
            title: frontmost_title.clone(),
            idle_ms: idle,
        };

        let _ = emit_os_event(
            &app,
            OsEventPayload {
                event_name: "os_idle_tick".into(),
                ts: now,
                data: OsEventData {
                    os_idle_ms: idle,
                    frontmost_app,
                    frontmost_title,
                    presenting: None,
                    fullscreen: Some(fullscreen),
                },
            },
        );

        // Disk write trails the tick: fs latency must not delay the dispatcher.
        if let Some(activity) = &activity {
            activity.observe(sample, now);
            let status = activity.status();
            if status.on && titles_told != Some(status.titles_readable) {
                titles_told = Some(status.titles_readable);
                crate::activity_record::commands::tell_status(&app, &status);
            }
        }

        thread::sleep(POLL_INTERVAL);
    }
}

// ─── start() — spawns background polling loop ─────────────────────────────────

#[cfg(target_os = "macos")]
const POLL_THREAD_NAME: &str = "os_event_watcher";
#[cfg(target_os = "windows")]
const POLL_THREAD_NAME: &str = "os_event_watcher_win";

#[cfg(any(target_os = "macos", target_os = "windows"))]
fn start_polling(app: AppHandle) {
    thread::Builder::new()
        .name(POLL_THREAD_NAME.into())
        .spawn(move || polling_loop(app))
        .unwrap_or_else(|e| panic!("failed to spawn {POLL_THREAD_NAME} thread: {e}"));
}

/// Starts the OS event polling loop as a background thread.
/// Called once from Tauri `setup`.
pub fn start(app: &AppHandle) {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    start_polling(app.clone());

    #[cfg(target_os = "macos")]
    macos::start_lock_probe(app);

    #[cfg(target_os = "windows")]
    windows::start_lock_probe(app);

    #[cfg(target_os = "windows")]
    windows::start_presentation_probe(app);

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        // Unsupported platform: emit one idle-source-error tick so the webview
        // knows the source is in error state (degraded recovery).
        let app = app.clone();
        std::thread::spawn(move || {
            // Emit a single error indicator and then exit — no panic.
            let _ = emit_os_event(
                &app,
                OsEventPayload {
                    event_name: "os_idle_tick".into(),
                    ts: epoch_ms(),
                    data: OsEventData::default(),
                },
            );
        });
    }
}

// ─── Tests ───────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    // ── existing contract tests (must stay green) ────────────────────────────

    #[test]
    fn channel_name_is_stable() {
        assert_eq!(OS_EVENT_CHANNEL, "os_event");
    }

    #[test]
    fn data_skips_none_fields() {
        let v = serde_json::to_value(OsEventData::default()).unwrap();
        assert_eq!(v, json!({}));
    }

    #[test]
    fn payload_shape_matches_ipc_contract() {
        let payload = OsEventPayload {
            event_name: "os_idle_tick".into(),
            ts: 123,
            data: OsEventData {
                os_idle_ms: Some(5000),
                ..Default::default()
            },
        };
        let v = serde_json::to_value(payload).unwrap();
        assert_eq!(
            v,
            json!({ "event_name": "os_idle_tick", "ts": 123, "data": { "os_idle_ms": 5000 } })
        );
    }

    #[test]
    fn payload_carries_presenting() {
        let payload = OsEventPayload {
            event_name: "os_presentation_mode".into(),
            ts: 123,
            data: OsEventData {
                presenting: Some(true),
                ..Default::default()
            },
        };
        let v = serde_json::to_value(payload).unwrap();
        assert_eq!(
            v,
            json!({ "event_name": "os_presentation_mode", "ts": 123, "data": { "presenting": true } })
        );
    }

    #[test]
    fn data_serialises_fullscreen_and_omits_none() {
        let omitted = serde_json::to_value(OsEventData {
            frontmost_app: Some("Safari".into()),
            ..Default::default()
        })
        .unwrap();
        assert_eq!(omitted, json!({ "frontmost_app": "Safari" }));

        let on = serde_json::to_value(OsEventData {
            fullscreen: Some(true),
            ..Default::default()
        })
        .unwrap();
        assert_eq!(on, json!({ "fullscreen": true }));

        let off = serde_json::to_value(OsEventData {
            fullscreen: Some(false),
            ..Default::default()
        })
        .unwrap();
        assert_eq!(off, json!({ "fullscreen": false }));
    }

    #[test]
    fn data_carries_frontmost_fields() {
        let v = serde_json::to_value(OsEventData {
            os_idle_ms: Some(0),
            frontmost_app: Some("Safari".into()),
            frontmost_title: Some("Start Page".into()),
            ..Default::default()
        })
        .unwrap();
        assert_eq!(
            v,
            json!({
                "os_idle_ms": 0,
                "frontmost_app": "Safari",
                "frontmost_title": "Start Page",
            })
        );
    }

    // ── sanitise_window_title ───────────────────────────────────────────────

    #[test]
    fn sanitise_window_title_trims_and_preserves() {
        assert_eq!(
            sanitise_window_title("  My Document.pdf  "),
            Some("My Document.pdf".into())
        );
    }

    #[test]
    fn sanitise_window_title_empty_returns_none() {
        assert_eq!(sanitise_window_title(""), None);
    }

    // ── epoch_ms sanity ──────────────────────────────────────────────────────

    #[test]
    fn epoch_ms_is_positive() {
        assert!(epoch_ms() > 0);
    }

    #[test]
    fn epoch_ms_is_reasonable_year() {
        // Must be after 2024-01-01 epoch ms = 1_704_067_200_000
        assert!(epoch_ms() > 1_704_067_200_000);
    }

    // ── WindowAtPoint serialisation ──────────────────────────────────────────

    #[test]
    fn window_at_point_serialises_camel_case() {
        let w = WindowAtPoint {
            x: 100.0,
            y: 200.0,
            width: 800.0,
            height: 600.0,
            name: Some("Start Page".into()),
            owner_name: Some("Safari".into()),
            pid: 4321,
            window_number: 8765,
            own_label: Some("threads".into()),
        };
        let v = serde_json::to_value(&w).unwrap();
        assert_eq!(v["x"], 100.0);
        assert_eq!(v["y"], 200.0);
        assert_eq!(v["width"], 800.0);
        assert_eq!(v["height"], 600.0);
        assert_eq!(v["name"], "Start Page");
        assert_eq!(v["ownerName"], "Safari");
        assert_eq!(v["pid"], 4321);
        assert_eq!(v["windowNumber"], 8765);
        assert_eq!(v["ownLabel"], "threads");
    }

    #[test]
    fn window_at_point_serialises_null_name() {
        let w = WindowAtPoint {
            x: 0.0,
            y: 0.0,
            width: 10.0,
            height: 10.0,
            name: None,
            owner_name: None,
            pid: 1,
            window_number: 42,
            own_label: None,
        };
        let v = serde_json::to_value(&w).unwrap();
        assert!(v["name"].is_null());
        assert!(v["ownerName"].is_null());
        assert!(v["ownLabel"].is_null());
        assert_eq!(v["windowNumber"], 42);
    }
}
