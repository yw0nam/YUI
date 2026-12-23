//! The activity record store: encrypted day files, in-memory entries, configure, reads and delete.
use super::cipher;
use super::key::{self, KeyStore};
use super::record::{ActivityEntry, RecordKind, Sample, TransitionDetector};
use crate::log_rotation::{parse_dated_name, prune_older_than, DateRotatingFile, RETENTION};
use serde::Serialize;
use std::collections::HashSet;
use std::fs::{self, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};
use time::{Date, OffsetDateTime, UtcOffset};

const BASE: &str = "activity";
const EXT: &str = "enc";
const GENERATION_PREFIX: &str = "gen-";
const SIMILAR_LIMIT: usize = 5;

/// The switches and excluded apps the main window sends.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Configure {
    pub enabled: bool,
    pub paused: bool,
    pub excluded: Vec<String>,
}

/// The record's state for the status command.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ActivityStatus {
    pub on: bool,
    pub paused: bool,
    pub opened_new: bool,
    pub titles_readable: bool,
}

struct Opened {
    generation: String,
    key: [u8; 32],
    detector: TransitionDetector,
    entries: Vec<ActivityEntry>,
    last_date: Option<Date>,
}

struct State {
    root: PathBuf,
    offset: UtcOffset,
    keys: Option<Arc<dyn KeyStore>>,
    enabled: bool,
    paused: bool,
    excluded: Vec<String>,
    opened: Option<Opened>,
    opened_new: bool,
}

pub struct ActivityStore {
    state: Mutex<State>,
}

impl ActivityStore {
    pub fn new(root: PathBuf, offset: UtcOffset, keys: Option<Arc<dyn KeyStore>>) -> Self {
        Self {
            state: Mutex::new(State {
                root,
                offset,
                keys,
                enabled: false,
                paused: false,
                excluded: Vec::new(),
                opened: None,
                opened_new: false,
            }),
        }
    }

    /// Applies the switches and opens the current generation when the record is turned on.
    pub fn configure(&self, config: Configure, now_ms: i64) -> ActivityStatus {
        let mut state = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        state.enabled = config.enabled;
        state.paused = config.paused;
        state.excluded = config.excluded;
        if state.enabled && state.opened.is_none() {
            open(&mut state, now_ms);
        }
        status_of(&state)
    }

    /// Records the transitions of one poll sample while the record is on, not paused and not excluded.
    pub fn observe(&self, sample: Sample, now_ms: i64) {
        let mut state = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        if !state.enabled || state.paused || is_excluded(&state.excluded, sample.app.as_deref()) {
            return;
        }
        let State {
            root,
            offset,
            keys,
            opened,
            ..
        } = &mut *state;
        let Some(opened) = opened.as_mut() else {
            return;
        };
        let records = opened.detector.step(&sample, now_ms);
        if records.is_empty() {
            return;
        }
        let date = local_date(now_ms, *offset);
        let dir = root.join(&opened.generation);
        let path = DateRotatingFile::dated_path(&dir, BASE, EXT, date);
        for record in records {
            let Ok(json) = serde_json::to_vec(&record) else {
                log::warn!("activity_encode_failed");
                continue;
            };
            let line = match cipher::encrypt_line(&opened.key, &json) {
                Ok(line) => line,
                Err(error) => {
                    log::warn!("activity_encrypt_failed error={error}");
                    continue;
                }
            };
            if let Err(error) = append_line(&path, &line) {
                log::warn!("activity_write_failed error={error}");
                continue;
            }
            opened.entries.push(record);
        }
        if opened.last_date != Some(date) {
            opened.last_date = Some(date);
            let cutoff = date - RETENTION;
            prune_older_than(&dir, BASE, EXT, cutoff);
            if let Some(keys) = keys.as_deref() {
                sweep_other_generations(root, &opened.generation, cutoff, keys);
            }
        }
    }

    /// Entries of the current generation at or after `now_ms - minutes`, excluding excluded apps.
    pub fn recent(&self, minutes: u32, now_ms: i64) -> Vec<ActivityEntry> {
        let state = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        let State {
            opened, excluded, ..
        } = &*state;
        let Some(opened) = opened else {
            return Vec::new();
        };
        let since = now_ms - i64::from(minutes) * 60_000;
        opened
            .entries
            .iter()
            .filter(|entry| entry.ts >= since && !is_excluded(excluded, entry.app.as_deref()))
            .cloned()
            .collect()
    }

