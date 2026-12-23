//! The activity record commands the webview calls.
use super::store::{ActivityStatus, ActivityStore, Configure};
use super::ActivityEntry;
use std::sync::Arc;
use tauri::{command, State};

/// Main alone sets the switch, pause and excluded apps; the first keychain access happens here.
#[command(async)]
pub fn activity_configure(
    window: tauri::Window,
    store: State<'_, Arc<ActivityStore>>,
    enabled: bool,
    paused: bool,
    excluded: Vec<String>,
) -> Result<ActivityStatus, String> {
    if window.label() != "main" {
        return Err("only main configures the activity record".into());
    }
    Ok(store.configure(
        Configure {
            enabled,
            paused,
            excluded,
        },
        crate::os_event_watcher::epoch_ms(),
    ))
}

#[command]
pub fn activity_recent(store: State<'_, Arc<ActivityStore>>, minutes: u32) -> Vec<ActivityEntry> {
    store.recent(minutes, crate::os_event_watcher::epoch_ms())
}

#[command]
pub fn activity_similar(
    store: State<'_, Arc<ActivityStore>>,
    app: String,
    title: String,
) -> Vec<ActivityEntry> {
    store.similar(&app, &title, crate::os_event_watcher::epoch_ms())
}

#[command]
pub fn activity_search(
    store: State<'_, Arc<ActivityStore>>,
    query: String,
    limit: usize,
) -> Vec<ActivityEntry> {
    store.search(&query, limit)
}

#[command(async)]
pub fn activity_delete_since(store: State<'_, Arc<ActivityStore>>, ms: i64) -> Result<(), String> {
    store.delete_since(ms, crate::os_event_watcher::epoch_ms())
}

#[command]
pub fn activity_status(store: State<'_, Arc<ActivityStore>>) -> ActivityStatus {
    store.status()
}
