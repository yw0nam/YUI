//! Bring-your-own `.vrma` clip import: the picker, the VRM Animation check, and the copy into `<app_data_dir>/motions/`.

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::{Path, PathBuf};

    const VRMA_JSON: &str = concat!(
        r#"{"asset":{"version":"2.0"},"extensionsUsed":["VRMC_vrm_animation"],"#,
        r#""extensions":{"VRMC_vrm_animation":{"specVersion":"1.0"}},"#,
        r#""animations":[{"channels":[],"samplers":[]}]}"#
    );

    fn unique_dir(tag: &str) -> PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("yui_vrma_test_{tag}_{nanos}"));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// A GLB 2 container whose only chunk is `json`, padded to a 4-byte boundary.
    fn glb(json: &str) -> Vec<u8> {
        let mut json = json.as_bytes().to_vec();
        json.resize(json.len().div_ceil(4) * 4, b' ');
        let mut bytes = Vec::new();
        bytes.extend_from_slice(b"glTF");
        bytes.extend_from_slice(&2u32.to_le_bytes());
        bytes.extend_from_slice(&(20 + json.len() as u32).to_le_bytes());
        bytes.extend_from_slice(&(json.len() as u32).to_le_bytes());
        bytes.extend_from_slice(&0x4E4F_534Au32.to_le_bytes());
        bytes.extend_from_slice(&json);
        bytes
    }

    fn import(
        dir: &Path,
        name: Option<&str>,
        bytes: &[u8],
        cap: u64,
    ) -> Result<(String, PathBuf), String> {
        import_into(dir, name, "content://media/external/file/42", bytes, cap)
    }

    #[test]
    fn import_into_copies_a_vrma_under_a_fresh_clip_id() {
        let dir = unique_dir("ok").join("motions");
        let bytes = glb(VRMA_JSON);
        let (clip_id, dest) = import(&dir, Some("wave.vrma"), &bytes, 1024 * 1024).unwrap();
        assert_eq!(dest, dir.join(format!("{clip_id}.vrma")));
        assert_eq!(std::fs::read(&dest).unwrap(), bytes);
        assert!(clip_id.len() <= 6, "{clip_id}");
        assert!(clip_id.chars().all(|c| c.is_ascii_hexdigit()), "{clip_id}");
        let (second, _) = import(&dir, Some("wave.vrma"), &bytes, 1024 * 1024).unwrap();
        assert_ne!(
            second, clip_id,
            "a deleted clip's id is never handed out again"
        );
        std::fs::remove_dir_all(dir.parent().unwrap()).ok();
    }

    #[test]
    fn import_into_refuses_a_file_that_is_not_a_vrm_animation() {
        let dir = unique_dir("bad").join("motions");
        let mut version_one = glb(VRMA_JSON);
        version_one[4..8].copy_from_slice(&1u32.to_le_bytes());
        let mut chunk_overrun = glb(VRMA_JSON);
        chunk_overrun[12..16].copy_from_slice(&u32::MAX.to_le_bytes());
        let cases = [
            ("not a glb", b"not a glb at all".to_vec()),
            ("glb version 1", version_one),
            ("json chunk past the file end", chunk_overrun),
            (
                "extension not listed",
                glb(
                    r#"{"extensionsUsed":[],"extensions":{"VRMC_vrm_animation":{}},"animations":[{}]}"#,
                ),
            ),
            (
                "extension object missing",
                glb(r#"{"extensionsUsed":["VRMC_vrm_animation"],"animations":[{}]}"#),
            ),
            (
                "no animations",
                glb(
                    r#"{"extensionsUsed":["VRMC_vrm_animation"],"extensions":{"VRMC_vrm_animation":{}},"animations":[]}"#,
                ),
            ),
            (
                "external buffer",
                glb(
                    r#"{"extensionsUsed":["VRMC_vrm_animation"],"extensions":{"VRMC_vrm_animation":{}},"animations":[{}],"buffers":[{"uri":"motion.bin"}]}"#,
                ),
            ),
            ("json chunk is not json", glb("not json at all")),
        ];
        for (case, bytes) in cases {
            assert_eq!(
                import(&dir, Some("clip.vrma"), &bytes, 1024 * 1024).unwrap_err(),
                "not_vrma",
                "{case}"
            );
        }
        assert!(!dir.exists(), "a refused file leaves nothing behind");
    }

    #[test]
    fn import_into_refuses_a_source_over_the_cap() {
        let dir = unique_dir("cap").join("motions");
        let bytes = glb(VRMA_JSON);
        assert_eq!(
            import(&dir, Some("wave.vrma"), &bytes, bytes.len() as u64 - 1).unwrap_err(),
            "too_large"
        );
        assert!(!dir.exists(), "an oversized file leaves nothing behind");
    }

    #[test]
    fn import_into_refuses_a_name_without_the_vrma_extension() {
        let dir = unique_dir("ext").join("motions");
        let bytes = glb(VRMA_JSON);
        assert_eq!(
            import(&dir, Some("wave.glb"), &bytes, 1024 * 1024).unwrap_err(),
            "not_vrma"
        );
        assert_eq!(
            import(&dir, None, &bytes, 1024 * 1024).unwrap_err(),
            "not_vrma"
        );
    }

    #[test]
    fn remove_at_deletes_the_clip_file() {
        let dir = unique_dir("rm_ok");
        let target = dir.join("0a1b2c.vrma");
        std::fs::write(&target, b"x").unwrap();
        remove_user_vrma_at(&dir, "0a1b2c").unwrap();
        assert!(!target.exists());
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn remove_at_refuses_a_clip_id_sanitize_stem_would_rewrite() {
        let dir = unique_dir("rm_bad");
        let sibling = dir.join("keep.vrma");
        std::fs::write(&sibling, b"keep me").unwrap();
        for clip_id in ["", "..", "a/b", "../keep"] {
            assert_eq!(
                remove_user_vrma_at(&dir, clip_id).unwrap_err(),
                "invalid clip id",
                "{clip_id:?}"
            );
        }
        assert!(sibling.exists(), "a refused id deletes nothing");
        std::fs::remove_dir_all(&dir).ok();
    }
}
