//! Turn-record JSONL append — a minimal Tauri command that appends an opaque
//! JSON line (built on the TS side) to the day's `turns_YYYY-MM-DD.jsonl` file,
//! sharing the app's dated-log directory and rotation/retention.
//!
//! One line per completed backend turn or per skipped screen-source fire; the
//! long-horizon analysis source for speak-rate/suppression measurement. TS
//! calls this fire-and-forget — a failed append surfaces only as an `Err`
//! string, which the caller swallows and logs at debug.

use crate::log_rotation::DateRotatingFile;
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::State;
use time::UtcOffset;

/// Shared append target: `turns_YYYY-MM-DD.jsonl` in the resolved log directory.
pub struct TurnRecordLog(Mutex<DateRotatingFile>);

impl TurnRecordLog {
    pub fn new(dir: PathBuf, offset: UtcOffset) -> Self {
        Self(Mutex::new(DateRotatingFile::new(
            dir,
            "turns".into(),
            "jsonl",
            offset,
        )))
    }

    fn append_line(&self, line: &str) -> std::io::Result<()> {
        let mut file = self.0.lock().unwrap_or_else(|e| e.into_inner());
        // Single write_all call: writeln! issues two writes (body, then newline), and a
        // midnight rollover between them would split the line across two day files.
        file.write_all(format!("{line}\n").as_bytes())
    }
}

#[tauri::command]
pub fn append_turn_record(state: State<TurnRecordLog>, line: String) -> Result<(), String> {
    state.append_line(&line).map_err(|e| e.to_string())
}

/// Reads this preset's candidate lines back from the dated turn files.
pub fn read_candidates(
    _dir: &std::path::Path,
    _offset: UtcOffset,
    _preset_id: &str,
    _since_ms: i64,
) -> Vec<String> {
    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::*;
    use time::OffsetDateTime;

    fn scratch(tag: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("yui_turnlog_{}_{}", std::process::id(), tag));
        let _ = std::fs::remove_dir_all(&p);
        p
    }

    fn todays_path(dir: &std::path::Path) -> PathBuf {
        let today = OffsetDateTime::now_utc().date();
        dir.join(format!(
            "turns_{:04}-{:02}-{:02}.jsonl",
            today.year(),
            u8::from(today.month()),
            today.day()
        ))
    }

    #[test]
    fn append_line_creates_the_dated_turns_file() {
        let dir = scratch("creates");
        let log = TurnRecordLog::new(dir.clone(), UtcOffset::UTC);
        log.append_line(r#"{"type":"turn"}"#).unwrap();

        let content = std::fs::read_to_string(todays_path(&dir)).unwrap();
        assert_eq!(content, "{\"type\":\"turn\"}\n");
    }

    #[test]
    fn append_line_appends_multiple_lines_to_the_same_day() {
        let dir = scratch("appends");
        let log = TurnRecordLog::new(dir.clone(), UtcOffset::UTC);
        log.append_line(r#"{"a":1}"#).unwrap();
        log.append_line(r#"{"a":2}"#).unwrap();

        let content = std::fs::read_to_string(todays_path(&dir)).unwrap();
        assert_eq!(content, "{\"a\":1}\n{\"a\":2}\n");
    }

    fn write_turns(dir: &std::path::Path, y: i32, m: u8, day: u8, body: &str) {
        std::fs::write(
            dir.join(format!("turns_{y:04}-{m:02}-{day:02}.jsonl")),
            body,
        )
        .unwrap();
    }

    fn utc_ms(y: i32, m: u8, day: u8, h: u8, min: u8) -> i64 {
        let date =
            time::Date::from_calendar_date(y, time::Month::try_from(m).unwrap(), day).unwrap();
        date.with_hms(h, min, 0)
            .unwrap()
            .assume_utc()
            .unix_timestamp()
            * 1000
    }

    #[test]
    fn read_candidates_keeps_one_presets_candidates_since_the_cutoff_oldest_first() {
        let dir = scratch("read_candidates");
        std::fs::create_dir_all(&dir).unwrap();
        let cutoff = utc_ms(2026, 12, 9, 12, 0);

        let before =
            r#"{"type":"candidate","ts":1796814000000,"preset_id":"yui","outcome":"expired"}"#;
        let first =
            r#"{"type":"candidate","ts":1796821200000,"preset_id":"yui","outcome":"spoken"}"#;
        let other =
            r#"{"type":"candidate","ts":1796824800000,"preset_id":"other","outcome":"spoken"}"#;
        let turn = r#"{"type":"turn","ts":1796828400000}"#;
        let second =
            r#"{"type":"candidate","ts":1796893200000,"preset_id":"yui","outcome":"dropped"}"#;
        let third =
            r#"{"type":"candidate","ts":1796896800000,"preset_id":"yui","outcome":"silent"}"#;

        write_turns(
            &dir,
            2026,
            12,
            8,
            r#"{"type":"candidate","ts":1796731200000,"preset_id":"yui","outcome":"spoken"}"#,
        );
        write_turns(
            &dir,
            2026,
            12,
            9,
            &format!("{before}\n{first}\n{other}\n{turn}\n"),
        );
        // The last line is half-written and must not surface.
        write_turns(
            &dir,
            2026,
            12,
            10,
            &format!("{second}\n{third}\n{{\"type\":\"candidate\",\"ts\":1796898600000,\"preset_id\":\"yui\""),
        );

        let got = read_candidates(&dir, UtcOffset::UTC, "yui", cutoff);

        assert_eq!(
            got,
            vec![first.to_string(), second.to_string(), third.to_string()]
        );
    }

    #[test]
    fn append_line_creates_exactly_one_file_in_the_dir() {
        let dir = scratch("isolated");
        let log = TurnRecordLog::new(dir.clone(), UtcOffset::UTC);
        log.append_line(r#"{"a":1}"#).unwrap();
        log.append_line(r#"{"a":2}"#).unwrap();

        let entries: Vec<_> = std::fs::read_dir(&dir).unwrap().collect();
        assert_eq!(entries.len(), 1, "expected exactly one file in {dir:?}");
        assert_eq!(entries[0].as_ref().unwrap().path(), todays_path(&dir));
    }
}
