//! Activity record generations: their ids, folders, creation, opening and sweep.
use super::day_file::{self, BASE, EXT};
use super::key::{self, KeyStore};
use super::record::{ActivityEntry, TransitionDetector};
use super::store::{local_date, State};
use crate::log_rotation::{dated_files_since, prune_older_than, RETENTION};
use std::fs;
use std::path::{Path, PathBuf};
use time::Date;

const GENERATION_PREFIX: &str = "gen-";

pub(super) struct Opened {
    pub(super) generation: String,
    pub(super) key: [u8; 32],
    pub(super) detector: TransitionDetector,
    pub(super) entries: Vec<ActivityEntry>,
    pub(super) last_date: Option<Date>,
}

/// Opens the current generation's key, or creates a new generation when the key cannot be read.
pub(super) fn open(state: &mut State, now_ms: i64) {
    let State {
        root,
        offset,
        keys,
        opened,
        opened_new,
        ..
    } = state;
    let Some(keys) = keys.clone() else {
        return;
    };
    if opened.is_some() {
        return;
    }
    let today = local_date(now_ms, *offset);
    let cutoff = today - RETENTION;
    let root_path: &Path = root;
    let (generation, key, entries) = match current_generation(root_path) {
        Some((generation, dir)) => {
            prune_older_than(&dir, BASE, EXT, cutoff);
            let readable = match keys.load(&generation) {
                Ok(Some(key)) => Some(key),
                Ok(None) => {
                    log::warn!("activity_key_missing generation={generation}");
                    None
                }
                Err(error) => {
                    log::warn!("activity_key_read_failed generation={generation} error={error}");
                    None
                }
            };
            match readable {
                Some(key) => {
                    let entries = day_file::load_generation(&dir, &key, cutoff);
                    (generation, key, entries)
                }
                None => {
                    let Some((generation, key)) =
                        create_generation(root_path, keys.as_ref(), now_ms)
                    else {
                        return;
                    };
                    *opened_new = true;
                    (generation, key, Vec::new())
                }
            }
        }
        None => {
            let Some((generation, key)) = create_generation(root_path, keys.as_ref(), now_ms)
            else {
                return;
            };
            (generation, key, Vec::new())
        }
    };
    sweep_other_generations(root_path, &generation, cutoff, keys.as_ref());
    *opened = Some(Opened {
        generation,
        key,
        detector: TransitionDetector::default(),
        entries,
        last_date: Some(today),
    });
}

fn create_generation(root: &Path, keys: &dyn KeyStore, now_ms: i64) -> Option<(String, [u8; 32])> {
    let generation = format!("{GENERATION_PREFIX}{}", next_generation_ms(root, now_ms));
    let key = match key::generate_key() {
        Ok(key) => key,
        Err(error) => {
            log::warn!("activity_key_generate_failed error={error}");
            return None;
        }
    };
    let dir = root.join(&generation);
    if let Err(error) = fs::create_dir_all(&dir) {
        log::warn!("activity_dir_create_failed error={error}");
        return None;
    }
    if let Err(error) = keys.save(&generation, &key) {
        log::warn!("activity_key_save_failed error={error}");
        let _ = fs::remove_dir(&dir);
        return None;
    }
    Some((generation, key))
}

fn next_generation_ms(root: &Path, now_ms: i64) -> i64 {
    let max = fs::read_dir(root)
        .ok()
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name();
            let ms = generation_ms(name.to_str()?)?;
            entry.path().is_dir().then_some(ms)
        })
        .max();
    match max {
        Some(ms) => now_ms.max(ms.saturating_add(1)),
        None => now_ms,
    }
}

fn current_generation(root: &Path) -> Option<(String, PathBuf)> {
    let mut found = list(root);
    found.sort_by_key(|(name, _)| generation_ms(name).unwrap_or(i64::MIN));
    found.pop()
}

/// Every valid generation folder under `root`.
pub(super) fn list(root: &Path) -> Vec<(String, PathBuf)> {
    let mut found = Vec::new();
    for entry in fs::read_dir(root).ok().into_iter().flatten().flatten() {
        let Some(name) = entry.file_name().to_str().map(str::to_owned) else {
            continue;
        };
        if generation_ms(&name).is_none() {
            continue;
        }
        let path = entry.path();
        if path.is_dir() {
            found.push((name, path));
        }
    }
    found
}

pub(super) fn generation_ms(name: &str) -> Option<i64> {
    name.strip_prefix(GENERATION_PREFIX)?
        .parse::<i64>()
        .ok()
        .filter(|ms| *ms >= 0)
}

pub(super) fn prune_day_files(dir: &Path, cutoff: Date) {
    prune_older_than(dir, BASE, EXT, cutoff);
}

pub(super) fn sweep_other_generations(
    root: &Path,
    current: &str,
    cutoff: Date,
    keys: &dyn KeyStore,
) {
    for (name, dir) in list(root) {
        if name == current {
            continue;
        }
        prune_day_files(&dir, cutoff);
        if has_day_file(&dir) {
            continue;
        }
        if let Err(error) = fs::remove_dir_all(&dir) {
            log::warn!("activity_generation_remove_failed error={error}");
            continue;
        }
        if let Err(error) = keys.delete(&name) {
            log::warn!("activity_key_delete_failed error={error}");
        }
    }
}

fn has_day_file(dir: &Path) -> bool {
    !dated_files_since(dir, BASE, EXT, Date::MIN).is_empty()
}
