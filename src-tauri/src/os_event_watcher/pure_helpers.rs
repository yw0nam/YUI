//! Pure helpers for idle, frontmost window, listed windows, lock and presentation.
use super::{epoch_ms, OsEventData, OsEventPayload, WindowAtPoint};

const QUNS_BUSY: i32 = 2;
const QUNS_RUNNING_D3D_FULL_SCREEN: i32 = 3;
const QUNS_PRESENTATION_MODE: i32 = 4;
const WTS_SESSION_LOCK: u32 = 7;
const WTS_SESSION_UNLOCK: u32 = 8;

/// Presentation mode from a `QUERY_USER_NOTIFICATION_STATE` value (4 is `QUNS_PRESENTATION_MODE`).
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub(super) fn presenting_from_query_state(state: i32) -> bool {
    state == QUNS_PRESENTATION_MODE
}

/// Full-screen states from a `QUERY_USER_NOTIFICATION_STATE` value: busy, D3D full screen and presentation.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub(super) fn is_fullscreen_quns(state: i32) -> bool {
    matches!(
        state,
        QUNS_BUSY | QUNS_RUNNING_D3D_FULL_SCREEN | QUNS_PRESENTATION_MODE
    )
}

/// The macOS menu-bar/notch allowance in points, and the height of a display's top menu-bar strip.
pub(super) const FULLSCREEN_TOP_ALLOWANCE: f64 = 40.0;

/// Whether window rect `(x, y, w, h)` covers display rect `(x, y, w, h)` within `tolerance`.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub fn is_rect_covering_display(
    win: (f64, f64, f64, f64),
    disp: (f64, f64, f64, f64),
    tolerance: f64,
    menubar_present: bool,
) -> bool {
    if win.2 <= 0.0 || win.3 <= 0.0 || disp.2 <= 0.0 || disp.3 <= 0.0 {
        return false;
    }
    let left_edge_matches = (win.0 - disp.0).abs() <= tolerance;
    let right_edge_covers = win.0 + win.2 >= disp.0 + disp.2 - tolerance;
    let bottom_edge_covers = win.1 + win.3 >= disp.1 + disp.3 - tolerance;
    if !(left_edge_matches && right_edge_covers && bottom_edge_covers) {
        return false;
    }
    if (win.1 - disp.1).abs() <= tolerance {
        return true;
    }
    !menubar_present
        && win.1 >= disp.1 - tolerance
        && win.1 <= disp.1 + FULLSCREEN_TOP_ALLOWANCE + tolerance
}

/// `os_event` name for a `WM_WTSSESSION_CHANGE` code (7 is lock, 8 is unlock).
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub(super) fn session_event_name(code: u32) -> Option<&'static str> {
    match code {
        WTS_SESSION_LOCK => Some("os_screen_lock"),
        WTS_SESSION_UNLOCK => Some("os_screen_unlock"),
        _ => None,
    }
}

/// The lock state an `os_event` name reports, `None` for any other event.
pub(super) fn lock_state_of(event_name: &str) -> Option<bool> {
    match event_name {
        "os_screen_lock" => Some(true),
        "os_screen_unlock" => Some(false),
        _ => None,
    }
}

const PRESENTATION_REPEAT_POLLS: u32 = 5;

/// Event for a sample: a first presenting sample or any change emits at once, and presenting repeats every fifth poll.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub(super) fn presentation_event(
    previous: Option<bool>,
    polls_since_emit: u32,
    current: bool,
) -> Option<OsEventPayload> {
    let emit = match previous {
        None => current, // Listeners start from "not presenting".
        Some(last) if last != current => true,
        Some(_) => current && polls_since_emit >= PRESENTATION_REPEAT_POLLS,
    };
    if !emit {
        return None;
    }
    Some(OsEventPayload {
        event_name: "os_presentation_mode".into(),
        ts: epoch_ms(),
        data: OsEventData {
            presenting: Some(current),
            ..Default::default()
        },
    })
}

/// Converts idle seconds (f64) to milliseconds (u64), clamping negative to 0.
#[allow(dead_code)] // used by the macOS watcher; dead on other targets
pub fn idle_ms_from_secs(secs: f64) -> u64 {
    if secs < 0.0 {
        0
    } else {
        (secs * 1000.0) as u64
    }
}

