//! The activity record store: encrypted day files, in-memory entries, configure, reads and delete.
use super::key::KeyStore;
use super::record::{ActivityEntry, Sample};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, PoisonError};
use time::UtcOffset;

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

pub struct ActivityStore {
    #[allow(dead_code)]
    state: Mutex<()>,
}

impl ActivityStore {
    pub fn new(_root: PathBuf, _offset: UtcOffset, _keys: Option<Arc<dyn KeyStore>>) -> Self {
        Self {
            state: Mutex::new(()),
        }
    }

    pub fn configure(&self, _config: Configure, _now_ms: i64) -> ActivityStatus {
        self.status()
    }

    pub fn observe(&self, _sample: Sample, _now_ms: i64) {}

    pub fn recent(&self, _minutes: u32, _now_ms: i64) -> Vec<ActivityEntry> {
        Vec::new()
    }

    pub fn similar(&self, _app: &str, _title: &str, _now_ms: i64) -> Vec<ActivityEntry> {
        Vec::new()
    }

    pub fn search(&self, _query: &str, _limit: usize) -> Vec<ActivityEntry> {
        Vec::new()
    }

    pub fn delete_since(&self, _ms: i64, _now_ms: i64) -> Result<(), String> {
        Ok(())
    }

    pub fn status(&self) -> ActivityStatus {
        let _guard = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        ActivityStatus {
            on: false,
            paused: false,
            opened_new: false,
            titles_readable: false,
        }
    }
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
            self.keys.lock().unwrap().insert(generation.to_string(), *key);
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
        assert!(!disk.contains("Private Document"), "title must not be plain text");
        assert!(!disk.contains("app_change"), "record kind must not be plain text");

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
        assert_eq!(store.recent(60, now), vec![], "off before configure writes nothing");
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
        assert_eq!(first.recent(60, now), vec![entry(now, "Safari", "Old Title")]);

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
        assert_eq!(keys.saves.load(Ordering::SeqCst), 2, "the new generation has its own key");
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
            assert_eq!(files.len(), 1, "each generation has its day file: {generation:?}");
            assert_eq!(
                files[0].file_name().unwrap(),
                "activity_2026-12-23.enc"
            );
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
