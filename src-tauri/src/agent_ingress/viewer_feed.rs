//! The viewer feed: the main window's renderer frames broadcast to `/viewer/feed` SSE subscribers.

use super::response::{event_stream, refuse_json, HttpResponse};
use super::INGRESS_WINDOW;
use http_body_util::channel::Channel;
use hyper::body::Bytes;
use std::time::Duration;
use tauri::State;
use tokio::sync::broadcast::{error::RecvError, Sender};

/// The largest feed frame one `viewer_feed_publish` call may push to every subscriber.
const FRAME_CEILING_BYTES: usize = 8192;

/// The most concurrent viewer streams: one headset plus a few reloads, whose stale stream ends only at its next failed keep-alive, about 15 s.
const MAX_VIEWERS: usize = 4;

/// Broadcasts the main window's renderer feed frames to SSE subscribers.
pub struct ViewerFeed {
    tx: Sender<String>,
}

impl Default for ViewerFeed {
    fn default() -> Self {
        // 256 frames is about 8.5 s at 30 Hz: how far a slow subscriber may fall behind before it lags and skips frames.
        Self {
            tx: Sender::new(256),
        }
    }
}

impl ViewerFeed {
    /// Answers a `GET /viewer/feed` request with a live SSE stream of published frames.
    pub(super) fn subscribe(&self) -> HttpResponse {
        if self.tx.receiver_count() >= MAX_VIEWERS {
            log::warn!("viewer_feed_refused reason=full");
            return refuse_json(503, "viewer feed is full");
        }
        let mut rx = self.tx.subscribe();
        let (mut body, stream) = Channel::<Bytes>::new(16);
        tokio::spawn(async move {
            // send_data notices a closed client only on a send, so an idle stream must send something to end its task
            let mut keep_alive = tokio::time::interval_at(
                tokio::time::Instant::now() + Duration::from_secs(15),
                Duration::from_secs(15),
            );
            loop {
                let chunk = tokio::select! {
                    frame = rx.recv() => match frame {
                        Ok(frame) => Bytes::from(format!("data: {frame}\n\n")),
                        Err(RecvError::Lagged(_)) => continue,
                        Err(RecvError::Closed) => break,
                    },
                    _ = keep_alive.tick() => Bytes::from_static(b": keep-alive\n\n"),
                };
                if body.send_data(chunk).await.is_err() {
                    break;
                }
            }
        });
        event_stream(stream)
    }

    /// Validates and broadcasts one feed frame from the invoking window.
    pub(super) fn push(&self, window_label: &str, frame: &str) -> Result<(), String> {
        if window_label != INGRESS_WINDOW {
            log::warn!("viewer_feed_publish_refused reason=foreign_window label={window_label}");
            return Err("only main may publish feed frames".into());
        }
        if frame.len() > FRAME_CEILING_BYTES {
            log::debug!(
                "viewer_feed_publish_refused reason=frame_too_long bytes={}",
                frame.len()
            );
            return Err("feed frame exceeds 8192 bytes".into());
        }
        let parsed: serde_json::Map<String, serde_json::Value> = match serde_json::from_str(frame) {
            Ok(parsed) => parsed,
            Err(_) => {
                log::debug!("viewer_feed_publish_refused reason=frame_not_object");
                return Err("feed frame must be a JSON object".into());
            }
        };
        // Re-serialised so one frame is always one `data:` line.
        let _ = self
            .tx
            .send(serde_json::to_string(&parsed).expect("map stays serialisable"));
        Ok(())
    }
}

/// Publishes one feed frame from the main window's renderer to every viewer feed subscriber.
#[tauri::command(async)]
pub fn viewer_feed_publish(
    window: tauri::Window,
    state: State<'_, ViewerFeed>,
    frame: String,
) -> Result<(), String> {
    state.push(window.label(), &frame)
}
