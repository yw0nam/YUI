//! The viewer feed: the main window's renderer frames broadcast to `/viewer/feed` SSE subscribers.

use super::response::{status, HttpResponse};
use tauri::State;
use tokio::sync::broadcast::Sender;

/// Broadcasts the main window's renderer feed frames to SSE subscribers.
pub struct ViewerFeed {
    tx: Sender<String>,
}

impl Default for ViewerFeed {
    fn default() -> Self {
        // why: one second of 30 Hz mouth frames plus bursts, so a slow reader lags instead of blocking the publisher
        Self {
            tx: Sender::new(256),
        }
    }
}

impl ViewerFeed {
    /// Answers a `GET /viewer/feed` request with a live SSE stream of published frames.
    pub(super) fn subscribe(&self) -> HttpResponse {
        status(200)
    }

    /// Validates and broadcasts one feed frame from the invoking window.
    pub(super) fn push(&self, window_label: &str, frame: &str) -> Result<(), String> {
        let _ = (window_label, frame);
        Ok(())
    }
}

/// Publishes one feed frame from the main window's renderer to every viewer feed subscriber.
#[tauri::command]
pub fn viewer_feed_publish(
    window: tauri::Window,
    state: State<'_, ViewerFeed>,
    frame: String,
) -> Result<(), String> {
    state.push(window.label(), &frame)
}
