//! The MCP host: installs Catalog plugins, writes the plugins a character's agent adds, runs the
//! MCP servers of local, Catalog and agent plugins as YUI-hosted servers, and answers the
//! webview's tool calls and skill reads.
//!
//! - **State.** `<app_data>/plugins/state.json` lists each plugin's id, folder, enablement,
//!   the folder the user consented to, and the order plugins were enabled in. It is written to
//!   `state.json.tmp` and renamed over the file. A file that is not JSON moves to
//!   `state.json.bad` and the host starts empty; a file that cannot be read lists nothing and
//!   every managing command fails, so stored enablement is never overwritten. Without an app
//!   data dir the host behaves the same way.
//! - **Consent.** A plugin runs only when it is enabled and its folder is the one consented to;
//!   enabling consents to the current folder. An official update moves a held consent to the new
//!   folder; a community update clears it, so the user is asked again.
//! - **Catalog.** The Catalog is fetched from `plugins/catalog.json` on main; a verify build reads
//!   `YUI_PLUGIN_CATALOG_URL` instead. Install downloads this platform's release zip, checks its
//!   sha256 (the catalog's for an official plugin, the release's `checksums.txt` for a community
//!   one), and unpacks it into `<app_data>/plugins/installed/<id>/<version>/` after checking the
//!   plugin id and version it holds; an id a local or agent plugin holds is refused. An update
//!   prepares the new folder, switches and saves the stored path, then stops the old servers,
//!   then deletes the old folder and starts the servers again when consent holds; while the old
//!   servers stop, enable and retry of that plugin are refused.
//!   Remove stops the servers, unlists the plugin, and deletes `<app_data>/plugins/data/<id>/`
//!   and, for a Catalog plugin, `installed/<id>/`, for an agent plugin its folder under
//!   `agent/`; a local plugin's folder and the logs stay.
//! - **Agent plugins.** An agent's plugin is checked against the size and path limits, then
//!   written with a generated `plugin.json` and `.mcp.json` into
//!   `<app_data>/plugins/agent/<id>-<n>/`, `n` from a counter in `state.json` that is never
//!   reused. Saving the new folder as enabled and consented switches to it; the old servers then
//!   stop, the new ones start, and the old folder is deleted. A put or remove carries the
//!   generation the user allowed and a deadline, and is refused when either no longer holds. An
//!   id a local or Catalog plugin holds is taken. At start, after `state.json` loaded, a folder
//!   under `agent/` no stored plugin names is deleted. Its secrets are stored in `state.json`
//!   and given to its servers as env after the command is found.
//! - **Built-in skill.** Every app ships the `add-plugin` skill: the host serves its body and its
//!   sibling documents from files compiled into the app, and keeps its name ahead of a plugin's.
//! - **Servers.** Each `.mcp.json` server is spawned without a shell, in the plugin folder, with
//!   `${CLAUDE_PLUGIN_ROOT}` and `${CLAUDE_PLUGIN_DATA}` (`<app_data>/plugins/data/<id>/`)
//!   expanded, in its own process tree (a process group, or a job object on Windows). A bare
//!   command is found on the server's PATH (with `PATHEXT` on Windows): the manifest's `PATH`,
//!   else on macOS the login shell's, read at app start and again at the next start after a failed
//!   read; a bare command not found fails at spawn. A start waits up to 11 s for that read, once
//!   for all its servers, before it spawns them. After the spawn, `initialize` and `tools/list`
//!   share a 30 s deadline; a failure names the phase. A server that ends by itself shows
//!   `exited` and is not restarted; retry or the next app start runs it again.
//! - **Logs.** stderr lines and lifecycle lines, at most 2000 bytes each, go to
//!   `<log dir>/plugins/<id>_YYYY-MM-DD.log` and to a tail of the last 20 lines. Each value of
//!   the plugin's secrets is written as `[secret]`, also in a failure's reason.
//! - **Snapshot.** Every change emits `plugin-host-snapshot` to every window with a revision one
//!   higher, starting from 0 at app start. A built-in client tool, then the plugin enabled
//!   first, keeps a tool name; the plugin enabled first keeps a skill name. A later plugin's
//!   colliding name is recorded in its `hidden`; a tool is left out of its list and calls, and a
//!   skill stays in its list flagged `hidden`, out of `help()` but still a Skill command.
//! - **Calls.** A call carries the window's preset in `_meta` and ends at the tool's `wait_ms`
//!   (30 s by default, 120 s at most), when its window cancels it or is destroyed, or when its
//!   server stops; each sends `notifications/cancelled`. A cancel that arrives before its call
//!   registers stops that call when it registers. A window cannot reuse the id of its call still
//!   in flight.
//! - **Signals.** During MCP `initialize`, the host advertises
//!   `capabilities.extensions["io.github.yw0nam.yui/signals"] = {"version": 1}`. A running
//!   server's `notifications/io.github.yw0nam.yui/signals` passes the ingress's signals checks
//!   and goes to `main` on `signals-inbox`, stamped with the plugin's id. A refused one is a
//!   `signals refused:` line in the plugin log; one that arrives after the plugin is turned off,
//!   or from a server no longer live, is dropped.
//! - **Stop.** Disable, retry and app exit cancel the server's calls, close its connection,
//!   give it 1 s to exit, then kill its process tree. A server still starting has its tree
//!   killed at once. On Windows the tree is a job object the host owns, which also ends when the
//!   app process exits; a process that asks to leave it with `CREATE_BREAKAWAY_FROM_JOB`
//!   outlives the stop. On Windows the delete after a stop retries for up to 1 s, because the
//!   stopped server's executable stays held for a moment. On unix each running server's process
//!   group is recorded in `<app_data>/plugins/groups.json`; at the next app start a recorded
//!   group whose leader is gone and that still has members is killed, which ends what a server
//!   started when the app was killed without its exit hook. At app start each enabled plugin
//!   starts as its own task.

