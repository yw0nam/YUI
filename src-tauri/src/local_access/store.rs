//! Session-scoped local access grants, subsumption, and snapshot emission.

use super::path_guard::{canonicalize_existing_str, display_path};
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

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
    pub id: String,
    pub name: String,
    pub kind: String,
    pub display_path: String,
}

#[derive(Clone, Debug)]
struct PendingDrop {
    id: String,
    canonical: PathBuf,
    is_dir: bool,
    name: String,
    display_path: String,
    taken: bool,
}

#[derive(Clone, Debug)]
struct PendingFolderRequest {
    preset_id: String,
    canonical_folder: PathBuf,
    scope: GrantScope,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct LocalAccessSnapshot {
    pub revision: u64,
    pub grants: Vec<GrantDto>,
}

#[derive(Clone, Debug)]
struct GrantEntry {
    id: String,
    preset_id: String,
    name: String,
    canonical_path: Option<PathBuf>,
    display_path: String,
    is_dir: bool,
    scope: GrantScope,
}

impl GrantEntry {
    fn to_dto(&self) -> GrantDto {
        GrantDto {
            id: self.id.clone(),
            preset_id: self.preset_id.clone(),
            name: self.name.clone(),
            display_path: self.display_path.clone(),
            scope: self.scope,
        }
    }
}

struct StoreState {
    grants: Vec<GrantEntry>,
    pending_drops: HashMap<String, Vec<PendingDrop>>,
    pending_requests: HashMap<String, PendingFolderRequest>,
    next_id: u64,
    revision: u64,
}

impl StoreState {
    fn alloc_id(&mut self) -> String {
        self.next_id += 1;
        format!("grant-{}", self.next_id)
    }

    fn alloc_token(&mut self, prefix: &str) -> String {
        self.next_id += 1;
        format!("{prefix}-{}", self.next_id)
    }

    fn snapshot(&self) -> LocalAccessSnapshot {
        LocalAccessSnapshot {
            revision: self.revision,
            grants: self.grants.iter().map(GrantEntry::to_dto).collect(),
        }
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn path_name(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| display_path(path))
}

pub struct LocalAccessStore {
    state: Mutex<StoreState>,
    emit: Box<dyn Fn(&LocalAccessSnapshot) + Send + Sync>,
}

impl LocalAccessStore {
    pub fn new(emit: impl Fn(&LocalAccessSnapshot) + Send + Sync + 'static) -> Self {
        Self {
            state: Mutex::new(StoreState {
                grants: Vec::new(),
                pending_drops: HashMap::new(),
                pending_requests: HashMap::new(),
                next_id: 0,
                revision: 0,
            }),
            emit: Box::new(emit),
        }
    }

    /// Records OS-dropped paths for a character window without granting access yet.
    pub fn record_window_drop(&self, window_label: &str, raw_paths: &[PathBuf]) {
        let mut resolved = Vec::with_capacity(raw_paths.len());
        for raw in raw_paths {
            let Ok(canonical) = std::fs::canonicalize(raw) else {
                continue;
            };
            let Ok(meta) = std::fs::metadata(&canonical) else {
                continue;
            };
            resolved.push((
                canonical.clone(),
                meta.is_dir(),
                path_name(&canonical),
                display_path(&canonical),
            ));
        }
        let mut state = lock(&self.state);
        let mut items = Vec::with_capacity(resolved.len());
        for (canonical, is_dir, name, disp) in resolved {
            let id = state.alloc_token("drop");
            items.push(PendingDrop {
                id,
                canonical,
                is_dir,
                name,
                display_path: disp,
                taken: false,
            });
        }
        state
            .pending_drops
            .entry(window_label.to_owned())
            .or_default()
            .extend(items);
    }

    /// Returns newly dropped items for `window_label` as opaque IDs without granting access yet.
    pub fn take_window_dropped(&self, window_label: &str) -> Vec<DroppedInspectDto> {
        let mut state = lock(&self.state);
        let Some(entries) = state.pending_drops.get_mut(window_label) else {
            return Vec::new();
        };
        let mut out = Vec::new();
        for entry in entries.iter_mut() {
            if entry.taken {
                continue;
            }
            entry.taken = true;
            out.push(DroppedInspectDto {
                id: entry.id.clone(),
                name: entry.name.clone(),
                kind: if entry.is_dir { "folder" } else { "file" }.into(),
                display_path: entry.display_path.clone(),
            });
        }
        out
    }

    pub fn clear_window_drops(&self, window_label: &str) {
        lock(&self.state).pending_drops.remove(window_label);
    }

