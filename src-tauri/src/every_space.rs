//! Lets her floating windows join every macOS Space, fullscreen apps included.

#[cfg(target_os = "macos")]
use tauri::{Runtime, Window};

fn joins_every_space(label: &str) -> bool {
    ["pet-", "message-", "ask-", "artifact-", "letters-"]
        .iter()
        .any(|prefix| label.strip_prefix(prefix).is_some_and(|id| !id.is_empty()))
        || matches!(
            label,
            "main" | "message" | "unified" | "character-menu" | "ask" | "artifact" | "letters"
        )
}

/// Applies `CanJoinAllSpaces | FullScreenAuxiliary` as each of her floating windows is created.
#[cfg(target_os = "macos")]
pub(crate) fn plugin<R: Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("every-space")
        .on_window_ready(|window| {
            if !joins_every_space(window.label()) {
                return;
            }
            if let Err(e) = join_every_space(&window) {
                log::warn!("every_space_failed label={} error={e}", window.label());
            }
        })
        .build()
}

#[cfg(target_os = "macos")]
fn join_every_space<R: Runtime>(window: &Window<R>) -> Result<(), String> {
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSWindow, NSWindowCollectionBehavior};

    if MainThreadMarker::new().is_none() {
        return Err("not on the main thread".into());
    }
    let ptr = window.ns_window().map_err(|e| e.to_string())?;
    // SAFETY: on the main thread (checked above), `ptr` is the live NSWindow* of `window`.
    let ns = unsafe { &*(ptr as *const NSWindow) };
    ns.setCollectionBehavior(
        ns.collectionBehavior()
            | NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary,
    );
    Ok(())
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
            "artifact",
            "artifact-mio",
            "letters",
            "letters-mio",
        ] {
            assert!(joins_every_space(label), "{label} must join every space");
        }
        for label in [
            "settings",
            "settings-mio",
            "threads",
            "devtools",
            "pet-",
            "settings-",
            "artifact-",
            "letters-",
        ] {
            assert!(
                !joins_every_space(label),
                "{label} must stay on its own space"
            );
        }
    }
}
