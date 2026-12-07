//! Tauri plugins the app registers before it is built.

use tauri::{Builder, Runtime};

pub fn register<R: Runtime>(builder: Builder<R>) -> Builder<R> {
    let builder = builder
        // Window.fetch routed to Rust → CORS bypass + SSE streaming support (plugin-http doesn't support streaming).
        .plugin(tauri_plugin_cors_fetch::init())
        // Used only in Rust, by open_and_import, to read a picked file.
        .plugin(tauri_plugin_fs::init())
        // OS file pickers — the import/export commands open them in Rust.
        .plugin(tauri_plugin_dialog::init())
        // Bubble links (target=_blank) open in the default browser.
        .plugin(tauri_plugin_opener::init())
        // The system clipboard, for the Terminal's OSC 52 copy and paste.
        .plugin(tauri_plugin_clipboard_manager::init());
    // Global hotkey — registration/removal handled by JS guest binding (input summon hotkey).
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_global_shortcut::Builder::new().build());
    // Unauthenticated WebDriver server on 127.0.0.1:4445 that drives the verify bundle.
    #[cfg(all(feature = "verify", desktop))]
    let builder = builder.plugin(tauri_plugin_wdio_webdriver::init());
    // Her floating windows join every macOS Space, fullscreen apps included.
    #[cfg(target_os = "macos")]
    let builder = builder.plugin(crate::every_space::plugin());
    builder
}
