//! System tray menu and its show and hide actions.
use serde::Deserialize;
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::TrayIconBuilder,
    AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder,
};

/// Handles to the native system tray menu items for runtime check and label updates.
struct TrayMenuItems {
    toggle: MenuItem<tauri::Wry>,
    dnd: CheckMenuItem<tauri::Wry>,
    settings: MenuItem<tauri::Wry>,
    terminal: MenuItem<tauri::Wry>,
    quit: MenuItem<tauri::Wry>,
}

/// Localized labels for the system tray menu items, and the tooltip a hidden character shows.
#[derive(Clone, Default, Deserialize)]
pub struct TrayLabels {
    step_aside: String,
    resume: String,
    dnd: String,
    click_through: String,
    tooltip_stepped_aside: String,
    settings: String,
    terminal: String,
    quit: String,
}

#[derive(Debug, PartialEq, Eq)]
enum TrayAction {
    StepAside,
    ToggleDnd,
    ToggleClickThrough,
    OpenSettings,
    OpenTerminal,
    Quit,
}

/// Monochrome silhouette with alpha; macOS keeps only the alpha and tints it as a template image.
#[cfg(any(target_os = "macos", test))]
fn tray_icon() -> tauri::Result<tauri::image::Image<'static>> {
    tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"))
}

fn action_for(menu_id: &str) -> Option<TrayAction> {
    match menu_id {
        "dnd" => Some(TrayAction::ToggleDnd),
        "settings" => Some(TrayAction::OpenSettings),
        "terminal" => Some(TrayAction::OpenTerminal),
        "quit" => Some(TrayAction::Quit),
        _ => None,
    }
}

fn first_item_label<'a>(_labels: &'a TrayLabels, _hidden: bool) -> &'a str {
    ""
}

fn tray_tooltip<'a>(_labels: &'a TrayLabels, _app_name: &'a str, _hidden: bool) -> &'a str {
    ""
}

fn record_click_through(
    _click_through_windows: &mut std::collections::BTreeSet<String>,
    _label: &str,
    _on: bool,
) -> bool {
    false
}

fn toggle_visibility(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        log::warn!("tray_main_window_not_found window=main");
        return;
    };

    match window.is_visible() {
        Ok(true) => {
            crate::window_dock::unlink_for_hide(&window);
            if let Err(error) = window.hide() {
                log::warn!("tray_hide_main_window_failed error={error}");
            } else if let Err(error) = window.emit("tray_toggle", false) {
                log::warn!("tray_toggle_emit_failed visible=false error={error}");
            }
        }
        Ok(false) => {
            if let Err(error) = window.show() {
                log::warn!("tray_show_main_window_failed error={error}");
            } else {
                crate::window_dock::relink_after_show(&window);
                if let Err(error) = window.emit("tray_toggle", true) {
                    log::warn!("tray_toggle_emit_failed visible=true error={error}");
                }
            }
        }
        Err(error) => log::warn!("tray_read_main_window_visibility_failed error={error}"),
    }
}

fn toggle_dnd(app: &AppHandle) {
    let Some(items) = app.try_state::<TrayMenuItems>() else {
        log::warn!("tray_dnd_state_missing");
        return;
    };
    let item = &items.dnd;
    // muda flips the check before it sends the menu event.
    let checked = match item.is_checked() {
        Ok(checked) => checked,
        Err(error) => {
            log::warn!("tray_dnd_read_failed error={error}");
            return;
        }
    };
    let emitted = match app.get_webview_window("main") {
        Some(window) => window
            .emit("tray-dnd", checked)
            .map_err(|error| log::warn!("tray_dnd_emit_failed enabled={checked} error={error}")),
        None => {
            log::warn!("tray_main_window_not_found window=main");
            Err(())
        }
    };
    // No store took the click, so the check goes back.
    if emitted.is_err() {
        if let Err(error) = item.set_checked(!checked) {
            log::warn!("tray_dnd_revert_failed error={error}");
        }
    }
}

