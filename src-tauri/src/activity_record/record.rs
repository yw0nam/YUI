//! Activity record entries and the transition detector shared by the watcher and the store.
use serde::{Deserialize, Serialize};

/// Idle time at or above which the OS is considered idle.
pub const IDLE_THRESHOLD_MS: u64 = 5 * 60 * 1000;

/// App names and window titles are truncated to this many characters.
pub const MAX_TEXT_CHARS: usize = 256;

/// Caps an observed text field at `MAX_TEXT_CHARS`, shared by the IPC payload and the record.
pub(crate) fn cap_text(text: Option<String>) -> Option<String> {
    text.map(|t| t.chars().take(MAX_TEXT_CHARS).collect())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RecordKind {
    AppChange,
    IdleStart,
    IdleEnd,
    Gap,
}

/// One recorded transition: front window or idle state at `ts` (epoch ms).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ActivityEntry {
    pub ts: i64,
    #[serde(rename = "type")]
    pub kind: RecordKind,
    pub app: Option<String>,
    pub title: Option<String>,
}

/// One poll reading: the frontmost window plus OS idle time.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Sample {
    pub app: Option<String>,
    pub title: Option<String>,
    pub idle_ms: Option<u64>,
}

/// Pure transition detector: holds the last observed state and returns the entries a new sample crosses.
#[derive(Debug, Default)]
pub struct TransitionDetector {
    app: Option<String>,
    title: Option<String>,
    idle: bool,
}

impl TransitionDetector {
    /// Clears the last window while keeping the idle state, so idle start and end stay paired.
    pub(super) fn reset(&mut self) {
        self.app = None;
        self.title = None;
    }

