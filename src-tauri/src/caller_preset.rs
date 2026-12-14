//! The preset each character window's tool calls act for.

use std::sync::{Mutex, MutexGuard};
use tauri::{AppHandle, Manager, State, Window};

/// The refusal a caller-bound command answers when its window has no preset.
pub const REFUSAL: &str = "error: this window has no preset";

/// The preset each character window's tool calls act for; main binds its active preset.
#[derive(Default)]
pub struct CallerPresets {
    main: Mutex<Option<String>>,
}

/// A pet window names its own preset; main names the one it bound.
fn preset_for_label(label: &str, main: Option<&str>) -> Result<String, String> {
    let preset = match label.strip_prefix("pet-") {
        Some(id) => Some(id).filter(|id| !id.is_empty()),
        None if label == "main" => main,
        None => None,
    };
    preset.map(str::to_owned).ok_or_else(|| REFUSAL.into())
}

impl CallerPresets {
    /// The preset a window's tool calls act for.
    pub fn resolve(&self, label: &str) -> Result<String, String> {
        preset_for_label(label, self.main().as_deref())
    }

    /// Binds main to the active preset; a refused bind clears it, so no stale preset acts.
    pub fn bind(
        &self,
        label: &str,
        preset_id: String,
        pet_window_open: impl Fn(&str) -> bool,
    ) -> Result<(), String> {
        if label != "main" {
            return Err(REFUSAL.into());
        }
        if preset_id.is_empty() || pet_window_open(&format!("pet-{preset_id}")) {
            *self.main() = None;
            return Err(REFUSAL.into());
        }
        *self.main() = Some(preset_id);
        Ok(())
    }

    fn main(&self) -> MutexGuard<'_, Option<String>> {
        self.main.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// The preset a window's tool calls act for, read from the running app.
pub fn resolve(app: &AppHandle, label: &str) -> Result<String, String> {
    app.state::<CallerPresets>().resolve(label)
}

/// Binds main to the preset its tool calls act for; a preset with its own pet window is refused.
#[tauri::command]
pub fn bind_main_preset(
    window: Window,
    presets: State<'_, CallerPresets>,
    app: AppHandle,
    preset_id: String,
) -> Result<(), String> {
    presets.bind(window.label(), preset_id, |label| {
        app.get_webview_window(label).is_some()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn closed_pets(_label: &str) -> bool {
        false
    }

    #[test]
    fn a_pet_window_resolves_its_own_preset() {
        let presets = CallerPresets::default();
        presets.bind("main", "a".into(), closed_pets).unwrap();

        assert_eq!(presets.resolve("pet-b"), Ok("b".into()));
    }

    #[test]
    fn a_bound_main_resolves_the_active_preset() {
        let presets = CallerPresets::default();
        presets.bind("main", "a".into(), closed_pets).unwrap();

        assert_eq!(presets.resolve("main"), Ok("a".into()));
    }

    #[test]
    fn a_window_without_a_preset_is_refused() {
        let presets = CallerPresets::default();

        for label in ["main", "settings", "threads", "pet-"] {
            assert_eq!(presets.resolve(label), Err(REFUSAL.into()), "{label}");
        }
    }

    #[test]
    fn only_main_binds() {
        let presets = CallerPresets::default();

        assert_eq!(
            presets.bind("pet-b", "b".into(), closed_pets),
            Err(REFUSAL.into())
        );
    }

    #[test]
    fn bind_refuses_an_open_pet_window() {
        let presets = CallerPresets::default();

        assert_eq!(
            presets.bind("main", "b".into(), |label| label == "pet-b"),
            Err(REFUSAL.into())
        );
    }

    #[test]
    fn a_rebound_main_resolves_its_new_preset() {
        let presets = CallerPresets::default();
        presets.bind("main", "a".into(), closed_pets).unwrap();
        presets.bind("main", "b".into(), closed_pets).unwrap();

        assert_eq!(presets.resolve("main"), Ok("b".into()));
    }

    #[test]
    fn a_failed_rebind_clears_main() {
        let presets = CallerPresets::default();
        presets.bind("main", "a".into(), closed_pets).unwrap();

        assert_eq!(
            presets.bind("main", String::new(), closed_pets),
            Err(REFUSAL.into())
        );
        assert_eq!(presets.resolve("main"), Err(REFUSAL.into()));
    }
}
