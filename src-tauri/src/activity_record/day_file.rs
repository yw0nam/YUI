//! Activity record day files: encrypted lines, reading, appending and rewriting.
use super::cipher;
use super::record::ActivityEntry;
use crate::log_rotation::{dated_files_since, DateRotatingFile};
use std::fs::{self, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use time::Date;

pub(super) const BASE: &str = "activity";
pub(super) const EXT: &str = "enc";

/// One day's file path in a generation folder.
pub(super) fn day_path(dir: &Path, date: Date) -> PathBuf {
    DateRotatingFile::dated_path(dir, BASE, EXT, date)
}

/// Loads the entries of a generation's day files dated on or after `since`, oldest day first.
pub(super) fn load_generation(dir: &Path, key: &[u8; 32], since: Date) -> Vec<ActivityEntry> {
    let mut entries = Vec::new();
    for path in dated_files_since(dir, BASE, EXT, since) {
        match read_entries(&path, key) {
            Ok(mut found) => entries.append(&mut found),
            Err(error) => log::warn!("activity_read_failed error={error}"),
        }
    }
    entries
}

/// Reads and decrypts the valid entries of one day file; a torn or corrupt line is skipped.
pub(super) fn read_entries(path: &Path, key: &[u8; 32]) -> Result<Vec<ActivityEntry>, String> {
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

/// Appends one encrypted line to a day file, starting a new line after a torn last line.
pub(super) fn append_line(path: &Path, line: &str) -> io::Result<()> {
    let mut file = OpenOptions::new()
        .read(true)
        .append(true)
        .create(true)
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

/// Writes the encrypted remainder of one day file to a temporary file and renames it over the old one.
pub(super) fn rewrite_day(path: &Path, key: &[u8; 32], ms: i64) -> Result<(), String> {
    let kept: Vec<ActivityEntry> = read_entries(path, key)?
        .into_iter()
        .filter(|entry| entry.ts < ms)
        .collect();
    if kept.is_empty() {
        return match fs::remove_file(path) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error.to_string()),
        };
    }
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
    file.sync_all().map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Barrier};
    use std::thread;

    #[test]
    fn concurrent_appends_keep_every_line() {
        let dir = std::env::temp_dir().join(format!("yui_day_file_append_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("activity_2026-12-23.enc");
        fs::write(&path, "seed\n").unwrap();
        let payload = "x".repeat(512 * 1024);
        let rounds = 8;
        let barrier = Arc::new(Barrier::new(2));
        let handles: Vec<_> = (0..2)
            .map(|thread| {
                let path = path.clone();
                let payload = payload.clone();
                let barrier = barrier.clone();
                thread::spawn(move || {
                    barrier.wait();
                    for i in 0..rounds {
                        append_line(&path, &format!("{thread}-{i}:{payload}")).unwrap();
                    }
                })
            })
            .collect();
        for handle in handles {
            handle.join().unwrap();
        }
        let content = fs::read_to_string(&path).unwrap();
        let lines: Vec<&str> = content.lines().collect();
        assert_eq!(
            lines.len(),
            1 + 2 * rounds,
            "every appended line stays on disk"
        );
        assert_eq!(lines[0], "seed");
        for thread in 0..2 {
            for i in 0..rounds {
                let prefix = format!("{thread}-{i}:");
                let matches = lines
                    .iter()
                    .filter(|line| {
                        line.starts_with(&prefix) && line.len() == prefix.len() + payload.len()
                    })
                    .count();
                assert_eq!(matches, 1, "line {prefix} stays intact");
            }
        }
        let _ = fs::remove_dir_all(&dir);
    }
}