    /// Consumes OS-recorded drop IDs for `window_label` atomically and activates session read grants.
    pub fn grant_dropped_ids(
        &self,
        window_label: &str,
        preset_id: &str,
        ids: &[String],
    ) -> Result<Vec<DroppedGrantItemDto>, String> {
        let mut state = lock(&self.state);
        let entries = state
            .pending_drops
            .get(window_label)
            .ok_or_else(|| "error: dropped item not found".to_owned())?;
        let mut resolved = Vec::with_capacity(ids.len());
        for id in ids {
            let found = entries
                .iter()
                .find(|entry| &entry.id == id)
                .ok_or_else(|| "error: dropped item not found".to_owned())?;
            resolved.push((found.canonical.clone(), found.is_dir));
        }
        if let Some(entries) = state.pending_drops.get_mut(window_label) {
            entries.retain(|entry| !ids.contains(&entry.id));
        }
        Ok(self.apply_dropped_grants(state, preset_id, resolved))
    }

    /// Records a pending folder-grant request minted by Rust `NeedsGrant` so the webview redeems only an opaque token.
    pub fn mint_folder_request(
        &self,
        preset_id: &str,
        canonical_folder: PathBuf,
        scope: GrantScope,
    ) -> String {
        let mut state = lock(&self.state);
        let token = state.alloc_token("req");
        state.pending_requests.insert(
            token.clone(),
            PendingFolderRequest {
                preset_id: preset_id.to_owned(),
                canonical_folder,
                scope,
            },
        );
        token
    }

    /// Redeems a Rust-minted folder-grant token and activates that exact folder grant.
    pub fn redeem_folder_request(&self, request_token: &str) -> Result<GrantDto, String> {
        let req = lock(&self.state)
            .pending_requests
            .remove(request_token)
            .ok_or_else(|| "error: unknown or expired folder grant request".to_owned())?;
        self.grant_folder(
            &req.preset_id,
            &req.canonical_folder.to_string_lossy(),
            req.scope,
        )
    }

    fn apply_dropped_grants(
        &self,
        mut state: MutexGuard<'_, StoreState>,
        preset_id: &str,
        resolved: Vec<(PathBuf, bool)>,
    ) -> Vec<DroppedGrantItemDto> {
        let mut items = Vec::with_capacity(resolved.len());
        let mut changed = false;

        for (canonical, is_dir) in resolved {
            let disp = display_path(&canonical);
            items.push(DroppedGrantItemDto {
                kind: if is_dir { "folder" } else { "file" }.into(),
                path: canonical.to_string_lossy().into_owned(),
                display_path: disp.clone(),
            });

            let already_covered = state.grants.iter().any(|g| {
                g.preset_id == preset_id
                    && matches!(
                        g.scope,
                        GrantScope::ReadDropped | GrantScope::Read | GrantScope::ReadWrite
                    )
                    && g.canonical_path.as_deref().is_some_and(|gp| {
                        if g.is_dir {
                            canonical.starts_with(gp)
                        } else {
                            canonical == gp
                        }
                    })
            });
            if !already_covered {
                let id = state.alloc_id();
                state.grants.push(GrantEntry {
                    id,
                    preset_id: preset_id.to_owned(),
                    name: path_name(&canonical),
                    canonical_path: Some(canonical),
                    display_path: disp,
                    is_dir,
                    scope: GrantScope::ReadDropped,
                });
                changed = true;
            }
        }

        if changed {
            self.publish(state);
        }
        items
    }

    fn publish(&self, mut state: MutexGuard<'_, StoreState>) {
        state.revision += 1;
        let snapshot = state.snapshot();
        drop(state);
        (self.emit)(&snapshot);
    }

    #[cfg(test)]
    pub fn grant_dropped(
        &self,
        preset_id: &str,
        paths: &[String],
    ) -> Result<Vec<DroppedGrantItemDto>, String> {
        let mut resolved = Vec::with_capacity(paths.len());
        for raw in paths {
            let canonical = canonicalize_existing_str(raw)?;
            let meta = std::fs::metadata(&canonical).map_err(|e| format!("error: {e}"))?;
            resolved.push((canonical, meta.is_dir()));
        }
        let state = lock(&self.state);
        Ok(self.apply_dropped_grants(state, preset_id, resolved))
    }

    pub fn grant_folder(
        &self,
        preset_id: &str,
        folder_path: &str,
        scope: GrantScope,
    ) -> Result<GrantDto, String> {
        if !matches!(scope, GrantScope::Read | GrantScope::ReadWrite) {
            return Err("error: folder grant scope must be read or read_write".into());
        }
        let canonical = canonicalize_existing_str(folder_path)?;
        let meta = std::fs::metadata(&canonical).map_err(|e| format!("error: {e}"))?;
        if !meta.is_dir() {
            return Err("error: grant_folder path must be an existing directory".into());
        }

        let mut state = lock(&self.state);

        // Remove subsumed narrower grants inside this folder so revoking the parent leaves zero access.
        state.grants.retain(|g| {
            if g.preset_id != preset_id {
                return true;
            }
            let Some(gp) = g.canonical_path.as_deref() else {
                return true;
            };
            if !gp.starts_with(&canonical) {
                return true;
            }
            match scope {
                GrantScope::ReadWrite => !matches!(
                    g.scope,
                    GrantScope::ReadDropped | GrantScope::Read | GrantScope::ReadWrite
                ),
                GrantScope::Read => !matches!(g.scope, GrantScope::ReadDropped | GrantScope::Read),
                _ => true,
            }
        });

        let id = state.alloc_id();
        let entry = GrantEntry {
            id,
            preset_id: preset_id.to_owned(),
            name: path_name(&canonical),
            display_path: display_path(&canonical),
            canonical_path: Some(canonical),
            is_dir: true,
            scope,
        };
        let dto = entry.to_dto();
        state.grants.push(entry);
        self.publish(state);
        Ok(dto)
    }

