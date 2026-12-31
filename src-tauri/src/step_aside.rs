//! Step aside: the manual and presentation holds that hide every character window.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use crate::window_create::is_pet;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Listener, Manager, Runtime, WebviewWindow};

/// Sent app-wide after every state change.
const EVENT: &str = "step_aside";
/// The leave fade (`--yui-dur-fast`) that plays before her windows go.
const LEAVE_MS: u64 = 140;

/// The two reasons she is away: a manual Step aside, and the presentation hold.
#[derive(Clone, Copy, Debug, Default, Serialize, PartialEq, Eq)]
pub struct StepAsideState {
    pub manual: bool,
    pub presentation: bool,
}

/// The in-memory holds, with the generation that retires an outlived delayed hide.
pub struct StepAsideHold {
    state: Mutex<StepAsideState>,
    generation: AtomicU64,
}

impl Default for StepAsideHold {
    fn default() -> Self {
        Self {
            state: Mutex::new(StepAsideState::default()),
            generation: AtomicU64::new(0),
        }
    }
}

/// Whether either hold is on.
pub fn hidden(state: StepAsideState) -> bool {
    state.manual || state.presentation
}

/// Whether a hide scheduled under one generation still belongs to the state now in force.
fn should_hide(scheduled: u64, current: u64, state: StepAsideState) -> bool {
    scheduled == current && hidden(state)
}

/// Hides a pet window created while she is away, as soon as its label exists.
pub fn watch_created_windows(app: &AppHandle) {
    let handle = app.clone();
    app.listen_any("tauri://window-created", move |event| {
        let Ok(created) = serde_json::from_str::<CreatedWindow>(event.payload()) else {
            return;
        };
        if !created.label.starts_with("pet-") || !is_hidden(&handle) {
            return;
        }
        if let Some(window) = handle.get_webview_window(&created.label) {
            if let Err(error) = window.hide() {
                log::warn!(
                    "step_aside_hide_created_failed window={} error={error}",
                    created.label
                );
            }
        }
    });
}

#[derive(Deserialize)]
struct CreatedWindow {
    label: String,
}

pub(crate) fn read<R: Runtime>(app: &AppHandle<R>) -> StepAsideState {
    app.try_state::<StepAsideHold>()
        .map(|hold| {
            *hold
                .state
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
        })
        .unwrap_or_default()
}

pub(crate) fn is_hidden<R: Runtime>(app: &AppHandle<R>) -> bool {
    hidden(read(app))
}

/// The tray's first item: Step aside while she is shown, Resume while she is away.
pub(crate) fn toggle_from_tray(app: &AppHandle) {
    let result = if is_hidden(app) {
        change(app, |state| {
            state.manual = false;
            state.presentation = false;
        })
    } else {
        change(app, |state| state.manual = true)
    };
    if let Err(error) = result {
        log::warn!("step_aside_tray_failed error={error}");
    }
}

#[tauri::command]
pub fn step_aside(app: AppHandle) -> Result<StepAsideState, String> {
    change(&app, |state| state.manual = true)
}

#[tauri::command]
pub fn step_aside_resume(app: AppHandle) -> Result<StepAsideState, String> {
    change(&app, |state| {
        state.manual = false;
        state.presentation = false;
    })
}

#[tauri::command]
pub fn step_aside_presentation(
    window: WebviewWindow,
    app: AppHandle,
    on: bool,
) -> Result<StepAsideState, String> {
    if window.label() != "main" {
        return Err("only main sets the presentation hold".into());
    }
    change(&app, |state| state.presentation = on)
}

#[tauri::command]
pub fn step_aside_state(app: AppHandle) -> StepAsideState {
    read(&app)
}

fn change(
    app: &AppHandle,
    apply: impl FnOnce(&mut StepAsideState),
) -> Result<StepAsideState, String> {
    let hold = app
        .try_state::<StepAsideHold>()
        .ok_or_else(|| "step aside is not set up".to_string())?;
    let (before, after) = {
        let mut state = hold
            .state
            .lock()
            .map_err(|_| "the step aside state is poisoned".to_string())?;
        let before = *state;
        apply(&mut state);
        (before, *state)
    };
    if before == after {
        return Ok(after);
    }
    log::info!(
        "step_aside_changed manual={} presentation={}",
        after.manual,
        after.presentation
    );
    if hidden(before) == hidden(after) {
        emit(app, after);
        return Ok(after);
    }
    // Only a hidden edge touches the generation, so a hold added while she is already away
    // cannot retire the hide this edge scheduled.
    let generation = hold.generation.fetch_add(1, Ordering::SeqCst) + 1;
    if hidden(after) {
        emit(app, after);
        crate::tray::apply_stepped_aside(app, true);
        schedule_hide(app, generation);
    } else {
        show_pet_windows(app);
        crate::tray::apply_stepped_aside(app, false);
        emit(app, after);
    }
    Ok(after)
}

