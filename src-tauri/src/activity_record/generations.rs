//! Activity record generations: their ids, folders, creation, opening and pruning.
use super::day_file::{self, BASE, EXT};
use super::key::{self, KeyStore};
use super::record::{ActivityEntry, TransitionDetector};
use super::store::local_date;
use crate::log_rotation::{dated_files_since, prune_older_than, RETENTION};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use time::{Date, UtcOffset};

const GENERATION_PREFIX: &str = "gen-";

pub(super) struct Opened {
    pub(super) generation: String,
    pub(super) key: [u8; 32],
    pub(super) detector: TransitionDetector,
    pub(super) entries: Vec<ActivityEntry>,
    pub(super) gap_start: Option<i64>,
}

pub(super) struct OpenedOutcome {
    pub(super) opened: Opened,
    pub(super) opened_new: bool,
}

/// Opens the current generation's key, or creates a new generation when the key cannot be read.
pub(super) fn open(
    root: &Path,
    offset: UtcOffset,
    keys: Arc<dyn KeyStore>,
    now_ms: i64,
) -> Option<OpenedOutcome> {
    let cutoff = local_date(now_ms, offset) - RETENTION;
    let (generation, key, entries, opened_new) = match current_generation(root) {
        Some((generation, dir)) => {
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
                    (generation, key, entries, false)
                }
                None => {
                    let (generation, key) = create_generation(root, keys.as_ref(), now_ms)?;
                    (generation, key, Vec::new(), true)
                }
            }
        }
        None => {
            let (generation, key) = create_generation(root, keys.as_ref(), now_ms)?;
            (generation, key, Vec::new(), false)
        }
    };
    Some(OpenedOutcome {
        opened: Opened {
            generation,
            key,
            detector: TransitionDetector::default(),
            entries,
            gap_start: None,
        },
        opened_new,
    })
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
    try_list(root).unwrap_or_default()
}

pub(super) fn try_list(root: &Path) -> io::Result<Vec<(String, PathBuf)>> {
    let mut found = Vec::new();
    for entry in fs::read_dir(root)? {
        let entry = entry?;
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
    Ok(found)
}

pub(super) fn generation_ms(name: &str) -> Option<i64> {
    name.strip_prefix(GENERATION_PREFIX)?
        .parse::<i64>()
        .ok()
        .filter(|ms| *ms >= 0)
}

/// Prunes old day files and temporary files of every generation, removing emptied ones with their credential.
pub(super) fn prune(
    root: &Path,
    cutoff: Date,
    keys: Option<&dyn KeyStore>,
    keep: Option<&str>,
) -> Vec<String> {
    let mut removed = Vec::new();
    for (name, dir) in list(root) {
        prune_older_than(&dir, BASE, EXT, cutoff);
        remove_tmp_files(&dir);
        if Some(name.as_str()) == keep || has_day_file(&dir) {
            continue;
        }
        if let Err(error) = fs::remove_dir_all(&dir) {
            log::warn!("activity_generation_remove_failed error={error}");
            continue;
        }
        removed.push(name.clone());
        if let Some(keys) = keys {
            if let Err(error) = keys.delete(&name) {
                log::warn!("activity_key_delete_failed error={error}");
            }
        }
    }
    removed
}

fn remove_tmp_files(dir: &Path) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let is_tmp = entry
            .file_name()
            .to_str()
            .is_some_and(|name| name.ends_with(".enc.tmp"));
        let is_file = entry
            .file_type()
            .map(|kind| kind.is_file())
            .unwrap_or(false);
        if is_tmp && is_file {
            if let Err(error) = fs::remove_file(entry.path()) {
                log::warn!("activity_tmp_remove_failed error={error}");
            }
        }
    }
}

fn has_day_file(dir: &Path) -> bool {
    !dated_files_since(dir, BASE, EXT, Date::MIN).is_empty()
}
