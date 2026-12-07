//! Tauri IPC commands for `local_access`.

use super::exec_op::{exec_command, ActiveExecs};
use super::fs_ops::{edit_file, read_file, search_files, write_file, LocalOpResponse};
use super::store::{
    inspect_dropped, DroppedGrantItemDto, DroppedInspectDto, GrantDto, GrantScope, LocalAccessStore,
};
use std::sync::Arc;
use tauri::State;

type StoreState<'a> = State<'a, Arc<LocalAccessStore>>;
type ExecsState<'a> = State<'a, Arc<ActiveExecs>>;

#[tauri::command]
pub fn local_access_grant_dropped(
    store: StoreState<'_>,
    preset_id: String,
    paths: Vec<String>,
) -> Result<Vec<DroppedGrantItemDto>, String> {
    store.grant_dropped(&preset_id, &paths)
}

#[tauri::command]
pub fn local_access_inspect_dropped(paths: Vec<String>) -> Vec<DroppedInspectDto> {
    inspect_dropped(&paths)
}

#[tauri::command]
pub fn local_access_grant_folder(
    store: StoreState<'_>,
    preset_id: String,
    folder_path: String,
    scope: String,
) -> Result<GrantDto, String> {
    let parsed_scope = match scope.as_str() {
        "read" => GrantScope::Read,
        "read_write" => GrantScope::ReadWrite,
        _ => return Err(format!("error: invalid folder scope: {scope}")),
    };
    store.grant_folder(&preset_id, &folder_path, parsed_scope)
}

#[tauri::command]
pub fn local_access_grant_exec(
    store: StoreState<'_>,
    preset_id: String,
) -> Result<GrantDto, String> {
    store.grant_exec(&preset_id)
}

#[tauri::command]
pub fn local_access_list(store: StoreState<'_>) -> Vec<GrantDto> {
    store.list()
}

#[tauri::command]
pub fn local_access_take_back(
    store: StoreState<'_>,
    active: ExecsState<'_>,
    grant_id: String,
) -> bool {
    let exec_preset = store
        .list()
        .into_iter()
        .find(|g| g.id == grant_id && g.scope == GrantScope::Exec)
        .map(|g| g.preset_id);
    let removed = store.take_back(&grant_id);
    if removed {
        if let Some(preset_id) = exec_preset {
            active.cancel_preset(&preset_id);
        }
    }
    removed
}

#[tauri::command]
pub fn local_access_take_back_all(store: StoreState<'_>, active: ExecsState<'_>) {
    store.take_back_all();
    active.kill_all();
}

#[tauri::command]
pub fn local_access_clear_preset(store: StoreState<'_>, active: ExecsState<'_>, preset_id: String) {
    store.clear_preset(&preset_id);
    active.cancel_preset(&preset_id);
}

#[tauri::command(async)]
pub fn local_read_file(
    store: StoreState<'_>,
    preset_id: String,
    path: String,
    offset: Option<usize>,
    limit: Option<usize>,
) -> LocalOpResponse {
    read_file(&store, &preset_id, &path, offset, limit)
}

#[tauri::command(async)]
pub fn local_write_file(
    store: StoreState<'_>,
    preset_id: String,
    path: String,
    content: String,
) -> LocalOpResponse {
    write_file(&store, &preset_id, &path, &content)
}

#[tauri::command(async)]
pub fn local_edit_file(
    store: StoreState<'_>,
    preset_id: String,
    path: String,
    old_string: String,
    new_string: String,
) -> LocalOpResponse {
    edit_file(&store, &preset_id, &path, &old_string, &new_string)
}

#[tauri::command(async)]
pub fn local_search_files(
    store: StoreState<'_>,
    preset_id: String,
    path: String,
    query: String,
    regex: Option<bool>,
) -> LocalOpResponse {
    search_files(&store, &preset_id, &path, &query, regex)
}

#[tauri::command]
pub async fn local_exec(
    store: StoreState<'_>,
    active: ExecsState<'_>,
    preset_id: String,
    call_id: String,
    command: String,
    cwd: String,
    timeout_ms: Option<u64>,
) -> Result<LocalOpResponse, ()> {
    let resp = match exec_command(
        &store, &active, &preset_id, &call_id, &command, &cwd, timeout_ms,
    )
    .await
    {
        Ok(exec_resp) => LocalOpResponse::Ok {
            text: serde_json::to_string(&exec_resp).unwrap_or_default(),
            images: None,
        },
        Err(op_err) => op_err,
    };
    Ok(resp)
}

#[tauri::command]
pub fn local_exec_cancel(active: ExecsState<'_>, call_id: String) {
    active.cancel_call(&call_id);
}