    /// Up to five entries of earlier days similar to the given title, exact title matches first.
    pub fn similar(&self, _app: &str, title: &str, now_ms: i64) -> Vec<ActivityEntry> {
        let state = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        let State {
            opened,
            excluded,
            offset,
            ..
        } = &*state;
        let Some(opened) = opened else {
            return Vec::new();
        };
        let today = local_date(now_ms, *offset);
        let query_words = words(title);
        let can_share = query_words.len() >= 3;
        let mut exact = Vec::new();
        let mut shared = Vec::new();
        for entry in &opened.entries {
            if entry.kind != RecordKind::AppChange
                || is_excluded(excluded, entry.app.as_deref())
                || local_date(entry.ts, *offset) >= today
            {
                continue;
            }
            let Some(entry_title) = entry.title.as_deref() else {
                continue;
            };
            if entry_title == title {
                exact.push(entry.clone());
            } else if can_share {
                let entry_words = words(entry_title);
                let common = query_words
                    .iter()
                    .filter(|word| entry_words.contains(*word))
                    .count();
                if common * 2 >= query_words.len() {
                    shared.push(entry.clone());
                }
            }
        }
        exact.sort_by(|a, b| b.ts.cmp(&a.ts));
        shared.sort_by(|a, b| b.ts.cmp(&a.ts));
        exact
            .into_iter()
            .chain(shared)
            .take(SIMILAR_LIMIT)
            .collect()
    }

    /// Window entries whose app or title contains `query`, newest first, at most `limit`.
    pub fn search(&self, query: &str, limit: usize) -> Vec<ActivityEntry> {
        let needle = query.trim().to_lowercase();
        if needle.is_empty() || limit == 0 {
            return Vec::new();
        }
        let state = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        let State {
            opened, excluded, ..
        } = &*state;
        let Some(opened) = opened else {
            return Vec::new();
        };
        opened
            .entries
            .iter()
            .rev()
            .filter(|entry| {
                entry.kind == RecordKind::AppChange
                    && !is_excluded(excluded, entry.app.as_deref())
                    && (entry
                        .app
                        .as_deref()
                        .is_some_and(|app| app.to_lowercase().contains(&needle))
                        || entry
                            .title
                            .as_deref()
                            .is_some_and(|title| title.to_lowercase().contains(&needle)))
            })
            .take(limit)
            .cloned()
            .collect()
    }

    /// Removes every entry at or after `ms`, rewriting the touched day files of the current generation.
    pub fn delete_since(&self, ms: i64, now_ms: i64) -> Result<(), String> {
        let mut state = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        let State {
            root,
            offset,
            opened,
            ..
        } = &mut *state;
        let offset = *offset;
        let start = local_date(ms, offset);
        let end = local_date(now_ms, offset);
        if start > end {
            return Ok(());
        }
        let root_path: &Path = root;
        let dirs = match fs::read_dir(root_path) {
            Ok(dirs) => dirs,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
            Err(error) => {
                log::warn!("activity_delete_failed error={error}");
                return Err("activity delete incomplete".into());
            }
        };
        let mut failures = 0usize;
        for entry in dirs.flatten() {
            let Some(name) = entry.file_name().to_str().map(str::to_owned) else {
                continue;
            };
            if generation_ms(&name).is_none() {
                continue;
            }
            let dir = entry.path();
            if !dir.is_dir() {
                continue;
            }
            let is_current = opened.as_ref().is_some_and(|open| open.generation == name);
            let Ok(files) = fs::read_dir(&dir) else {
                failures += 1;
                continue;
            };
            for file in files.flatten() {
                let Some(file_name) = file.file_name().to_str().map(str::to_owned) else {
                    continue;
                };
                let Some(date) = parse_dated_name(&file_name, BASE, EXT) else {
                    continue;
                };
                if date < start || date > end {
                    continue;
                }
                let path = file.path();
                if is_current {
                    let current = opened.as_mut().expect("current generation is open");
                    match rewrite_day(&path, &current.key, ms) {
                        Ok(()) => current.entries.retain(|entry| {
                            !(entry.ts >= ms && local_date(entry.ts, offset) == date)
                        }),
                        Err(error) => {
                            log::warn!("activity_delete_file_failed error={error}");
                            failures += 1;
                        }
                    }
                } else if let Err(error) = fs::remove_file(&path) {
                    log::warn!("activity_delete_file_failed error={error}");
                    failures += 1;
                }
            }
        }
        if failures > 0 {
            return Err("activity delete incomplete".into());
        }
        Ok(())
    }

