//! Path validation, canonicalization, symlink containment, and display formatting.

use super::fs_ops::LocalOpResponse;
use crate::home_path::expand_home;
use cap_fs_ext::DirExt;
use cap_std::fs::Dir;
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

/// The path a raw string names, `~` standing for the home folder: nonempty, no NUL, absolute, no
/// `..` traversal.
pub fn validate_raw_path(raw: &str) -> Result<PathBuf, String> {
    if raw.is_empty() {
        return Err("error: path must not be empty".into());
    }
    if raw.contains('\0') {
        return Err("error: path contains NUL byte".into());
    }
    let path = expand_home(raw);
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
                std::fs::canonicalize(parent).map_err(|err| Box::new(map_io_error(&path, err)))?;
            Ok((canonical_parent, Some(name.to_os_string())))
        }
        _ => {
            let canonical =
                std::fs::canonicalize(&path).map_err(|err| Box::new(map_io_error(&path, err)))?;
            Ok((canonical, None))
        }
    }
}

/// Resolves a write or edit target. Folders of the path that do not exist yet stay in the returned
/// parent as given, below the canonical path of the nearest folder that does.
pub fn resolve_write_parent(raw: &str) -> Result<(PathBuf, OsString), Box<LocalOpResponse>> {
    let path =
        validate_raw_path(raw).map_err(|message| Box::new(LocalOpResponse::Error { message }))?;
    let (Some(mut folder), Some(name)) = (path.parent(), path.file_name()) else {
        return Err(Box::new(parent_not_a_directory()));
    };
    let mut missing = Vec::new();
    let mut resolved = loop {
        match std::fs::canonicalize(folder) {
            Ok(existing) if existing.is_dir() => break existing,
            Ok(_) => return Err(Box::new(parent_not_a_directory())),
            Err(err) if err.kind() == ErrorKind::NotFound => {
                // A symlink whose target is missing exists itself: a folder never goes through it.
                let (Err(_), Some(parent), Some(folder_name)) = (
                    std::fs::symlink_metadata(folder),
                    folder.parent(),
                    folder.file_name(),
                ) else {
                    return Err(Box::new(parent_not_a_directory()));
                };
                missing.push(folder_name);
                folder = parent;
            }
            Err(err) if err.kind() == ErrorKind::NotADirectory => {
                return Err(Box::new(parent_not_a_directory()));
            }
            Err(err) => return Err(Box::new(map_io_error(&path, err))),
        }
    };
    resolved.extend(missing.iter().rev());
    Ok((resolved, name.to_os_string()))
}

/// Opens a folder the preset may edit, creating the parts of it that do not exist yet. Each part is
/// created and opened from the handle above it and never through a symlink, so a link that takes the
/// place of a part leaves nothing outside the folder.
pub fn open_or_create_folder(folder: &Path) -> Result<Dir, Box<LocalOpResponse>> {
    let failed = |err| Box::new(map_io_error(folder, err));
    let existing = folder
        .ancestors()
        .find(|part| std::fs::symlink_metadata(part).is_ok())
        .unwrap_or(folder);
    if !std::fs::canonicalize(existing).is_ok_and(|real| real == existing) {
        return Err(Box::new(parent_not_a_directory()));
    }
    let mut dir = Dir::open_ambient_dir(existing, cap_std::ambient_authority()).map_err(failed)?;
    for part in folder.strip_prefix(existing).into_iter().flatten() {
        match dir.create_dir(part) {
            Err(err) if err.kind() != ErrorKind::AlreadyExists => return Err(failed(err)),
            _ => dir = dir.open_dir_nofollow(part).map_err(failed)?,
        }
    }
    Ok(dir)
}

fn parent_not_a_directory() -> LocalOpResponse {
    LocalOpResponse::Error {
        message: "error: parent is not a directory".into(),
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
    fn a_link_in_place_of_a_missing_folder_creates_nothing_behind_it() {
        let dir = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();
        std::os::unix::fs::symlink(outside.path(), root.join("new")).unwrap();

        assert!(open_or_create_folder(&root.join("new").join("sub")).is_err());
        assert!(!outside.path().join("sub").exists());

        assert!(open_or_create_folder(&root.join("a").join("b")).is_ok());
        assert!(root.join("a").join("b").is_dir());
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
