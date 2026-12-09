//! System tray menu and its Step aside and Click-through actions.
use std::collections::BTreeSet;
use std::sync::Mutex;

use serde::Deserialize;
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{TrayIcon, TrayIconBuilder},
    AppHandle, Emitter, Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window,
    WindowEvent,
};

/// Handles to the native tray menu items, the built icon, and the labels and checks it shows.
struct TrayMenuItems {
    step_aside: MenuItem<tauri::Wry>,
    dnd: CheckMenuItem<tauri::Wry>,
    click_through: CheckMenuItem<tauri::Wry>,
    settings: MenuItem<tauri::Wry>,
    terminal: MenuItem<tauri::Wry>,
    quit: MenuItem<tauri::Wry>,
    tray: TrayIcon<tauri::Wry>,
    labels: Mutex<TrayLabels>,
    /// The pet windows that last reported Click-through on.
    click_through_windows: Mutex<BTreeSet<String>>,
}

/// Localized labels for the system tray menu items, and the tooltip a hidden character shows.
#[derive(Clone, Deserialize)]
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

impl Default for TrayLabels {
    fn default() -> Self {
        Self {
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
        "step-aside" => Some(TrayAction::StepAside),
        "dnd" => Some(TrayAction::ToggleDnd),
        "click-through" => Some(TrayAction::ToggleClickThrough),
        "settings" => Some(TrayAction::OpenSettings),
        "terminal" => Some(TrayAction::OpenTerminal),
        "quit" => Some(TrayAction::Quit),
        _ => None,
    }
}

fn first_item_label(labels: &TrayLabels, hidden: bool) -> &str {
    if hidden {
        &labels.resume
    } else {
        &labels.step_aside
    }
}

fn tray_tooltip<'a>(labels: &'a TrayLabels, app_name: &'a str, hidden: bool) -> &'a str {
    if hidden {
        &labels.tooltip_stepped_aside
    } else {
        app_name
    }
}

fn record_click_through(
    click_through_windows: &mut BTreeSet<String>,
    label: &str,
    on: bool,
) -> bool {
    if on {
        click_through_windows.insert(label.to_string());
    } else {
        click_through_windows.remove(label);
    }
    !click_through_windows.is_empty()
}

/// Renames the first item and sets the tooltip for the state she is in now.
pub(crate) fn apply_stepped_aside(app: &AppHandle, hidden: bool) {
    let Some(items) = app.try_state::<TrayMenuItems>() else {
        return;
    };
    for error in apply_hidden_labels(app, &items, hidden) {
        log::warn!("tray_stepped_aside_apply_failed error={error}");
    }
}

fn apply_hidden_labels(app: &AppHandle, items: &TrayMenuItems, hidden: bool) -> Vec<String> {
    let Ok(labels) = items.labels.lock() else {
        return vec!["labels: lock poisoned".into()];
    };
    let mut errors = Vec::new();
    if let Err(error) = items.step_aside.set_text(first_item_label(&labels, hidden)) {
        errors.push(format!("step_aside: {error}"));
    }
    let app_name = app.config().product_name.as_deref().unwrap_or("YUI");
    let tooltip = tray_tooltip(&labels, app_name, hidden);
    if let Err(error) = items.tray.set_tooltip(Some(tooltip)) {
        errors.push(format!("tooltip: {error}"));
    }
    errors
}

/// A click on the tray check: the pet windows turn Click-through on or off, and the check follows.
fn toggle_click_through(app: &AppHandle) {
    let Some(items) = app.try_state::<TrayMenuItems>() else {
        log::warn!("tray_click_through_state_missing");
        return;
    };
    // muda flips the check before it sends the menu event.
    let checked = match items.click_through.is_checked() {
        Ok(checked) => checked,
        Err(error) => {
            log::warn!("tray_click_through_read_failed error={error}");
            return;
        }
    };
    if let Err(error) = app.emit("tray-click-through", checked) {
        log::warn!("tray_click_through_emit_failed checked={checked} error={error}");
        if let Err(error) = items.click_through.set_checked(!checked) {
            log::warn!("tray_click_through_revert_failed error={error}");
        }
        return;
    }
    if !checked {
        if let Ok(mut windows) = items.click_through_windows.lock() {
            windows.clear();
        }
    }
}

/// Records or clears this window's Click-through contribution; the check is on while any remains.
#[tauri::command]
pub fn set_tray_click_through(window: WebviewWindow, on: bool) -> Result<(), String> {
    let app = window.app_handle();
    let items = app
        .try_state::<TrayMenuItems>()
        .ok_or_else(|| "tray not set up".to_string())?;
    let checked = {
        let mut windows = items
            .click_through_windows
            .lock()
            .map_err(|_| "the click-through labels are poisoned".to_string())?;
        record_click_through(&mut windows, window.label(), on)
    };
    items
        .click_through
        .set_checked(checked)
        .map_err(|error| error.to_string())
}

/// A destroyed window leaves the Click-through set, so its label cannot keep the check on.
pub fn on_window_event<R: Runtime>(window: &Window<R>, event: &WindowEvent) {
    if !matches!(event, WindowEvent::Destroyed) {
        return;
    }
    let app = window.app_handle();
    let Some(items) = app.try_state::<TrayMenuItems>() else {
        return;
    };
    let checked = {
        let Ok(mut windows) = items.click_through_windows.lock() else {
            return;
        };
        windows.remove(window.label());
        !windows.is_empty()
    };
    if let Err(error) = items.click_through.set_checked(checked) {
        log::warn!(
            "tray_click_through_check_failed window={} error={error}",
            window.label()
        );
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

/// Updates the system tray menu item labels to match the active UI language.
#[tauri::command]
pub fn set_tray_labels(app: AppHandle, labels: TrayLabels) -> Result<(), String> {
    let items = app
        .try_state::<TrayMenuItems>()
        .ok_or_else(|| "tray not set up".to_string())?;
    let mut errors = Vec::new();
    let updates: [(&str, tauri::Result<()>); 5] = [
        ("dnd", items.dnd.set_text(&labels.dnd)),
        (
            "click_through",
            items.click_through.set_text(&labels.click_through),
        ),
        ("settings", items.settings.set_text(&labels.settings)),
        ("terminal", items.terminal.set_text(&labels.terminal)),
        ("quit", items.quit.set_text(&labels.quit)),
    ];
    for (name, res) in updates {
        if let Err(err) = res {
            errors.push(format!("{name}: {err}"));
        }
    }
    let hidden = crate::step_aside::is_hidden(&app);
    match items.labels.lock() {
        Ok(mut last) => *last = labels,
        Err(_) => errors.push("labels: lock poisoned".into()),
    }
    errors.extend(apply_hidden_labels(&app, &items, hidden));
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
    let step_aside = MenuItem::with_id(app, "step-aside", "Step aside", true, None::<&str>)?;
    let dnd = CheckMenuItem::with_id(app, "dnd", "Do Not Disturb", true, false, None::<&str>)?;
    let click_through = CheckMenuItem::with_id(
        app,
        "click-through",
        "Click-through",
        true,
        false,
        None::<&str>,
    )?;
    let settings = MenuItem::with_id(app, "settings", "Settings…", true, None::<&str>)?;
    let terminal = MenuItem::with_id(app, "terminal", "Terminal", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit YUI", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &step_aside,
            &PredefinedMenuItem::separator(app)?,
            &dnd,
            &click_through,
            &PredefinedMenuItem::separator(app)?,
            &settings,
            &terminal,
            &quit,
        ],
    )?;

    let mut builder = TrayIconBuilder::new()
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match action_for(event.id().as_ref()) {
            Some(TrayAction::StepAside) => crate::step_aside::toggle_from_tray(app),
            Some(TrayAction::ToggleClickThrough) => toggle_click_through(app),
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

    let tray = builder.build(app)?;
    app.manage(TrayMenuItems {
        step_aside,
        dnd,
        click_through,
        settings,
        terminal,
        quit,
        tray,
        labels: Mutex::new(TrayLabels::default()),
        click_through_windows: Mutex::new(BTreeSet::new()),
    });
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