mod agent;
mod builtin_skill;
mod calls;
mod catalog;
mod client;
pub mod commands;
mod error;
mod host;
mod install;
mod launch;
mod lifecycle;
mod manifest;
mod orphans;
mod server;
#[cfg(all(test, unix))]
mod shell_path_tests;
mod skill_doc;
mod snapshot;
mod store;
#[cfg(all(test, unix))]
mod test_support;

use crate::agent_ingress::{SignalsPayload, SIGNALS_INBOX_CHANNEL};
use crate::process::shell_path::LoginPath;
use host::Host;
use std::path::Path;
use std::sync::Arc;
use tauri::{App, AppHandle, Emitter, Manager, RunEvent, Window, WindowEvent};
use time::UtcOffset;

const SNAPSHOT_EVENT: &str = "plugin-host-snapshot";

/// Manages the host and starts every enabled plugin whose consent holds.
pub fn setup(app: &App, log_dir: &Path, offset: UtcOffset, login_path: Arc<LoginPath>) {
    let app_data = app.path().app_data_dir().map_err(|e| e.to_string());
    if let Err(e) = &app_data {
        log::error!("mcp_host_app_data_dir_unavailable error={e}");
    }
    let handle = app.handle().clone();
    let signals_handle = handle.clone();
    let catalog = catalog::Config::production();
    let host = Host::new(
        app_data,
        log_dir,
        offset,
        catalog,
        move |snapshot| {
            if let Err(e) = handle.emit(SNAPSHOT_EVENT, snapshot) {
                log::warn!("mcp_host_emit_failed error={e}");
            }
        },
        move |payload: SignalsPayload| {
            log::debug!(
                "mcp_host_signals_accepted plugin={} event_id={}",
                payload.plugin.as_deref().unwrap_or_default(),
                payload.envelope["event_id"].as_str().unwrap_or_default()
            );
            if let Err(e) = signals_handle.emit_to("main", SIGNALS_INBOX_CHANNEL, payload) {
                log::warn!("mcp_host_signals_emit_failed error={e}");
            }
        },
        login_path,
    );
    app.manage(host.clone());
    tauri::async_runtime::spawn(async move { host.start_enabled().await });
}

/// Cancels the calls of a window when it is destroyed.
pub fn on_window_event(window: &Window, event: &WindowEvent) {
    if !matches!(event, WindowEvent::Destroyed) {
        return;
    }
    if let Some(host) = window.try_state::<Arc<Host>>() {
        host.cancel_window(window.label());
    }
}

/// Stops every server before the app exits.
pub fn on_run_event(app: &AppHandle, event: &RunEvent) {
    if !matches!(event, RunEvent::Exit) {
        return;
    }
    if let Some(host) = app.try_state::<Arc<Host>>() {
        tauri::async_runtime::block_on(host.shutdown());
    }
}
