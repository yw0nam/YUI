//! Session-scoped local access grants, subsumption, and snapshot emission.

use serde::Serialize;
use std::path::Path;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum GrantScope {
    ReadDropped,
    Read,
    ReadWrite,
    Exec,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct GrantDto {
    pub id: String,
    pub preset_id: String,
    pub name: String,
    pub display_path: String,
    pub scope: GrantScope,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct DroppedGrantItemDto {
    pub kind: String,
    pub path: String,
    pub display_path: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct DroppedInspectDto {
    pub path: String,
    pub name: String,
    pub kind: String,
    pub display_path: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct LocalAccessSnapshot {
    pub revision: u64,
    pub grants: Vec<GrantDto>,
}

pub struct LocalAccessStore {
    _private: (),
}

impl LocalAccessStore {
    pub fn new(emit: impl Fn(&LocalAccessSnapshot) + Send + Sync + 'static) -> Self {
        let _ = emit;
        Self { _private: () }
    }

    pub fn grant_dropped(
        &self,
        preset_id: &str,
        paths: &[String],
    ) -> Result<Vec<DroppedGrantItemDto>, String> {
        let _ = (preset_id, paths);
        Err("stub".into())
    }

    pub fn grant_folder(
        &self,
        preset_id: &str,
        folder_path: &str,
        scope: GrantScope,
    ) -> Result<GrantDto, String> {
        let _ = (preset_id, folder_path, scope);
        Err("stub".into())
    }

    pub fn grant_exec(&self, preset_id: &str) -> Result<GrantDto, String> {
        let _ = preset_id;
        Err("stub".into())
    }

    pub fn list(&self) -> Vec<GrantDto> {
        vec![]
    }

    pub fn take_back(&self, grant_id: &str) -> bool {
        let _ = grant_id;
        false
    }

    pub fn take_back_all(&self) {}

    pub fn clear_preset(&self, preset_id: &str) {
        let _ = preset_id;
    }

    pub fn check_read(&self, preset_id: &str, canonical_path: &Path) -> bool {
        let _ = (preset_id, canonical_path);
        false
    }

    pub fn check_write(&self, preset_id: &str, canonical_path: &Path) -> bool {
        let _ = (preset_id, canonical_path);
        false
    }

    pub fn check_exec(&self, preset_id: &str) -> bool {
        let _ = preset_id;
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};
    use tempfile::tempdir;

    #[test]
    fn parent_read_write_subsumes_narrower_grants_so_take_back_leaves_zero_access() {
        let dir = tempdir().unwrap();
        let sub = dir.path().join("sub");
        std::fs::create_dir(&sub).unwrap();
        let file = sub.join("note.txt");
        std::fs::write(&file, "hi").unwrap();

        let store = LocalAccessStore::new(|_| {});
        store
            .grant_dropped("p1", &[file.to_string_lossy().into_owned()])
            .unwrap();
        store
            .grant_folder("p1", &sub.to_string_lossy(), GrantScope::Read)
            .unwrap();

        let parent_grant = store
            .grant_folder("p1", &dir.path().to_string_lossy(), GrantScope::ReadWrite)
            .unwrap();

        // Subsumed ReadDropped and Read grants are removed.
        assert_eq!(store.list().len(), 1);
        assert!(store.check_read("p1", &std::fs::canonicalize(&file).unwrap()));
        assert!(store.check_write("p1", &std::fs::canonicalize(&file).unwrap()));

        assert!(store.take_back(&parent_grant.id));
        assert!(store.list().is_empty());
        assert!(!store.check_read("p1", &std::fs::canonicalize(&file).unwrap()));
        assert!(!store.check_write("p1", &std::fs::canonicalize(&file).unwrap()));
    }

    #[test]
    fn clear_preset_only_removes_target_preset_and_emits_snapshot() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("a.txt");
        std::fs::write(&file, "a").unwrap();

        let revisions = Arc::new(Mutex::new(Vec::new()));
        let rev_clone = revisions.clone();
        let store = LocalAccessStore::new(move |snap| {
            rev_clone.lock().unwrap().push(snap.revision);
        });

        store
            .grant_dropped("p1", &[file.to_string_lossy().into_owned()])
            .unwrap();
        store.grant_exec("p1").unwrap();
        store.grant_exec("p2").unwrap();

        store.clear_preset("p1");
        let remaining = store.list();
        assert_eq!(remaining.len(), 1);
        assert_eq!(remaining[0].preset_id, "p2");
        assert!(!store.check_exec("p1"));
        assert!(store.check_exec("p2"));
        assert_eq!(*revisions.lock().unwrap(), vec![1, 2, 3, 4]);
    }
}
