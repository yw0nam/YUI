//! Another app's window as a push target: the verdict on it and its sideways move.

use tauri::command;

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "windows")]
pub(crate) mod windows;

/// A foreign window named by its process and window number.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Target {
    pub pid: i32,
    pub window_number: u32,
}

/// The check's answer for a foreign window.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Verdict {
    Movable,
    InUse,
    Fixed,
}

impl Verdict {
    fn as_str(self) -> &'static str {
        match self {
            Verdict::Movable => "movable",
            Verdict::InUse => "in_use",
            Verdict::Fixed => "fixed",
        }
    }
}

/// The facts read about a foreign window before it is chosen for a push.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub(crate) struct WindowFacts {
    /// The window the user has in front, by the platform's own rule.
    pub front: Option<Target>,
    /// The target is the main or owner window of the window in front (its sheet, dialog or floating child).
    pub front_parent: bool,
    /// No accessibility element (macOS) or window (Windows) matches the identity.
    pub no_element: bool,
    /// macOS: a subrole other than `AXStandardWindow` (dialog, panel, picture in picture).
    pub not_standard_window: bool,
    pub minimized: bool,
    /// macOS: `AXFullScreen`, or covering its display.
    pub fullscreen: bool,
    /// macOS: `kAXPositionAttribute` is not settable.
    pub position_not_settable: bool,
    /// Windows: the window's thread does not answer.
    pub hung: bool,
    /// Windows: the window is maximised.
    pub maximized: bool,
    /// Windows: the app runs at a higher integrity level than YUI, or cannot be asked.
    pub higher_integrity: bool,
}

/// The verdict for `target` from the facts read about it.
pub(crate) fn verdict(target: Target, facts: &WindowFacts) -> Verdict {
    if facts.front == Some(target) || facts.front_parent {
        return Verdict::InUse;
    }
    let fixed = facts.no_element
        || facts.not_standard_window
        || facts.minimized
        || facts.fullscreen
        || facts.position_not_settable
        || facts.hung
        || facts.maximized
        || facts.higher_integrity;
    if fixed {
        Verdict::Fixed
    } else {
        Verdict::Movable
    }
}

/// Tolerance in points past either end of a step's expected x range.
const STEP_X_TOLERANCE_PT: f64 = 4.0;

/// Whether the window's x read now lies between `from_x` and `x` within the step tolerance.
pub(crate) fn x_in_step(from_x: f64, x: f64, now_x: f64) -> bool {
    let (low, high) = if from_x <= x {
        (from_x, x)
    } else {
        (x, from_x)
    };
    now_x >= low - STEP_X_TOLERANCE_PT && now_x <= high + STEP_X_TOLERANCE_PT
}

/// Whether a Windows window is not a standard window: owned, a `#32770` dialog, or topmost.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub(crate) fn windows_not_standard(owned: bool, class: Option<&str>, topmost: bool) -> bool {
    owned || class == Some("#32770") || topmost
}

/// Whether `pid` belongs to another process, which YUI may read or move.
fn foreign_pid(pid: i32) -> bool {
    pid > 0 && pid != std::process::id() as i32
}

/// The check for a foreign window, refusing YUI's own process.
pub(crate) fn check_target(pid: i32, window_number: u32) -> Verdict {
    if !foreign_pid(pid) {
        return Verdict::Fixed;
    }
    #[cfg(target_os = "macos")]
    {
        macos::check(pid, window_number)
    }
    #[cfg(target_os = "windows")]
    {
        windows::check(pid, window_number)
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = (pid, window_number);
        Verdict::Fixed
    }
}

/// The sideways move for a foreign window, refusing YUI's own process.
pub(crate) fn move_target(pid: i32, window_number: u32, from_x: f64, x: f64) -> Result<(), String> {
    if !foreign_pid(pid) {
        return Err("refusing to move a YUI window".into());
    }
    #[cfg(target_os = "macos")]
    {
        macos::move_window(pid, window_number, from_x, x)
    }
    #[cfg(target_os = "windows")]
    {
        windows::move_window(pid, window_number, from_x, x)
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = (window_number, from_x, x);
        Err("moving another app's window is unsupported on this platform".into())
    }
}

/// The permission to move another app's window: macOS asks, every other platform needs none.
fn permission() -> &'static str {
    #[cfg(target_os = "macos")]
    {
        macos::permission()
    }
    #[cfg(not(target_os = "macos"))]
    {
        "not_needed"
    }
}

/// Shows the OS permission prompt, where asking is needed.
fn request_permission() {
    #[cfg(target_os = "macos")]
    {
        macos::request_permission();
    }
}

/// The verdict on a foreign window: `movable`, `in_use` or `fixed`.
#[command]
pub async fn foreign_window_check(pid: i32, window_number: u32) -> &'static str {
    tauri::async_runtime::spawn_blocking(move || check_target(pid, window_number))
        .await
        .map(Verdict::as_str)
        .unwrap_or("fixed")
}

/// Moves a foreign window sideways to `x` screen points from the last read `from_x`; a busy app's skipped step is still `Ok(())`.
#[command]
pub async fn move_foreign_window(
    pid: i32,
    window_number: u32,
    from_x: f64,
    x: f64,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || move_target(pid, window_number, from_x, x))
        .await
        .map_err(|e| e.to_string())?
}

/// `granted`, `denied` or `not_needed`: the OS permission to move another app's window.
#[command]
pub async fn window_move_permission() -> &'static str {
    tauri::async_runtime::spawn_blocking(permission)
        .await
        .unwrap_or("denied")
}