    pub fn status(&self) -> ActivityStatus {
        let state = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        status_of(&state)
    }
}

fn status_of(state: &State) -> ActivityStatus {
    ActivityStatus {
        on: state.enabled && state.opened.is_some(),
        paused: state.paused,
        opened_new: state.opened_new,
        titles_readable: titles_readable(),
    }
}

fn titles_readable() -> bool {
    #[cfg(target_os = "macos")]
    {
        crate::screenshot::screen_capture_preflight() == Some(true)
    }
    #[cfg(target_os = "windows")]
    {
        true
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        false
    }
}

fn open(state: &mut State, now_ms: i64) {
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
    let existing = current_generation(root_path);
    let (generation, key, entries) = match existing {
        Some((generation, dir)) => {
            prune_older_than(&dir, BASE, EXT, cutoff);
            match keys.load(&generation) {
                Ok(Some(key)) => {
                    let entries = load_generation(&dir, &key);
                    (generation, key, entries)
                }
                Ok(None) => {
                    log::warn!("activity_key_missing generation={generation}");
                    let Some((generation, key)) =
                        create_generation(root_path, keys.as_ref(), now_ms)
                    else {
                        return;
                    };
                    *opened_new = true;
                    (generation, key, Vec::new())
                }
                Err(error) => {
                    log::warn!("activity_key_read_failed generation={generation} error={error}");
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
    let mut found = Vec::new();
    for entry in fs::read_dir(root).ok()?.flatten() {
        let Some(name) = entry.file_name().to_str().map(str::to_owned) else {
            continue;
        };
        let Some(ms) = generation_ms(&name) else {
            continue;
        };
        let path = entry.path();
        if path.is_dir() {
            found.push((ms, name, path));
        }
    }
    found.sort_by(|a, b| (a.0, &a.1).cmp(&(b.0, &b.1)));
    found.pop().map(|(_, name, path)| (name, path))
}

fn generation_ms(name: &str) -> Option<i64> {
    name.strip_prefix(GENERATION_PREFIX)?
        .parse::<i64>()
        .ok()
        .filter(|ms| *ms >= 0)
}

fn load_generation(dir: &Path, key: &[u8; 32]) -> Vec<ActivityEntry> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut files: Vec<(Date, PathBuf)> = entries
        .flatten()
        .filter(|entry| {
            entry
                .file_type()
                .map(|kind| kind.is_file())
                .unwrap_or(false)
        })
        .filter_map(|entry| {
            let name = entry.file_name();
            let date = parse_dated_name(name.to_str()?, BASE, EXT)?;
            Some((date, entry.path()))
        })
        .collect();
    files.sort_by_key(|(date, _)| *date);
    let mut entries = Vec::new();
    for (_, path) in files {
        match read_entries(&path, key) {
            Ok(mut found) => entries.append(&mut found),
            Err(error) => log::warn!("activity_read_failed error={error}"),
        }
    }
    entries
}

fn sweep_other_generations(root: &Path, current: &str, cutoff: Date, keys: &dyn KeyStore) {
    let Ok(entries) = fs::read_dir(root) else {
        return;
    };
    for entry in entries.flatten() {
        let Some(name) = entry.file_name().to_str().map(str::to_owned) else {
            continue;
        };
        if name == current || generation_ms(&name).is_none() {
            continue;
        }
        let dir = entry.path();
        if !dir.is_dir() {
            continue;
        }
        prune_older_than(&dir, BASE, EXT, cutoff);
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
    fs::read_dir(dir).ok().is_some_and(|entries| {
        entries.flatten().any(|entry| {
            entry
                .file_type()
                .map(|kind| kind.is_file())
                .unwrap_or(false)
                && entry
                    .file_name()
                    .to_str()
                    .is_some_and(|name| parse_dated_name(name, BASE, EXT).is_some())
        })
    })
}

fn append_line(path: &Path, line: &str) -> io::Result<()> {
    let mut file = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(path)?;
    if file.metadata()?.len() > 0 {
        file.seek(SeekFrom::End(-1))?;
        let mut last = [0u8; 1];
        file.read_exact(&mut last)?;
        if last[0] != b'\n' {
            // Isolate a torn last line so this new one still reads.
            file.write_all(b"\n")?;
        }
    }
    file.write_all(format!("{line}\n").as_bytes())
}

fn read_entries(path: &Path, key: &[u8; 32]) -> Result<Vec<ActivityEntry>, String> {
    let bytes = fs::read(path).map_err(|error| error.to_string())?;
    let mut entries = Vec::new();
    for raw in bytes.split(|&byte| byte == b'\n') {
        if raw.is_empty() {
            continue;
        }
        let Ok(line) = std::str::from_utf8(raw) else {
            log::warn!("activity_line_skipped");
            continue;
        };
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let parsed = cipher::decrypt_line(key, line)
            .ok()
            .and_then(|plain| serde_json::from_slice::<ActivityEntry>(&plain).ok());
        match parsed {
            Some(entry) => entries.push(entry),
            None => log::warn!("activity_line_skipped"),
        }
    }
    Ok(entries)
}

fn rewrite_day(path: &Path, key: &[u8; 32], ms: i64) -> Result<(), String> {
    let kept: Vec<ActivityEntry> = read_entries(path, key)?
        .into_iter()
        .filter(|entry| entry.ts < ms)
        .collect();
    let tmp = path.with_extension("enc.tmp");
    let result = write_encrypted(&tmp, key, &kept)
        .and_then(|()| fs::rename(&tmp, path).map_err(|error| error.to_string()));
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
}

fn write_encrypted(path: &Path, key: &[u8; 32], entries: &[ActivityEntry]) -> Result<(), String> {
    let mut file = OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(true)
        .open(path)
        .map_err(|error| error.to_string())?;
    for entry in entries {
        let json = serde_json::to_vec(entry).map_err(|error| error.to_string())?;
        let line = cipher::encrypt_line(key, &json)?;
        file.write_all(format!("{line}\n").as_bytes())
            .map_err(|error| error.to_string())?;
    }
    file.flush().map_err(|error| error.to_string())
}

fn local_date(ms: i64, offset: UtcOffset) -> Date {
    OffsetDateTime::from_unix_timestamp_nanos(i128::from(ms) * 1_000_000)
        .ok()
        .and_then(|time| time.checked_to_offset(offset))
        .map(|time| time.date())
        .unwrap_or_else(|| OffsetDateTime::UNIX_EPOCH.date())
}

fn words(title: &str) -> HashSet<String> {
    title.split_whitespace().map(str::to_lowercase).collect()
}

fn is_excluded(excluded: &[String], app: Option<&str>) -> bool {
    let Some(app) = app else {
        return false;
    };
    let app = app.trim().to_lowercase();
    excluded
        .iter()
        .any(|name| name.trim().to_lowercase() == app)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::activity_record::key::KeyStore;
    use crate::activity_record::record::{RecordKind, Sample};
    use std::collections::HashMap;
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
    use std::thread;
    use time::{Date, Month, UtcOffset};

    #[derive(Default)]
    struct MemoryKeys {
        keys: Mutex<HashMap<String, [u8; 32]>>,
        deny_load: AtomicBool,
        saves: AtomicUsize,
    }

    impl KeyStore for MemoryKeys {
        fn load(&self, generation: &str) -> Result<Option<[u8; 32]>, String> {
            if self.deny_load.load(Ordering::SeqCst) {
                return Err("denied".into());
            }
            Ok(self.keys.lock().unwrap().get(generation).copied())
        }

        fn save(&self, generation: &str, key: &[u8; 32]) -> Result<(), String> {
            self.saves.fetch_add(1, Ordering::SeqCst);
            self.keys
                .lock()
                .unwrap()
                .insert(generation.to_string(), *key);
            Ok(())
        }

        fn delete(&self, generation: &str) -> Result<(), String> {
            self.keys.lock().unwrap().remove(generation);
            Ok(())
        }
    }

    fn scratch(tag: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("yui_activity_{}_{}", std::process::id(), tag));
        let _ = fs::remove_dir_all(&p);
        p
    }

    fn at(y: i32, m: u8, d: u8, h: u8, min: u8) -> i64 {
        Date::from_calendar_date(y, Month::try_from(m).unwrap(), d)
            .unwrap()
            .with_hms(h, min, 0)
            .unwrap()
            .assume_utc()
            .unix_timestamp()
            * 1000
    }

    fn sample(app: &str, title: &str) -> Sample {
        Sample {
            app: Some(app.into()),
            title: Some(title.into()),
            idle_ms: Some(0),
        }
    }

    fn opened(dir: &Path, keys: Arc<MemoryKeys>, now_ms: i64) -> ActivityStore {
        let store = ActivityStore::new(dir.to_path_buf(), UtcOffset::UTC, Some(keys));
        store.configure(
            Configure {
                enabled: true,
                paused: false,
                excluded: vec![],
            },
            now_ms,
        );
        store
    }

    fn walk_files(dir: &Path) -> Vec<PathBuf> {
        let Ok(entries) = fs::read_dir(dir) else {
            return Vec::new();
        };
        let mut files = Vec::new();
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                files.extend(walk_files(&path));
            } else if path.is_file() {
                files.push(path);
            }
        }
        files
    }

    fn generation_dirs(root: &Path) -> Vec<PathBuf> {
        let Ok(entries) = fs::read_dir(root) else {
            return Vec::new();
        };
        entries
            .flatten()
            .map(|entry| entry.path())
            .filter(|path| path.is_dir())
            .collect()
    }

    fn entry(ts: i64, app: &str, title: &str) -> ActivityEntry {
        ActivityEntry {
            ts,
            kind: RecordKind::AppChange,
            app: Some(app.into()),
            title: Some(title.into()),
        }
    }

    #[test]
    fn entries_are_encrypted_on_disk() {
        let dir = scratch("ciphertext");
        let keys = Arc::new(MemoryKeys::default());
        let now = at(2026, 12, 23, 10, 0);
        let store = opened(&dir, keys.clone(), now);
        store.observe(sample("Safari", "Private Document"), now);

        assert_eq!(
            store.recent(10, now),
            vec![entry(now, "Safari", "Private Document")]
        );
        let files = walk_files(&dir);
        assert_eq!(files.len(), 1, "one day file expected: {files:?}");
        assert!(files[0].to_string_lossy().ends_with(".enc"));
        let disk = fs::read_to_string(&files[0]).unwrap();
        assert!(!disk.contains("Safari"), "app name must not be plain text");
        assert!(
            !disk.contains("Private Document"),
            "title must not be plain text"
        );
        assert!(
            !disk.contains("app_change"),
            "record kind must not be plain text"
        );

        let reopened = opened(&dir, keys.clone(), now);
        assert_eq!(
            reopened.recent(10, now),
            vec![entry(now, "Safari", "Private Document")]
        );
    }

    #[test]
    fn writes_stop_while_off_paused_or_excluded() {
        let dir = scratch("gates");
        let keys = Arc::new(MemoryKeys::default());
        let now = at(2026, 12, 23, 10, 0);
        let store = ActivityStore::new(dir.clone(), UtcOffset::UTC, Some(keys));
        store.observe(sample("Safari", "Before Switch"), now);
        assert_eq!(
            store.recent(60, now),
            vec![],
            "off before configure writes nothing"
        );
        assert!(!dir.exists(), "off before configure creates no files");

        store.configure(
            Configure {
                enabled: true,
                paused: false,
                excluded: vec!["Blender".into()],
            },
            now,
        );
        store.observe(sample("Safari", "Start Page"), now);
        store.observe(sample("blender", "model.blend"), now + 1);
        assert_eq!(
            store.recent(60, now + 2),
            vec![entry(now, "Safari", "Start Page")],
            "an excluded app writes nothing"
        );

        store.configure(
            Configure {
                enabled: true,
                paused: true,
                excluded: vec!["Blender".into()],
            },
            now + 10,
        );
        store.observe(sample("Xcode", "main.rs"), now + 10);
        assert_eq!(
            store.recent(60, now + 20),
            vec![entry(now, "Safari", "Start Page")],
            "paused writes nothing"
        );

        store.configure(
            Configure {
                enabled: true,
                paused: false,
                excluded: vec![],
            },
            now + 30,
        );
        store.observe(sample("Xcode", "main.rs"), now + 30);
        store.observe(sample("Blender", "model.blend"), now + 40);
        assert_eq!(
            store.recent(60, now + 50),
            vec![
                entry(now, "Safari", "Start Page"),
                entry(now + 30, "Xcode", "main.rs"),
                entry(now + 40, "Blender", "model.blend"),
            ]
        );

        store.configure(
            Configure {
                enabled: true,
                paused: false,
                excluded: vec!["blender".into()],
            },
            now + 60,
        );
        assert_eq!(
            store.recent(60, now + 61),
            vec![
                entry(now, "Safari", "Start Page"),
                entry(now + 30, "Xcode", "main.rs"),
            ],
            "an excluded app is not returned"
        );

        store.configure(
            Configure {
                enabled: false,
                paused: false,
                excluded: vec![],
            },
            now + 70,
        );
        store.observe(sample("Terminal", "zsh"), now + 70);
        assert_eq!(
            store.recent(60, now + 71),
            vec![
                entry(now, "Safari", "Start Page"),
                entry(now + 30, "Xcode", "main.rs"),
                entry(now + 40, "Blender", "model.blend"),
            ],
            "off writes nothing"
        );
    }

    #[test]
    fn delete_since_removes_the_span_from_memory_and_every_touched_day_file() {
        let dir = scratch("delete");
        let keys = Arc::new(MemoryKeys::default());
        let first = at(2026, 12, 22, 23, 50);
        let second = at(2026, 12, 23, 0, 5);
        let third = at(2026, 12, 23, 0, 15);
        let store = opened(&dir, keys.clone(), first);
        store.observe(sample("Safari", "Day One"), first);
        store.observe(sample("Xcode", "Day Two A"), second);
        store.observe(sample("Notes", "Day Two B"), third);
        assert_eq!(
            store.recent(60 * 24, third),
            vec![
                entry(first, "Safari", "Day One"),
                entry(second, "Xcode", "Day Two A"),
                entry(third, "Notes", "Day Two B"),
            ]
        );

        let cutoff = at(2026, 12, 22, 23, 55);
        store.delete_since(cutoff, third).unwrap();
        assert_eq!(
            store.recent(60 * 24, third),
            vec![entry(first, "Safari", "Day One")],
            "memory keeps only entries before the cutoff"
        );
        let reopened = opened(&dir, keys.clone(), third);
        assert_eq!(
            reopened.recent(60 * 24, third),
            vec![entry(first, "Safari", "Day One")],
            "every touched day file keeps only entries before the cutoff"
        );
    }

    #[test]
    fn a_denied_key_starts_a_new_generation_and_keeps_the_old_closed() {
        let dir = scratch("denied");
        let keys = Arc::new(MemoryKeys::default());
        let now = at(2026, 12, 23, 11, 0);
        let first = opened(&dir, keys.clone(), now);
        first.observe(sample("Safari", "Old Title"), now);
        assert_eq!(
            first.recent(60, now),
            vec![entry(now, "Safari", "Old Title")]
        );

        keys.deny_load.store(true, Ordering::SeqCst);
        let second = opened(&dir, keys.clone(), now + 1000);
        second.observe(sample("Xcode", "New Title"), now + 1000);
        assert_eq!(
            second.recent(60, now + 2000),
            vec![entry(now + 1000, "Xcode", "New Title")],
            "the old record stays closed"
        );
        let status = second.status();
        assert!(status.opened_new, "a denied key opens a new generation");
        assert!(status.on, "the new generation records");
        assert_eq!(
            keys.saves.load(Ordering::SeqCst),
            2,
            "the new generation has its own key"
        );
    }

    #[test]
    fn two_generations_keep_their_own_day_file_on_the_same_day() {
        let dir = scratch("two_gens");
        let keys = Arc::new(MemoryKeys::default());
        let day = at(2026, 12, 23, 9, 0);
        let first = opened(&dir, keys.clone(), day);
        first.observe(sample("Safari", "Morning"), day);
        keys.deny_load.store(true, Ordering::SeqCst);
        let second = opened(&dir, keys.clone(), day + 60_000);
        second.observe(sample("Xcode", "Afternoon"), day + 60_000);
        assert_eq!(
            second.recent(120, day + 120_000),
            vec![entry(day + 60_000, "Xcode", "Afternoon")]
        );

        let dirs = generation_dirs(&dir);
        assert_eq!(dirs.len(), 2, "two generations on one day");
        for generation in &dirs {
            let files = walk_files(generation);
            assert_eq!(
                files.len(),
                1,
                "each generation has its day file: {generation:?}"
            );
            assert_eq!(files[0].file_name().unwrap(), "activity_2026-12-23.enc");
        }

        keys.deny_load.store(false, Ordering::SeqCst);
        let reopened = opened(&dir, keys.clone(), day + 120_000);
        assert_eq!(
            reopened.recent(120, day + 120_000),
            vec![entry(day + 60_000, "Xcode", "Afternoon")]
        );
    }

    #[test]
    fn a_torn_last_line_is_skipped_and_new_writes_survive() {
        let dir = scratch("torn");
        let keys = Arc::new(MemoryKeys::default());
        let now = at(2026, 12, 23, 12, 0);
        let store = opened(&dir, keys.clone(), now);
        store.observe(sample("Safari", "Kept"), now);
        assert_eq!(store.recent(60, now), vec![entry(now, "Safari", "Kept")]);

        let path = walk_files(&dir).into_iter().next().unwrap();
        let mut content = fs::read_to_string(&path).unwrap();
        content.push_str("AAAA");
        fs::write(&path, content).unwrap();

        let reopened = opened(&dir, keys.clone(), now + 1000);
        assert_eq!(
            reopened.recent(60, now + 1000),
            vec![entry(now, "Safari", "Kept")],
            "a torn last line is skipped on reading"
        );
        reopened.observe(sample("Xcode", "After Torn"), now + 1000);
        let again = opened(&dir, keys.clone(), now + 2000);
        assert_eq!(
            again.recent(60, now + 2000),
            vec![
                entry(now, "Safari", "Kept"),
                entry(now + 1000, "Xcode", "After Torn"),
            ],
            "a line written after a torn line is kept"
        );
    }

    #[test]
    fn configure_from_two_callers_is_serialised() {
        let dir = scratch("configure_race");
        let keys = Arc::new(MemoryKeys::default());
        let now = at(2026, 12, 23, 13, 0);
        let store = Arc::new(ActivityStore::new(
            dir.clone(),
            UtcOffset::UTC,
            Some(keys.clone()),
        ));
        let first = {
            let store = store.clone();
            thread::spawn(move || {
                for _ in 0..20 {
                    store.configure(
                        Configure {
                            enabled: true,
                            paused: false,
                            excluded: vec!["b".into()],
                        },
                        now,
                    );
                }
            })
        };
        let second = {
            let store = store.clone();
            thread::spawn(move || {
                for _ in 0..20 {
                    store.configure(
                        Configure {
                            enabled: true,
                            paused: true,
                            excluded: vec!["a".into()],
                        },
                        now,
                    );
                }
            })
        };
        first.join().unwrap();
        second.join().unwrap();

        assert_eq!(
            keys.saves.load(Ordering::SeqCst),
            1,
            "two callers open one generation"
        );
        assert_eq!(generation_dirs(&dir).len(), 1, "one generation folder");
        let paused = store.status().paused;
        store.observe(sample("a", "first"), now + 1);
        store.observe(sample("b", "second"), now + 2);
        let got = store.recent(60, now + 3);
        if paused {
            assert_eq!(got, vec![], "a paused configure wrote nothing");
        } else {
            assert_eq!(
                got,
                vec![entry(now + 1, "a", "first")],
                "an unpaused configure excluded b only"
            );
        }
    }
}
