//! Session-scoped local access grants, pending requests, and anchored operations.

use super::fs_ops::LocalOpResponse;
use serde::Serialize;
use std::path::Path;
use std::time::Duration;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct FolderAccessRow {
    pub id: String,
    pub preset_id: String,
    pub name: String,
    pub display_path: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct LocalAccessRequest {
    pub id: String,
    pub preset_id: String,
    pub kind: String,
    pub folder_path: String,
    pub target_path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub why: Option<String>,
    pub deadline: u64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "outcome", rename_all = "snake_case")]
pub enum LocalAccessOutcome {
    Allowed,
    Denied {
        #[serde(skip_serializing_if = "Option::is_none")]
        note: Option<String>,
    },
    Expired,
    Stopped,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct LocalAccessSnapshot {
    pub revision: u64,
    pub folders: Vec<FolderAccessRow>,
}

pub struct LocalAccessStore;

impl LocalAccessStore {
    pub fn new(
        _limit: Duration,
        _emit: impl Fn(&LocalAccessSnapshot) + Send + Sync + 'static,
    ) -> Self {
        Self
    }

    pub fn snapshot(&self) -> LocalAccessSnapshot {
        LocalAccessSnapshot {
            revision: 0,
            folders: Vec::new(),
        }
    }

    pub fn read_file(
        &self,
        _preset_id: &str,
        _window_label: &str,
        _path: &str,
        _offset: Option<usize>,
        _limit: Option<usize>,
        _why: Option<&str>,
    ) -> LocalOpResponse {
        LocalOpResponse::Error {
            message: "error: not implemented".into(),
        }
    }

    pub fn search_files(
        &self,
        _preset_id: &str,
        _window_label: &str,
        _path: &str,
        _query: &str,
        _regex: Option<bool>,
        _why: Option<&str>,
    ) -> LocalOpResponse {
        LocalOpResponse::Error {
            message: "error: not implemented".into(),
        }
    }

    pub fn wait(&self, _request_id: &str) -> LocalAccessOutcome {
        LocalAccessOutcome::Stopped
    }

    pub fn answer(
        &self,
        _request_id: &str,
        _caller_label: &str,
        _allow: bool,
        _note: Option<String>,
    ) -> Result<(), String> {
        Err("error: not implemented".into())
    }

    pub fn cancel(&self, _request_id: &str) {}

    pub fn window_closed(&self, _label: &str) {}

    pub fn clear_preset(&self, _preset_id: &str) {}

    pub fn take_back(&self, _id: &str) -> Result<(), String> {
        Err("error: not implemented".into())
    }

    pub fn take_back_all(&self) {}

    pub fn can_read(&self, _preset_id: &str, _canonical_path: &Path) -> bool {
        false
    }

    pub fn allow_folder(
        &self,
        _preset_id: &str,
        _folder_path: &str,
    ) -> Result<FolderAccessRow, String> {
        Err("error: not implemented".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};
    use std::thread;
    use tempfile::tempdir;

    fn store(limit: Duration) -> LocalAccessStore {
        LocalAccessStore::new(limit, |_| {})
    }

    fn require_needs_grant(resp: LocalOpResponse) -> LocalAccessRequest {
        match resp {
            LocalOpResponse::NeedsGrant { request } => request,
            other => panic!("expected NeedsGrant, got {other:?}"),
        }
    }

    #[test]
    fn ungranted_read_records_separate_requests_with_display_paths() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("hello.txt");
        std::fs::write(&file, "world").unwrap();
        let canonical_dir = std::fs::canonicalize(dir.path()).unwrap();
        let canonical_file = std::fs::canonicalize(&file).unwrap();

        let store = store(Duration::from_secs(5));
        let req1 = require_needs_grant(store.read_file(
            "p1",
            "main",
            &file.to_string_lossy(),
            None,
            None,
            Some("check notes"),
        ));
        assert_eq!(req1.preset_id, "p1");
        assert_eq!(req1.kind, "folder_read");
        assert_eq!(req1.folder_path, canonical_dir.to_string_lossy());
        assert_eq!(req1.target_path, canonical_file.to_string_lossy());
        assert_eq!(req1.why.as_deref(), Some("check notes"));
        assert!(req1.id.starts_with('r'));

        let req2 = require_needs_grant(store.read_file(
            "p1",
            "main",
            &file.to_string_lossy(),
            None,
            None,
            None,
        ));
        assert_ne!(req1.id, req2.id);
    }

