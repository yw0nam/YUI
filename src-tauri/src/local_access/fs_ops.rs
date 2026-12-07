//! File-system operations (`read_file`, `write_file`, `edit_file`, `search_files`).

use super::store::LocalAccessStore;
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
        kind: String,
        folder_path: String,
        display_path: String,
    },
    OsPermissionDenied {
        path: String,
        message: String,
    },
    Error {
        message: String,
    },
}

pub fn read_file(
    store: &LocalAccessStore,
    preset_id: &str,
    path: &str,
    offset: Option<usize>,
    limit: Option<usize>,
) -> LocalOpResponse {
    let _ = (store, preset_id, path, offset, limit);
    LocalOpResponse::Error {
        message: "stub".into(),
    }
}

pub fn write_file(
    store: &LocalAccessStore,
    preset_id: &str,
    path: &str,
    content: &str,
) -> LocalOpResponse {
    let _ = (store, preset_id, path, content);
    LocalOpResponse::Error {
        message: "stub".into(),
    }
}

pub fn edit_file(
    store: &LocalAccessStore,
    preset_id: &str,
    path: &str,
    old_string: &str,
    new_string: &str,
) -> LocalOpResponse {
    let _ = (store, preset_id, path, old_string, new_string);
    LocalOpResponse::Error {
        message: "stub".into(),
    }
}

