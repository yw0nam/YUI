//! Screen-source enumeration and capture (native half).
//!
//! # Responsibilities
//! - `list_screen_sources` command: enumerate displays via `xcap::Monitor::all()`.
//! - `capture_screen` command: async; runs the blocking display grab + encode off
//!   the main thread via `spawn_blocking` so the UI never freezes per capture.
//! - Resize and JPEG encode run in `crate::image_encode`.

use crate::excluded_apps::ExcludedAppsPolicy;
use crate::image_encode::encode_capture;
use serde::{Deserialize, Serialize};
use tauri::command;
use xcap::image::{ImageBuffer, Rgba};

#[cfg(target_os = "macos")]
use core_graphics::access::ScreenCaptureAccess;

#[cfg(target_os = "macos")]
mod macos;

#[cfg(target_os = "windows")]
mod windows;

// ─── Serialisable DTOs ────────────────────────────────────────────────────────

/// One available display source returned to the webview.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenSourceDto {
    /// Enumeration index (0-based, matches `capture_screen` `index` param).
    pub index: u32,
    /// Platform display name (may be `None`).
    pub name: Option<String>,
    /// Physical pixel width.
    pub width: u32,
    /// Physical pixel height.
    pub height: u32,
    /// Whether this is the primary display.
    pub is_primary: bool,
}

/// Captured JPEG image returned to the webview as a data URL.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureDto {
    /// `data:image/jpeg;base64,<...>` string.
    pub data_url: String,
}

/// Captured front-window JPEG with the app it came from and its optional title.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WindowCaptureDto {
    pub data_url: String,
    pub app: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
}

fn build_screen_source<E: std::fmt::Display>(
    index: u32,
    name: Result<String, E>,
    width: Result<u32, E>,
    height: Result<u32, E>,
    is_primary: Result<bool, E>,
) -> ScreenSourceDto {
    if name.is_err() || width.is_err() || height.is_err() || is_primary.is_err() {
        log::warn!("monitor_metadata_unavailable index={index}");
    }

    ScreenSourceDto {
        index,
        name: name.ok(),
        width: width.unwrap_or(0),
        height: height.unwrap_or(0),
        is_primary: is_primary.unwrap_or(false),
    }
}

// ─── Pure capture guards ──────────────────────────────────────────────────────

/// The first trimmed non-empty name of the app's owner and executable names.
#[cfg_attr(not(any(target_os = "macos", target_os = "windows")), allow(dead_code))]
fn first_non_empty_name(owner: Option<&str>, executable: Option<&str>) -> Option<String> {
    [owner, executable]
        .into_iter()
        .flatten()
        .map(str::trim)
        .find(|name| !name.is_empty())
        .map(str::to_string)
}

/// Refuses a monitor capture while the front window belongs to an excluded app.
fn front_monitor_gate(
    policy: &ExcludedAppsPolicy,
    front: Option<&crate::os_event_watcher::FrontWindowTarget>,
) -> Result<(), String> {
    if !policy.is_configured() {
        return Err("capture_policy_unavailable".into());
    }
    if let Some(target) = front {
        policy
            .check_candidates(&[
                target.owner_name.as_deref(),
                target.executable_name.as_deref(),
            ])
            .map_err(str::to_string)?;
    }
    Ok(())
}

/// Confirms the captured window is still the same allowed front window.
#[cfg_attr(not(any(target_os = "macos", target_os = "windows")), allow(dead_code))]
fn revalidate_front_window(
    policy: &ExcludedAppsPolicy,
    before: &crate::os_event_watcher::FrontWindowTarget,
    after: Option<&crate::os_event_watcher::FrontWindowTarget>,
) -> Result<String, String> {
    let after = after.ok_or_else(|| "no_user_window".to_string())?;
    if (after.pid, after.window_number) != (before.pid, before.window_number) {
        return Err("window_capture_failed".into());
    }
    policy
        .check_candidates(&[
            after.owner_name.as_deref(),
            after.executable_name.as_deref(),
        ])
        .map_err(str::to_string)?;
    first_non_empty_name(
        after.owner_name.as_deref(),
        after.executable_name.as_deref(),
    )
    .ok_or_else(|| "app_excluded".to_string())
}

