//! Session-scoped local file access for preset backends.

pub mod commands;
pub mod exec;
pub mod fs_ops;
pub mod path_guard;
pub mod store;

use store::LocalAccessStore;

use crate::process::shell_path::LoginPath;
use crate::window_create::is_pet;
use std::sync::Arc;
use std::time::Duration;
use tauri::{App, Emitter, Manager, RunEvent, Window, WindowEvent};

pub const ASK_LIMIT: Duration = Duration::from_secs(60);
const SNAPSHOT_EVENT: &str = "local-access-snapshot";

pub fn setup(app: &App, login_path: Arc<LoginPath>) {
    app.manage(login_path);
    let handle = app.handle().clone();
    let store = Arc::new(LocalAccessStore::new(ASK_LIMIT, move |snapshot| {
        if let Err(error) = handle.emit(SNAPSHOT_EVENT, snapshot) {
            log::warn!("local_access_snapshot_emit_failed error={error}");
        }
    }));
    app.manage(store);
}

/// Kills every running command before the app exits.
pub fn on_run_event(app: &tauri::AppHandle, event: &RunEvent) {
    if !matches!(event, RunEvent::Exit) {
        return;
    }
    if let Some(store) = app.try_state::<Arc<LocalAccessStore>>() {
        store.stop_all();
    }
}

pub fn on_window_event(window: &Window, event: &WindowEvent) {
    if !matches!(event, WindowEvent::Destroyed) {
        return;
    }
    let label = window.label();
    if is_pet(label) || label == "ask" || label.starts_with("ask-") {
        if let Some(store) = window.try_state::<Arc<LocalAccessStore>>() {
            store.window_closed(label);
        }
    }
}
