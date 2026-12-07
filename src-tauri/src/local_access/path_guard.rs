//! Path validation, canonicalization, symlink containment, and display formatting.

use super::fs_ops::LocalOpResponse;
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

/// Canonicalizes an existing path, returning `Err` on invalid path or I/O failure.
pub fn canonicalize_existing(raw: &str) -> Result<PathBuf, LocalOpResponse> {
    let path = validate_raw_path(raw).map_err(|message| LocalOpResponse::Error { message })?;
    std::fs::canonicalize(path).map_err(|err| map_io_error(path, err))
}

/// Canonicalizes an existing path, returning a plain `String` error for store/command APIs.
pub fn canonicalize_existing_str(raw: &str) -> Result<PathBuf, String> {
    let path = validate_raw_path(raw)?;
    std::fs::canonicalize(path).map_err(|err| format!("error: {err}"))
}

/// Maps an OS I/O error into `OsPermissionDenied` or `Error`.
pub fn map_io_error(path: &Path, err: std::io::Error) -> LocalOpResponse {
    if err.kind() == ErrorKind::PermissionDenied {
        LocalOpResponse::OsPermissionDenied {
            path: display_path(path),
            message: err.to_string(),
        }
    } else {
        LocalOpResponse::Error {
            message: format!("error: {err}"),
        }
    }
}

/// Computes the canonical folder path and display path for a `NeedsGrant` prompt.
pub fn parent_folder_for_grant(canonical: &Path) -> (String, String) {
    let folder = if canonical.is_dir() {
        canonical
    } else {
        canonical.parent().unwrap_or(canonical)
    };
    (folder.to_string_lossy().into_owned(), display_path(folder))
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
}