/// Crops the visible frame out of a window's plain rect when the frame is smaller.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub(crate) fn visible_crop_rect(
    rc_win: (i32, i32, i32, i32),
    ext: (i32, i32, i32, i32),
) -> Option<(u32, u32, u32, u32)> {
    if ext.0 >= rc_win.0
        && ext.1 >= rc_win.1
        && ext.2 <= rc_win.2
        && ext.3 <= rc_win.3
        && ext != rc_win
        && ext.2 > ext.0
        && ext.3 > ext.1
    {
        Some((
            (ext.0 - rc_win.0) as u32,
            (ext.1 - rc_win.1) as u32,
            (ext.2 - ext.0) as u32,
            (ext.3 - ext.1) as u32,
        ))
    } else {
        None
    }
}

/// True when every BGRA pixel's RGB bytes are zero.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub(crate) fn is_all_black_bgra(bytes: &[u8]) -> bool {
    bytes
        .as_chunks::<4>()
        .0
        .iter()
        .all(|&[b, g, r, _]| b == 0 && g == 0 && r == 0)
}

// ─── Screen Recording permission ───────────────────────────────────────────────

/// `granted`/`denied` from the macOS preflight; `unknown` where no preflight API exists.
fn permission_of(preflight: Option<bool>) -> &'static str {
    match preflight {
        Some(true) => "granted",
        Some(false) => "denied",
        None => "unknown",
    }
}

#[cfg(target_os = "macos")]
pub(crate) fn screen_capture_preflight() -> Option<bool> {
    Some(ScreenCaptureAccess.preflight())
}

#[cfg(not(target_os = "macos"))]
fn screen_capture_preflight() -> Option<bool> {
    None
}

/// The Screen Recording permission state, so the backend asks before wasting a capture.
#[command]
pub fn screen_recording_permission() -> &'static str {
    permission_of(screen_capture_preflight())
}

/// True when this platform and OS version can capture the front window.
#[command]
pub fn front_window_capture_supported() -> bool {
    #[cfg(target_os = "macos")]
    {
        macos::capture_supported()
    }
    #[cfg(target_os = "windows")]
    {
        true
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        false
    }
}

/// The IPC token the webview matches exactly when a capture is refused.
const SCREEN_RECORDING_DENIED: &str = "screen_recording_denied";

/// Refuses a capture when macOS reports the Screen Recording permission is off.
fn capture_gate(preflight: Option<bool>) -> Result<(), String> {
    match preflight {
        Some(false) => {
            log::warn!("screen_capture_blocked permission=denied");
            Err(SCREEN_RECORDING_DENIED.to_string())
        }
        Some(true) | None => Ok(()),
    }
}

// ─── Tauri commands ───────────────────────────────────────────────────────────

/// Logs a finished capture with the monitor id xcap reports and the captured size.
fn log_screen_captured(monitor: &xcap::Monitor, raw: &ImageBuffer<Rgba<u8>, Vec<u8>>) {
    log::debug!(
        "{}",
        screen_captured_line(monitor.id().ok(), raw.width(), raw.height())
    );
}

fn screen_captured_line(monitor_id: Option<u32>, width: u32, height: u32) -> String {
    let monitor = monitor_id.map_or_else(|| "unknown".to_string(), |id| id.to_string());
    format!("screen_captured monitor={monitor} width={width} height={height}")
}

/// Return info for all available displays.
///
/// The enumeration order is stable within a single process lifetime and is used
/// as the `index` passed to `capture_screen`.
#[command]
pub fn list_screen_sources() -> Result<Vec<ScreenSourceDto>, String> {
    let monitors = xcap::Monitor::all().map_err(|e| {
        log::error!("monitor_enumeration_failed error={e}");
        e.to_string()
    })?;
    Ok(monitors
        .into_iter()
        .enumerate()
        .map(|(i, m)| {
            build_screen_source(i as u32, m.name(), m.width(), m.height(), m.is_primary())
        })
        .collect())
}

