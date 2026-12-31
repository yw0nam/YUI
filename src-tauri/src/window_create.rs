//! The label policy that decides which window an app window may create.

use tauri::{utils::config::WindowConfig, WebviewUrl, WebviewWindowBuilder};

/// The page `label` loads when `caller` may create it, else `None`.
pub fn page_for(caller: &str, label: &str) -> Option<&'static str> {
    if caller == "main" {
        return match label {
            "settings" => Some("settings.html"),
            "message" => Some("message.html"),
            "ask" => Some("ask.html"),
            "devtools" => Some("devtools.html"),
            "unified" => Some("unified.html"),
            "character-menu" => Some("character-menu.html"),
            "threads" => Some("threads.html"),
            "artifact" => Some("artifact.html"),
            "letters" => Some("letters.html"),
            _ => label
                .strip_prefix("pet-")
                .filter(|id| !id.is_empty())
                .map(|_| "index.html"),
        };
    }
    let id = caller.strip_prefix("pet-").filter(|id| !id.is_empty())?;
    [
        ("settings-", "settings.html"),
        ("message-", "message.html"),
        ("ask-", "ask.html"),
        ("artifact-", "artifact.html"),
        ("letters-", "letters.html"),
    ]
    .into_iter()
    .find_map(|(prefix, page)| (label.strip_prefix(prefix) == Some(id)).then_some(page))
}

/// Whether `label` is a character window: the main window or a named pet window.
pub(crate) fn is_pet(label: &str) -> bool {
    label == "main" || label.strip_prefix("pet-").is_some_and(|id| !id.is_empty())
}

/// True when `url` loads `page` itself, with any query after its path.
pub fn loads_page(url: &WebviewUrl, page: &str) -> bool {
    match url {
        WebviewUrl::App(path) => path
            .to_str()
            .and_then(|path| path.split('?').next())
            .is_some_and(|path| path == page),
        _ => false,
    }
}

/// Creates an app window when the caller's label may create `options.label`, loading its page.
#[tauri::command]
pub async fn create_app_window(
    window: tauri::Window,
    app: tauri::AppHandle,
    options: WindowConfig,
) -> Result<(), String> {
    let Some(page) = page_for(window.label(), &options.label) else {
        return Err(format!(
            "error: this window may not create {}",
            options.label
        ));
    };
    if !loads_page(&options.url, page) {
        return Err(format!("error: {} does not load {page}", options.label));
    }
    WebviewWindowBuilder::from_config(&app, &options)
        .and_then(|builder| builder.build())
        .map(|_| ())
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_caller_creates_only_the_windows_its_row_names() {
        for (caller, label, page) in [
            ("main", "pet-a", Some("index.html")),
            ("main", "pet-", None),
            ("main", "threads", Some("threads.html")),
            ("main", "artifact", Some("artifact.html")),
            ("main", "letters", Some("letters.html")),
            ("main", "settings-a", None),
            ("pet-b", "settings-b", Some("settings.html")),
            ("pet-b", "message-b", Some("message.html")),
            ("pet-b", "ask-b", Some("ask.html")),
            ("pet-b", "artifact-b", Some("artifact.html")),
            ("pet-b", "letters-b", Some("letters.html")),
            ("pet-b", "ask-a", None),
            ("pet-b", "artifact-a", None),
            ("pet-b", "letters-a", None),
            ("pet-b", "artifact", None),
            ("pet-b", "letters", None),
            ("pet-b", "pet-a", None),
            ("pet-b", "settings", None),
            ("pet-b", "threads", None),
            ("pet-b", "main", None),
            ("pet-", "ask-", None),
            ("pet-", "artifact-", None),
            ("pet-", "letters-", None),
            ("ask-b", "pet-a", None),
            ("artifact-b", "pet-a", None),
            ("letters-b", "pet-a", None),
            ("settings", "pet-a", None),
        ] {
            assert_eq!(page_for(caller, label), page, "{caller} -> {label}");
        }
    }

    #[test]
    fn a_character_window_label_is_main_or_a_named_pet_window() {
        for label in ["main", "pet-a"] {
            assert!(is_pet(label), "{label} is a character window");
        }
        for label in ["pet-", "message"] {
            assert!(!is_pet(label), "{label} is not a character window");
        }
    }

    #[test]
    fn a_window_loads_its_own_page_only() {
        for (url, loads) in [
            (WebviewUrl::App("ask.html".into()), true),
            (WebviewUrl::App("ask.html?preset=b".into()), true),
            (WebviewUrl::App("index.html?preset=b".into()), false),
            (WebviewUrl::App("//evil.com/ask.html".into()), false),
            (WebviewUrl::App("/ask.html".into()), false),
            (WebviewUrl::App("../ask.html".into()), false),
            (WebviewUrl::App("ask.html#x?y".into()), false),
            (
                WebviewUrl::External("https://example.com/ask.html".parse().unwrap()),
                false,
            ),
        ] {
            assert_eq!(loads_page(&url, "ask.html"), loads, "{url:?}");
        }
    }
}
