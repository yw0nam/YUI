//! Lets her floating windows join every macOS Space, fullscreen apps included.

fn joins_every_space(_label: &str) -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::joins_every_space;

    #[test]
    fn floating_windows_join_every_space_and_utility_windows_do_not() {
        for label in [
            "main",
            "pet-mio",
            "message",
            "message-mio",
            "unified",
            "character-menu",
            "ask",
            "ask-mio",
        ] {
            assert!(joins_every_space(label), "{label} must join every space");
        }
        for label in ["settings", "settings-mio", "threads", "devtools", "pet-", "quick-card"] {
            assert!(!joins_every_space(label), "{label} must stay on its own space");
        }
    }
}
