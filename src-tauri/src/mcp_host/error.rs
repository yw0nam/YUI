//! The error code and the rejection shape shared by the plugin host's commands.

use serde::Serialize;

#[derive(Serialize, Debug, Clone, Copy, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    NetworkError,
    IncompatiblePlatform,
    ChecksumMismatch,
    StartTimeout,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct HostError {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub code: Option<ErrorCode>,
    pub message: String,
}

impl From<String> for HostError {
    fn from(message: String) -> Self {
        Self {
            code: None,
            message,
        }
    }
}
