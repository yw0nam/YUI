//! Session-scoped local access grants, subsumption, and snapshot emission.

use super::path_guard::{canonicalize_existing_str, display_path};
use serde::Serialize;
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
    next_id: u64,
    revision: u64,
}

impl StoreState {
    fn alloc_id(&mut self) -> String {
        self.next_id += 1;
        format!("grant-{}", self.next_id)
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

/// Inspects dropped paths for UI display without recording any grants.
pub fn inspect_dropped(paths: &[String]) -> Vec<DroppedInspectDto> {
    let mut out = Vec::with_capacity(paths.len());
    for raw in paths {
        let Ok(canonical) = canonicalize_existing_str(raw) else {
            continue;
        };
        let Ok(meta) = std::fs::metadata(&canonical) else {
            continue;
        };
        let kind = if meta.is_dir() { "folder" } else { "file" };
        out.push(DroppedInspectDto {
            path: canonical.to_string_lossy().into_owned(),
            name: path_name(&canonical),
            kind: kind.into(),
            display_path: display_path(&canonical),
        });
    }
    out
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
                next_id: 0,
                revision: 0,
            }),
            emit: Box::new(emit),
        }
    }

    fn publish(&self, mut state: MutexGuard<'_, StoreState>) {
        state.revision += 1;
        let snapshot = state.snapshot();
        drop(state);
        (self.emit)(&snapshot);
    }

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

        let mut state = lock(&self.state);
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
        Ok(items)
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

    pub fn take_back(&self, grant_id: &str) -> bool {
        let mut state = lock(&self.state);
        let before = state.grants.len();
        state.grants.retain(|g| g.id != grant_id);
        let removed = state.grants.len() != before;
        if removed {
            self.publish(state);
        }
        removed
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
