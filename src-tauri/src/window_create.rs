//! The label policy that decides which window an app window may create.

use tauri::WebviewUrl;

pub fn page_for(_caller: &str, _label: &str) -> Option<&'static str> {
    Some("")
}

pub fn loads_page(_url: &WebviewUrl, _page: &str) -> bool {
    true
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
            ("main", "settings-a", None),
            ("pet-b", "settings-b", Some("settings.html")),
            ("pet-b", "message-b", Some("message.html")),
            ("pet-b", "ask-b", Some("ask.html")),
            ("pet-b", "ask-a", None),
            ("pet-b", "pet-a", None),
            ("pet-b", "settings", None),
            ("pet-b", "threads", None),
            ("pet-b", "main", None),
            ("pet-", "ask-", None),
            ("ask-b", "pet-a", None),
            ("settings", "pet-a", None),
        ] {
            assert_eq!(page_for(caller, label), page, "{caller} -> {label}");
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