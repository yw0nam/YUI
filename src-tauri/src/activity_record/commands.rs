//! The activity record commands the webview calls.
use super::store::{ActivityFacts, ActivityStatus, ActivityStore, Configure};
use super::ActivityEntry;
use std::sync::Arc;
use tauri::{command, AppHandle, Emitter, State};

/// Tells every window the record's status, after a configure or a change of the title permission.
pub(crate) fn tell_status(app: &AppHandle, status: &ActivityStatus) {
    if let Err(error) = app.emit("activity-status", status) {
        log::warn!("activity_status_event_failed error={error}");
    }
}

/// Main alone sets the switch, pause and excluded apps; the first keychain access happens here.
#[command(async)]
pub fn activity_configure(
    app: AppHandle,
    window: tauri::Window,
    store: State<'_, Arc<ActivityStore>>,
    excluded_policy: State<'_, Arc<crate::excluded_apps::ExcludedAppsPolicy>>,
    enabled: bool,
    paused: bool,
    excluded: Vec<String>,
) -> Result<ActivityStatus, String> {
    if window.label() != "main" {
        return Err("only main configures the activity record".into());
    }
    excluded_policy.sync(&excluded);
    let status = store.configure(
        Configure {
            enabled,
            paused,
            excluded,
        },
        crate::os_event_watcher::epoch_ms(),
    );
    tell_status(&app, &status);
    Ok(status)
}

#[command(async)]
pub fn activity_recent(store: State<'_, Arc<ActivityStore>>, minutes: u32) -> Vec<ActivityEntry> {
    store.recent(minutes, crate::os_event_watcher::epoch_ms())
}

#[command(async)]
pub fn activity_similar(store: State<'_, Arc<ActivityStore>>, title: String) -> Vec<ActivityEntry> {
    store.similar(&title, crate::os_event_watcher::epoch_ms())
}

#[command(async)]
pub fn activity_facts(
    store: State<'_, Arc<ActivityStore>>,
    app: String,
    title: String,
) -> ActivityFacts {
    store.facts(&app, &title)
}

#[command(async)]
pub fn activity_search(
    store: State<'_, Arc<ActivityStore>>,
    query: String,
    limit: usize,
) -> Result<Vec<ActivityEntry>, String> {
    store.search(&query, limit)
}

#[command(async)]
pub fn activity_delete_since(
    app: AppHandle,
    store: State<'_, Arc<ActivityStore>>,
    ms: i64,
) -> Result<(), String> {
    // A partial delete has already dropped the entries from memory, so the windows hear of it too.
    let deleted = store.delete_since(ms);
    if let Err(error) = app.emit("activity-deleted", ()) {
        log::warn!("activity_delete_event_failed error={error}");
    }
    deleted
}

#[command(async)]
pub fn activity_status(store: State<'_, Arc<ActivityStore>>) -> ActivityStatus {
    store.status()
}