    /// Returns the records a new sample crosses (0–2, idle transition first).
    pub fn step(&mut self, sample: &Sample, ts: i64) -> Vec<ActivityEntry> {
        let mut out = Vec::new();
        let entry = |kind| ActivityEntry {
            ts,
            kind,
            app: cap_text(sample.app.clone()),
            title: cap_text(sample.title.clone()),
        };

        // An unreadable idle time carries the previous state forward.
        let idle = match sample.idle_ms {
            Some(ms) => ms >= IDLE_THRESHOLD_MS,
            None => self.idle,
        };
        if idle != self.idle {
            out.push(entry(if idle {
                RecordKind::IdleStart
            } else {
                RecordKind::IdleEnd
            }));
        }
        self.idle = idle;

        if sample.app != self.app || sample.title != self.title {
            out.push(entry(RecordKind::AppChange));
            self.app = sample.app.clone();
            self.title = sample.title.clone();
        }

        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn sample(app: Option<&str>, title: Option<&str>, idle_ms: Option<u64>) -> Sample {
        Sample {
            app: app.map(str::to_string),
            title: title.map(str::to_string),
            idle_ms,
        }
    }

    // ── record serialisation ─────────────────────────────────────────────────

    #[test]
    fn records_serialise_in_the_spec_shape() {
        let app_change = ActivityEntry {
            ts: 1_798_023_605_000,
            kind: RecordKind::AppChange,
            app: Some("Safari".into()),
            title: Some("Start Page".into()),
        };
        let idle_start = ActivityEntry {
            ts: 1,
            kind: RecordKind::IdleStart,
            app: None,
            title: None,
        };
        let idle_end = ActivityEntry {
            kind: RecordKind::IdleEnd,
            ..idle_start.clone()
        };
        for (entry, expected) in [
            (
                app_change,
                json!({
                    "ts": 1_798_023_605_000_i64,
                    "type": "app_change",
                    "app": "Safari",
                    "title": "Start Page",
                }),
            ),
            (
                idle_start,
                json!({
                    "ts": 1,
                    "type": "idle_start",
                    "app": null,
                    "title": null,
                }),
            ),
            (
                idle_end,
                json!({
                    "ts": 1,
                    "type": "idle_end",
                    "app": null,
                    "title": null,
                }),
            ),
        ] {
            assert_eq!(serde_json::to_value(&entry).unwrap(), expected);
        }
    }

    // ── transition detection ─────────────────────────────────────────────────

    #[test]
    fn first_frontmost_emits_app_change() {
        let mut d = TransitionDetector::default();
        let out = d.step(&sample(Some("Safari"), Some("Start Page"), Some(0)), 1);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].kind, RecordKind::AppChange);
        assert_eq!(out[0].app.as_deref(), Some("Safari"));
        assert_eq!(out[0].title.as_deref(), Some("Start Page"));
        assert_eq!(out[0].ts, 1);
    }

    #[test]
    fn unchanged_sample_emits_nothing() {
        let mut d = TransitionDetector::default();
        d.step(&sample(Some("Safari"), Some("Start Page"), Some(0)), 1);
        let out = d.step(
            &sample(Some("Safari"), Some("Start Page"), Some(299_999)),
            2,
        );
        assert!(out.is_empty(), "steady state must emit no record");
    }

    #[test]
    fn app_or_title_change_emits_app_change() {
        for (name, next, app, title) in [
            (
                "app switch",
                sample(Some("Xcode"), Some("main.rs"), Some(0)),
                "Xcode",
                "main.rs",
            ),
            (
                "title change",
                sample(Some("Safari"), Some("Docs"), Some(0)),
                "Safari",
                "Docs",
            ),
        ] {
            let mut d = TransitionDetector::default();
            d.step(&sample(Some("Safari"), Some("Start Page"), Some(0)), 1);
            let out = d.step(&next, 2);
            assert_eq!(out.len(), 1, "{name}");
            assert_eq!(out[0].kind, RecordKind::AppChange, "{name}");
            assert_eq!(out[0].app.as_deref(), Some(app), "{name}");
            assert_eq!(out[0].title.as_deref(), Some(title), "{name}");
        }
    }

    #[test]
    fn empty_frontmost_emits_nothing() {
        let mut d = TransitionDetector::default();
        let out = d.step(&sample(None, None, Some(0)), 1);
        assert!(out.is_empty(), "no frontmost window is not a transition");
    }

    #[test]
    fn idle_start_emitted_at_threshold_with_current_frontmost() {
        let mut d = TransitionDetector::default();
        d.step(&sample(Some("Safari"), Some("Start Page"), Some(0)), 1);
        let out = d.step(
            &sample(Some("Safari"), Some("Start Page"), Some(300_000)),
            2,
        );
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].kind, RecordKind::IdleStart);
        assert_eq!(out[0].app.as_deref(), Some("Safari"));
        assert_eq!(out[0].title.as_deref(), Some("Start Page"));
    }

    #[test]
    fn staying_idle_emits_nothing() {
        let mut d = TransitionDetector::default();
        d.step(&sample(Some("Safari"), None, Some(0)), 1);
        d.step(&sample(Some("Safari"), None, Some(300_000)), 2);
        let out = d.step(&sample(Some("Safari"), None, Some(900_000)), 3);
        assert!(out.is_empty(), "still idle must emit no record");
    }

    #[test]
    fn idle_end_emitted_when_input_returns() {
        let mut d = TransitionDetector::default();
        d.step(&sample(Some("Safari"), None, Some(0)), 1);
        d.step(&sample(Some("Safari"), None, Some(300_000)), 2);
        let out = d.step(&sample(Some("Safari"), None, Some(0)), 3);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].kind, RecordKind::IdleEnd);
    }

    #[test]
    fn first_sample_while_idle_emits_idle_start() {
        // A start while the user is away must still pair: the later idle_end
        // needs a matching idle_start.
        let mut d = TransitionDetector::default();
        let out = d.step(&sample(None, None, Some(300_000)), 1);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].kind, RecordKind::IdleStart);
        assert!(out[0].app.is_none(), "no app stays null");
        assert!(out[0].title.is_none(), "no title stays null");
        let out = d.step(&sample(None, None, Some(0)), 2);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].kind, RecordKind::IdleEnd);
    }

    // ── window title cap ─────────────────────────────────────────────────────

    #[test]
    fn record_truncates_an_overlong_title_to_256_characters_on_char_boundaries() {
        for (name, title, expected) in [
            ("ascii", "a".repeat(300), "a".repeat(256)),
            ("multibyte", "한".repeat(300), "한".repeat(256)),
        ] {
            let mut d = TransitionDetector::default();
            let out = d.step(&sample(Some("Safari"), Some(&title), Some(0)), 1);
            assert_eq!(out[0].title.as_deref(), Some(expected.as_str()), "{name}");
        }
    }

    // ── app name cap ─────────────────────────────────────────────────────────

    #[test]
    fn record_truncates_an_overlong_app_name() {
        let mut d = TransitionDetector::default();
        let out = d.step(
            &sample(Some(&"한".repeat(300)), Some("Start Page"), Some(0)),
            1,
        );
        let app = out[0].app.as_deref().unwrap();
        assert_eq!(app.chars().count(), 256);
        assert!(app.chars().all(|c| c == '한'));
    }

    #[test]
    fn unknown_idle_preserves_previous_state() {
        let mut d = TransitionDetector::default();
        d.step(&sample(Some("Safari"), None, Some(0)), 1);
        let out = d.step(&sample(Some("Safari"), None, None), 2);
        assert!(out.is_empty(), "unreadable idle must emit no record");
        let out = d.step(&sample(Some("Safari"), None, Some(300_000)), 3);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].kind, RecordKind::IdleStart);
    }

    #[test]
    fn idle_end_and_app_switch_in_one_tick_emit_both() {
        let mut d = TransitionDetector::default();
        d.step(&sample(Some("Safari"), None, Some(0)), 1);
        d.step(&sample(Some("Safari"), None, Some(300_000)), 2);
        let out = d.step(&sample(Some("Xcode"), Some("main.rs"), Some(0)), 3);
        assert_eq!(out.len(), 2);
        assert_eq!(out[0].kind, RecordKind::IdleEnd);
        assert_eq!(out[0].app.as_deref(), Some("Xcode"));
        assert_eq!(out[1].kind, RecordKind::AppChange);
        assert_eq!(out[1].app.as_deref(), Some("Xcode"));
    }
}