    pub fn grant_exec(&self, preset_id: &str) -> Result<GrantDto, String> {
        let mut state = lock(&self.state);
        if let Some(existing) = state
            .grants
            .iter()
            .find(|g| g.preset_id == preset_id && g.scope == GrantScope::Exec)
        {
            return Ok(existing.to_dto());
        }
        let id = state.alloc_id();
        let entry = GrantEntry {
            id,
            preset_id: preset_id.to_owned(),
            name: "Exec".into(),
            canonical_path: None,
            display_path: String::new(),
            is_dir: false,
            scope: GrantScope::Exec,
        };
        let dto = entry.to_dto();
        state.grants.push(entry);
        self.publish(state);
        Ok(dto)
    }

    pub fn list(&self) -> Vec<GrantDto> {
        lock(&self.state)
            .grants
            .iter()
            .map(GrantEntry::to_dto)
            .collect()
    }

    pub fn take_back(&self, grant_id: &str) -> Option<GrantDto> {
        let mut state = lock(&self.state);
        let idx = state.grants.iter().position(|g| g.id == grant_id)?;
        let removed = state.grants.remove(idx).to_dto();
        self.publish(state);
        Some(removed)
    }

    pub fn take_back_all(&self) {
        let mut state = lock(&self.state);
        if state.grants.is_empty() {
            return;
        }
        state.grants.clear();
        self.publish(state);
    }

    pub fn clear_preset(&self, preset_id: &str) {
        let mut state = lock(&self.state);
        let before = state.grants.len();
        state.grants.retain(|g| g.preset_id != preset_id);
        if state.grants.len() != before {
            self.publish(state);
        }
    }

    pub fn check_read(&self, preset_id: &str, canonical_path: &Path) -> bool {
        let state = lock(&self.state);
        state.grants.iter().any(|g| {
            g.preset_id == preset_id
                && matches!(
                    g.scope,
                    GrantScope::ReadDropped | GrantScope::Read | GrantScope::ReadWrite
                )
                && g.canonical_path.as_deref().is_some_and(|gp| {
                    if g.is_dir {
                        canonical_path.starts_with(gp)
                    } else {
                        canonical_path == gp
                    }
                })
        })
    }

    pub fn check_write(&self, preset_id: &str, canonical_path: &Path) -> bool {
        let state = lock(&self.state);
        state.grants.iter().any(|g| {
            g.preset_id == preset_id
                && g.scope == GrantScope::ReadWrite
                && g.canonical_path.as_deref().is_some_and(|gp| {
                    if g.is_dir {
                        canonical_path.starts_with(gp)
                    } else {
                        canonical_path == gp
                    }
                })
        })
    }

    pub fn check_exec(&self, preset_id: &str) -> bool {
        let state = lock(&self.state);
        state
            .grants
            .iter()
            .any(|g| g.preset_id == preset_id && g.scope == GrantScope::Exec)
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

        assert!(store.take_back(&parent_grant.id).is_some());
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

    #[test]
    fn window_drop_ids_and_folder_request_tokens_bind_to_rust_recorded_paths() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("notes.md");
        std::fs::write(&file, "hi").unwrap();
        let canonical_dir = std::fs::canonicalize(dir.path()).unwrap();
        let canonical_file = std::fs::canonicalize(&file).unwrap();

        let store = LocalAccessStore::new(|_| {});
        store.record_window_drop("main", std::slice::from_ref(&file));
        let dropped = store.take_window_dropped("main");
        assert_eq!(dropped.len(), 1);
        assert!(store.take_window_dropped("main").is_empty());
        assert!(!store.check_read("p1", &canonical_file));

        // Another window cannot redeem main's drop ID.
        assert!(store
            .grant_dropped_ids("pet-2", "p1", &[dropped[0].id.clone()])
            .is_err());

        let attached = store
            .grant_dropped_ids("main", "p1", &[dropped[0].id.clone()])
            .unwrap();
        assert_eq!(attached.len(), 1);
        assert!(store.check_read("p1", &canonical_file));
        // Consumed once.
        assert!(store
            .grant_dropped_ids("main", "p1", &[dropped[0].id.clone()])
            .is_err());

        // Folder request token redeems once and activates the recorded scope.
        let token = store.mint_folder_request("p1", canonical_dir.clone(), GrantScope::ReadWrite);
        assert!(!store.check_write("p1", &canonical_file));
        let grant = store.redeem_folder_request(&token).unwrap();
        assert_eq!(grant.scope, GrantScope::ReadWrite);
        assert!(store.check_write("p1", &canonical_file));
        assert!(store.redeem_folder_request(&token).is_err());
    }
}
