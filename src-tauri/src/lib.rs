// OS event watcher — real OS polling for active app, idle, fullscreen, camera.
mod os_event_watcher;

// Another app's window as a push target: the check and the sideways move.
#[cfg_attr(not(any(target_os = "macos", target_os = "windows")), allow(dead_code))]
mod foreign_window;

// The encrypted activity record: front windows and idle periods kept under a switch.
#[cfg_attr(not(any(target_os = "macos", target_os = "windows")), allow(dead_code))]
mod activity_record;

// The excluded-app list shared by capture, watching and the activity record.
mod excluded_apps;

// Drag + multi-monitor / DPI.
#[cfg(desktop)]
mod drag;

// Screen-source enumeration and capture.
#[cfg(desktop)]
mod screenshot;

// Image resize and JPEG data-URL encode.
#[cfg(desktop)]
mod image_encode;

// Calendar-date-based log rotation.
mod log_rotation;

// Turn-record JSONL append command — speak-rate/suppression analysis source.
mod turn_log;

// Process facts the webview reads (process start time).
mod process_state;

// Whether the system starts YUI at login.
mod login_item;

// Shared import filesystem helpers (sanitize/collision).
mod import_fs;

// Bring-your-own-VRM import (file copy into app-data).
mod vrm_import;

// Bring-your-own-motion import (VRMA clip copy into app-data).
mod vrma_import;

// Bring-your-own-voice import (reference clip copy into app-data).
mod voice_import;

// Card import (JSON, PNG or preset file parse, thumbnail copy, preset photo pick).
mod card_import;

// The files last dropped onto each settings window.
mod dropped_files;

// Preset file (.yui) read/write, VRM license rule, PNG card chunk.
mod preset_file;

// Click-through toggle (top-level + Windows child HWNDs).
#[cfg(desktop)]
mod passthrough;

// Process trees and the login-shell PATH shared by local commands and the MCP host.
#[cfg(desktop)]
mod process;

// Runs local plugins' MCP servers and answers their tool calls and skill reads.
#[cfg(desktop)]
mod mcp_host;

// The home folder of a path a backend names, shared by local access and the terminals.
#[cfg(desktop)]
mod home_path;

// PTY terminals the user and the backend share.
#[cfg(desktop)]
mod terminal;

// Session-scoped local file access for preset backends.
#[cfg(desktop)]
mod local_access;

// The preset each character window's tool calls act for.
#[cfg(desktop)]
mod caller_preset;

// Loopback HTTP ingress — receives signals, re-emits as Tauri events.
mod agent_ingress;
mod threads;

// System tray controls for window visibility, settings, and quit.
#[cfg(desktop)]
mod tray;

// The manual and presentation holds that hide every character window.
#[cfg(desktop)]
mod step_aside;

// Lifts AppKit's frame-constrain-to-screen on the pet window (macOS only).
mod window_frame;

// The Threads window's native number and its no-focus order-front.
#[cfg(desktop)]
mod threads_window;

// Her floating windows join every macOS Space, fullscreen apps included.
#[cfg(any(target_os = "macos", test))]
mod every_space;

// A pet window's native child link to its settings window (macOS).
#[cfg(desktop)]
mod window_dock;

// The label policy every app window is created under.
mod window_create;

// App log sink, timezone and line format.
mod app_log;

// Plugin registration.
mod plugins;

// Startup work run once the app is built.
mod setup;

// IPC command table.
mod commands;

pub fn run() {
    // A guard start runs the command and ends here, before any window or plugin exists.
    #[cfg(all(desktop, unix))]
    crate::process::guard::enter();
    #[allow(unused_mut)]
    let mut app = plugins::register(tauri::Builder::default())
        .setup(setup::run)
        .invoke_handler(commands::handler())
        .on_window_event(|_window, _event| {
            #[cfg(desktop)]
            mcp_host::on_window_event(_window, _event);
            #[cfg(desktop)]
            dropped_files::on_window_event(_window, _event);
            #[cfg(desktop)]
            window_dock::on_window_event(_window, _event);
            #[cfg(desktop)]
            local_access::on_window_event(_window, _event);
            #[cfg(desktop)]
            tray::on_window_event(_window, _event);
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application");
    // A verify bundle never takes the owner's focus: launched as Prohibited, it cannot be activated.
    #[cfg(all(feature = "verify", target_os = "macos"))]
    app.set_activation_policy(tauri::ActivationPolicy::Prohibited);
    app.run(|_app, _event| {
        #[cfg(desktop)]
        mcp_host::on_run_event(_app, &_event);
        #[cfg(desktop)]
        local_access::on_run_event(_app, &_event);
        #[cfg(desktop)]
        terminal::on_run_event(_app, &_event);
    });
}
