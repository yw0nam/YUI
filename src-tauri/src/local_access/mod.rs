//! Session-scoped local file and command access for preset backends.

pub mod commands;
pub mod exec_op;
pub mod fs_ops;
pub mod path_guard;
pub mod store;

#[allow(unused_imports)]
pub use exec_op::{exec_command, ActiveExecs, ExecResponse};
#[allow(unused_imports)]
pub use fs_ops::{edit_file, read_file, search_files, write_file, LocalOpResponse};
#[allow(unused_imports)]
pub use store::{
    DroppedGrantItemDto, DroppedInspectDto, GrantDto, GrantScope, LocalAccessSnapshot,
    LocalAccessStore,
};

use std::sync::Arc;
use tauri::{App, AppHandle, Emitter, Manager, RunEvent};

const SNAPSHOT_EVENT: &str = "local-access-snapshot";

pub fn setup(app: &App) {
    let handle = app.handle().clone();
    let store = Arc::new(LocalAccessStore::new(move |snapshot| {
        if let Err(error) = handle.emit(SNAPSHOT_EVENT, snapshot) {
            log::warn!("local_access_snapshot_emit_failed error={error}");
        }
    }));
    app.manage(store);
    app.manage(Arc::new(ActiveExecs::new()));
}

/// Kills any running exec process trees before the app exits.
pub fn on_run_event(app: &AppHandle, event: &RunEvent) {
    if !matches!(event, RunEvent::Exit) {
        return;
    }
    if let Some(active) = app.try_state::<Arc<ActiveExecs>>() {
        active.kill_all();
    }
}
