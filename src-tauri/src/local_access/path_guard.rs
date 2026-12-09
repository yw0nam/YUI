//! Path validation, canonicalization, symlink containment, and display formatting.

use super::fs_ops::LocalOpResponse;
use std::ffi::OsString;
use std::io::ErrorKind;
use std::path::{Component, Path, PathBuf};

/// Formats a path for UI display, stripping Windows `\\?\` verbatim prefixes.
pub fn display_path(path: &Path) -> String {
    let s = path.to_string_lossy();
    if let Some(stripped) = s.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{stripped}")
    } else if let Some(stripped) = s.strip_prefix(r"\\?\") {
        stripped.to_string()
    } else {
        s.into_owned()
    }
}

/// Validates a raw path string (nonempty, no NUL, absolute, no `..` traversal).
pub fn validate_raw_path(raw: &str) -> Result<&Path, String> {
    if raw.is_empty() {
        return Err("error: path must not be empty".into());
    }
    if raw.contains('\0') {
        return Err("error: path contains NUL byte".into());
    }
    let path = Path::new(raw);
    if !path.is_absolute() {
        return Err("error: path must be absolute".into());
    }
    for component in path.components() {
        if matches!(component, Component::ParentDir) {
            return Err("error: path traversal (..) is not allowed".into());
        }
    }
    Ok(path)
}

/// Validates a raw path and canonicalizes only its parent directory, keeping the last component
/// as given so `cap_std::fs::Dir` can enforce symlink containment at open time.
pub fn resolve_parent_and_name(
    raw: &str,
) -> Result<(PathBuf, Option<std::ffi::OsString>), Box<LocalOpResponse>> {
    let path =
        validate_raw_path(raw).map_err(|message| Box::new(LocalOpResponse::Error { message }))?;
    match (path.parent(), path.file_name()) {
        (Some(parent), Some(name)) => {
            let canonical_parent =
                std::fs::canonicalize(parent).map_err(|err| Box::new(map_io_error(path, err)))?;
            Ok((canonical_parent, Some(name.to_os_string())))
        }
        _ => {
            let canonical =
                std::fs::canonicalize(path).map_err(|err| Box::new(map_io_error(path, err)))?;
            Ok((canonical, None))
        }
    }
}

/// Resolves a write or edit target whose parent must already be a directory.
pub fn resolve_existing_parent(raw: &str) -> Result<(PathBuf, OsString), Box<LocalOpResponse>> {
    let path =
        validate_raw_path(raw).map_err(|message| Box::new(LocalOpResponse::Error { message }))?;
    let (Some(parent), Some(name)) = (path.parent(), path.file_name()) else {
        return Err(Box::new(parent_missing()));
    };
    let canonical_parent = std::fs::canonicalize(parent).map_err(|err| {
        if matches!(err.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) {
            Box::new(parent_missing())
        } else {
            Box::new(map_io_error(path, err))
        }
    })?;
    if !canonical_parent.is_dir() {
        return Err(Box::new(parent_missing()));
    }
    Ok((canonical_parent, name.to_os_string()))
}

fn parent_missing() -> LocalOpResponse {
    LocalOpResponse::Error {
        message: "error: parent directory does not exist".into(),
    }
}

/// Maps an OS I/O error; on Unix only `EPERM` raises `OsPermissionDenied`.
pub fn map_io_error(path: &Path, err: std::io::Error) -> LocalOpResponse {
    if err.kind() == ErrorKind::PermissionDenied {
        #[cfg(unix)]
        if err.raw_os_error() != Some(nix::errno::Errno::EPERM as i32) {
            return LocalOpResponse::Error {
                message: format!("error: permission denied: {}", display_path(path)),
            };
        }
        LocalOpResponse::OsPermissionDenied {
            path: display_path(path),
        }
    } else {
        LocalOpResponse::Error {
            message: format!("error: {err}"),
        }
    }
}

/// Computes the canonical folder path for a `NeedsAccess` prompt without following a symlink
/// on the target's last component, so the requested folder matches the retry access check.
pub fn folder_for_request(
    target: &Path,
    canonical_parent: &Path,
) -> Result<PathBuf, Box<LocalOpResponse>> {
    let meta =
        std::fs::symlink_metadata(target).map_err(|err| Box::new(map_io_error(target, err)))?;
    if meta.is_dir() {
        Ok(target.to_path_buf())
    } else {
        Ok(canonical_parent.to_path_buf())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_relative_and_traversal_and_nul_paths() {
        assert!(validate_raw_path("").is_err());
        assert!(validate_raw_path("relative/path.txt").is_err());
        assert!(validate_raw_path("/tmp/foo/../bar").is_err());
        assert!(validate_raw_path("/tmp/foo\0bar").is_err());
        assert!(validate_raw_path("/tmp/valid").is_ok());
    }

    #[test]
    fn strips_windows_verbatim_prefix_for_display() {
        assert_eq!(
            display_path(Path::new(r"\\?\C:\Users\yui\file.txt")),
            r"C:\Users\yui\file.txt"
        );
        assert_eq!(
            display_path(Path::new(r"\\?\UNC\server\share\file.txt")),
            r"\\server\share\file.txt"
        );
        assert_eq!(display_path(Path::new("/tmp/plain")), "/tmp/plain");
    }

    #[cfg(unix)]
    #[test]
    fn maps_eacces_to_permission_denied_and_eperm_to_os_permission_denied() {
        let path = Path::new("/tmp/x");
        let cases = [
            // EPERM: a TCC refusal.
            (
                1,
                LocalOpResponse::OsPermissionDenied {
                    path: "/tmp/x".into(),
                },
            ),
            // EACCES: a file-permission refusal.
            (
                13,
                LocalOpResponse::Error {
                    message: "error: permission denied: /tmp/x".into(),
                },
            ),
        ];
        for (errno, expected) in cases {
            assert_eq!(
                map_io_error(path, std::io::Error::from_raw_os_error(errno)),
                expected
            );
        }
    }
}