/// Capture display at `index` and return a JPEG data URL with long edge ≤ `max_edge`.
///
/// Runs the blocking grab + encode off the main thread so the UI never freezes.
/// `max_edge == 0` skips resize entirely.
#[command]
pub async fn capture_screen(
    index: u32,
    max_edge: u32,
    excluded: tauri::State<'_, std::sync::Arc<ExcludedAppsPolicy>>,
) -> Result<CaptureDto, String> {
    let excluded = excluded.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        capture_gate(screen_capture_preflight())?;
        front_monitor_gate(
            &excluded,
            crate::os_event_watcher::frontmost_window_target().as_ref(),
        )?;
        let monitors = xcap::Monitor::all().map_err(|e| {
            log::error!("monitor_enumeration_failed error={e}");
            e.to_string()
        })?;
        let monitor = monitors
            .into_iter()
            .nth(index as usize)
            .ok_or_else(|| format!("monitor index {index} out of range"))?;

        let raw: ImageBuffer<Rgba<u8>, Vec<u8>> = monitor.capture_image().map_err(|e| {
            log::error!("screen_capture_failed monitor={index} error={e}");
            e.to_string()
        })?;
        log_screen_captured(&monitor, &raw);
        front_monitor_gate(
            &excluded,
            crate::os_event_watcher::frontmost_window_target().as_ref(),
        )?;

        encode_capture(raw, max_edge).map(|data_url| CaptureDto { data_url })
    })
    .await
    .map_err(|e| {
        log::error!("capture_screen_join_failed error={e}");
        e.to_string()
    })?
}

/// Capture the display containing a logical desktop point off the main thread.
#[command]
pub async fn capture_screen_at(
    x: i32,
    y: i32,
    max_edge: u32,
    excluded: tauri::State<'_, std::sync::Arc<ExcludedAppsPolicy>>,
) -> Result<CaptureDto, String> {
    let excluded = excluded.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        capture_gate(screen_capture_preflight())?;
        front_monitor_gate(
            &excluded,
            crate::os_event_watcher::frontmost_window_target().as_ref(),
        )?;
        let monitor = xcap::Monitor::from_point(x, y).map_err(|e| {
            log::error!("monitor_lookup_failed x={x} y={y} error={e}");
            e.to_string()
        })?;
        let raw = monitor.capture_image().map_err(|e| {
            log::error!("screen_capture_failed x={x} y={y} error={e}");
            e.to_string()
        })?;
        log_screen_captured(&monitor, &raw);
        front_monitor_gate(
            &excluded,
            crate::os_event_watcher::frontmost_window_target().as_ref(),
        )?;
        encode_capture(raw, max_edge).map(|data_url| CaptureDto { data_url })
    })
    .await
    .map_err(|e| {
        log::error!("capture_screen_join_failed error={e}");
        e.to_string()
    })?
}

/// Capture the frontmost user window as a JPEG data URL with its app and title.
#[command]
pub async fn capture_front_window(
    max_edge: u32,
    excluded: tauri::State<'_, std::sync::Arc<ExcludedAppsPolicy>>,
) -> Result<WindowCaptureDto, String> {
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = (max_edge, excluded);
        Err("unsupported_platform".into())
    }
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
        capture_gate(screen_capture_preflight())?;
        let excluded = excluded.inner().clone();
        if !excluded.is_configured() {
            return Err("capture_policy_unavailable".into());
        }
        let target = crate::os_event_watcher::frontmost_window_target()
            .ok_or_else(|| "no_user_window".to_string())?;
        excluded
            .check_candidates(&[
                target.owner_name.as_deref(),
                target.executable_name.as_deref(),
            ])
            .map_err(str::to_string)?;

        #[cfg(target_os = "windows")]
        let permit = acquire_window_capture_permit().await?;

        let blocked_target = target.clone();
        let handle = tauri::async_runtime::spawn_blocking(move || {
            #[cfg(target_os = "windows")]
            let _permit = permit;
            let raw = platform_capture_window(&blocked_target)?;
            let after = crate::os_event_watcher::frontmost_window_target();
            let app = revalidate_front_window(&excluded, &blocked_target, after.as_ref())?;
            let title = crate::activity_record::cap_text(
                after
                    .and_then(|w| w.title)
                    .and_then(|t| crate::os_event_watcher::sanitise_window_title(&t)),
            );
            let data_url = encode_capture(raw, max_edge)?;
            Ok(WindowCaptureDto {
                data_url,
                app,
                title,
            })
        });
        #[cfg(target_os = "windows")]
        let joined = tokio::time::timeout(std::time::Duration::from_secs(5), handle)
            .await
            .map_err(|_| "window_capture_failed".to_string())?;
        #[cfg(not(target_os = "windows"))]
        let joined = handle.await;
        joined.map_err(|e| {
            log::error!("capture_front_window_join_failed error={e}");
            e.to_string()
        })?
    }
}

