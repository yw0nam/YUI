//! Native drag-drop recording: settings-window card files and character-window attachment paths.

use crate::local_access::store::LocalAccessStore;
use crate::window_create::is_pet;
use crate::window_dock::is_settings;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};
use tauri::{DragDropEvent, Manager, Window, WindowEvent};

/// The files last dropped onto each settings window, kept until a card or voice import takes them.
#[derive(Default)]
pub struct DroppedFiles(Mutex<HashMap<String, Vec<PathBuf>>>);

impl DroppedFiles {
    /// Replaces that window's entry.
    pub fn record(&self, label: &str, paths: Vec<PathBuf>) {
        self.entries().insert(label.to_string(), paths);
    }

    pub fn clear(&self, label: &str) {
        self.entries().remove(label);
    }

    /// Removes and returns that window's entry; empty when none.
    pub fn take(&self, label: &str) -> Vec<PathBuf> {
        self.entries().remove(label).unwrap_or_default()
    }

    fn entries(&self) -> MutexGuard<'_, HashMap<String, Vec<PathBuf>>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// Records a native drop for its window: character windows append, settings windows replace.
pub fn on_window_event(window: &Window, event: &WindowEvent) {
    let label = window.label();
    if is_pet(label) {
        if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event {
            if let Some(store) = window.try_state::<Arc<LocalAccessStore>>() {
                store.record_window_drop(label, paths.clone());
            }
        }
        return;
    }
    if !is_settings(label) {
        return;
    }
    let Some(files) = window.try_state::<DroppedFiles>() else {
        return;
    };
    match event {
        WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) => {
            log::debug!("card_drop_recorded count={}", paths.len());
            files.record(label, paths.clone());
        }
        WindowEvent::DragDrop(DragDropEvent::Enter { .. }) | WindowEvent::Destroyed => {
            files.clear(label)
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn paths(names: &[&str]) -> Vec<PathBuf> {
        names.iter().map(PathBuf::from).collect()
    }

    #[test]
    fn a_drop_is_taken_once() {
        let files = DroppedFiles::default();
        files.record("settings", paths(&["a/Mio.yui"]));

        assert_eq!(files.take("settings"), paths(&["a/Mio.yui"]));
        assert_eq!(files.take("settings"), paths(&[]));
    }

    #[test]
    fn a_new_drop_replaces_the_last_and_clear_forgets_it() {
        let files = DroppedFiles::default();
        files.record("settings", paths(&["a.png"]));
        files.record("settings", paths(&["b.json"]));
        assert_eq!(files.take("settings"), paths(&["b.json"]));

        files.record("settings", paths(&["c.yui"]));
        files.clear("settings");
        assert_eq!(files.take("settings"), paths(&[]));
    }

    #[test]
    fn each_settings_window_keeps_its_own_drop() {
        let files = DroppedFiles::default();
        files.record("settings", paths(&["a.png"]));
        files.record("settings-2", paths(&["b.png"]));
        files.clear("settings");

        assert_eq!(files.take("settings-2"), paths(&["b.png"]));
    }
}
