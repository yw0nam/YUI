//! Whether the system starts YUI at login: a login item on macOS, a startup app on Windows.

use serde::Serialize;

/// What the system reports; YUI stores no value of its own.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum LoginItemState {
    On,
    Off,
    /// The user turned YUI off in the system's own settings.
    Blocked,
    /// This macOS has no login item service (`SMAppService`, macOS 13).
    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    Unsupported,
    /// A development build, or a system YUI registers no login item on.
    Unavailable,
}

/// Reads an `SMAppServiceStatus` value.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn from_service_status(status: isize) -> LoginItemState {
    match status {
        1 => LoginItemState::On,
        2 => LoginItemState::Blocked,
        _ => LoginItemState::Off,
    }
}

/// Reads the `Run` value's presence and its `StartupApproved` bytes, whose last 8 hold a switch-off's time or zeros.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
fn from_startup_values(registered: bool, approval: Option<&[u8]>) -> LoginItemState {
    if !registered {
        return LoginItemState::Off;
    }
    match approval.and_then(|bytes| bytes.last_chunk::<8>()) {
        Some(time) if *time != [0; 8] => LoginItemState::Blocked,
        _ => LoginItemState::On,
    }
}

/// What a set comes to once the state is read back, and whether it failed and is logged.
fn outcome(
    on: bool,
    call: Result<(), String>,
    state: LoginItemState,
) -> (Result<LoginItemState, String>, bool) {
    let wanted = if on {
        LoginItemState::On
    } else {
        LoginItemState::Off
    };
    // The system answers a set that changes nothing with an error.
    if state == wanted {
        return (Ok(state), false);
    }
    match call {
        Err(error) if !(on && state == LoginItemState::Blocked) => (Err(error), true),
        _ => (Ok(state), on),
    }
}

#[cfg(target_os = "macos")]
mod system {
    use objc2::runtime::AnyClass;
    use objc2_service_management::SMAppService;

    use super::{from_service_status, LoginItemState};

    pub fn read() -> LoginItemState {
        // Sending a message to the missing class panics on macOS 11 and 12.
        if AnyClass::get(c"SMAppService").is_none() {
            return LoginItemState::Unsupported;
        }
        from_service_status(unsafe { SMAppService::mainAppService().status() }.0)
    }

    pub fn set(on: bool) -> Result<(), String> {
        let service = unsafe { SMAppService::mainAppService() };
        let result = if on {
            unsafe { service.registerAndReturnError() }
        } else {
            unsafe { service.unregisterAndReturnError() }
        };
        result.map_err(|error| error.to_string())
    }
}

#[cfg(target_os = "windows")]
mod system {
    use windows_registry::{Result, Type, CURRENT_USER};

    use super::{from_startup_values, LoginItemState};

