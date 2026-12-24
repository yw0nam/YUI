//! The activity record store: in-memory entries, configure, reads and delete.
use super::cipher;
use super::day_file::{self, BASE, EXT};
use super::generations::{self, Opened};
use super::key::KeyStore;
use super::record::{ActivityEntry, RecordKind, Sample};
use crate::log_rotation::{try_dated_files_since, RETENTION};
use serde::Serialize;
use std::collections::HashSet;
use std::fs;
use std::io;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, PoisonError};
use time::{Date, Duration, OffsetDateTime, UtcOffset};

const SIMILAR_LIMIT: usize = 5;
const WORK_BREAK_MS: i64 = 10 * 60_000;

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
    /// Turned on, and the record could not open.
    pub failed: bool,
    pub paused: bool,
    pub opened_new: bool,
    pub titles_readable: bool,
}

/// The front window's computed work stretch and days seen.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct ActivityFacts {
    pub worked_minutes: u64,
    pub days_seen: usize,
}

#[derive(Default)]
struct WorkStreak {
    start_ms: Option<i64>,
    last_input_ms: Option<i64>,
    last_counted_ms: Option<i64>,
}

pub(super) struct State {
    pub(super) root: PathBuf,
    pub(super) offset: UtcOffset,
    pub(super) keys: Option<Arc<dyn KeyStore>>,
    enabled: bool,
    paused: bool,
    excluded: Vec<String>,
    pub(super) opened: Option<Opened>,
    pub(super) opened_new: bool,
    failed: bool,
    last_prune: Option<Date>,
    worked: WorkStreak,
}

