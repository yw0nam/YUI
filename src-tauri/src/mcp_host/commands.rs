//! The host's Tauri commands; each forwards to `Host`.

use super::agent::{AgentOutcome, AgentPreview, AgentSpec, Approval};
use super::catalog::CatalogEntry;
use super::error::HostError;
use super::host::Host;
use super::snapshot::Snapshot;
use crate::caller_preset::CallerPresets;
use serde_json::Value;
use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

#[tauri::command]
pub fn plugin_host_snapshot(host: State<'_, Arc<Host>>) -> Snapshot {
    host.snapshot()
}

/// Opens the folder picker here, so the webview never names a path. `None` when dismissed.
#[tauri::command]
pub async fn plugin_host_add_local(
    app: AppHandle,
    host: State<'_, Arc<Host>>,
) -> Result<Option<String>, String> {
    let picked =
        tauri::async_runtime::spawn_blocking(move || app.dialog().file().blocking_pick_folder())
            .await
            .map_err(|e| e.to_string())?;
    let Some(folder) = picked else {
        return Ok(None);
    };
    host.add(folder.into_path().map_err(|e| e.to_string())?)
        .map(Some)
}

#[tauri::command]
pub async fn plugin_host_enable(
    host: State<'_, Arc<Host>>,
    plugin_id: String,
) -> Result<(), String> {
    host.enable(&plugin_id).await
}

#[tauri::command]
pub async fn plugin_host_disable(
    host: State<'_, Arc<Host>>,
    plugin_id: String,
) -> Result<(), String> {
    host.disable(&plugin_id).await
}

#[tauri::command]
pub async fn plugin_host_retry(
    host: State<'_, Arc<Host>>,
    server_id: String,
) -> Result<(), String> {
    host.retry(&server_id).await
}

#[tauri::command]
pub fn plugin_host_log_tail(
    host: State<'_, Arc<Host>>,
    plugin_id: String,
) -> Result<Vec<String>, String> {
    host.log_tail(&plugin_id)
}

/// Opens the folder the plugin logs are written to.
#[tauri::command]
pub fn plugin_host_reveal_log(app: AppHandle, host: State<'_, Arc<Host>>) -> Result<(), String> {
    let dir = host.log_dir.to_string_lossy().into_owned();
    std::fs::create_dir_all(&host.log_dir).map_err(|e| e.to_string())?;
    app.opener()
        .open_path(dir, None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn plugin_host_catalog(
    host: State<'_, Arc<Host>>,
) -> Result<Vec<CatalogEntry>, HostError> {
    host.catalog().await
}

#[tauri::command]
pub async fn plugin_host_install(
    host: State<'_, Arc<Host>>,
    plugin_id: String,
) -> Result<(), HostError> {
    host.install(&plugin_id).await
}

#[tauri::command]
pub async fn plugin_host_remove(
    host: State<'_, Arc<Host>>,
    plugin_id: String,
) -> Result<(), String> {
    host.remove(&plugin_id).await
}

#[tauri::command]
pub async fn plugin_host_call(
    window: WebviewWindow,
    presets: State<'_, CallerPresets>,
    host: State<'_, Arc<Host>>,
    call_id: String,
    name: String,
    arguments: Value,
) -> Result<Value, String> {
    let preset_id = presets.resolve(window.label())?;
    host.call(window.label(), &call_id, &name, arguments, &preset_id)
        .await
}

#[tauri::command]
pub fn plugin_host_cancel(window: WebviewWindow, host: State<'_, Arc<Host>>, call_id: String) {
    host.cancel(window.label(), &call_id);
}

/// With `plugin_id`, the skill of that plugin, also one a same-named skill hides.
#[tauri::command]
pub fn plugin_host_skill(
    host: State<'_, Arc<Host>>,
    name: String,
    plugin_id: Option<String>,
) -> Result<String, String> {
    host.skill(plugin_id.as_deref(), &name)
}

#[tauri::command]
pub fn plugin_host_agent_preview(
    host: State<'_, Arc<Host>>,
    spec: AgentSpec,
) -> Result<AgentPreview, String> {
    host.agent_preview(&spec)
}

/// The approval token a remove request carries.
#[tauri::command]
pub fn plugin_host_agent_token(host: State<'_, Arc<Host>>, plugin_id: String) -> Approval {
    host.agent_token(&plugin_id)
}

/// `deadline_ms` is what is left of the post-Allow deadline when the webview calls.
#[tauri::command]
pub async fn plugin_host_agent_put(
    window: WebviewWindow,
    presets: State<'_, CallerPresets>,
    host: State<'_, Arc<Host>>,
    spec: AgentSpec,
    secrets: BTreeMap<String, String>,
    approval: Approval,
    deadline_ms: u64,
) -> Result<AgentOutcome, String> {
    let preset_id = presets.resolve(window.label())?;
    let deadline = tokio::time::Instant::now() + Duration::from_millis(deadline_ms);
    host.agent_put(spec, secrets, preset_id, &approval, deadline)
        .await
}

#[tauri::command]
pub async fn plugin_host_agent_remove(
    host: State<'_, Arc<Host>>,
    approval: Approval,
    deadline_ms: u64,
) -> Result<(), String> {
    let deadline = tokio::time::Instant::now() + Duration::from_millis(deadline_ms);
    host.agent_remove(&approval, deadline).await
}
