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
    Unsupported,
    /// A development build, or a system YUI registers no login item on.
    Unavailable,
}

/// Reads an `SMAppServiceStatus` value.
fn from_service_status(_status: isize) -> LoginItemState {
    LoginItemState::Unavailable
}

/// Reads the `Run` value's presence and the `StartupApproved` bytes beside it.
fn from_startup_values(_registered: bool, _approval: Option<&[u8]>) -> LoginItemState {
    LoginItemState::Unavailable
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
}
