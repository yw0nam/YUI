//! Tauri IPC commands for `local_access`.

use super::exec::{self, ExecArgs};
use super::fs_ops::LocalOpResponse;
use super::store::{
    ActivateOutcome, AllCommandsState, Answer, DroppedItemDto, LocalAccessOutcome,
    LocalAccessSnapshot, LocalAccessStore,
};
use crate::caller_preset::CallerPresets;
use crate::process::shell_path::LoginPath;
use std::sync::Arc;
use tauri::{AppHandle, Manager, State, Window};

type StoreState<'a> = State<'a, Arc<LocalAccessStore>>;

#[tauri::command(async)]
pub fn local_read_file(
    window: Window,
    presets: State<'_, CallerPresets>,
    store: StoreState<'_>,
    path: String,
    offset: Option<usize>,
    limit: Option<usize>,
    why: Option<String>,
) -> LocalOpResponse {
    let preset_id = match presets.resolve(window.label()) {
        Ok(id) => id,
        Err(message) => return LocalOpResponse::Error { message },
    };
    store.read_file(
        &preset_id,
        window.label(),
        &path,
        offset,
        limit,
        why.as_deref(),
    )
}

#[tauri::command(async)]
pub fn local_search_files(
    window: Window,
    presets: State<'_, CallerPresets>,
    store: StoreState<'_>,
    path: String,
    query: String,
    regex: Option<bool>,
    why: Option<String>,
) -> LocalOpResponse {
    let preset_id = match presets.resolve(window.label()) {
        Ok(id) => id,
        Err(message) => return LocalOpResponse::Error { message },
    };
    store.search_files(
        &preset_id,
        window.label(),
        &path,
        &query,
        regex,
        why.as_deref(),
    )
}

#[tauri::command(async)]
pub fn local_write_file(
    window: Window,
    presets: State<'_, CallerPresets>,
    store: StoreState<'_>,
    path: String,
    content: String,
    why: Option<String>,
) -> LocalOpResponse {
    let preset_id = match presets.resolve(window.label()) {
        Ok(id) => id,
        Err(message) => return LocalOpResponse::Error { message },
    };
    store.write_file(&preset_id, window.label(), &path, &content, why.as_deref())
}

#[tauri::command(async)]
pub fn local_edit_file(
    window: Window,
    presets: State<'_, CallerPresets>,
    store: StoreState<'_>,
    path: String,
    old_string: String,
    new_string: String,
    why: Option<String>,
) -> LocalOpResponse {
    let preset_id = match presets.resolve(window.label()) {
        Ok(id) => id,
        Err(message) => return LocalOpResponse::Error { message },
    };
    store.edit_file(
        &preset_id,
        window.label(),
        &path,
        &old_string,
        &new_string,
        why.as_deref(),
    )
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn local_exec(
    window: Window,
    app: AppHandle,
    call_id: String,
    command: String,
    cwd: String,
    timeout_ms: Option<u64>,
    once: Option<String>,
    why: Option<String>,
) -> LocalOpResponse {
    let preset_id = match crate::caller_preset::resolve(&app, window.label()) {
        Ok(id) => id,
        Err(message) => return LocalOpResponse::Error { message },
    };
    let store = app.state::<Arc<LocalAccessStore>>().inner().clone();
    let path = app.state::<Arc<LoginPath>>().inner().ready();
    let guard = crate::process::guard::exe();
    exec::exec(
        &store,
        path,
        guard.as_deref(),
        ExecArgs {
            window: window.label(),
            call_id: &call_id,
            preset_id: &preset_id,
            command: &command,
            cwd: &cwd,
            timeout_ms,
            once: once.as_deref(),
            why: why.as_deref(),
        },
    )
    .await
}

#[tauri::command]
pub fn local_exec_cancel(window: Window, store: StoreState<'_>, call_id: String) {
    store.exec_cancel(window.label(), &call_id);
}

#[tauri::command]
pub async fn local_access_wait(app: AppHandle, request_id: String) -> LocalAccessOutcome {
    let store = app.state::<Arc<LocalAccessStore>>().inner().clone();
    tauri::async_runtime::spawn_blocking(move || store.wait(&request_id))
        .await
        .unwrap_or(LocalAccessOutcome::Stopped)
}

#[tauri::command]
pub fn local_access_cancel(store: StoreState<'_>, request_id: String) {
    store.cancel(&request_id);
}

#[tauri::command]
pub fn local_access_clear_preset(store: StoreState<'_>, preset_id: String) {
    store.clear_preset(&preset_id);
}

/// Clears the caller's own preset, for a character window's Start fresh.
#[tauri::command]
pub fn local_access_clear_caller(
    window: Window,
    presets: State<'_, CallerPresets>,
    store: StoreState<'_>,
) -> Result<(), String> {
    let preset_id = presets.resolve(window.label())?;
    store.clear_preset(&preset_id);
    Ok(())
}

#[tauri::command]
pub fn local_access_all_commands(
    window: Window,
    app: AppHandle,
) -> Result<AllCommandsState, String> {
    let preset_id = crate::caller_preset::resolve(&app, window.label())?;
    let store = app.state::<Arc<LocalAccessStore>>();
    Ok(AllCommandsState {
        revision: store.snapshot().revision,
        on: store.all_commands_on(&preset_id),
    })
}

#[tauri::command]
pub fn local_access_all_commands_off(window: Window, app: AppHandle) -> Result<(), String> {
    let preset_id = crate::caller_preset::resolve(&app, window.label())?;
    app.state::<Arc<LocalAccessStore>>()
        .end_all_commands(&preset_id);
    Ok(())
}

#[tauri::command]
pub fn local_access_answer(
    window: Window,
    store: StoreState<'_>,
    request_id: String,
    decision: Answer,
    note: Option<String>,
) -> Result<(), String> {
    store.answer(&request_id, window.label(), decision, note)
}

#[tauri::command]
pub fn local_access_snapshot(store: StoreState<'_>) -> LocalAccessSnapshot {
    store.snapshot()
}

#[tauri::command]
pub fn local_access_take_back(store: StoreState<'_>, id: String) -> Result<(), String> {
    store.take_back(&id)
}

#[tauri::command]
pub fn local_access_take_back_all(store: StoreState<'_>) {
    store.take_back_all();
}

#[tauri::command(async)]
pub fn local_access_take_dropped(
    window: Window,
    presets: State<'_, CallerPresets>,
    store: StoreState<'_>,
) -> Result<Vec<DroppedItemDto>, String> {
    let preset_id = presets.resolve(window.label())?;
    Ok(store.take_window_dropped(window.label(), &preset_id))
}

#[tauri::command(async)]
pub fn local_access_activate_dropped(
    window: Window,
    presets: State<'_, CallerPresets>,
    store: StoreState<'_>,
    tokens: Vec<String>,
) -> Result<ActivateOutcome, String> {
    let preset_id = presets.resolve(window.label())?;
    Ok(store.activate_dropped(window.label(), &preset_id, &tokens))
}

#[tauri::command]
pub fn local_access_discard_dropped(window: Window, store: StoreState<'_>, tokens: Vec<String>) {
    store.discard_dropped(window.label(), &tokens);
}