/// Sets the tray's Do Not Disturb check to the main webview's store value.
#[tauri::command]
pub fn set_tray_dnd(app: AppHandle, on: bool) -> Result<(), String> {
    let items = app
        .try_state::<TrayMenuItems>()
        .ok_or_else(|| "tray not set up".to_string())?;
    items.dnd.set_checked(on).map_err(|e| e.to_string())
}

/// Updates the five system tray menu item labels to match the active UI language.
#[tauri::command]
pub fn set_tray_labels(app: AppHandle, labels: TrayLabels) -> Result<(), String> {
    let items = app
        .try_state::<TrayMenuItems>()
        .ok_or_else(|| "tray not set up".to_string())?;
    let mut errors = Vec::new();
    let updates: [(&str, tauri::Result<()>); 5] = [
        ("toggle", items.toggle.set_text(&labels.step_aside)),
        ("dnd", items.dnd.set_text(&labels.dnd)),
        ("settings", items.settings.set_text(&labels.settings)),
        ("terminal", items.terminal.set_text(&labels.terminal)),
        ("quit", items.quit.set_text(&labels.quit)),
    ];
    for (name, res) in updates {
        if let Err(err) = res {
            errors.push(format!("{name}: {err}"));
        }
    }
    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors.join("; "))
    }
}

/// `--yui-panel-bg` (src/ui/tokens.css) in sRGB for the theme in effect: the window's first frame.
fn settings_background(theme: Option<tauri::Theme>) -> tauri::window::Color {
    match theme {
        Some(tauri::Theme::Dark) => tauri::window::Color(17, 12, 7, 255),
        _ => tauri::window::Color(249, 246, 242, 255),
    }
}

/// The macOS title bar inside the native window's inner size, measured at 32px in the verify bundle.
const TITLE_BAR: f64 = 32.0;

fn open_settings(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("settings") {
        if let Err(error) = window.show() {
            log::warn!("tray_show_settings_window_failed error={error}");
        }
        if let Err(error) = window.set_focus() {
            log::warn!("tray_focus_settings_window_failed error={error}");
        }
        return;
    }

    // Window params mirror src/io/window/openers/settings-window.ts — keep both in sync.
    // Main's native theme is the stored theme (main.ts hands it to applyTheme), or the OS under Follow system.
    let background = settings_background(
        app.get_webview_window("main")
            .and_then(|main| main.theme().ok()),
    );
    let handle = app.clone();
    if let Err(error) = std::thread::Builder::new()
        .name("yui-settings-window".into())
        .spawn(move || {
            if let Err(error) = WebviewWindowBuilder::new(
                &handle,
                "settings",
                WebviewUrl::App("settings.html".into()),
            )
            .title("YUI Settings")
            .inner_size(1160.0, 680.0 + TITLE_BAR)
            .min_inner_size(880.0, 640.0 + TITLE_BAR)
            .resizable(true)
            .decorations(true)
            .transparent(false)
            .background_color(background)
            .build()
            {
                log::warn!("tray_create_settings_window_failed error={error}");
            }
        })
    {
        log::warn!("tray_spawn_settings_window_thread_failed error={error}");
    }
}

pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    let toggle = MenuItem::with_id(
        app,
        "toggle-visibility",
        "Show / Hide Character",
        true,
        None::<&str>,
    )?;
    let dnd = CheckMenuItem::with_id(app, "dnd", "Do Not Disturb", true, false, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "Settings…", true, None::<&str>)?;
    let terminal = MenuItem::with_id(app, "terminal", "Terminal", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit YUI", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &toggle,
            &PredefinedMenuItem::separator(app)?,
            &dnd,
            &PredefinedMenuItem::separator(app)?,
            &settings,
            &terminal,
            &quit,
        ],
    )?;
    app.manage(TrayMenuItems {
        toggle,
        dnd,
        settings,
        terminal,
        quit,
    });

    let mut builder = TrayIconBuilder::new()
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match action_for(event.id().as_ref()) {
            Some(TrayAction::StepAside) => {}
            Some(TrayAction::ToggleClickThrough) => {}
            Some(TrayAction::OpenSettings) => open_settings(app),
            Some(TrayAction::OpenTerminal) => {
                if let Err(error) = app.emit("terminal-open", ()) {
                    log::warn!("tray_terminal_open_emit_failed error={error}");
                }
            }
            Some(TrayAction::ToggleDnd) => toggle_dnd(app),
            Some(TrayAction::Quit) => app.exit(0),
            None => {}
        });

    #[cfg(target_os = "macos")]
    {
        builder = builder.icon(tray_icon()?).icon_as_template(true);
    }
    #[cfg(not(target_os = "macos"))]
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tray_icon_is_monochrome_for_macos_templating() {
        let icon = tray_icon().expect("tray.png decodes");
        let opaque: Vec<_> = icon
            .rgba()
            .as_chunks::<4>()
            .0
            .iter()
            .filter(|p| p[3] > 0)
            .collect();
        assert!(!opaque.is_empty(), "icon must have opaque pixels");
        assert!(
            opaque.iter().all(|p| p[0] == p[1] && p[1] == p[2]),
            "template images keep only alpha; RGB must be monochrome"
        );
    }

    #[test]
    fn settings_background_is_the_panel_colour_of_the_theme_in_effect() {
        assert_eq!(
            settings_background(Some(tauri::Theme::Dark)),
            tauri::window::Color(17, 12, 7, 255)
        );
        assert_eq!(
            settings_background(Some(tauri::Theme::Light)),
            tauri::window::Color(249, 246, 242, 255)
        );
        assert_eq!(
            settings_background(None),
            tauri::window::Color(249, 246, 242, 255)
        );
    }

    fn labels() -> TrayLabels {
        TrayLabels {
            step_aside: "Step aside".into(),
            resume: "Resume".into(),
            dnd: "Do Not Disturb".into(),
            click_through: "Click-through".into(),
            tooltip_stepped_aside: "YUI · Stepped aside (click to Resume)".into(),
            settings: "Settings…".into(),
            terminal: "Terminal".into(),
            quit: "Quit YUI".into(),
        }
    }

    #[test]
    fn action_for_maps_step_aside() {
        assert_eq!(action_for("step-aside"), Some(TrayAction::StepAside));
    }

    #[test]
    fn action_for_maps_click_through() {
        assert_eq!(
            action_for("click-through"),
            Some(TrayAction::ToggleClickThrough)
        );
    }

    #[test]
    fn the_first_item_names_step_aside_or_resume() {
        assert_eq!(first_item_label(&labels(), false), "Step aside");
        assert_eq!(first_item_label(&labels(), true), "Resume");
    }

    #[test]
    fn the_tooltip_names_resume_only_while_she_is_away() {
        assert_eq!(tray_tooltip(&labels(), "YUI", false), "YUI");
        assert_eq!(
            tray_tooltip(&labels(), "YUI", true),
            "YUI · Stepped aside (click to Resume)"
        );
    }

    #[test]
    fn the_click_through_check_follows_the_pet_windows_that_report_it() {
        let mut labels = std::collections::BTreeSet::new();
        assert!(record_click_through(&mut labels, "main", true));
        assert!(record_click_through(&mut labels, "pet-mio", true));
        assert!(record_click_through(&mut labels, "main", false));
        assert!(!record_click_through(&mut labels, "pet-mio", false));
    }

    #[test]
    fn action_for_maps_dnd() {
        assert_eq!(action_for("dnd"), Some(TrayAction::ToggleDnd));
    }

    #[test]
    fn action_for_maps_settings() {
        assert_eq!(action_for("settings"), Some(TrayAction::OpenSettings));
    }

    #[test]
    fn action_for_maps_terminal() {
        assert_eq!(action_for("terminal"), Some(TrayAction::OpenTerminal));
    }

    #[test]
    fn action_for_maps_quit() {
        assert_eq!(action_for("quit"), Some(TrayAction::Quit));
    }

    #[test]
    fn action_for_rejects_unknown_and_empty_ids() {
        assert_eq!(action_for("unknown"), None);
        assert_eq!(action_for(""), None);
    }
}
