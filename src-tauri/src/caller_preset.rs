//! The preset each character window's tool calls act for.

use std::sync::Mutex;

/// The refusal a caller-bound command answers when its window has no preset.
pub const REFUSAL: &str = "error: this window has no preset";

/// The preset each character window's tool calls act for; main binds its active preset.
#[derive(Default)]
pub struct CallerPresets {
    main: Mutex<Option<String>>,
}

impl CallerPresets {
    pub fn resolve(&self, _label: &str) -> Result<String, String> {
        Ok(String::new())
    }

    pub fn bind(
        &self,
        _label: &str,
        _preset_id: String,
        _pet_window_open: impl Fn(&str) -> bool,
    ) -> Result<(), String> {
        Ok(())
    }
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
