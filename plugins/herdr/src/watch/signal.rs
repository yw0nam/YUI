//! Builds one signal group's params for the settled pane changes in a window.

use crate::parse::AgentRow;
use serde_json::{json, Map, Value};

/// The event type for a state worth a signal, else None.
pub fn event_type(status: &str) -> Option<&'static str> {
    match status {
        "done" => Some("agent_done"),
        "blocked" => Some("agent_blocked"),
        _ => None,
    }
}

/// One settled pane in a signal group.
pub struct Item<'a> {
    pub machine: &'a str,
    pub machine_label: &'a str,
    pub row: &'a AgentRow,
    pub occurred_at: u64,
    pub tail: Option<&'a str>,
}

/// Builds one signal group for the settled panes of a flush window.
pub fn group_params(items: &[Item<'_>], event_id: &str) -> Value {
    let blocked = items.iter().any(|i| i.row.status == "blocked");
    let event = if blocked {
        "agent_blocked"
    } else {
        "agent_done"
    };
    let occurred_at = items.iter().map(|i| i.occurred_at).min().unwrap_or(0);
    let first = &items[0];
    let mut label = [
        first.row.title.as_str(),
        first.row.agent.as_str(),
        first.machine_label,
    ]
    .into_iter()
    .filter(|s| !s.is_empty())
    .collect::<Vec<_>>()
    .join(" · ");
    if items.len() > 1 {
        label = format!("{label} +{}", items.len() - 1);
    }
    let signals: Vec<Value> = items
        .iter()
        .map(|i| {
            let mut signal = Map::new();
            signal.insert("machine".into(), json!(i.machine));
            signal.insert("machine_label".into(), json!(i.machine_label));
            signal.insert("pane".into(), json!(i.row.id));
            signal.insert("agent".into(), json!(i.row.agent));
            signal.insert("status".into(), json!(i.row.status));
            signal.insert("title".into(), json!(i.row.title));
            signal.insert("cwd".into(), json!(i.row.cwd));
            if let Some(tail) = i.tail {
                signal.insert("tail".into(), json!(tail));
            }
            Value::Object(signal)
        })
        .collect();
    json!({
        "signals": signals,
        "envelope": {
            "source": "herdr",
            "event_type": event,
            // A blocked pane waits on the user; a window of done ones waits for the next batch.
            "delivery": if blocked { "urgent" } else { "batched" },
            "event_id": event_id,
            "occurred_at": occurred_at,
            "label": label
        }
    })
}