/// Executable base names of macOS system helpers that own on-screen layer-0
/// windows while never being the app the user is looking at. Binary names, not
/// `kCGWindowOwnerName` — that one is localized and would miss on non-English
/// systems.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
const SYSTEM_HELPER_EXECUTABLES: &[&str] = &[
    "WindowManager",
    "Dock",
    "ControlCenter",
    "NotificationCenter",
    "Spotlight",
    "Screenshot",
    "screencaptureui",
];

/// The frontmost window a user can be looking at: the topmost window whose
/// owner executable is not a system helper. `executable` resolves an owner pid
/// to its binary base name; the pick itself is pure, so it is unit-testable.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub(super) fn first_user_window(
    windows: Vec<WindowAtPoint>,
    executable: impl Fn(i32) -> Option<String>,
) -> Option<WindowAtPoint> {
    windows.into_iter().find(|w| {
        !executable(w.pid)
            .as_deref()
            .is_some_and(|exe| SYSTEM_HELPER_EXECUTABLES.contains(&exe))
    })
}

/// The transparent margin around the Threads panel, in points (`.yui-threads { padding: 8px }` in threads-view.css).
const THREADS_WINDOW_MARGIN: f64 = 8.0;

/// Foreign windows plus the own windows kept and named: Threads by `threads_number`
/// with its visible panel cut, and each `(window number, label)` in `named_own`.
/// YUI's other windows are dropped, order kept.
#[cfg_attr(not(any(target_os = "macos", target_os = "windows")), allow(dead_code))]
pub(super) fn filter_listed(
    windows: Vec<WindowAtPoint>,
    own_pid: i32,
    threads_number: Option<u32>,
    named_own: &[(u32, String)],
) -> Vec<WindowAtPoint> {
    windows
        .into_iter()
        .filter_map(|w| {
            if w.pid != own_pid {
                Some(w)
            } else if Some(w.window_number) == threads_number {
                Some(WindowAtPoint {
                    x: w.x + THREADS_WINDOW_MARGIN,
                    y: w.y + THREADS_WINDOW_MARGIN,
                    width: w.width - 2.0 * THREADS_WINDOW_MARGIN,
                    height: w.height - 2.0 * THREADS_WINDOW_MARGIN,
                    owner_name: Some("YUI".into()),
                    name: Some("Threads".into()),
                    own_label: Some("threads".into()),
                    ..w
                })
            } else {
                named_own
                    .iter()
                    .find(|(number, _)| *number == w.window_number)
                    .map(|(_, label)| WindowAtPoint {
                        own_label: Some(label.clone()),
                        ..w
                    })
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    // ── idle_ms_from_secs ────────────────────────────────────────────────────

    #[test]
    fn idle_ms_rounds_fractional_seconds() {
        // 1.5s → 1500ms
        assert_eq!(idle_ms_from_secs(1.5), 1500);
    }

    #[test]
    fn idle_ms_clamps_negative_to_zero() {
        // negative idle is nonsensical — clamp to 0
        assert_eq!(idle_ms_from_secs(-1.0), 0);
    }

    #[test]
    fn idle_ms_zero() {
        assert_eq!(idle_ms_from_secs(0.0), 0);
    }

    #[test]
    fn idle_ms_large_value() {
        // 3600s = 1h → 3_600_000ms
        assert_eq!(idle_ms_from_secs(3600.0), 3_600_000);
    }

    // ── lock and presentation mapping ────────────────────────────────────────

    #[test]
    fn only_presentation_mode_is_presenting() {
        let mapped: Vec<(i32, bool)> = (1..=7)
            .map(|state| (state, presenting_from_query_state(state)))
            .collect();
        assert_eq!(
            mapped,
            vec![
                (1, false),
                (2, false),
                (3, false),
                (4, true),
                (5, false),
                (6, false),
                (7, false),
            ]
        );
    }

    #[test]
    fn session_change_maps_lock_and_unlock_only() {
        assert_eq!(session_event_name(7), Some("os_screen_lock"));
        assert_eq!(session_event_name(8), Some("os_screen_unlock"));
        assert_eq!(session_event_name(1), None);
        assert_eq!(session_event_name(9), None);
    }

    #[test]
    fn lock_event_maps_lock_state_only() {
        assert_eq!(lock_state_of("os_screen_lock"), Some(true));
        assert_eq!(lock_state_of("os_screen_unlock"), Some(false));
        assert_eq!(lock_state_of("os_presentation_mode"), None);
        assert_eq!(lock_state_of("os_idle_tick"), None);
    }

    #[test]
    fn presentation_event_emits_on_the_first_presenting_sample_and_each_change() {
        assert!(presentation_event(None, 1, false).is_none());

        let first = presentation_event(None, 1, true).expect("first presenting sample emits");
        assert_eq!(first.event_name, "os_presentation_mode");
        assert_eq!(first.data.presenting, Some(true));

        let on = presentation_event(Some(false), 1, true).expect("off to on emits");
        assert_eq!(on.event_name, "os_presentation_mode");
        assert_eq!(on.data.presenting, Some(true));

        let off = presentation_event(Some(true), 1, false).expect("on to off emits");
        assert_eq!(off.event_name, "os_presentation_mode");
        assert_eq!(off.data.presenting, Some(false));
    }

    #[test]
    fn presentation_event_repeats_while_presenting_only_on_the_fifth_poll() {
        for polls in 1..5 {
            assert!(
                presentation_event(Some(true), polls, true).is_none(),
                "poll {polls} stays silent"
            );
        }
        let repeat = presentation_event(Some(true), 5, true).expect("fifth poll repeats");
        assert_eq!(repeat.event_name, "os_presentation_mode");
        assert_eq!(repeat.data.presenting, Some(true));

        for polls in [1, 5, 50] {
            assert!(presentation_event(Some(false), polls, false).is_none());
        }
    }

    // ── full-screen detection ────────────────────────────────────────────────

    #[test]
    fn fullscreen_query_state_is_busy_d3d_or_presentation_only() {
        let mapped: Vec<(i32, bool)> = (0..=7)
            .map(|state| (state, is_fullscreen_quns(state)))
            .collect();
        assert_eq!(
            mapped,
            vec![
                (0, false),
                (1, false),
                (2, true),
                (3, true),
                (4, true),
                (5, false),
                (6, false),
                (7, false),
            ]
        );
    }

    #[test]
    fn rect_covering_display_matches_windows_covering_a_display() {
        let covering = [
            (
                "exact borderless fullscreen with menu bar",
                (0.0, 0.0, 1920.0, 1080.0),
                (0.0, 0.0, 1920.0, 1080.0),
                true,
            ),
            (
                "exact borderless fullscreen without menu bar",
                (0.0, 0.0, 1920.0, 1080.0),
                (0.0, 0.0, 1920.0, 1080.0),
                false,
            ),
            (
                "notched fullscreen Space without menu bar",
                (0.0, 37.0, 1512.0, 945.0),
                (0.0, 0.0, 1512.0, 982.0),
                false,
            ),
            (
                "secondary display at non-zero origin",
                (1920.0, -200.0, 2560.0, 1440.0),
                (1920.0, -200.0, 2560.0, 1440.0),
                true,
            ),
            (
                "within tolerance",
                (2.0, 2.0, 1916.0, 1076.0),
                (0.0, 0.0, 1920.0, 1080.0),
                true,
            ),
        ];
        for (name, win, disp, menubar_present) in covering {
            assert!(
                is_rect_covering_display(win, disp, 2.0, menubar_present),
                "{name} covers"
            );
        }

        let not_covering = [
            (
                "zoomed window with visible menu bar on primary display",
                (0.0, 25.0, 1920.0, 1055.0),
                (0.0, 0.0, 1920.0, 1080.0),
                true,
            ),
            (
                "zoomed window with visible menu bar on secondary display",
                (1920.0, 25.0, 2560.0, 1415.0),
                (1920.0, 0.0, 2560.0, 1440.0),
                true,
            ),
            (
                "notched offset with visible menu bar",
                (0.0, 37.0, 1512.0, 945.0),
                (0.0, 0.0, 1512.0, 982.0),
                true,
            ),
            (
                "notched window without menu bar short of the bottom",
                (0.0, 37.0, 1512.0, 930.0),
                (0.0, 0.0, 1512.0, 982.0),
                false,
            ),
            (
                "shifted window with uncovered bottom",
                (0.0, -42.0, 1920.0, 1040.0),
                (0.0, 0.0, 1920.0, 1080.0),
                false,
            ),
            (
                "partial window",
                (100.0, 100.0, 800.0, 600.0),
                (0.0, 0.0, 1920.0, 1080.0),
                true,
            ),
            (
                "x origin off by more than tolerance",
                (3.0, 0.0, 1920.0, 1080.0),
                (0.0, 0.0, 1920.0, 1080.0),
                true,
            ),
            (
                "right edge short by more than tolerance",
                (0.0, 0.0, 1917.0, 1080.0),
                (0.0, 0.0, 1920.0, 1080.0),
                true,
            ),
            (
                "y origin below menu-bar allowance",
                (0.0, 43.0, 1920.0, 1080.0),
                (0.0, 0.0, 1920.0, 1080.0),
                false,
            ),
            (
                "height short of the bottom edge",
                (0.0, 0.0, 1920.0, 1039.0),
                (0.0, 0.0, 1920.0, 1080.0),
                true,
            ),
            (
                "zero window width",
                (0.0, 0.0, 0.0, 1080.0),
                (0.0, 0.0, 1920.0, 1080.0),
                false,
            ),
            (
                "negative window height",
                (0.0, 0.0, 1920.0, -1080.0),
                (0.0, 0.0, 1920.0, 1080.0),
                false,
            ),
            (
                "zero display width",
                (0.0, 0.0, 1920.0, 1080.0),
                (0.0, 0.0, 0.0, 1080.0),
                false,
            ),
            (
                "negative display height",
                (0.0, 0.0, 1920.0, 1080.0),
                (0.0, 0.0, 1920.0, -1080.0),
                false,
            ),
        ];
        for (name, win, disp, menubar_present) in not_covering {
            assert!(
                !is_rect_covering_display(win, disp, 2.0, menubar_present),
                "{name} does not cover"
            );
        }
    }

    // ── frontmost user window ────────────────────────────────────────────────

    fn window(pid: i32, owner: Option<&str>, name: Option<&str>) -> WindowAtPoint {
        WindowAtPoint {
            x: 0.0,
            y: 0.0,
            width: 100.0,
            height: 100.0,
            name: name.map(str::to_string),
            owner_name: owner.map(str::to_string),
            pid,
            window_number: 1,
            own_label: None,
        }
    }

    /// Stand-in for `proc_pidpath`: pid → executable base name.
    fn executables<'a>(table: &'a [(i32, &'static str)]) -> impl Fn(i32) -> Option<String> + 'a {
        move |pid| {
            table
                .iter()
                .find(|(p, _)| *p == pid)
                .map(|(_, exe)| (*exe).to_string())
        }
    }

    #[test]
    fn frontmost_takes_the_topmost_window() {
        let picked = first_user_window(
            vec![
                window(10, Some("Safari"), Some("Start Page")),
                window(20, Some("Xcode"), Some("main.rs")),
            ],
            executables(&[(10, "Safari"), (20, "Xcode")]),
        );
        assert_eq!(picked.unwrap().owner_name.as_deref(), Some("Safari"));
    }

    #[test]
    fn frontmost_skips_a_system_helper_window() {
        // Stage Manager's helper floats above the real frontmost app.
        let picked = first_user_window(
            vec![
                window(10, Some("WindowManager"), Some("App Icon Window")),
                window(20, Some("Safari"), Some("Start Page")),
            ],
            executables(&[(10, "WindowManager"), (20, "Safari")]),
        );
        assert_eq!(picked.unwrap().owner_name.as_deref(), Some("Safari"));
    }

    #[test]
    fn frontmost_skips_a_helper_whose_display_name_is_localised() {
        // Korean macOS reports Control Center as "제어 센터"; the binary name
        // behind the pid stays "ControlCenter".
        let picked = first_user_window(
            vec![
                window(10, Some("제어 센터"), None),
                window(20, Some("사파리"), Some("시작 페이지")),
            ],
            executables(&[(10, "ControlCenter"), (20, "Safari")]),
        );
        assert_eq!(picked.unwrap().owner_name.as_deref(), Some("사파리"));
    }

    #[test]
    fn frontmost_skips_the_screenshot_overlay_process() {
        // The capture toolbar and selection overlay are drawn by
        // screencaptureui, not by the Screenshot.app launcher.
        let picked = first_user_window(
            vec![
                window(10, Some("screencaptureui"), None),
                window(20, Some("메모"), Some("장보기")),
            ],
            executables(&[(10, "screencaptureui"), (20, "Notes")]),
        );
        assert_eq!(picked.unwrap().name.as_deref(), Some("장보기"));
    }

    #[test]
    fn frontmost_keeps_an_app_whose_display_name_looks_like_a_helper() {
        // Matching is on the binary name, so a third-party app free to call
        // itself "Dock" is still a user window.
        let picked = first_user_window(
            vec![window(10, Some("Dock"), Some("Berth 4"))],
            executables(&[(10, "Dockyard")]),
        );
        assert_eq!(picked.unwrap().name.as_deref(), Some("Berth 4"));
    }

    #[test]
    fn frontmost_is_none_when_only_helpers_are_on_screen() {
        let picked = first_user_window(
            vec![
                window(10, Some("WindowManager"), Some("App Icon Window")),
                window(20, Some("제어 센터"), None),
                window(30, Some("스크린샷"), None),
                window(40, Some("screencaptureui"), None),
            ],
            executables(&[
                (10, "WindowManager"),
                (20, "ControlCenter"),
                (30, "Screenshot"),
                (40, "screencaptureui"),
            ]),
        );
        assert!(picked.is_none());
    }

    #[test]
    fn frontmost_keeps_a_window_whose_pid_does_not_resolve() {
        // A dead or unreadable pid must not silently drop the window.
        let picked = first_user_window(vec![window(10, None, Some("Untitled"))], |_| None);
        assert_eq!(picked.unwrap().name.as_deref(), Some("Untitled"));
    }

    // ── listed windows: foreign ones plus YUI's Threads window ───────────────

    fn numbered(pid: i32, window_number: u32) -> WindowAtPoint {
        WindowAtPoint {
            window_number,
            ..window(pid, Some("app"), Some("Window"))
        }
    }

    #[test]
    fn listed_keeps_the_threads_window_at_its_z_position_and_drops_other_own_windows() {
        let own = 4242;
        let listed = filter_listed(
            vec![
                numbered(own, 8),
                numbered(11, 1),
                numbered(own, 7),
                numbered(22, 2),
            ],
            own,
            Some(7),
            &[],
        );
        let seen: Vec<_> = listed
            .iter()
            .map(|w| {
                (
                    w.pid,
                    w.window_number,
                    w.own_label.as_deref(),
                    w.owner_name.as_deref(),
                    w.name.as_deref(),
                )
            })
            .collect();
        assert_eq!(
            seen,
            vec![
                (11, 1, None, Some("app"), Some("Window")),
                (own, 7, Some("threads"), Some("YUI"), Some("Threads")),
                (22, 2, None, Some("app"), Some("Window")),
            ]
        );
    }

    #[test]
    fn listed_keeps_own_windows_with_their_label_only_when_asked_for() {
        let own = 4242;
        let asked = vec![
            (9, "settings".to_string()),
            (10, "settings-ab12".to_string()),
        ];
        let windows = || {
            vec![
                numbered(own, 7),
                numbered(own, 9),
                numbered(11, 1),
                numbered(own, 10),
            ]
        };
        let seen = |listed: &[WindowAtPoint]| -> Vec<(u32, Option<String>)> {
            listed
                .iter()
                .map(|w| (w.window_number, w.own_label.clone()))
                .collect()
        };
        assert_eq!(
            seen(&filter_listed(windows(), own, Some(7), &[])),
            vec![(7, Some("threads".to_string())), (1, None)]
        );
        assert_eq!(
            seen(&filter_listed(windows(), own, Some(7), &asked)),
            vec![
                (7, Some("threads".to_string())),
                (9, Some("settings".to_string())),
                (1, None),
                (10, Some("settings-ab12".to_string())),
            ]
        );
    }

    #[test]
    fn listed_drops_a_pet_window_either_way() {
        let own = 4242;
        let asked = [(9, "settings".to_string())];
        let windows = || vec![numbered(own, 7), numbered(own, 8)];
        for named in [&[][..], &asked[..]] {
            let listed = filter_listed(windows(), own, Some(7), named);
            let kept: Vec<u32> = listed.iter().map(|w| w.window_number).collect();
            assert_eq!(kept, vec![7]);
        }
    }

    #[test]
    fn listed_threads_window_is_the_visible_panel_inside_its_transparent_margin() {
        let own = 4242;
        let listed = filter_listed(vec![numbered(own, 7)], own, Some(7), &[]);
        let rect = (listed[0].x, listed[0].y, listed[0].width, listed[0].height);
        assert_eq!(rect, (8.0, 8.0, 84.0, 84.0));
    }

    #[test]
    fn listed_without_a_threads_window_holds_only_foreign_windows() {
        let own = 4242;
        let listed = filter_listed(
            vec![numbered(11, 1), numbered(own, 7), numbered(22, 2)],
            own,
            None,
            &[],
        );
        let pids: Vec<i32> = listed.iter().map(|w| w.pid).collect();
        assert_eq!(pids, vec![11, 22]);
    }
}