    #[test]
    fn answer_from_ask_allows_read_and_consumes_request_once() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("a.txt");
        std::fs::write(&file, "hello").unwrap();
        let canonical_file = std::fs::canonicalize(&file).unwrap();

        let store = Arc::new(store(Duration::from_secs(5)));
        let req = require_needs_grant(store.read_file(
            "p1",
            "main",
            &file.to_string_lossy(),
            None,
            None,
            None,
        ));

        let wait_store = store.clone();
        let req_id = req.id.clone();
        let waiter = thread::spawn(move || wait_store.wait(&req_id));

        store.answer(&req.id, "ask", true, None).unwrap();
        assert_eq!(waiter.join().unwrap(), LocalAccessOutcome::Allowed);
        assert!(store.can_read("p1", &canonical_file));
        assert_eq!(store.snapshot().folders.len(), 1);
        assert!(store.answer(&req.id, "ask", true, None).is_err());
    }

    #[test]
    fn answer_from_non_ask_or_wrong_pet_ask_is_refused_and_stays_pending() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("a.txt");
        std::fs::write(&file, "hello").unwrap();

        let store = Arc::new(store(Duration::from_secs(5)));
        let req = require_needs_grant(store.read_file(
            "p1",
            "pet-a",
            &file.to_string_lossy(),
            None,
            None,
            None,
        ));

        assert!(store.answer(&req.id, "pet-a", true, None).is_err());
        assert!(store.answer(&req.id, "ask-b", true, None).is_err());
        assert!(store.answer(&req.id, "settings", true, None).is_err());

