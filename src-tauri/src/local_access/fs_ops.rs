//! File-system operations (`read_file`, `search_files`) anchored to a `cap_std::fs::Dir`.

use super::store::LocalAccessRequest;
use serde::Serialize;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum LocalOpResponse {
    Ok {
        text: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        images: Option<Vec<String>>,
    },
    NeedsGrant {
        request: LocalAccessRequest,
    },
    OsPermissionDenied {
        path: String,
    },
    Error {
        message: String,
    },
}