/// Bounds concurrent `PrintWindow` calls; a hung window keeps its slot until it returns.
#[cfg(target_os = "windows")]
async fn acquire_window_capture_permit() -> Result<tokio::sync::SemaphorePermit<'static>, String> {
    static WINDOW_CAPTURE_SLOTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);
    tokio::time::timeout(
        std::time::Duration::from_secs(5),
        WINDOW_CAPTURE_SLOTS.acquire(),
    )
    .await
    .map_err(|_| "window_capture_failed".to_string())?
    .map_err(|_| "window_capture_failed".to_string())
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
fn platform_capture_window(
    target: &crate::os_event_watcher::FrontWindowTarget,
) -> Result<ImageBuffer<Rgba<u8>, Vec<u8>>, String> {
    #[cfg(target_os = "macos")]
    {
        macos::capture_window(target)
    }
    #[cfg(target_os = "windows")]
    {
        windows::capture_window(target)
    }
}

// ─── Tests ────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use crate::os_event_watcher::FrontWindowTarget;

    fn target(
        pid: i32,
        window_number: u32,
        owner: Option<&str>,
        executable: Option<&str>,
    ) -> FrontWindowTarget {
        FrontWindowTarget {
            pid,
            window_number,
            owner_name: owner.map(str::to_string),
            executable_name: executable.map(str::to_string),
            title: None,
        }
    }

    // ── screen_captured_line ──

    #[test]
    fn screen_captured_line_names_the_monitor_id_or_unknown() {
        assert_eq!(
            screen_captured_line(Some(69732928), 3024, 1964),
            "screen_captured monitor=69732928 width=3024 height=1964"
        );
        assert_eq!(
            screen_captured_line(None, 800, 600),
            "screen_captured monitor=unknown width=800 height=600"
        );
    }

    // ── build_screen_source ──

    #[test]
    fn build_screen_source_preserves_available_metadata() {
        let dto = build_screen_source(
            3,
            Result::<_, &str>::Ok("Studio Display".to_string()),
            Result::<_, &str>::Ok(5120),
            Result::<_, &str>::Ok(2880),
            Result::<_, &str>::Ok(true),
        );

        assert_eq!(dto.index, 3);
        assert_eq!(dto.name.as_deref(), Some("Studio Display"));
        assert_eq!(dto.width, 5120);
        assert_eq!(dto.height, 2880);
        assert!(dto.is_primary);
    }

    #[test]
    fn build_screen_source_preserves_index_with_unavailable_metadata() {
        let dto =
            build_screen_source::<&str>(4, Err("boom"), Err("boom"), Err("boom"), Err("boom"));

        assert_eq!(dto.index, 4);
        assert_eq!(dto.name, None);
        assert_eq!(dto.width, 0);
        assert_eq!(dto.height, 0);
        assert!(!dto.is_primary);
    }

    // ── CaptureDto serialisation ──────────────────────────────────────────────

    #[test]
    fn capture_dto_serialises_camel_case() {
        let dto = CaptureDto {
            data_url: "data:image/png;base64,abc".to_string(),
        };
        let v = serde_json::to_value(&dto).unwrap();
        assert_eq!(v["dataUrl"], "data:image/png;base64,abc");
    }

    // ── WindowCaptureDto serialisation ────────────────────────────────────────

    #[test]
    fn window_capture_dto_serialises_camel_case_and_omits_an_absent_title() {
        let with_title = WindowCaptureDto {
            data_url: "data:image/jpeg;base64,abc".to_string(),
            app: "Safari".to_string(),
            title: Some("Start Page".to_string()),
        };
        let v = serde_json::to_value(&with_title).unwrap();
        assert_eq!(v["dataUrl"], "data:image/jpeg;base64,abc");
        assert_eq!(v["app"], "Safari");
        assert_eq!(v["title"], "Start Page");

        let without_title = WindowCaptureDto {
            data_url: "data:image/jpeg;base64,abc".to_string(),
            app: "Safari".to_string(),
            title: None,
        };
        let v = serde_json::to_value(&without_title).unwrap();
        assert!(v.get("title").is_none());
    }

    // ── first_non_empty_name ─────────────────────────────────────────────────

    #[test]
    fn first_non_empty_name_trims_and_falls_back_to_the_executable() {
        assert_eq!(
            first_non_empty_name(Some("  Safari  "), Some("Safari")),
            Some("Safari".to_string())
        );
        assert_eq!(
            first_non_empty_name(Some("   "), Some("  Safari  ")),
            Some("Safari".to_string())
        );
        assert_eq!(first_non_empty_name(Some("  "), None), None);
    }

    // ── front_monitor_gate ───────────────────────────────────────────────────

    #[test]
    fn front_monitor_gate_fails_closed_while_unconfigured() {
        let policy = ExcludedAppsPolicy::default();
        assert_eq!(
            front_monitor_gate(&policy, Some(&target(1, 10, Some("Safari"), None))),
            Err("capture_policy_unavailable".to_string())
        );
        assert_eq!(
            front_monitor_gate(&policy, None),
            Err("capture_policy_unavailable".to_string())
        );
    }

    #[test]
    fn front_monitor_gate_blocks_an_excluded_front_app() {
        let policy = ExcludedAppsPolicy::default();
        policy.sync(&["Blender".into()]);
        assert_eq!(
            front_monitor_gate(
                &policy,
                Some(&target(1, 10, Some("Blender"), Some("blender")))
            ),
            Err("app_excluded".to_string())
        );
    }

    #[test]
    fn front_monitor_gate_allows_an_unlisted_front_app_and_an_empty_desktop() {
        let policy = ExcludedAppsPolicy::default();
        policy.sync(&["Blender".into()]);
        assert_eq!(
            front_monitor_gate(
                &policy,
                Some(&target(1, 10, Some("Safari"), Some("Safari")))
            ),
            Ok(())
        );
        assert_eq!(front_monitor_gate(&policy, None), Ok(()));
    }

    // ── revalidate_front_window ──────────────────────────────────────────────

    #[test]
    fn revalidate_front_window_rejects_a_desktop_with_no_front_window() {
        let policy = ExcludedAppsPolicy::default();
        policy.sync(&["Blender".into()]);
        let before = target(1, 10, Some("Safari"), None);
        assert_eq!(
            revalidate_front_window(&policy, &before, None),
            Err("no_user_window".to_string())
        );
    }

    #[test]
    fn revalidate_front_window_rejects_a_target_switch_mid_grab() {
        let policy = ExcludedAppsPolicy::default();
        policy.sync(&["Blender".into()]);
        let before = target(1, 10, Some("Safari"), None);
        let cases = [
            target(2, 10, Some("Safari"), None),
            target(1, 11, Some("Safari"), None),
        ];
        for after in &cases {
            assert_eq!(
                revalidate_front_window(&policy, &before, Some(after)),
                Err("window_capture_failed".to_string()),
                "after: {after:?}"
            );
        }
    }

    #[test]
    fn revalidate_front_window_rejects_an_app_excluded_mid_grab() {
        let policy = ExcludedAppsPolicy::default();
        policy.sync(&["Blender".into()]);
        let before = target(1, 10, Some("Safari"), None);
        let after = target(1, 10, Some("Blender"), None);
        assert_eq!(
            revalidate_front_window(&policy, &before, Some(&after)),
            Err("app_excluded".to_string())
        );
    }

    #[test]
    fn revalidate_front_window_returns_the_trimmed_app_name() {
        let policy = ExcludedAppsPolicy::default();
        policy.sync(&["Blender".into()]);
        let before = target(1, 10, Some("Safari"), None);
        let after = target(1, 10, Some("  Safari  "), Some("Safari"));
        assert_eq!(
            revalidate_front_window(&policy, &before, Some(&after)),
            Ok("Safari".to_string())
        );
    }

    // ── visible_crop_rect ────────────────────────────────────────────────────

    #[test]
    fn visible_crop_rect_crops_windows_invisible_borders() {
        // Windows 10/11: the window rect carries invisible side and bottom borders.
        let rc_win = (100, 100, 800, 600);
        let ext = (107, 100, 793, 593);
        assert_eq!(visible_crop_rect(rc_win, ext), Some((7, 0, 686, 493)));
    }

    #[test]
    fn visible_crop_rect_returns_none_for_equal_or_unusable_rects() {
        let rc_win = (100, 100, 800, 600);
        let cases = [
            ((100, 100, 800, 600), "equal rects"),
            ((95, 100, 793, 593), "left out of bounds"),
            ((107, 100, 807, 593), "right out of bounds"),
            ((107, 100, 107, 593), "zero width"),
            ((107, 100, 793, 100), "zero height"),
        ];
        for (ext, label) in cases {
            assert_eq!(visible_crop_rect(rc_win, ext), None, "{label}: {ext:?}");
        }
    }

    // ── is_all_black_bgra ────────────────────────────────────────────────────

    #[test]
    fn is_all_black_bgra_ignores_alpha_and_detects_any_rgb() {
        assert!(is_all_black_bgra(&[0, 0, 0, 255, 0, 0, 0, 0]));
        assert!(!is_all_black_bgra(&[0, 0, 0, 255, 0, 0, 1, 255]));
    }

    // ── ScreenSourceDto serialisation ─────────────────────────────────────────

    #[test]
    fn screen_source_dto_serialises_camel_case() {
        let dto = ScreenSourceDto {
            index: 0,
            name: Some("Built-in Retina Display".to_string()),
            width: 2560,
            height: 1600,
            is_primary: true,
        };
        let v = serde_json::to_value(&dto).unwrap();
        assert_eq!(v["index"], 0);
        assert_eq!(v["name"], "Built-in Retina Display");
        assert_eq!(v["width"], 2560);
        assert_eq!(v["height"], 1600);
        assert_eq!(v["isPrimary"], true);
    }

    // ── screen_recording_permission ──────────────────────────────────────────

    #[test]
    fn screen_recording_permission_maps_preflight_to_the_webview_states() {
        assert_eq!(permission_of(Some(true)), "granted");
        assert_eq!(permission_of(Some(false)), "denied");
        // The off-macOS branch feeds None — no preflight API exists there to ask.
        assert_eq!(permission_of(None), "unknown");
    }

    #[cfg(not(target_os = "macos"))]
    #[test]
    fn screen_capture_preflight_is_none_off_macos() {
        assert_eq!(screen_capture_preflight(), None);
        assert_eq!(screen_recording_permission(), "unknown");
    }

    // ── capture_gate ─────────────────────────────────────────────────────────

    #[test]
    fn capture_gate_refuses_without_the_screen_recording_permission() {
        assert_eq!(
            capture_gate(Some(false)),
            Err("screen_recording_denied".to_string())
        );
        assert_eq!(capture_gate(Some(true)), Ok(()));
        // Off macOS there is no preflight API to ask, so capture proceeds.
        assert_eq!(capture_gate(None), Ok(()));
    }
}
