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
    fn app_change_record_serialises_spec_shape() {
        let r = ActivityEntry {
            ts: 1_798_023_605_000,
            kind: RecordKind::AppChange,
            app: Some("Safari".into()),
            title: Some("Start Page".into()),
        };
        assert_eq!(
            serde_json::to_value(&r).unwrap(),
            json!({
                "ts": 1_798_023_605_000_i64,
                "type": "app_change",
                "app": "Safari",
                "title": "Start Page",
            })
        );
    }

    #[test]
    fn idle_record_types_are_snake_case() {
        let start = ActivityEntry {
            ts: 1,
            kind: RecordKind::IdleStart,
            app: None,
            title: None,
        };
        let end = ActivityEntry {
            kind: RecordKind::IdleEnd,
            ..start.clone()
        };
        assert_eq!(serde_json::to_value(&start).unwrap()["type"], "idle_start");
        assert_eq!(serde_json::to_value(&end).unwrap()["type"], "idle_end");
    }

    #[test]
    fn record_keeps_null_app_fields() {
        let r = ActivityEntry {
            ts: 1,
            kind: RecordKind::IdleStart,
            app: None,
            title: None,
        };
        let v = serde_json::to_value(&r).unwrap();
        assert!(v["app"].is_null());
        assert!(v["title"].is_null());
    }

    // ── transition detection ─────────────────────────────────────────────────

    #[test]
    fn idle_threshold_is_five_minutes() {
        assert_eq!(IDLE_THRESHOLD_MS, 300_000);
    }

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
        let out = d.step(&sample(Some("Safari"), Some("Start Page"), Some(1000)), 2);
        assert!(out.is_empty(), "steady state must emit no record");
    }

    #[test]
    fn app_switch_emits_app_change() {
        let mut d = TransitionDetector::default();
        d.step(&sample(Some("Safari"), Some("Start Page"), Some(0)), 1);
        let out = d.step(&sample(Some("Xcode"), Some("main.rs"), Some(0)), 2);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].kind, RecordKind::AppChange);
        assert_eq!(out[0].app.as_deref(), Some("Xcode"));
    }

    #[test]
    fn title_change_within_same_app_emits_app_change() {
        let mut d = TransitionDetector::default();
        d.step(&sample(Some("Safari"), Some("Start Page"), Some(0)), 1);
        let out = d.step(&sample(Some("Safari"), Some("Docs"), Some(0)), 2);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].kind, RecordKind::AppChange);
        assert_eq!(out[0].title.as_deref(), Some("Docs"));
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
            &sample(Some("Safari"), Some("Start Page"), Some(IDLE_THRESHOLD_MS)),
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
        d.step(&sample(Some("Safari"), None, Some(IDLE_THRESHOLD_MS)), 2);
        let out = d.step(&sample(Some("Safari"), None, Some(900_000)), 3);
        assert!(out.is_empty(), "still idle must emit no record");
    }

    #[test]
    fn idle_end_emitted_when_input_returns() {
        let mut d = TransitionDetector::default();
        d.step(&sample(Some("Safari"), None, Some(0)), 1);
        d.step(&sample(Some("Safari"), None, Some(IDLE_THRESHOLD_MS)), 2);
        let out = d.step(&sample(Some("Safari"), None, Some(0)), 3);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].kind, RecordKind::IdleEnd);
    }

    #[test]
    fn first_sample_while_idle_emits_idle_start() {
        // A start while the user is away must still pair: the later idle_end
        // needs a matching idle_start.
        let mut d = TransitionDetector::default();
        let out = d.step(&sample(None, None, Some(IDLE_THRESHOLD_MS)), 1);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].kind, RecordKind::IdleStart);
        let out = d.step(&sample(None, None, Some(0)), 2);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].kind, RecordKind::IdleEnd);
    }

    #[test]
    fn first_sample_while_active_emits_no_idle_record() {
        let mut d = TransitionDetector::default();
        let out = d.step(&sample(None, None, Some(0)), 1);
        assert!(out.is_empty(), "an active first sample is not a transition");
    }

    // ── window title cap ─────────────────────────────────────────────────────

    #[test]
    fn record_truncates_an_overlong_window_title() {
        let mut d = TransitionDetector::default();
        let long = "a".repeat(MAX_TEXT_CHARS + 44);
        let out = d.step(&sample(Some("Safari"), Some(&long), Some(0)), 1);
        assert_eq!(out[0].title.as_deref().map(str::len), Some(MAX_TEXT_CHARS));
    }

    #[test]
    fn record_truncates_a_multibyte_title_on_char_boundaries() {
        let mut d = TransitionDetector::default();
        let long = "한".repeat(MAX_TEXT_CHARS + 44);
        let out = d.step(&sample(Some("Safari"), Some(&long), Some(0)), 1);
        let title = out[0].title.as_deref().unwrap();
        assert_eq!(title.chars().count(), MAX_TEXT_CHARS);
        assert!(title.chars().all(|c| c == '한'));
    }

    #[test]
    fn record_keeps_a_short_title_verbatim() {
        let mut d = TransitionDetector::default();
        let out = d.step(&sample(Some("Safari"), Some("Start Page"), Some(0)), 1);
        assert_eq!(out[0].title.as_deref(), Some("Start Page"));
    }

    // ── app name cap ─────────────────────────────────────────────────────────

    #[test]
    fn record_truncates_an_overlong_app_name() {
        let mut d = TransitionDetector::default();
        let long = "한".repeat(MAX_TEXT_CHARS + 44);
        let out = d.step(&sample(Some(&long), Some("Start Page"), Some(0)), 1);
        let app = out[0].app.as_deref().unwrap();
        assert_eq!(app.chars().count(), MAX_TEXT_CHARS);
        assert!(app.chars().all(|c| c == '한'));
    }

    #[test]
    fn record_keeps_a_short_app_name_verbatim() {
        let mut d = TransitionDetector::default();
        let out = d.step(&sample(Some("Safari"), None, Some(0)), 1);
        assert_eq!(out[0].app.as_deref(), Some("Safari"));
    }

    // ── cap_text helper ──────────────────────────────────────────────────────

    #[test]
    fn cap_text_truncates_an_overlong_multibyte_value_to_max_chars() {
        let long = "한".repeat(MAX_TEXT_CHARS + 44);
        let capped = cap_text(Some(long)).unwrap();
        assert_eq!(capped.chars().count(), MAX_TEXT_CHARS);
        assert!(capped.chars().all(|c| c == '한'));
    }

    #[test]
    fn cap_text_passes_a_short_value_through_verbatim() {
        assert_eq!(
            cap_text(Some("Start Page".into())).as_deref(),
            Some("Start Page")
        );
    }

    #[test]
    fn cap_text_passes_none_through() {
        assert_eq!(cap_text(None), None);
    }

    #[test]
    fn unknown_idle_preserves_previous_state() {
        let mut d = TransitionDetector::default();
        d.step(&sample(Some("Safari"), None, Some(0)), 1);
        let out = d.step(&sample(Some("Safari"), None, None), 2);
        assert!(out.is_empty(), "unreadable idle must emit no record");
        let out = d.step(&sample(Some("Safari"), None, Some(IDLE_THRESHOLD_MS)), 3);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].kind, RecordKind::IdleStart);
    }

    #[test]
    fn idle_end_and_app_switch_in_one_tick_emit_both() {
        let mut d = TransitionDetector::default();
        d.step(&sample(Some("Safari"), None, Some(0)), 1);
        d.step(&sample(Some("Safari"), None, Some(IDLE_THRESHOLD_MS)), 2);
        let out = d.step(&sample(Some("Xcode"), Some("main.rs"), Some(0)), 3);
        assert_eq!(out.len(), 2);
        assert_eq!(out[0].kind, RecordKind::IdleEnd);
        assert_eq!(out[0].app.as_deref(), Some("Xcode"));
        assert_eq!(out[1].kind, RecordKind::AppChange);
        assert_eq!(out[1].app.as_deref(), Some("Xcode"));
    }
}