    const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
    const APPROVED_KEY: &str =
        r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
    const VALUE: &str = "YUI";
    /// The `StartupApproved` bytes of a startup app that is switched on.
    const APPROVED: [u8; 12] = [2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    /// `HRESULT_FROM_WIN32(ERROR_FILE_NOT_FOUND)`.
    const NOT_FOUND: i32 = 0x8007_0002_u32 as i32;

    pub fn read() -> LoginItemState {
        let value = |key: &str| {
            CURRENT_USER
                .open(key)
                .and_then(|key| key.get_value(VALUE))
                .ok()
        };
        from_startup_values(value(RUN_KEY).is_some(), value(APPROVED_KEY).as_deref())
    }

    pub fn set(on: bool) -> std::result::Result<(), String> {
        if on {
            let exe = std::env::current_exe().map_err(|error| error.to_string())?;
            register(&exe.display().to_string())
        } else {
            unregister()
        }
        .map_err(|error| error.to_string())
    }

    fn register(exe: &str) -> Result<()> {
        CURRENT_USER
            .create(RUN_KEY)?
            .set_string(VALUE, format!("\"{exe}\""))?;
        missing_is_done(clear_switch_off())
    }

    /// Marks YUI switched on again where Windows holds a value for it; fails as not found where it holds none.
    fn clear_switch_off() -> Result<()> {
        let key = CURRENT_USER.options().read().write().open(APPROVED_KEY)?;
        key.get_type(VALUE)?;
        key.set_bytes(VALUE, Type::Bytes, &APPROVED)
    }

    fn unregister() -> Result<()> {
        missing_is_done(
            CURRENT_USER
                .options()
                .write()
                .open(RUN_KEY)
                .and_then(|key| key.remove_value(VALUE)),
        )
    }

    fn missing_is_done(result: Result<()>) -> Result<()> {
        match result {
            Err(error) if error.code().0 == NOT_FOUND => Ok(()),
            result => result,
        }
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
mod system {
    use super::LoginItemState;

    pub fn read() -> LoginItemState {
        LoginItemState::Unavailable
    }

    pub fn set(_on: bool) -> Result<(), String> {
        Ok(())
    }
}

fn read() -> LoginItemState {
    if tauri::is_dev() {
        return LoginItemState::Unavailable;
    }
    system::read()
}

/// What the system reports for YUI's login item now.
#[tauri::command]
pub async fn login_item_state() -> LoginItemState {
    read()
}

/// Registers or removes YUI's login item and returns the state the system then reports.
#[tauri::command]
pub async fn set_login_item(on: bool) -> Result<LoginItemState, String> {
    let before = read();
    if matches!(
        before,
        LoginItemState::Unsupported | LoginItemState::Unavailable
    ) {
        return Ok(before);
    }
    let call = system::set(on);
    let state = read();
    let error = call.as_ref().err().cloned().unwrap_or_default();
    let (result, failed) = outcome(on, call, state);
    if failed {
        log::warn!("login_item_set_failed on={on} state={state:?} error={error}");
    }
    result
}

#[cfg(test)]
mod tests {
    use super::LoginItemState::{Blocked, Off, On};
    use super::*;

    #[test]
    fn a_macos_service_status_reads_as_a_state() {
        for (name, status, state) in [
            ("not registered", 0, Off),
            ("enabled", 1, On),
            ("requires approval", 2, Blocked),
            ("not found", 3, Off),
        ] {
            assert_eq!(from_service_status(status), state, "{name}");
        }
    }

    #[test]
    fn the_windows_startup_values_read_as_a_state() {
        let enabled: &[u8] = &[2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        // Windows writes the time of the switch-off into the last 8 bytes.
        let disabled: &[u8] = &[3, 0, 0, 0, 0x40, 0x9c, 0x1f, 0x6b, 0x2d, 0x73, 0xdc, 0x01];
        for (name, registered, approval, state) in [
            ("absent", false, None, Off),
            ("absent, switched off", false, Some(disabled), Off),
            ("no approval value", true, None, On),
            ("enabled bytes", true, Some(enabled), On),
            ("switched off", true, Some(disabled), Blocked),
            ("shorter than 8 bytes", true, Some(&[3, 0, 0, 1][..]), On),
        ] {
            assert_eq!(from_startup_values(registered, approval), state, "{name}");
        }
    }

    #[test]
    fn a_set_comes_to_the_state_read_back_or_the_refusal() {
        let refused = || Err("refused".to_string());
        let error = || Err("refused".to_string());
        for (name, on, call, state, result, failed) in [
            ("turned on", true, Ok(()), On, Ok(On), false),
            ("already on", true, refused(), On, Ok(On), false),
            ("on, blocked", true, refused(), Blocked, Ok(Blocked), true),
            (
                "on, silently blocked",
                true,
                Ok(()),
                Blocked,
                Ok(Blocked),
                true,
            ),
            ("on, silently off", true, Ok(()), Off, Ok(Off), true),
            ("on refused", true, refused(), Off, error(), true),
            ("turned off", false, Ok(()), Off, Ok(Off), false),
            ("already off", false, refused(), Off, Ok(Off), false),
            ("off refused", false, refused(), On, error(), true),
        ] {
            assert_eq!(outcome(on, call, state), (result, failed), "{name}");
        }
    }
}