fn emit(app: &AppHandle, state: StepAsideState) {
    if let Err(error) = app.emit(EVENT, state) {
        log::warn!("step_aside_emit_failed error={error}");
    }
}

fn schedule_hide(app: &AppHandle, generation: u64) {
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(LEAVE_MS));
        let on_main = handle.clone();
        // The check and every hide run in one main-thread step, so no Resume can interleave.
        if let Err(error) = handle.run_on_main_thread(move || {
            let Some(hold) = on_main.try_state::<StepAsideHold>() else {
                return;
            };
            let current = hold.generation.load(Ordering::SeqCst);
            let state = *hold
                .state
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            if should_hide(generation, current, state) {
                hide_character_windows(&on_main);
            }
        }) {
            log::warn!("step_aside_hide_run_failed error={error}");
        }
    });
}

/// Hides her windows in place: dock unlinked first, as a child window would show again otherwise.
fn hide_character_windows(app: &AppHandle) {
    for (label, window) in app.webview_windows() {
        if is_pet(&label) {
            crate::window_dock::unlink_for_hide(&window);
        } else if !is_companion(&label) {
            continue;
        }
        if let Err(error) = window.hide() {
            log::warn!("step_aside_hide_failed window={label} error={error}");
        }
    }
}

fn show_pet_windows(app: &AppHandle) {
    for (label, window) in app.webview_windows() {
        if !is_pet(&label) {
            continue;
        }
        if let Err(error) = window.show() {
            log::warn!("step_aside_show_failed window={label} error={error}");
            continue;
        }
        crate::window_dock::relink_after_show(&window);
    }
}

fn is_companion(label: &str) -> bool {
    label == "message"
        || label.starts_with("message-")
        || label == "ask"
        || label.starts_with("ask-")
        || label == "character-menu"
        || label == "artifact"
        || label
            .strip_prefix("artifact-")
            .is_some_and(|id| !id.is_empty())
        || label == "letters"
        || label
            .strip_prefix("letters-")
            .is_some_and(|id| !id.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn she_is_hidden_while_either_hold_is_on() {
        let state = |manual, presentation| StepAsideState {
            manual,
            presentation,
        };
        assert!(!hidden(state(false, false)));
        assert!(hidden(state(true, false)));
        assert!(hidden(state(false, true)));
        assert!(hidden(state(true, true)));
    }

    #[test]
    fn the_pet_window_matcher_takes_main_and_a_named_pet_window() {
        for label in ["main", "pet-x"] {
            assert!(is_pet(label), "{label} is her window");
        }
        for label in [
            "message",
            "message-a",
            "ask",
            "ask-a",
            "character-menu",
            "artifact",
            "artifact-a",
            "letters",
            "letters-a",
            "settings",
            "settings-a",
            "threads",
            "unified",
            "devtools",
            "petal",
            "pet-",
        ] {
            assert!(!is_pet(label), "{label} is not her window");
        }
    }

    #[test]
    fn the_companion_matcher_takes_only_her_floating_windows() {
        for label in [
            "message",
            "message-a",
            "ask",
            "ask-a",
            "character-menu",
            "artifact",
            "artifact-a",
            "letters",
            "letters-a",
        ] {
            assert!(is_companion(label), "{label} is her companion");
        }
        for label in [
            "main",
            "pet-x",
            "settings",
            "settings-a",
            "threads",
            "unified",
            "devtools",
            "petal",
            "pet-",
            "artifact-",
            "letters-",
        ] {
            assert!(!is_companion(label), "{label} is not her companion");
        }
    }

    #[test]
    fn a_delayed_hide_runs_only_for_the_state_it_was_scheduled_for() {
        let hidden = StepAsideState {
            manual: true,
            presentation: false,
        };
        let shown = StepAsideState::default();
        assert!(should_hide(3, 3, hidden));
        assert!(!should_hide(3, 4, hidden));
        assert!(!should_hide(3, 3, shown));
        assert!(!should_hide(3, 4, shown));
    }
}
