//! Path validation, canonicalization, symlink containment, and display formatting.

use std::path::{Path, PathBuf};

/// Formats a path for UI display, stripping Windows `\\?\` verbatim prefixes.
pub fn display_path(path: &Path) -> String {
    let _ = path;
    String::new()
}

/// Validates a raw path string (nonempty, no NUL, absolute, no `..` traversal).
pub fn validate_raw_path(raw: &str) -> Result<&Path, String> {
    let _ = raw;
    Err("stub".into())
}

/// Canonicalizes an existing path, returning `Err` on invalid path or I/O failure.
pub fn canonicalize_existing(raw: &str) -> Result<PathBuf, std::io::Error> {
    let _ = raw;
    Err(std::io::Error::other("stub"))
}

/// Computes the canonical folder path and display path for a `NeedsGrant` prompt.
pub fn parent_folder_for_grant(canonical: &Path) -> (String, String) {
    let _ = canonical;
    (String::new(), String::new())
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