pub fn search_files(
    store: &LocalAccessStore,
    preset_id: &str,
    path: &str,
    query: &str,
    regex: Option<bool>,
) -> LocalOpResponse {
    let _ = (store, preset_id, path, query, regex);
    LocalOpResponse::Error {
        message: "stub".into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::local_access::store::GrantScope;
    use tempfile::tempdir;

    #[test]
    fn ungranted_read_and_write_return_needs_grant_with_canonical_parent() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("hello.txt");
        std::fs::write(&file, "world").unwrap();
        let canonical_dir = std::fs::canonicalize(dir.path()).unwrap();

        let store = LocalAccessStore::new(|_| {});

        let r = read_file(&store, "p1", &file.to_string_lossy(), None, None);
        assert_eq!(
            r,
            LocalOpResponse::NeedsGrant {
                kind: "folder_read".into(),
                folder_path: canonical_dir.to_string_lossy().into_owned(),
                display_path: canonical_dir.to_string_lossy().into_owned(),
            }
        );

        let w = write_file(&store, "p1", &file.to_string_lossy(), "new");
        assert_eq!(
            w,
            LocalOpResponse::NeedsGrant {
                kind: "folder_write".into(),
                folder_path: canonical_dir.to_string_lossy().into_owned(),
                display_path: canonical_dir.to_string_lossy().into_owned(),
            }
        );
    }

    #[test]
    fn read_file_supports_line_paging_dirs_images_and_rejects_binaries() {
        let dir = tempdir().unwrap();
        let store = LocalAccessStore::new(|_| {});
        store
            .grant_folder("p1", &dir.path().to_string_lossy(), GrantScope::Read)
            .unwrap();

        // Line paging
        let txt = dir.path().join("lines.txt");
        std::fs::write(&txt, "alpha\nbeta\ngamma\n").unwrap();
        match read_file(&store, "p1", &txt.to_string_lossy(), Some(2), Some(2)) {
            LocalOpResponse::Ok { text, images } => {
                assert!(images.is_none());
                assert!(text.contains("2\tbeta"));
                assert!(text.contains("3\tgamma"));
                assert!(!text.contains("1\talpha"));
            }
            other => panic!("expected Ok, got {other:?}"),
        }

        // Directory listing
        let sub = dir.path().join("sub");
        std::fs::create_dir(&sub).unwrap();
        match read_file(&store, "p1", &dir.path().to_string_lossy(), None, None) {
            LocalOpResponse::Ok { text, .. } => {
                assert!(text.contains("[file] \"lines.txt\""));
                assert!(text.contains("[dir] \"sub\""));
            }
            other => panic!("expected Ok, got {other:?}"),
        }

        // Valid 1x1 PNG image
        let png_path = dir.path().join("dot.png");
        let img = image::RgbaImage::new(1, 1);
        img.save(&png_path).unwrap();
        match read_file(&store, "p1", &png_path.to_string_lossy(), None, None) {
            LocalOpResponse::Ok { images, .. } => {
                let imgs = images.expect("expected image data url");
                assert_eq!(imgs.len(), 1);
                assert!(imgs[0].starts_with("data:image/png;base64,"));
            }
            other => panic!("expected Ok image, got {other:?}"),
        }
        // Rejects paging args on images
        assert!(matches!(
            read_file(&store, "p1", &png_path.to_string_lossy(), Some(1), None),
            LocalOpResponse::Error { .. }
        ));

        // Unsupported binary
        let bin = dir.path().join("blob.bin");
        std::fs::write(&bin, [0xff, 0xfe, 0x00, 0x01]).unwrap();
        assert_eq!(
            read_file(&store, "p1", &bin.to_string_lossy(), None, None),
            LocalOpResponse::Error {
                message: "error: unsupported file type".into()
            }
        );
    }

    #[cfg(unix)]
    #[test]
    fn symlink_outside_granted_root_is_rejected() {
        let allowed = tempdir().unwrap();
        let outside = tempdir().unwrap();
        let secret = outside.path().join("secret.txt");
        std::fs::write(&secret, "top secret").unwrap();
        let link = allowed.path().join("escape.txt");
        std::os::unix::fs::symlink(&secret, &link).unwrap();

        let store = LocalAccessStore::new(|_| {});
        store
            .grant_folder("p1", &allowed.path().to_string_lossy(), GrantScope::Read)
            .unwrap();

        let res = read_file(&store, "p1", &link.to_string_lossy(), None, None);
        assert!(matches!(res, LocalOpResponse::NeedsGrant { .. }));
    }

    #[test]
    fn write_file_requires_parent_and_refuses_readonly_targets() {
        let dir = tempdir().unwrap();
        let store = LocalAccessStore::new(|_| {});
        store
            .grant_folder(
                "p1",
                &dir.path().to_string_lossy(),
                GrantScope::ReadWrite,
            )
            .unwrap();

        let missing_parent = dir.path().join("no_such_dir").join("a.txt");
        assert_eq!(
            write_file(&store, "p1", &missing_parent.to_string_lossy(), "x"),
            LocalOpResponse::Error {
                message: "error: parent directory does not exist".into()
            }
        );

        let ro = dir.path().join("ro.txt");
        std::fs::write(&ro, "locked").unwrap();
        let mut perms = std::fs::metadata(&ro).unwrap().permissions();
        perms.set_readonly(true);
        std::fs::set_permissions(&ro, perms).unwrap();

        assert!(matches!(
            write_file(&store, "p1", &ro.to_string_lossy(), "overwrite"),
            LocalOpResponse::Error { .. }
        ));
        assert_eq!(std::fs::read_to_string(&ro).unwrap(), "locked");
    }

    #[test]
    fn edit_file_enforces_unique_match_and_atomic_replace() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("code.rs");
        std::fs::write(&file, "let a = 1;\nlet b = 1;\n").unwrap();

        let store = LocalAccessStore::new(|_| {});
        store
            .grant_folder(
                "p1",
                &dir.path().to_string_lossy(),
                GrantScope::ReadWrite,
            )
            .unwrap();

        assert_eq!(
            edit_file(&store, "p1", &file.to_string_lossy(), "missing", "x"),
            LocalOpResponse::Error {
                message: "error: old_string not found".into()
            }
        );
        assert_eq!(
            edit_file(&store, "p1", &file.to_string_lossy(), "1", "2"),
            LocalOpResponse::Error {
                message: "error: old_string matched 2 times; provide more context".into()
            }
        );
        assert!(matches!(
            edit_file(&store, "p1", &file.to_string_lossy(), "let a = 1;", "let a = 42;"),
            LocalOpResponse::Ok { .. }
        ));
        assert_eq!(
            std::fs::read_to_string(&file).unwrap(),
            "let a = 42;\nlet b = 1;\n"
        );
    }

    #[test]
    fn search_files_supports_literal_regex_skips_ignored_dirs_and_reports_no_matches() {
        let dir = tempdir().unwrap();
        std::fs::create_dir(dir.path().join(".git")).unwrap();
        std::fs::write(dir.path().join(".git").join("config"), "needle").unwrap();
        std::fs::write(dir.path().join("hello.txt"), "first\nneedle here\n").unwrap();

        let store = LocalAccessStore::new(|_| {});
        store
            .grant_folder("p1", &dir.path().to_string_lossy(), GrantScope::Read)
            .unwrap();

        match search_files(&store, "p1", &dir.path().to_string_lossy(), "needle", None) {
            LocalOpResponse::Ok { text, .. } => {
                assert!(text.contains("L\t\"hello.txt\"\t2\tneedle here"));
                assert!(!text.contains(".git"));
            }
            other => panic!("expected Ok, got {other:?}"),
        }

        assert_eq!(
            search_files(&store, "p1", &dir.path().to_string_lossy(), "[", Some(true)),
            LocalOpResponse::Error {
                message: "error: invalid regex".into()
            }
        );

        match search_files(
            &store,
            "p1",
            &dir.path().to_string_lossy(),
            "absent_xyz",
            None,
        ) {
            LocalOpResponse::Ok { text, .. } => assert_eq!(text, "No matches."),
            other => panic!("expected Ok, got {other:?}"),
        }
    }
}
