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
#[cfg(any(target_os = "macos", target_os = "windows"))]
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

#[cfg(test)]
mod tests {
    use super::remove_witness_dir;
    use std::fs;
    use std::path::PathBuf;

    fn scratch(tag: &str) -> PathBuf {
        let path = std::env::temp_dir().join(format!(
            "yui_activity_witness_{}_{}",
            std::process::id(),
            tag
        ));
        let _ = fs::remove_dir_all(&path);
        path
    }

    #[test]
    fn remove_witness_dir_removes_only_the_witness_folder() {
        let base = scratch("folder");
        let witness = base.join("witness");
        fs::create_dir_all(witness.join("nested")).unwrap();
        fs::write(witness.join("activity_2026-12-23.jsonl"), "{}").unwrap();
        let sibling = base.join("activity");
        fs::create_dir_all(&sibling).unwrap();
        fs::write(sibling.join("keep"), "x").unwrap();

        remove_witness_dir(&base);

        assert!(!witness.exists(), "the witness folder is removed");
        assert!(sibling.join("keep").exists(), "a sibling stays");
        let _ = fs::remove_dir_all(&base);
    }

    #[cfg(unix)]
    #[test]
    fn remove_witness_dir_does_not_follow_a_symlink() {
        let base = scratch("symlink");
        let target = base.join("target");
        fs::create_dir_all(&target).unwrap();
        fs::write(target.join("keep"), "x").unwrap();
        let witness = base.join("witness");
        std::os::unix::fs::symlink(&target, &witness).unwrap();

        remove_witness_dir(&base);

        assert!(
            witness.symlink_metadata().is_err(),
            "the witness symlink is removed"
        );
        assert!(target.join("keep").exists(), "the symlink target stays");
        let _ = fs::remove_dir_all(&base);
    }
}