/// Asks macOS for the Accessibility permission with its system prompt.
#[command]
pub async fn request_window_move_permission() {
    let _ = tauri::async_runtime::spawn_blocking(request_permission).await;
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::os_event_watcher::{first_user_window, WindowAtPoint};

    fn target(pid: i32, window_number: u32) -> Target {
        Target { pid, window_number }
    }

    fn window(pid: i32, window_number: u32) -> WindowAtPoint {
        WindowAtPoint {
            x: 0.0,
            y: 0.0,
            width: 100.0,
            height: 100.0,
            name: Some("Window".into()),
            owner_name: Some("App".into()),
            pid,
            window_number,
            own_label: None,
        }
    }

    #[test]
    fn verdict_follows_the_window_in_front_and_each_fixed_reason() {
        let front = Some(target(20, 101));
        let under_helper = first_user_window(
            vec![window(30, 900), window(20, 101), window(20, 102)],
            |pid| match pid {
                30 => Some("WindowManager".into()),
                20 => Some("Safari".into()),
                _ => None,
            },
        )
        .map(|w| target(w.pid, w.window_number));

        let in_use = WindowFacts {
            front,
            ..Default::default()
        };
        let cases: [(&str, Target, WindowFacts, Verdict); 13] = [
            ("in use", target(20, 101), in_use, Verdict::InUse),
            (
                "the window under its own dialog is in use",
                target(20, 102),
                WindowFacts {
                    front: Some(target(20, 101)),
                    front_parent: true,
                    ..Default::default()
                },
                Verdict::InUse,
            ),
            (
                "topmost window of the front app under a system helper",
                target(20, 101),
                WindowFacts {
                    front: under_helper,
                    ..Default::default()
                },
                Verdict::InUse,
            ),
            (
                "another window of the same app",
                target(20, 102),
                WindowFacts {
                    front: under_helper,
                    ..Default::default()
                },
                Verdict::Movable,
            ),
            ("movable", target(20, 102), in_use, Verdict::Movable),
            (
                "no element for the window number",
                target(20, 102),
                WindowFacts {
                    front,
                    no_element: true,
                    ..Default::default()
                },
                Verdict::Fixed,
            ),
            (
                "subrole other than a standard window",
                target(20, 102),
                WindowFacts {
                    front,
                    not_standard_window: true,
                    ..Default::default()
                },
                Verdict::Fixed,
            ),
            (
                "minimised",
                target(20, 102),
                WindowFacts {
                    front,
                    minimized: true,
                    ..Default::default()
                },
                Verdict::Fixed,
            ),
            (
                "fullscreen",
                target(20, 102),
                WindowFacts {
                    front,
                    fullscreen: true,
                    ..Default::default()
                },
                Verdict::Fixed,
            ),
            (
                "position not settable",
                target(20, 102),
                WindowFacts {
                    front,
                    position_not_settable: true,
                    ..Default::default()
                },
                Verdict::Fixed,
            ),
            (
                "hung",
                target(20, 102),
                WindowFacts {
                    front,
                    hung: true,
                    ..Default::default()
                },
                Verdict::Fixed,
            ),
            (
                "maximised",
                target(20, 102),
                WindowFacts {
                    front,
                    maximized: true,
                    ..Default::default()
                },
                Verdict::Fixed,
            ),
            (
                "higher integrity or cannot be asked",
                target(20, 102),
                WindowFacts {
                    front,
                    higher_integrity: true,
                    ..Default::default()
                },
                Verdict::Fixed,
            ),
        ];

        for (name, target, facts, expected) in cases {
            assert_eq!(verdict(target, &facts), expected, "{name}");
        }
    }

    #[test]
    fn a_step_x_lies_between_the_last_read_and_the_goal_within_tolerance() {
        let cases: [(&str, f64, f64, f64, bool); 11] = [
            ("at the start", 100.0, 120.0, 100.0, true),
            ("half way", 100.0, 120.0, 110.0, true),
            ("at the goal", 100.0, 120.0, 120.0, true),
            ("4 pt outside", 100.0, 120.0, 96.0, true),
            ("moved back by a hand", 100.0, 120.0, 90.0, false),
            ("the seam", 1695.0, 1710.0, 840.0, false),
            ("left: at the start", 120.0, 100.0, 120.0, true),
            ("left: half way", 120.0, 100.0, 110.0, true),
            ("left: at the goal", 120.0, 100.0, 100.0, true),
            ("left: 4 pt outside", 120.0, 100.0, 124.0, true),
            ("left: moved back by a hand", 120.0, 100.0, 130.0, false),
        ];
        for (name, from_x, x, now_x, expected) in cases {
            assert_eq!(x_in_step(from_x, x, now_x), expected, "{name}");
        }
    }

    #[test]
    fn yui_own_process_is_refused_by_check_and_move() {
        let own_pid = std::process::id() as i32;
        assert_eq!(check_target(own_pid, 1), Verdict::Fixed);
        assert_eq!(
            move_target(own_pid, 1, 0.0, 10.0),
            Err("refusing to move a YUI window".to_string())
        );
    }

    #[test]
    fn windows_non_standard_covers_owned_dialogs_and_topmost_windows() {
        let cases: [(&str, bool, Option<&str>, bool, bool); 5] = [
            (
                "a standard unowned window",
                false,
                Some("Chrome_WidgetWin_1"),
                false,
                false,
            ),
            (
                "an owned window",
                true,
                Some("Chrome_WidgetWin_1"),
                false,
                true,
            ),
            ("a dialog class", false, Some("#32770"), false, true),
            (
                "a topmost window",
                false,
                Some("ApplicationFrameWindow"),
                true,
                true,
            ),
            ("no class name", false, None, false, false),
        ];
        for (name, owned, class, topmost, expected) in cases {
            assert_eq!(
                windows_not_standard(owned, class, topmost),
                expected,
                "{name}"
            );
        }
    }
}
