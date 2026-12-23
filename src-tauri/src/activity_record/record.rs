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
    pub fn step(&mut self, _sample: &Sample, _ts: i64) -> Vec<ActivityEntry> {
        Vec::new()
    }
}