        // Still pending: the matching Ask window can still answer it.
        store.answer(&req.id, "ask-a", true, None).unwrap();
        assert_eq!(store.wait(&req.id), LocalAccessOutcome::Allowed);
    }

    #[test]
    fn deny_with_note_returns_denied_and_grants_no_access() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("a.txt");
        std::fs::write(&file, "hello").unwrap();
        let canonical_file = std::fs::canonicalize(&file).unwrap();

        let store = Arc::new(store(Duration::from_secs(5)));
        let req = require_needs_grant(store.read_file(
            "p1",
            "main",
            &file.to_string_lossy(),
            None,
            None,
            None,
        ));

        store
            .answer(&req.id, "ask", false, Some("not that folder".into()))
            .unwrap();
        assert_eq!(
            store.wait(&req.id),
            LocalAccessOutcome::Denied {
                note: Some("not that folder".into()),
            }
        );
        assert!(!store.can_read("p1", &canonical_file));
        assert!(store.snapshot().folders.is_empty());
    }

    #[test]
    fn unanswered_request_expires_after_limit() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("a.txt");
        std::fs::write(&file, "hello").unwrap();

        let store = store(Duration::from_millis(30));
        let req = require_needs_grant(store.read_file(
            "p1",
            "main",
            &file.to_string_lossy(),
            None,
            None,
            None,
        ));

        assert_eq!(store.wait(&req.id), LocalAccessOutcome::Expired);
    }

    #[test]
    fn cancel_window_closed_clear_preset_take_back_all_and_sibling_allow() {
        let dir = tempdir().unwrap();
        let sub = dir.path().join("sub");
        std::fs::create_dir(&sub).unwrap();
        let f1 = dir.path().join("a.txt");
        let f2 = sub.join("b.txt");
        std::fs::write(&f1, "a").unwrap();
        std::fs::write(&f2, "b").unwrap();

        let other = tempdir().unwrap();
        let other_file = other.path().join("c.txt");
        std::fs::write(&other_file, "c").unwrap();
        let canonical_other = std::fs::canonicalize(&other_file).unwrap();

        let store = store(Duration::from_secs(5));

        // cancel -> Stopped
        let r_cancel = require_needs_grant(store.read_file(
            "p1",
            "main",
            &f1.to_string_lossy(),
            None,
            None,
            None,
        ));
        store.cancel(&r_cancel.id);
        assert_eq!(store.wait(&r_cancel.id), LocalAccessOutcome::Stopped);

        // window_closed on pet label and ask label -> Stopped
        let r_pet = require_needs_grant(store.read_file(
            "p1",
            "pet-1",
            &f1.to_string_lossy(),
            None,
            None,
            None,
        ));
        store.window_closed("pet-1");
        assert_eq!(store.wait(&r_pet.id), LocalAccessOutcome::Stopped);

        let r_ask = require_needs_grant(store.read_file(
            "p1",
            "pet-2",
            &f1.to_string_lossy(),
            None,
            None,
            None,
        ));
        store.window_closed("ask-2");
        assert_eq!(store.wait(&r_ask.id), LocalAccessOutcome::Stopped);

        // Allow on parent also allows sibling pending request of same preset under it.
        let r_parent = require_needs_grant(store.read_file(
            "p1",
            "main",
            &f1.to_string_lossy(),
            None,
            None,
            None,
        ));
        let r_child = require_needs_grant(store.read_file(
            "p1",
            "pet-3",
            &f2.to_string_lossy(),
            None,
            None,
            None,
        ));
        store.answer(&r_parent.id, "ask", true, None).unwrap();
        assert_eq!(store.wait(&r_parent.id), LocalAccessOutcome::Allowed);
        assert_eq!(store.wait(&r_child.id), LocalAccessOutcome::Allowed);

        // clear_preset denies p1 pending requests and removes p1 access while leaving p2.
        store
            .allow_folder("p2", &other.path().to_string_lossy())
            .unwrap();
        let r_p1_pending = require_needs_grant(store.read_file(
            "p1",
            "main",
            &other_file.to_string_lossy(),
            None,
            None,
            None,
        ));
        store.clear_preset("p1");
        assert_eq!(
            store.wait(&r_p1_pending.id),
            LocalAccessOutcome::Denied { note: None }
        );
        assert!(store.can_read("p2", &canonical_other));
        assert_eq!(store.snapshot().folders.len(), 1);

        // take_back_all clears all access and denies pending requests.
        let r_p2_pending = require_needs_grant(store.read_file(
            "p2",
            "main",
            &f1.to_string_lossy(),
            None,
            None,
            None,
        ));
        store.take_back_all();
        assert_eq!(
            store.wait(&r_p2_pending.id),
            LocalAccessOutcome::Denied { note: None }
        );
        assert!(store.snapshot().folders.is_empty());
        assert!(!store.can_read("p2", &canonical_other));
    }

    #[test]
    fn parent_folder_access_replaces_child_and_take_back_leaves_no_access() {
        let dir = tempdir().unwrap();
        let sub = dir.path().join("sub");
        std::fs::create_dir(&sub).unwrap();
        let file = sub.join("note.txt");
        std::fs::write(&file, "hi").unwrap();
        let canonical_file = std::fs::canonicalize(&file).unwrap();

        let revisions = Arc::new(Mutex::new(Vec::new()));
        let rev_clone = revisions.clone();
        let store = LocalAccessStore::new(Duration::from_secs(5), move |snap| {
            rev_clone.lock().unwrap().push(snap.revision);
        });

        store.allow_folder("p1", &sub.to_string_lossy()).unwrap();
        let parent_access = store
            .allow_folder("p1", &dir.path().to_string_lossy())
            .unwrap();

        assert_eq!(store.snapshot().folders.len(), 1);
        assert!(store.can_read("p1", &canonical_file));

        store.take_back(&parent_access.id).unwrap();
        assert!(store.snapshot().folders.is_empty());
        assert!(!store.can_read("p1", &canonical_file));
        assert!(store.take_back(&parent_access.id).is_err());
        assert_eq!(*revisions.lock().unwrap(), vec![1, 2, 3]);
    }

    #[test]
    fn containment_and_truncation_through_store() {
        let allowed = tempdir().unwrap();
        let outside = tempdir().unwrap();
        let secret = outside.path().join("secret.txt");
        std::fs::write(&secret, "top secret").unwrap();

        let store = store(Duration::from_secs(5));
        store
            .allow_folder("p1", &allowed.path().to_string_lossy())
            .unwrap();

        // .. path traversal is refused.
        let traversal = format!("{}/../secret.txt", allowed.path().to_string_lossy());
        assert_eq!(
            store.read_file("p1", "main", &traversal, None, None, None),
            LocalOpResponse::Error {
                message: "error: path traversal (..) is not allowed".into()
            }
        );

        // Symlink inside allowed pointing outside is refused (not read).
        #[cfg(unix)]
        {
            let link = allowed.path().join("escape.txt");
            std::os::unix::fs::symlink(&secret, &link).unwrap();
            let res = store.read_file("p1", "main", &link.to_string_lossy(), None, None, None);
            assert!(matches!(res, LocalOpResponse::NeedsGrant { .. }));
        }

        // First line > 32 KiB is returned cut with [line cut at 32 KiB] and offset=2.
        let long_file = allowed.path().join("long.txt");
        let long_line = "a".repeat(40 * 1024);
        std::fs::write(&long_file, format!("{long_line}\nsecond\n")).unwrap();
        match store.read_file(
            "p1",
            "main",
            &long_file.to_string_lossy(),
            Some(1),
            None,
            None,
        ) {
            LocalOpResponse::Ok { text, .. } => {
                assert!(text.len() <= 32 * 1024);
                assert!(text.contains("[line cut at 32 KiB]"));
                assert!(text.contains("[truncated; use offset=2 to continue]"));
            }
            other => panic!("expected Ok, got {other:?}"),
        }

        // Truncated directory listing stays within 32 KiB.
        let big_dir = allowed.path().join("big_dir");
        std::fs::create_dir(&big_dir).unwrap();
        for i in 0..250 {
            let name = format!("file_{i:03}_{}.txt", "x".repeat(160));
            std::fs::write(big_dir.join(name), "").unwrap();
        }
        match store.read_file(
            "p1",
            "main",
            &big_dir.to_string_lossy(),
            None,
            Some(250),
            None,
        ) {
            LocalOpResponse::Ok { text, .. } => {
                assert!(text.len() <= 32 * 1024);
                assert!(text.contains("[truncated; use offset="));
            }
            other => panic!("expected Ok, got {other:?}"),
        }

        // Unreadable search root is an error, not "No matches.".
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let locked = allowed.path().join("locked");
            std::fs::create_dir(&locked).unwrap();
            std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o000)).unwrap();
            let res = store.search_files("p1", "main", &locked.to_string_lossy(), "q", None, None);
            std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o755)).unwrap();
            assert!(matches!(
                res,
                LocalOpResponse::OsPermissionDenied { .. } | LocalOpResponse::Error { .. }
            ));
        }
    }

    #[test]
    fn read_file_supports_line_paging_dirs_images_and_rejects_binaries() {
        let dir = tempdir().unwrap();
        let store = store(Duration::from_secs(5));
        store
            .allow_folder("p1", &dir.path().to_string_lossy())
            .unwrap();

        let txt = dir.path().join("lines.txt");
        std::fs::write(&txt, "alpha\nbeta\ngamma\n").unwrap();
        match store.read_file("p1", "main", &txt.to_string_lossy(), Some(2), Some(2), None) {
            LocalOpResponse::Ok { text, images } => {
                assert!(images.is_none());
                assert!(text.contains("2\tbeta"));
                assert!(text.contains("3\tgamma"));
                assert!(!text.contains("1\talpha"));
            }
            other => panic!("expected Ok, got {other:?}"),
        }

        let sub = dir.path().join("sub");
        std::fs::create_dir(&sub).unwrap();
        match store.read_file(
            "p1",
            "main",
            &dir.path().to_string_lossy(),
            None,
            None,
            None,
        ) {
            LocalOpResponse::Ok { text, .. } => {
                assert!(text.contains("[file] \"lines.txt\""));
                assert!(text.contains("[dir] \"sub\""));
            }
            other => panic!("expected Ok, got {other:?}"),
        }

        let png_path = dir.path().join("dot.png");
        let img = image::RgbaImage::new(1, 1);
        img.save(&png_path).unwrap();
        match store.read_file("p1", "main", &png_path.to_string_lossy(), None, None, None) {
            LocalOpResponse::Ok { images, .. } => {
                let imgs = images.expect("expected image data url");
                assert_eq!(imgs.len(), 1);
                assert!(imgs[0].starts_with("data:image/png;base64,"));
            }
            other => panic!("expected Ok image, got {other:?}"),
        }
        assert!(matches!(
            store.read_file(
                "p1",
                "main",
                &png_path.to_string_lossy(),
                Some(1),
                None,
                None
            ),
            LocalOpResponse::Error { .. }
        ));

        let bin = dir.path().join("blob.bin");
        std::fs::write(&bin, [0xff, 0xfe, 0x00, 0x01]).unwrap();
        assert_eq!(
            store.read_file("p1", "main", &bin.to_string_lossy(), None, None, None),
            LocalOpResponse::Error {
                message: "error: unsupported file type".into()
            }
        );
    }

    #[test]
    fn search_files_supports_literal_regex_skips_ignored_dirs_and_reports_no_matches() {
        let dir = tempdir().unwrap();
        std::fs::create_dir(dir.path().join(".git")).unwrap();
        std::fs::write(dir.path().join(".git").join("config"), "needle").unwrap();
        std::fs::write(dir.path().join("hello.txt"), "first\nneedle here\n").unwrap();

        let store = store(Duration::from_secs(5));
        store
            .allow_folder("p1", &dir.path().to_string_lossy())
            .unwrap();

        match store.search_files(
            "p1",
            "main",
            &dir.path().to_string_lossy(),
            "needle",
            None,
            None,
        ) {
            LocalOpResponse::Ok { text, .. } => {
                assert!(text.contains("L\t\"hello.txt\"\t2\tneedle here"));
                assert!(!text.contains(".git"));
            }
            other => panic!("expected Ok, got {other:?}"),
        }

        assert_eq!(
            store.search_files(
                "p1",
                "main",
                &dir.path().to_string_lossy(),
                "[",
                Some(true),
                None,
            ),
            LocalOpResponse::Error {
                message: "error: invalid regex".into()
            }
        );

        match store.search_files(
            "p1",
            "main",
            &dir.path().to_string_lossy(),
            "absent_xyz",
            None,
            None,
        ) {
            LocalOpResponse::Ok { text, .. } => assert_eq!(text, "No matches."),
            other => panic!("expected Ok, got {other:?}"),
        }
    }

    #[test]
    fn error_message_carries_single_error_prefix() {
        let dir = tempdir().unwrap();
        let missing = dir.path().join("does_not_exist.txt");
        let store = store(Duration::from_secs(5));
        match store.read_file("p1", "main", &missing.to_string_lossy(), None, None, None) {
            LocalOpResponse::Error { message } => {
                assert!(message.starts_with("error: "));
                assert!(!message.starts_with("error: error: "));
                assert!(!message.contains("not implemented"));
            }
            other => panic!("expected Error, got {other:?}"),
        }
        assert_eq!(
            store.read_file("p1", "main", "", None, None, None),
            LocalOpResponse::Error {
                message: "error: path must not be empty".into()
            }
        );
    }
}