pub struct ActivityStore {
    state: Mutex<State>,
    opening: Mutex<()>,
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
                failed: false,
                last_prune: None,
                worked: WorkStreak::default(),
            }),
            opening: Mutex::new(()),
        }
    }

    fn lock_state(&self) -> std::sync::MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn lock_opening(&self) -> std::sync::MutexGuard<'_, ()> {
        self.opening.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Applies the switches, prunes expired files and opens the current generation when turned on.
    pub fn configure(&self, config: Configure, now_ms: i64) -> ActivityStatus {
        {
            let mut state = self.lock_state();
            state.enabled = config.enabled;
            state.paused = config.paused;
            state.excluded = config.excluded;
        }
        let _opening = self.lock_opening();
        self.prune_locked(now_ms);
        self.open_if_needed(now_ms);
        let mut state = self.lock_state();
        state.failed = state.enabled && state.opened.is_none();
        status_of(&state)
    }

    /// Records the transitions of one poll sample while the record is on, not paused and not excluded.
    pub fn observe(&self, sample: Sample, now_ms: i64) {
        self.prune_due(now_ms);
        let mut state = self.lock_state();
        let State {
            root,
            offset,
            excluded,
            opened,
            enabled,
            paused,
            worked,
            ..
        } = &mut *state;
        let Some(opened) = opened.as_mut() else {
            return;
        };
        let skipped = !*enabled || *paused || is_excluded(excluded, sample.app.as_deref());
        if skipped {
            opened.gap_start.get_or_insert(now_ms);
            opened.detector.reset();
            return;
        }
        if let Some(idle_ms) = sample.idle_ms {
            let input_ms = now_ms.saturating_sub(i64::try_from(idle_ms).unwrap_or(i64::MAX));
            let pause = worked
                .last_input_ms
                .is_some_and(|prev| input_ms - prev >= WORK_BREAK_MS);
            let gap = worked
                .last_counted_ms
                .is_some_and(|prev| now_ms - prev >= WORK_BREAK_MS);
            if worked.start_ms.is_none() || pause || gap {
                worked.start_ms = Some(input_ms);
            }
            worked.last_input_ms = Some(input_ms);
            worked.last_counted_ms = Some(now_ms);
        }
        let mut records = Vec::new();
        if let Some(gap_start) = opened.gap_start.take() {
            records.push(ActivityEntry {
                ts: gap_start,
                kind: RecordKind::Gap,
                app: None,
                title: None,
            });
        }
        records.extend(opened.detector.step(&sample, now_ms));
        if records.is_empty() {
            return;
        }
        let offset = *offset;
        let dir = root.join(&opened.generation);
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
            let path = day_file::day_path(&dir, local_date(record.ts, offset));
            if let Err(error) = day_file::append_line(&path, &line) {
                log::warn!("activity_write_failed error={error}");
                continue;
            }
            opened.entries.push(record);
        }
    }

    /// Entries of the current generation at or after `now_ms - minutes`, excluding excluded apps.
    pub fn recent(&self, minutes: u32, now_ms: i64) -> Vec<ActivityEntry> {
        let state = self.lock_state();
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
    pub fn similar(&self, title: &str, now_ms: i64) -> Vec<ActivityEntry> {
        let state = self.lock_state();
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
        let query = normalized_title(title);
        let query_words = words(&query);
        let can_share = query_words.len() >= 3;
        let mut exact = Vec::new();
        let mut shared = Vec::new();
        for entry in &opened.entries {
            if entry.kind != RecordKind::AppChange || is_excluded(excluded, entry.app.as_deref()) {
                continue;
            }
            let day = local_date(entry.ts, *offset);
            if day >= today {
                continue;
            }
            let Some(entry_title) = entry.title.as_deref() else {
                continue;
            };
            let normalized = normalized_title(entry_title);
            if normalized == query {
                exact.push((day, normalized, entry.clone()));
            } else if can_share {
                let entry_words = words(&normalized);
                let common = query_words
                    .iter()
                    .filter(|word| entry_words.contains(*word))
                    .count();
                if common * 2 >= query_words.len() {
                    shared.push((day, normalized, entry.clone()));
                }
            }
        }
        exact.sort_by_key(|a| std::cmp::Reverse(a.2.ts));
        shared.sort_by_key(|a| std::cmp::Reverse(a.2.ts));
        let mut seen = HashSet::new();
        exact
            .into_iter()
            .chain(shared)
            .filter(|(day, normalized, _)| seen.insert((*day, normalized.clone())))
            .map(|(_, _, entry)| entry)
            .take(SIMILAR_LIMIT)
            .collect()
    }

    /// Worked minutes in the present stretch and local days `app` with `title` was seen.
    pub fn facts(&self, app: &str, title: &str) -> ActivityFacts {
        let state = self.lock_state();
        if is_excluded(&state.excluded, Some(app)) {
            return ActivityFacts {
                worked_minutes: 0,
                days_seen: 0,
            };
        }
        let worked_minutes = match (state.worked.start_ms, state.worked.last_input_ms) {
            (Some(start), Some(last)) => ((last - start).max(0) / 60_000) as u64,
            _ => 0,
        };
        let days_seen = match &state.opened {
            Some(opened) => {
                let query = normalized_title(title);
                let mut days = HashSet::new();
                for entry in &opened.entries {
                    if entry.kind != RecordKind::AppChange || entry.app.as_deref() != Some(app) {
                        continue;
                    }
                    let Some(entry_title) = entry.title.as_deref() else {
                        continue;
                    };
                    if normalized_title(entry_title) == query {
                        days.insert(local_date(entry.ts, state.offset));
                    }
                }
                days.len()
            }
            None => 0,
        };
        ActivityFacts {
            worked_minutes,
            days_seen,
        }
    }

    /// Window entries whose app or title contains `query`, newest first, at most `limit`.
    pub fn search(&self, query: &str, limit: usize) -> Result<Vec<ActivityEntry>, String> {
        let needle = query.trim().to_lowercase();
        if needle.is_empty() || limit == 0 {
            return Ok(Vec::new());
        }
        let state = self.lock_state();
        let State {
            opened,
            excluded,
            enabled,
            ..
        } = &*state;
        let Some(opened) = opened else {
            return if *enabled {
                Err("activity record is not open".into())
            } else {
                Ok(Vec::new())
            };
        };
        Ok(opened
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
            .collect())
    }

    /// Removes every entry at or after `ms`, rewriting each generation's touched day files with its key.
    pub fn delete_since(&self, ms: i64) -> Result<(), String> {
        let _opening = self.lock_opening();
        let (root, offset, keys, opened) = {
            let state = self.lock_state();
            (
                state.root.clone(),
                state.offset,
                state.keys.clone(),
                state
                    .opened
                    .as_ref()
                    .map(|opened| (opened.generation.clone(), opened.key)),
            )
        };
        let listed = match generations::try_list(&root) {
            Ok(listed) => listed,
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                self.finish_delete(ms);
                return Ok(());
            }
            Err(error) => {
                log::warn!("activity_delete_failed error={error}");
                return Err("activity delete incomplete".into());
            }
        };
        let start = local_date(ms, offset) - Duration::days(1);
        let mut parts = Vec::new();
        for (name, dir) in listed {
            let key = match &opened {
                Some((generation, key)) if generation == &name => Some(*key),
                _ => match &keys {
                    Some(keys) => match keys.load(&name) {
                        Ok(key) => key,
                        Err(error) => {
                            log::warn!("activity_key_read_failed generation={name} error={error}");
                            None
                        }
                    },
                    None => None,
                },
            };
            parts.push((dir, key));
        }
        let mut failures = 0usize;
        let mut state = self.lock_state();
        for (dir, key) in parts {
            let files = match try_dated_files_since(&dir, BASE, EXT, start) {
                Ok(files) => files,
                Err(error) => {
                    log::warn!("activity_delete_failed error={error}");
                    failures += 1;
                    continue;
                }
            };
            if files.is_empty() {
                continue;
            }
            for path in files {
                let result = match &key {
                    Some(key) => day_file::rewrite_day(&path, key, ms),
                    None => fs::remove_file(&path).map_err(|error| error.to_string()),
                };
                if let Err(error) = result {
                    log::warn!("activity_delete_file_failed error={error}");
                    failures += 1;
                }
            }
        }
        if let Some(opened) = state.opened.as_mut() {
            opened.entries.retain(|entry| entry.ts < ms);
            opened.detector.reset();
        }
        state.worked = WorkStreak::default();
        drop(state);
        if failures > 0 {
            return Err("activity delete incomplete".into());
        }
        Ok(())
    }

    fn finish_delete(&self, ms: i64) {
        let mut state = self.lock_state();
        if let Some(opened) = state.opened.as_mut() {
            opened.entries.retain(|entry| entry.ts < ms);
            opened.detector.reset();
        }
        state.worked = WorkStreak::default();
    }

    fn prune_due(&self, now_ms: i64) {
        let due = {
            let state = self.lock_state();
            let today = local_date(now_ms, state.offset);
            state.last_prune != Some(today)
        };
        if !due {
            return;
        }
        let Ok(_opening) = self.opening.try_lock() else {
            return;
        };
        self.prune_locked(now_ms);
    }

    fn prune_locked(&self, now_ms: i64) {
        let (root, offset, keys, keep) = {
            let state = self.lock_state();
            let keep = state
                .opened
                .as_ref()
                .filter(|_| state.enabled)
                .map(|opened| opened.generation.clone());
            (state.root.clone(), state.offset, state.keys.clone(), keep)
        };
        let cutoff = local_date(now_ms, offset) - RETENTION;
        let removed = generations::prune(&root, cutoff, keys.as_deref(), keep.as_deref());
        let mut state = self.lock_state();
        if state
            .opened
            .as_ref()
            .is_some_and(|opened| removed.contains(&opened.generation))
        {
            state.opened = None;
        }
        if let Some(opened) = state.opened.as_mut() {
            opened
                .entries
                .retain(|entry| local_date(entry.ts, offset) >= cutoff);
        }
        state.last_prune = Some(local_date(now_ms, offset));
    }

    fn open_if_needed(&self, now_ms: i64) {
        let (root, offset, keys) = {
            let state = self.lock_state();
            if !state.enabled || state.opened.is_some() {
                return;
            }
            (state.root.clone(), state.offset, state.keys.clone())
        };
        let Some(keys) = keys else {
            return;
        };
        let outcome = generations::open(&root, offset, keys, now_ms);
        let mut state = self.lock_state();
        if state.opened.is_none() {
            if let Some(outcome) = outcome {
                state.opened = Some(outcome.opened);
                if outcome.opened_new {
                    state.opened_new = true;
                }
            }
        }
    }

    pub fn status(&self) -> ActivityStatus {
        status_of(&self.lock_state())
    }
}

