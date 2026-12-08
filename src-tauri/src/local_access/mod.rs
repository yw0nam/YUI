//! Session-scoped local file access for preset backends.

pub mod commands;
pub mod fs_ops;
pub mod path_guard;
pub mod store;

pub use fs_ops::LocalOpResponse;
pub use store::{
    FolderAccessRow, LocalAccessOutcome, LocalAccessRequest, LocalAccessSnapshot, LocalAccessStore,
};

use std::sync::Arc;
use std::time::Duration;
use tauri::{App, Emitter, Manager, Window, WindowEvent};

pub const ASK_LIMIT: Duration = Duration::from_secs(60);
const SNAPSHOT_EVENT: &str = "local-access-snapshot";

pub fn setup(app: &App) {
    let handle = app.handle().clone();
    let store = Arc::new(LocalAccessStore::new(ASK_LIMIT, move |snapshot| {
        if let Err(error) = handle.emit(SNAPSHOT_EVENT, snapshot) {
            log::warn!("local_access_snapshot_emit_failed error={error}");
        }
    }));
    app.manage(store);
}

pub fn on_window_event(window: &Window, event: &WindowEvent) {
    if !matches!(event, WindowEvent::Destroyed) {
        return;
    }
    let label = window.label();
    if label == "main" || label.starts_with("pet-") || label == "ask" || label.starts_with("ask-") {
        if let Some(store) = window.try_state::<Arc<LocalAccessStore>>() {
            store.window_closed(label);
        }
    }
}
