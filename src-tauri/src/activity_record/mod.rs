//! The encrypted activity record: front windows and idle periods kept under a switch.
mod cipher;
pub mod commands;
mod day_file;
mod generations;
mod key;
mod record;
mod store;

use std::sync::Arc;
use tauri::{App, Manager};
use time::UtcOffset;

pub use record::ActivityEntry;
pub(crate) use record::{cap_text, Sample};
pub use store::ActivityStore;

/// Builds the store off until the main window configures it; no keychain access happens at start.
pub fn setup(app: &App, offset: UtcOffset) -> Result<(), Box<dyn std::error::Error>> {
    let root = app.path().app_data_dir()?.join("activity");
    app.manage(Arc::new(ActivityStore::new(
        root,
        offset,
        key::platform_store(),
    )));
    Ok(())
}

/// Removes the plain-text witness folder from before the encrypted record, once at start.
pub fn remove_witness_dir(app_data_dir: &std::path::Path) {
    let dir = app_data_dir.join("witness");
    if dir.is_dir() {
        if let Err(error) = std::fs::remove_dir_all(&dir) {
            log::warn!("witness_dir_remove_failed error={error}");
        }
    }
}