fn status_of(state: &State) -> ActivityStatus {
    ActivityStatus {
        on: state.enabled && state.opened.is_some(),
        failed: state.failed,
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

pub(super) fn local_date(ms: i64, offset: UtcOffset) -> Date {
    OffsetDateTime::from_unix_timestamp_nanos(i128::from(ms) * 1_000_000)
        .ok()
        .and_then(|time| time.checked_to_offset(offset))
        .map(|time| time.date())
        .unwrap_or_else(|| OffsetDateTime::UNIX_EPOCH.date())
}

fn words(title: &str) -> HashSet<String> {
    title
        .split_whitespace()
        .filter(|word| word.chars().any(char::is_alphanumeric))
        .map(str::to_lowercase)
        .collect()
}

fn normalized_title(title: &str) -> String {
    strip_unread_prefix(title.trim()).trim().to_lowercase()
}

fn strip_unread_prefix(title: &str) -> &str {
    let Some(rest) = title.strip_prefix('(') else {
        return title;
    };
    let Some(close) = rest.find(')') else {
        return title;
    };
    let count = &rest[..close];
    if count.is_empty() || !count.chars().all(|c| c.is_ascii_digit()) {
        return title;
    }
    match rest[close + 1..].strip_prefix(' ') {
        Some(rest) => rest.trim_start(),
        None => title,
    }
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
    use std::sync::mpsc;
    use std::thread;
    use std::time::{Duration, Instant};
    use time::{Date, Month, UtcOffset};

    type Block = (mpsc::Sender<()>, mpsc::Receiver<()>);

    #[derive(Default)]
    struct MemoryKeys {
        keys: Mutex<HashMap<String, [u8; 32]>>,
        deny_load: AtomicBool,
        deny_save: AtomicBool,
        block_load: Mutex<Option<Block>>,
        saves: AtomicUsize,
    }

    impl KeyStore for MemoryKeys {
        fn load(&self, generation: &str) -> Result<Option<[u8; 32]>, String> {
            if let Some((entered, release)) = self.block_load.lock().unwrap().take() {
                let _ = entered.send(());
                let _ = release.recv();
            }
            if self.deny_load.load(Ordering::SeqCst) {
                return Err("denied".into());
            }
            Ok(self.keys.lock().unwrap().get(generation).copied())
        }

        fn save(&self, generation: &str, key: &[u8; 32]) -> Result<(), String> {
            if self.deny_save.load(Ordering::SeqCst) {
                return Err("save denied".into());
            }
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

    fn idle_sample(app: &str, title: &str, idle_ms: Option<u64>) -> Sample {
        Sample {
            app: Some(app.into()),
            title: Some(title.into()),
            idle_ms,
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

    fn gap(ts: i64) -> ActivityEntry {
        ActivityEntry {
            ts,
            kind: RecordKind::Gap,
            app: None,
            title: None,
        }
    }

    fn idle(ts: i64, kind: RecordKind) -> ActivityEntry {
        ActivityEntry {
            ts,
            kind,
            app: Some("Safari".into()),
            title: Some("Page".into()),
        }
    }

    fn titles(entries: Vec<ActivityEntry>) -> Vec<String> {
        entries
            .into_iter()
            .map(|entry| entry.title.unwrap_or_default())
            .collect()
    }

    fn files(root: &Path) -> Vec<String> {
        walk_files(root)
            .into_iter()
            .filter_map(|path| {
                path.file_name()
                    .and_then(|name| name.to_str())
                    .map(str::to_owned)
            })
            .collect()
    }

    fn on_config(excluded: &[&str]) -> Configure {
        Configure {
            enabled: true,
            paused: false,
            excluded: excluded.iter().map(|name| (*name).into()).collect(),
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
        store.observe(sample("Safari", "Start Page"), now + 30);
        store.observe(sample("Blender", "model.blend"), now + 40);
        assert_eq!(
            store.recent(60, now + 50),
            vec![
                entry(now, "Safari", "Start Page"),
                gap(now + 1),
                entry(now + 30, "Safari", "Start Page"),
                entry(now + 40, "Blender", "model.blend"),
            ],
            "the window in front is written again after the gap"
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
                gap(now + 1),
                entry(now + 30, "Safari", "Start Page"),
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
                gap(now + 1),
                entry(now + 30, "Safari", "Start Page"),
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
        store.delete_since(cutoff).unwrap();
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
    fn a_denied_key_opens_a_new_generation_with_its_own_day_file_and_keeps_the_old_closed() {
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
        let reopened = opened(&dir, keys.clone(), now + 2000);
        assert_eq!(
            reopened.recent(60, now + 2000),
            vec![entry(now + 1000, "Xcode", "New Title")],
            "the old record stays closed after reopening"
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
        let setup = opened(&dir, keys.clone(), now);
        setup.observe(sample("Safari", "Before"), now);
        drop(setup);
        assert_eq!(
            keys.saves.load(Ordering::SeqCst),
            1,
            "one generation to start"
        );
        keys.deny_load.store(true, Ordering::SeqCst);
        let store = Arc::new(ActivityStore::new(
            dir.clone(),
            UtcOffset::UTC,
            Some(keys.clone()),
        ));
        let (entered_tx, entered_rx) = mpsc::channel();
        let (release_tx, release_rx) = mpsc::channel();
        *keys.block_load.lock().unwrap() = Some((entered_tx, release_rx));

        let first = {
            let store = store.clone();
            thread::spawn(move || {
                store.configure(
                    Configure {
                        enabled: true,
                        paused: false,
                        excluded: vec!["b".into()],
                    },
                    now,
                )
            })
        };
        entered_rx
            .recv_timeout(Duration::from_secs(5))
            .expect("the first configure loads the key");
        let second = {
            let store = store.clone();
            thread::spawn(move || {
                store.configure(
                    Configure {
                        enabled: true,
                        paused: true,
                        excluded: vec!["a".into()],
                    },
                    now,
                )
            })
        };
        let deadline = Instant::now() + Duration::from_secs(5);
        while !store.status().paused {
            assert!(
                Instant::now() < deadline,
                "the second configure sets its switches"
            );
            thread::sleep(Duration::from_millis(1));
        }
        // Give the second caller time to reach the open while the first holds it blocked.
        thread::sleep(Duration::from_millis(100));
        release_tx.send(()).unwrap();
        let first_status = first.join().unwrap();
        let second_status = second.join().unwrap();

        assert_eq!(
            keys.saves.load(Ordering::SeqCst),
            2,
            "two callers open one new generation"
        );
        assert_eq!(
            generation_dirs(&dir).len(),
            2,
            "the old generation and one new generation"
        );
        assert!(first_status.on);
        assert!(second_status.on);
        assert!(store.status().paused);
        store.observe(sample("a", "first"), now + 1);
        store.observe(sample("b", "second"), now + 2);
        assert_eq!(
            store.recent(60, now + 3),
            vec![],
            "a paused configure writes nothing"
        );
    }

    fn within<T: Send + 'static>(
        store: &Arc<ActivityStore>,
        probe: impl FnOnce(&ActivityStore) -> T + Send + 'static,
    ) -> Option<T> {
        let (tx, rx) = mpsc::channel();
        let store = store.clone();
        thread::spawn(move || {
            let _ = tx.send(probe(&store));
        });
        rx.recv_timeout(Duration::from_secs(5)).ok()
    }

    #[test]
    fn a_blocked_key_load_does_not_hold_the_state_lock() {
        let dir = scratch("lock");
        let keys = Arc::new(MemoryKeys::default());
        let now = at(2026, 12, 23, 10, 0);
        {
            let first = opened(&dir, keys.clone(), now);
            first.observe(sample("Safari", "Before"), now);
        }
        let (entered_tx, entered_rx) = mpsc::channel();
        let (release_tx, release_rx) = mpsc::channel();
        *keys.block_load.lock().unwrap() = Some((entered_tx, release_rx));
        let store = Arc::new(ActivityStore::new(
            dir.clone(),
            UtcOffset::UTC,
            Some(keys.clone()),
        ));
        let opener = {
            let store = store.clone();
            thread::spawn(move || store.configure(on_config(&[]), now + 1000))
        };
        entered_rx
            .recv_timeout(Duration::from_secs(5))
            .expect("the key load must start");

        let observe_returned = within(&store, move |store| {
            store.observe(sample("Xcode", "During"), now)
        })
        .is_some();
        let status_returned = within(&store, |store| store.status()).is_some();
        let recent_returned = within(&store, move |store| store.recent(30, now)).is_some();
        let pause = {
            let store = store.clone();
            thread::spawn(move || {
                store.configure(
                    Configure {
                        enabled: true,
                        paused: true,
                        excluded: vec![],
                    },
                    now,
                )
            })
        };
        let deadline = Instant::now() + Duration::from_secs(5);
        let paused = loop {
            match within(&store, |store| store.status().paused) {
                Some(true) => break Some(true),
                other if Instant::now() >= deadline => break other,
                _ => thread::sleep(Duration::from_millis(10)),
            }
        };

        release_tx.send(()).unwrap();
        let opened_status = opener.join().unwrap();
        let paused_status = pause.join().unwrap();
        store.observe(sample("Notes", "After"), now + 2000);

        assert!(observe_returned, "observe returns while a key load blocks");
        assert!(status_returned, "status returns while a key load blocks");
        assert!(recent_returned, "recent returns while a key load blocks");
        assert_eq!(paused, Some(true), "a pause sent meanwhile holds");
        assert!(opened_status.on);
        assert!(paused_status.paused);
        assert_eq!(
            store.recent(60, now + 3000),
            vec![entry(now, "Safari", "Before")],
            "the paused record writes nothing after the open completes"
        );
    }

    #[test]
    fn entries_outlive_fourteen_days_only() {
        let dir = scratch("retention_days");
        let keys = Arc::new(MemoryKeys::default());
        let day = at(2026, 12, 1, 10, 0);
        let store = opened(&dir, keys.clone(), day);
        store.observe(sample("Safari", "Old Window"), day);

        let day14 = day + 14 * 86_400_000;
        store.configure(on_config(&[]), day14);
        assert_eq!(
            titles(store.search("Old Window", 5).unwrap()),
            vec!["Old Window"],
            "an entry 14 days old stays in memory"
        );
        assert!(
            files(&dir).iter().any(|name| name.contains("2026-12-01")),
            "its day file stays on disk"
        );

        let day15 = day + 15 * 86_400_000;
        store.configure(Configure::default(), day15);
        assert!(
            store.search("Old Window", 5).unwrap().is_empty(),
            "an entry past 14 days leaves memory"
        );
        assert!(
            !files(&dir).iter().any(|name| name.contains("2026-12-01")),
            "its day file leaves disk"
        );
    }

    #[test]
    fn retention_prunes_every_generation_and_temporary_files_whatever_the_switches() {
        let dir = scratch("retention_generations");
        let keys = Arc::new(MemoryKeys::default());
        let day = at(2026, 12, 1, 10, 0);
        let first = opened(&dir, keys.clone(), day);
        first.observe(sample("Safari", "Old"), day);
        keys.deny_load.store(true, Ordering::SeqCst);
        let later = day + 5 * 86_400_000;
        let second = opened(&dir, keys.clone(), later);
        second.observe(sample("Xcode", "Kept"), later);
        let tmp = walk_files(&dir)
            .into_iter()
            .find(|path| path.to_string_lossy().contains("2026-12-06"))
            .unwrap()
            .with_file_name("activity_2026-12-06.enc.tmp");
        fs::write(&tmp, "torn").unwrap();
        assert!(tmp.exists());

        let now = later + 10 * 86_400_000;
        let off = ActivityStore::new(dir.clone(), UtcOffset::UTC, Some(keys.clone()));
        off.configure(Configure::default(), now);

        assert_eq!(
            generation_dirs(&dir).len(),
            1,
            "the emptied generation is removed"
        );
        assert!(
            !walk_files(&dir)
                .iter()
                .any(|path| path.to_string_lossy().ends_with(".enc.tmp")),
            "leftover temporary files are removed"
        );
        assert_eq!(
            keys.keys.lock().unwrap().len(),
            1,
            "the emptied generation's credential is removed"
        );
        assert!(
            files(&dir).iter().any(|name| name.ends_with(".enc")),
            "the kept generation's day file stays"
        );
    }

    #[test]
    fn a_day_roll_during_the_run_prunes_old_files_and_memory() {
        let dir = scratch("retention_observe");
        let keys = Arc::new(MemoryKeys::default());
        let day = at(2026, 12, 1, 10, 0);
        let store = opened(&dir, keys.clone(), day);
        store.observe(sample("Safari", "Old Window"), day);
        let day15 = day + 15 * 86_400_000;
        store.observe(sample("Xcode", "New Window"), day15);
        assert!(
            store.search("Old Window", 5).unwrap().is_empty(),
            "old entries leave memory on the day roll"
        );
        assert!(
            !files(&dir).iter().any(|name| name.contains("2026-12-01")),
            "old day files leave disk on the day roll"
        );
        assert_eq!(
            titles(store.search("New Window", 5).unwrap()),
            vec!["New Window"]
        );
    }

    #[test]
    fn delete_while_off_keeps_entries_before_the_span() {
        let dir = scratch("delete_off");
        let keys = Arc::new(MemoryKeys::default());
        let now = at(2026, 12, 23, 12, 0);
        {
            let store = opened(&dir, keys.clone(), now - 5 * 3_600_000);
            store.observe(sample("Safari", "Morning"), now - 5 * 3_600_000);
        }
        let store = ActivityStore::new(dir.clone(), UtcOffset::UTC, Some(keys.clone()));
        store.configure(Configure::default(), now);
        store.delete_since(now - 3_600_000).unwrap();
        let reopened = opened(&dir, keys.clone(), now);
        assert_eq!(
            titles(reopened.search("Morning", 5).unwrap()),
            vec!["Morning"],
            "only the asked span goes while the record is off"
        );
    }

    #[test]
    fn delete_removes_entries_filed_after_now_by_timestamp() {
        let dir = scratch("delete_clock");
        let keys = Arc::new(MemoryKeys::default());
        let now = at(2026, 12, 23, 12, 0);
        let store = opened(&dir, keys.clone(), now - 2 * 3_600_000);
        store.observe(sample("Safari", "Regular"), now - 2 * 3_600_000);
        store.observe(sample("Safari", "Future"), now + 86_400_000);
        assert_eq!(titles(store.search("Future", 5).unwrap()), vec!["Future"]);
        store.delete_since(now - 3_600_000).unwrap();
        assert!(
            store.search("Future", 5).unwrap().is_empty(),
            "entries after the span leave memory"
        );
        assert_eq!(titles(store.search("Regular", 5).unwrap()), vec!["Regular"]);
        let reopened = opened(&dir, keys.clone(), now + 86_400_000);
        assert!(
            reopened.search("Future", 5).unwrap().is_empty(),
            "a later day file is rewritten too"
        );
        assert_eq!(
            titles(reopened.search("Regular", 5).unwrap()),
            vec!["Regular"]
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_failed_delete_file_returns_an_error() {
        use std::os::unix::fs::PermissionsExt;
        let dir = scratch("delete_fail");
        let keys = Arc::new(MemoryKeys::default());
        let day1 = at(2026, 12, 22, 10, 0);
        let day2 = at(2026, 12, 23, 10, 0);
        let store = opened(&dir, keys.clone(), day1);
        store.observe(sample("Safari", "First"), day1);
        store.observe(sample("Xcode", "Second"), day2);
        let second = walk_files(&dir)
            .into_iter()
            .find(|path| path.to_string_lossy().contains("2026-12-23"))
            .unwrap();
        fs::set_permissions(&second, fs::Permissions::from_mode(0o000)).unwrap();
        let result = store.delete_since(day1 + 1);
        fs::set_permissions(&second, fs::Permissions::from_mode(0o644)).unwrap();
        assert!(
            result.is_err(),
            "a file that fails makes delete answer an error"
        );
        assert_eq!(titles(store.search("First", 5).unwrap()), vec!["First"]);
    }

    #[test]
    fn a_delete_that_keeps_no_line_removes_the_file() {
        let dir = scratch("delete_empty_file");
        let keys = Arc::new(MemoryKeys::default());
        let now = at(2026, 12, 23, 10, 0);
        let store = opened(&dir, keys.clone(), now);
        store.observe(sample("Safari", "Title"), now);
        assert_eq!(files(&dir).len(), 1, "one day file before the delete");
        store.delete_since(0).unwrap();
        assert!(
            walk_files(&dir).is_empty(),
            "no day file or temporary file stays: {:?}",
            files(&dir)
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_delete_that_cannot_list_a_folder_returns_an_error() {
        use std::os::unix::fs::PermissionsExt;
        let dir = scratch("delete_list_fail");
        let keys = Arc::new(MemoryKeys::default());
        let now = at(2026, 12, 23, 10, 0);
        let store = opened(&dir, keys.clone(), now);
        store.observe(sample("Safari", "Title"), now);
        let generation = generation_dirs(&dir).pop().unwrap();
        fs::set_permissions(&generation, fs::Permissions::from_mode(0o000)).unwrap();
        let result = store.delete_since(0);
        fs::set_permissions(&generation, fs::Permissions::from_mode(0o755)).unwrap();
        assert!(
            result.is_err(),
            "a folder that cannot be listed fails the delete"
        );
    }

    #[test]
    fn a_skipped_window_writes_a_gap_then_the_window_in_front() {
        let dir = scratch("gaps");
        let keys = Arc::new(MemoryKeys::default());
        let now = at(2026, 12, 23, 10, 0);
        let store = opened(&dir, keys.clone(), now);
        store.configure(on_config(&["Blender"]), now);
        store.observe(sample("Safari", "Page"), now);
        store.observe(sample("Blender", "scene.blend"), now + 60_000);
        assert_eq!(
            store.recent(60, now + 61_000),
            vec![entry(now, "Safari", "Page")],
            "nothing is written during the gap"
        );
        store.observe(sample("Safari", "Page"), now + 120_000);
        assert_eq!(
            store.recent(60, now + 121_000),
            vec![
                entry(now, "Safari", "Page"),
                gap(now + 60_000),
                entry(now + 120_000, "Safari", "Page"),
            ],
            "the window in front is written again after the gap"
        );
    }

    #[test]
    fn paused_and_deleted_windows_are_written_again() {
        let dir = scratch("gaps_paused_delete");
        let keys = Arc::new(MemoryKeys::default());
        let now = at(2026, 12, 23, 10, 0);
        let store = opened(&dir, keys.clone(), now);
        store.observe(sample("Safari", "Page"), now);
        store.configure(
            Configure {
                enabled: true,
                paused: true,
                excluded: vec![],
            },
            now + 10_000,
        );
        store.observe(sample("Xcode", "main.rs"), now + 20_000);
        assert_eq!(
            store.recent(60, now + 21_000),
            vec![entry(now, "Safari", "Page")],
            "paused writes nothing"
        );
        store.configure(
            Configure {
                enabled: true,
                paused: false,
                excluded: vec![],
            },
            now + 30_000,
        );
        store.observe(sample("Safari", "Page"), now + 40_000);
        assert_eq!(
            store.recent(60, now + 41_000),
            vec![
                entry(now, "Safari", "Page"),
                gap(now + 20_000),
                entry(now + 40_000, "Safari", "Page"),
            ],
            "a pause writes a gap and the window again"
        );

        store.delete_since(now + 40_000).unwrap();
        store.observe(sample("Safari", "Page"), now + 60_000);
        assert_eq!(
            store.recent(60, now + 61_000),
            vec![
                entry(now, "Safari", "Page"),
                gap(now + 20_000),
                entry(now + 60_000, "Safari", "Page"),
            ],
            "after a delete the same window is written again"
        );
    }

    #[test]
    fn idle_start_and_end_pair_across_a_gap() {
        let dir = scratch("gaps_idle");
        let keys = Arc::new(MemoryKeys::default());
        let now = at(2026, 12, 23, 10, 0);
        let store = opened(&dir, keys.clone(), now);
        let active = Sample {
            app: Some("Safari".into()),
            title: Some("Page".into()),
            idle_ms: Some(0),
        };
        let away = Sample {
            app: Some("Safari".into()),
            title: Some("Page".into()),
            idle_ms: Some(300_000),
        };
        store.observe(active.clone(), now);
        store.observe(away, now + 10_000);
        store.configure(
            Configure {
                enabled: true,
                paused: true,
                excluded: vec![],
            },
            now + 20_000,
        );
        store.observe(active.clone(), now + 30_000);
        store.configure(
            Configure {
                enabled: true,
                paused: false,
                excluded: vec![],
            },
            now + 40_000,
        );
        store.observe(active, now + 50_000);
        assert_eq!(
            store.recent(60, now + 51_000),
            vec![
                entry(now, "Safari", "Page"),
                idle(now + 10_000, RecordKind::IdleStart),
                gap(now + 30_000),
                idle(now + 50_000, RecordKind::IdleEnd),
                entry(now + 50_000, "Safari", "Page"),
            ],
            "an idle start and its end stay paired across the gap"
        );
    }

    #[test]
    fn similar_ignores_case_punctuation_and_unread_prefix_and_counts_a_title_once_a_day() {
        let dir = scratch("similar");
        let keys = Arc::new(MemoryKeys::default());
        let day = at(2026, 12, 22, 10, 0);
        let store = opened(&dir, keys.clone(), day);
        for i in 0..6 {
            store.observe(sample("M", "Report"), day + i * 10 + 1);
            store.observe(sample("M", "zzz"), day + i * 10 + 2);
        }
        store.observe(sample("C", "Cheap flights to Osaka - YouTube"), day + 100);
        store.observe(sample("C", "(4) Inbox"), day + 200);
        store.observe(sample("C", "secret.env — other-project"), day + 300);
        let next = day + 86_400_000;

        assert_eq!(
            titles(store.similar("Report", next)),
            vec!["Report"],
            "one title counts once a day"
        );
        assert_eq!(
            titles(store.similar("report", next)),
            vec!["Report"],
            "titles compare lower-case"
        );
        assert_eq!(
            titles(store.similar("(3) Inbox", next)),
            vec!["(4) Inbox"],
            "a leading unread count is ignored"
        );
        assert!(
            store.similar("Cat video - YouTube", next).is_empty(),
            "words without a letter or digit do not count"
        );
    }

    #[test]
    fn similar_skips_excluded_apps() {
        let dir = scratch("similar_excluded");
        let keys = Arc::new(MemoryKeys::default());
        let day = at(2026, 12, 22, 10, 0);
        let store = opened(&dir, keys.clone(), day);
        store.observe(sample("Mail", "Report"), day + 100);
        store.configure(
            Configure {
                enabled: true,
                paused: false,
                excluded: vec!["mail".into()],
            },
            day + 150,
        );
        let next = day + 86_400_000;
        assert!(
            store.similar("Report", next).is_empty(),
            "excluded app is skipped"
        );
        store.observe(sample("C", "Report"), day + 200);
        assert_eq!(titles(store.similar("Report", next)), vec!["Report"]);
    }

    #[test]
    fn similar_skips_todays_entries() {
        let dir = scratch("similar_today");
        let keys = Arc::new(MemoryKeys::default());
        let day = at(2026, 12, 22, 10, 0);
        let store = opened(&dir, keys.clone(), day);
        store.observe(sample("C", "Report"), day + 200);
        let next = day + 86_400_000;
        store.observe(sample("D", "Report"), next + 10);
        assert_eq!(
            titles(store.similar("Report", next + 100)),
            vec!["Report"],
            "todays entry is skipped"
        );
    }

    #[test]
    fn similar_puts_exact_matches_first_and_caps_at_five() {
        let dir = scratch("similar_limit");
        let keys = Arc::new(MemoryKeys::default());
        let day = at(2026, 12, 22, 10, 0);
        let store = opened(&dir, keys.clone(), day);
        store.observe(sample("C", "alpha beta gamma"), day);
        for i in 0..6 {
            store.observe(
                sample("C", &format!("alpha beta task {i}")),
                day + 10_000 + i * 10,
            );
        }
        let next = day + 86_400_000;
        assert_eq!(
            titles(store.similar("alpha beta gamma", next)),
            vec![
                "alpha beta gamma",
                "alpha beta task 5",
                "alpha beta task 4",
                "alpha beta task 3",
                "alpha beta task 2",
            ],
            "exact matches come first and at most five entries return"
        );
    }

    #[test]
    fn search_returns_newest_first_respects_limit_and_excludes_apps() {
        let dir = scratch("search");
        let keys = Arc::new(MemoryKeys::default());
        let now = at(2026, 12, 23, 10, 0);
        let store = opened(&dir, keys.clone(), now);
        store.observe(sample("Safari", "Alpha first"), now);
        store.observe(sample("Xcode", "Alpha second"), now + 1000);
        store.observe(sample("Hidden", "Alpha hidden"), now + 2000);
        store.configure(on_config(&["Hidden"]), now + 2500);
        store.observe(sample("Safari", "Alpha third"), now + 3000);
        let all = store.search("alpha", 10).unwrap();
        assert_eq!(
            titles(all.clone()),
            vec!["Alpha third", "Alpha second", "Alpha first"],
            "newest first and an excluded app is not returned"
        );
        assert!(all.iter().all(|entry| entry.kind == RecordKind::AppChange));
        assert_eq!(
            titles(store.search("alpha", 2).unwrap()),
            vec!["Alpha third", "Alpha second"],
            "the limit caps the rows"
        );
    }

    #[test]
    fn a_failed_key_save_leaves_the_record_off() {
        let dir = scratch("save_fail");
        let keys = Arc::new(MemoryKeys::default());
        keys.deny_save.store(true, Ordering::SeqCst);
        let store = ActivityStore::new(dir.clone(), UtcOffset::UTC, Some(keys.clone()));
        assert!(
            !store.status().failed,
            "nothing failed before main configures it"
        );
        let status = store.configure(on_config(&[]), at(2026, 12, 23, 10, 0));
        assert!(!status.on, "a failed key save leaves the record off");
        assert!(status.failed, "turned on and not open is a failure");
        assert_eq!(
            store.search("Page", 5),
            Err("activity record is not open".into())
        );
        let off = Configure {
            enabled: false,
            ..on_config(&[])
        };
        assert!(!store.configure(off, at(2026, 12, 23, 10, 1)).failed);
        store.observe(sample("Safari", "Page"), at(2026, 12, 23, 10, 0));
        assert!(store.recent(60, at(2026, 12, 23, 10, 0)).is_empty());
        assert!(
            generation_dirs(&dir).is_empty(),
            "a failed save leaves no generation folder"
        );
    }

    #[test]
    fn without_a_key_store_the_record_stays_off() {
        let dir = scratch("no_keys");
        let now = at(2026, 12, 23, 10, 0);
        let store = ActivityStore::new(dir.clone(), UtcOffset::UTC, None);
        let status = store.configure(on_config(&[]), now);
        assert!(!status.on, "without a key store the record stays off");
        assert_eq!(
            store.search("Page", 5),
            Err("activity record is not open".into())
        );
        store.observe(sample("Safari", "Page"), now);
        assert!(store.recent(60, now).is_empty());
        assert!(store.similar("Page", now).is_empty());
        assert!(!dir.exists(), "no key store writes nothing");
    }

    #[test]
    fn delete_since_zero_removes_every_entry_including_an_unreadable_generation() {
        let dir = scratch("delete_all");
        let keys = Arc::new(MemoryKeys::default());
        let now = at(2026, 12, 23, 10, 0);
        let first = opened(&dir, keys.clone(), now);
        first.observe(sample("Safari", "Old Title"), now);

        keys.deny_load.store(true, Ordering::SeqCst);
        let second = opened(&dir, keys.clone(), now + 1000);
        second.observe(sample("Xcode", "New Title"), now + 1000);
        assert_eq!(generation_dirs(&dir).len(), 2, "two generations on one day");

        second.delete_since(0).unwrap();
        assert!(
            second.recent(60 * 24 * 30, now + 2000).is_empty(),
            "memory keeps no entry of any generation"
        );
        for generation in generation_dirs(&dir) {
            for path in walk_files(&generation) {
                assert_eq!(
                    fs::metadata(&path).unwrap().len(),
                    0,
                    "no entry stays on disk: {path:?}"
                );
            }
        }

        keys.deny_load.store(false, Ordering::SeqCst);
        second.observe(sample("Notes", "Fresh"), now + 2000);
        assert_eq!(
            second.recent(60, now + 3000),
            vec![entry(now + 2000, "Notes", "Fresh")],
            "the record records again after deleting everything"
        );
        let reopened = opened(&dir, keys.clone(), now + 3000);
        assert_eq!(
            reopened.recent(60, now + 3000),
            vec![entry(now + 2000, "Notes", "Fresh")],
            "the new entry is readable on disk"
        );
        assert!(reopened.search("Old Title", 5).unwrap().is_empty());
        assert!(reopened.search("New Title", 5).unwrap().is_empty());
    }

    #[test]
    fn a_line_observed_during_a_delete_leaves_neither_disk_nor_memory() {
        let now = at(2026, 12, 23, 10, 0);
        let mut attempt = 0;
        let (dir, keys, store) = loop {
            attempt += 1;
            assert!(attempt < 100_000, "no favourable generation order");
            let dir = scratch(&format!("delete_watcher_{attempt}"));
            let keys = Arc::new(MemoryKeys::default());
            let cur = dir.join("gen-100000");
            fs::create_dir_all(&cur).unwrap();
            keys.keys
                .lock()
                .unwrap()
                .insert("gen-100000".into(), [2; 32]);
            fs::write(cur.join("activity_2026-12-23.enc"), "").unwrap();
            let old_name = format!("gen-{attempt}");
            let old = dir.join(&old_name);
            fs::create_dir_all(&old).unwrap();
            fs::write(old.join("activity_2026-12-23.enc"), "x\n").unwrap();
            keys.keys.lock().unwrap().insert(old_name, [1; 32]);
            let store = Arc::new(opened(&dir, keys.clone(), now));
            store.observe(sample("Safari", "Before"), now);
            let order: Vec<String> = generations::list(&dir).into_iter().map(|g| g.0).collect();
            if order[0] == "gen-100000" {
                break (dir, keys, store);
            }
        };
        let (entered_tx, entered_rx) = mpsc::channel();
        let (release_tx, release_rx) = mpsc::channel();
        *keys.block_load.lock().unwrap() = Some((entered_tx, release_rx));
        let deleter = {
            let store = store.clone();
            thread::spawn(move || store.delete_since(0))
        };
        entered_rx
            .recv_timeout(Duration::from_secs(5))
            .expect("the key load of the old generation must start");

        store.observe(sample("Bank", "Secret during delete"), now + 1);
        release_tx.send(()).unwrap();
        assert_eq!(deleter.join().unwrap(), Ok(()));

        assert!(
            store.recent(60, now + 2).is_empty(),
            "memory keeps no line written during the delete"
        );
        let reopened = opened(&dir, keys.clone(), now + 2);
        assert!(
            reopened.recent(60, now + 2).is_empty(),
            "disk keeps no line written during the delete"
        );
    }

    #[test]
    fn facts_worked_minutes_count_a_stretch_from_the_last_break() {
        let dir = scratch("facts_worked");
        let keys = Arc::new(MemoryKeys::default());
        let now = at(2026, 12, 23, 9, 0);
        let store = ActivityStore::new(dir.clone(), UtcOffset::UTC, Some(keys));
        assert_eq!(
            store.facts("Safari", "Doc").worked_minutes,
            0,
            "after an app start it is 0"
        );
        store.configure(on_config(&[]), now);
        store.observe(idle_sample("Safari", "Doc", Some(0)), now);
        for minute in [5, 10, 15, 20, 25, 30] {
            store.observe(idle_sample("Safari", "Doc", Some(0)), now + minute * 60_000);
        }
        assert_eq!(store.facts("Safari", "Doc").worked_minutes, 30);
        store.observe(idle_sample("Safari", "Doc", None), now + 32 * 60_000);
        assert_eq!(
            store.facts("Safari", "Doc").worked_minutes,
            30,
            "a sample without idle time changes nothing"
        );
        store.observe(idle_sample("Safari", "Doc", Some(0)), now + 34 * 60_000);
        assert_eq!(store.facts("Safari", "Doc").worked_minutes, 34);
        store.observe(
            idle_sample("Safari", "Doc", Some(5 * 60_000)),
            now + 39 * 60_000,
        );
        store.observe(
            idle_sample("Safari", "Doc", Some(10 * 60_000)),
            now + 44 * 60_000,
        );
        assert_eq!(store.facts("Safari", "Doc").worked_minutes, 34);
        store.observe(idle_sample("Safari", "Doc", Some(500)), now + 45 * 60_000);
        assert_eq!(
            store.facts("Safari", "Doc").worked_minutes,
            0,
            "a pause of 10 minutes or more between two inputs starts a new stretch"
        );
        store.observe(idle_sample("Safari", "Doc", Some(0)), now + 50 * 60_000);
        store.observe(
            idle_sample("Safari", "Doc", Some(5 * 60_000)),
            now + 55 * 60_000,
        );
        store.observe(
            idle_sample("Safari", "Doc", Some(9 * 60_000)),
            now + 59 * 60_000,
        );
        store.observe(idle_sample("Safari", "Doc", Some(0)), now + 60 * 60_000);
        assert_eq!(
            store.facts("Safari", "Doc").worked_minutes,
            0,
            "a pause of exactly 10 minutes starts a new stretch"
        );
    }

    #[test]
    fn facts_worked_minutes_ignore_short_exclusions_and_end_after_ten_minutes_without_a_counted_sample(
    ) {
        let dir = scratch("facts_gaps");
        let keys = Arc::new(MemoryKeys::default());
        let now = at(2026, 12, 23, 9, 0);
        let store = opened(&dir, keys.clone(), now);
        for minute in [0, 5, 10, 15, 20, 25, 30] {
            store.observe(idle_sample("Safari", "Doc", Some(0)), now + minute * 60_000);
        }
        assert_eq!(store.facts("Safari", "Doc").worked_minutes, 30);
        store.configure(on_config(&["Slack"]), now + 30 * 60_000);
        store.observe(idle_sample("Slack", "Doc", Some(0)), now + 31 * 60_000);
        store.observe(idle_sample("Slack", "Doc", Some(0)), now + 35 * 60_000);
        store.observe(idle_sample("Safari", "Doc", Some(0)), now + 39 * 60_000);
        assert_eq!(
            store.facts("Slack", "Doc").worked_minutes,
            0,
            "an excluded app gives 0"
        );
        assert_eq!(
            store.facts("Safari", "Doc").worked_minutes,
            39,
            "a short excluded visit keeps the stretch"
        );
        store.observe(idle_sample("Slack", "Doc", Some(0)), now + 41 * 60_000);
        store.observe(idle_sample("Safari", "Doc", Some(0)), now + 52 * 60_000);
        assert_eq!(
            store.facts("Safari", "Doc").worked_minutes,
            0,
            "10 minutes without a counted sample starts a new stretch"
        );
        store.observe(idle_sample("Safari", "Doc", Some(0)), now + 60 * 60_000);
        assert_eq!(store.facts("Safari", "Doc").worked_minutes, 8);
        store.configure(
            Configure {
                enabled: true,
                paused: true,
                excluded: vec![],
            },
            now + 61 * 60_000,
        );
        store.observe(idle_sample("Safari", "Doc", Some(0)), now + 62 * 60_000);
        store.configure(on_config(&[]), now + 66 * 60_000);
        store.observe(idle_sample("Safari", "Doc", Some(0)), now + 67 * 60_000);
        assert_eq!(
            store.facts("Safari", "Doc").worked_minutes,
            15,
            "a short pause keeps the stretch"
        );
        store.configure(
            Configure {
                enabled: true,
                paused: true,
                excluded: vec![],
            },
            now + 68 * 60_000,
        );
        store.observe(idle_sample("Safari", "Doc", Some(0)), now + 69 * 60_000);
        store.configure(on_config(&[]), now + 78 * 60_000);
        store.observe(idle_sample("Safari", "Doc", Some(0)), now + 79 * 60_000);
        assert_eq!(
            store.facts("Safari", "Doc").worked_minutes,
            0,
            "a long pause starts a new stretch"
        );
    }

    #[test]
    fn facts_delete_starts_the_worked_stretch_anew() {
        let dir = scratch("facts_delete");
        let keys = Arc::new(MemoryKeys::default());
        let now = at(2026, 12, 23, 9, 0);
        let store = opened(&dir, keys.clone(), now);
        for minute in [0, 5, 10, 15, 20, 25, 30] {
            store.observe(idle_sample("Safari", "Doc", Some(0)), now + minute * 60_000);
        }
        assert_eq!(store.facts("Safari", "Doc").worked_minutes, 30);
        store.delete_since(0).unwrap();
        assert_eq!(
            store.facts("Safari", "Doc").worked_minutes,
            0,
            "a delete starts the stretch anew"
        );
        store.observe(idle_sample("Safari", "Doc", Some(0)), now + 40 * 60_000);
        store.observe(idle_sample("Safari", "Doc", Some(0)), now + 45 * 60_000);
        assert_eq!(
            store.facts("Safari", "Doc").worked_minutes,
            5,
            "a new stretch starts after the delete"
        );
    }

    #[test]
    fn facts_days_seen_counts_local_days_with_the_app_and_normalized_title() {
        let dir = scratch("facts_days");
        let keys = Arc::new(MemoryKeys::default());
        let now = at(2026, 12, 23, 10, 0);
        let store = opened(&dir, keys.clone(), now);
        store.observe(
            idle_sample("Safari", "Docs", Some(0)),
            at(2026, 12, 20, 10, 0),
        );
        store.observe(
            idle_sample("Safari", "(2) Docs", Some(0)),
            at(2026, 12, 20, 11, 0),
        );
        store.observe(
            idle_sample("Safari", "DOCS", Some(0)),
            at(2026, 12, 21, 10, 0),
        );
        store.observe(
            idle_sample("Xcode", "Docs", Some(0)),
            at(2026, 12, 21, 11, 0),
        );
        store.observe(
            idle_sample("Safari", "Other", Some(0)),
            at(2026, 12, 22, 10, 0),
        );
        store.observe(
            idle_sample("Safari", "  docs ", Some(0)),
            at(2026, 12, 23, 10, 0),
        );
        assert_eq!(store.facts("Safari", "Docs").days_seen, 3);
        assert_eq!(store.facts("Safari", "Other").days_seen, 1);
        assert_eq!(store.facts("Safari", "Never").days_seen, 0);
        store.configure(on_config(&["Safari"]), now);
        assert_eq!(
            store.facts("Safari", "Docs"),
            ActivityFacts {
                worked_minutes: 0,
                days_seen: 0,
            },
            "an excluded app gives 0"
        );
    }
}
