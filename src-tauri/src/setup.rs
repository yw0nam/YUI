//! Startup work run once the app is built, before the first window event.

use crate::{app_log, os_event_watcher, process_state, turn_log, voice_import, window_frame};
use tauri::{App, Manager};

pub fn run(app: &mut App) -> Result<(), Box<dyn std::error::Error>> {
    process_state::record_started_at();

    // Lets the pet window cross onto a lower-scale monitor mid-move instead of
    // being clamped to whichever screen its frame still overlaps.
    if let Some(main) = app.get_webview_window("main") {
        window_frame::allow_unconstrained_frame(&main)?;
    }

    app.manage(crate::agent_ingress::PresetIds::default());
    #[cfg(desktop)]
    app.manage(crate::caller_preset::CallerPresets::default());
    app.manage(crate::dropped_files::DroppedFiles::default());
    // The Step aside holds live in memory only, so a restart shows her.
    #[cfg(desktop)]
    app.manage(crate::step_aside::StepAsideHold::default());
    #[cfg(desktop)]
    crate::step_aside::watch_created_windows(app.handle());

    let (log_dir, log_offset) = app_log::init(app)?;
    crate::threads::setup(app, log_offset)?;
    crate::activity_record::setup(app, log_offset)?;
    #[cfg(desktop)]
    let login_path = std::sync::Arc::new(crate::process::shell_path::LoginPath::platform());
    #[cfg(desktop)]
    crate::terminal::setup(app);
    #[cfg(desktop)]
    crate::local_access::setup(app, login_path.clone());
    app.manage(turn_log::TurnRecordLog::new(log_dir.clone(), log_offset));
    // Warn level so a release log also shows that the WebDriver eval server is open.
    #[cfg(all(feature = "verify", desktop))]
    log::warn!(
        "verify_webdriver_enabled port={}",
        std::env::var(tauri_plugin_wdio_webdriver::PORT_ENV_VAR)
            .ok()
            .and_then(|s| s.parse::<u16>().ok())
            .unwrap_or(tauri_plugin_wdio_webdriver::DEFAULT_PORT)
    );

    // Discard any `.{id}.import-tmp` left by a process death mid-import, before the voice
    // picker can read the references dir. Best-effort: an unresolvable app-data dir must not
    // block launch.
    if let Ok(dir) = app.path().app_data_dir() {
        crate::activity_record::remove_witness_dir(&dir);
        voice_import::sweep_stale_import_artifacts(&dir.join("references"));
    }

    #[cfg(desktop)]
    crate::mcp_host::setup(app, &log_dir, log_offset, login_path);

    // Start OS event polling loop (emits `os_event` IPC to webview).
    os_event_watcher::start(app.handle());
    #[cfg(desktop)]
    crate::tray::setup(app.handle())?;
    // Loopback ingress starts via the `start_agent_ingress` command, invoked
    // once at boot with the user's stored port (restart-to-apply).
    Ok(())
}
