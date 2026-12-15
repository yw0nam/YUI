//! Bring-your-own `.vrma` clip import: the picker, the VRM Animation check, and the copy into `<app_data_dir>/motions/`.

use crate::import_fs::{
    app_data_subdir, claim_and_copy, ensure_within, open_and_import, sanitize_stem, short_hash,
    ClaimTarget, SniffKind,
};
use serde::Serialize;
use std::io::{Cursor, Read};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{command, AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::FilePath;

/// Max accepted source size for a `.vrma` import: about 90× the largest bundled clip (702 384 bytes).
pub(crate) const MAX_VRMA_BYTES: u64 = 64 * 1024 * 1024;

/// The GLB chunk type of the JSON chunk.
const GLB_JSON_CHUNK: u32 = 0x4E4F_534A;
/// The glTF extension a VRM Animation clip names.
const VRM_ANIMATION_EXTENSION: &str = "VRMC_vrm_animation";

/// Why a picked file was not imported; the settings window names each one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum VrmaImportError {
    NotVrma,
    TooLarge,
    ImportFailed,
}

impl From<String> for VrmaImportError {
    /// A read or copy failure the helper reports as text is the generic reason.
    fn from(_: String) -> Self {
        Self::ImportFailed
    }
}

/// One picked file's outcome; `error` is one of `not_vrma`, `too_large`, `import_failed`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VrmaImportResult {
    pub file_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub clip_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dest_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<VrmaImportError>,
}

fn motions_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app_data_subdir(app, "motions")
}

/// An opaque hex stem no earlier import of the same file can reuse (identity, clock, process counter).
fn opaque_stem(identity: &str) -> String {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|since| since.as_nanos())
        .unwrap_or_default();
    let count = COUNTER.fetch_add(1, Ordering::Relaxed);
    short_hash(&format!("{identity}\n{nanos}\n{count}"))
}

/// The JSON chunk of a GLB 2 container whose declared length and chunk bounds all fit `bytes`.
fn glb_json(bytes: &[u8]) -> Option<&[u8]> {
    let le_u32 = |at: usize| {
        bytes
            .get(at..at + 4)
            .map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
    };
    if !bytes.starts_with(b"glTF") || le_u32(4)? != 2 || le_u32(8)? as usize != bytes.len() {
        return None;
    }
    let json_len = le_u32(12)? as usize;
    if le_u32(16)? != GLB_JSON_CHUNK {
        return None;
    }
    let json = bytes.get(20..20usize.checked_add(json_len)?)?;
    let mut at = 20usize.checked_add(json_len)?;
    while at < bytes.len() {
        at = at.checked_add(8 + le_u32(at)? as usize)?;
    }
    (at == bytes.len()).then_some(json)
}

/// True when the JSON names the VRM Animation extension, carries its object, has animation data,
/// and references no file outside the container.
fn is_vrma_json(json: &[u8]) -> bool {
    let Ok(root) = serde_json::from_slice::<serde_json::Value>(json) else {
        return false;
    };
    let Some(object) = root.as_object() else {
        return false;
    };
    let listed = object
        .get("extensionsUsed")
        .and_then(|used| used.as_array())
        .is_some_and(|used| {
            used.iter()
                .any(|id| id.as_str() == Some(VRM_ANIMATION_EXTENSION))
        });
    let extension = object
        .get("extensions")
        .and_then(|extensions| extensions.get(VRM_ANIMATION_EXTENSION))
        .is_some_and(|value| value.is_object());
    let animated = object
        .get("animations")
        .and_then(|animations| animations.as_array())
        .is_some_and(|animations| !animations.is_empty());
    let self_contained = ["buffers", "images"].iter().all(|key| {
        object.get(*key).is_none_or(|list| {
            list.as_array()
                .is_some_and(|items| items.iter().all(|item| item.get("uri").is_none()))
        })
    });
    listed && extension && animated && self_contained
}

/// Validate one picked source and copy it under a fresh opaque stem: `(clip_id, dest_path)`.
fn import_into(
    dir: &Path,
    name: Option<&str>,
    identity: &str,
    reader: impl Read,
    cap: u64,
) -> Result<(String, PathBuf), VrmaImportError> {
    let name = name
        .filter(|name| !name.is_empty())
        .ok_or(VrmaImportError::NotVrma)?;
    let is_vrma = Path::new(name)
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("vrma"));
    if !is_vrma {
        return Err(VrmaImportError::NotVrma);
    }
    let mut bytes = Vec::new();
    // One byte past the cap tells an oversized source apart before any of it is validated.
    reader
        .take(cap.saturating_add(1))
        .read_to_end(&mut bytes)
        .map_err(|_| VrmaImportError::ImportFailed)?;
    if bytes.len() as u64 > cap {
        return Err(VrmaImportError::TooLarge);
    }
    if !glb_json(&bytes).is_some_and(is_vrma_json) {
        return Err(VrmaImportError::NotVrma);
    }
    let stem = opaque_stem(identity);
    claim_and_copy(
        Cursor::new(bytes),
        &ClaimTarget {
            dir,
            name_stem: &stem,
            identity,
            ext: "vrma",
            kind: SniffKind::Glb,
            cap,
            reserved: &[],
        },
    )
    .map_err(VrmaImportError::from)
}

/// One picked source through validation and copy, as the result row the settings window shows.
async fn import_one(app: &AppHandle, dir: &Path, source: FilePath) -> VrmaImportResult {
    let identity = source.to_string();
    let file_name = app.path().file_name(&identity).unwrap_or_default();
    let outcome = open_and_import(app.clone(), source, {
        let dir = dir.to_path_buf();
        move |name, identity, reader| {
            import_into(&dir, name.as_deref(), &identity, reader, MAX_VRMA_BYTES)
        }
    })
    .await;
    match outcome {
        Ok((clip_id, dest_path)) => VrmaImportResult {
            file_name,
            clip_id: Some(clip_id),
            dest_path: Some(dest_path.to_string_lossy().into_owned()),
            error: None,
        },
        Err(error) => VrmaImportResult {
            file_name,
            error: Some(error),
            clip_id: None,
            dest_path: None,
        },
    }
}

/// Pick one or more `.vrma` clips here and copy each into `<app_data_dir>/motions/`, one result
/// per file. An empty list when the picker is dismissed.
#[command]
pub async fn import_vrma_files(app: AppHandle) -> Result<Vec<VrmaImportResult>, String> {
    let Some(sources) = app
        .dialog()
        .file()
        .add_filter("VRM Animation", &["vrma"])
        .blocking_pick_files()
    else {
        return Ok(Vec::new());
    };
    let dir = motions_dir(&app)?;
    let mut results = Vec::with_capacity(sources.len());
    for source in sources {
        results.push(import_one(&app, &dir, source).await);
    }
    Ok(results)
}

/// Delete `motions_dir/<clip_id>.vrma` if present. Idempotent — missing is Ok.
pub(crate) fn remove_user_vrma_at(motions_dir: &Path, clip_id: &str) -> Result<(), String> {
    if clip_id.is_empty() || sanitize_stem(clip_id) != clip_id {
        return Err("invalid clip id".to_string());
    }
    if !motions_dir.exists() {
        return Ok(());
    }
    let dest = motions_dir.join(format!("{clip_id}.vrma"));
    ensure_within(motions_dir, &dest)?;
    if dest.exists() {
        std::fs::remove_file(&dest).map_err(|e| {
            log::error!("remove_failed dest={} error={e}", dest.display());
            "remove failed".to_string()
        })?;
    }
    Ok(())
}

/// Delete a custom motion clip's file from app-data. Idempotent — missing is Ok.
#[command]
pub async fn remove_user_vrma(app: AppHandle, clip_id: String) -> Result<(), String> {
    remove_user_vrma_at(&motions_dir(&app)?, &clip_id)
}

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
    ) -> Result<(String, PathBuf), VrmaImportError> {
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
                VrmaImportError::NotVrma,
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
            VrmaImportError::TooLarge
        );
        assert!(!dir.exists(), "an oversized file leaves nothing behind");
    }

    #[test]
    fn import_into_refuses_a_name_without_the_vrma_extension() {
        let dir = unique_dir("ext").join("motions");
        let bytes = glb(VRMA_JSON);
        assert_eq!(
            import(&dir, Some("wave.glb"), &bytes, 1024 * 1024).unwrap_err(),
            VrmaImportError::NotVrma
        );
        assert_eq!(
            import(&dir, None, &bytes, 1024 * 1024).unwrap_err(),
            VrmaImportError::NotVrma
        );
    }

    #[test]
    fn result_serializes_in_the_shape_the_settings_window_reads() {
        let refused = VrmaImportResult {
            file_name: "clip.vrma".to_string(),
            clip_id: None,
            dest_path: None,
            error: Some(VrmaImportError::NotVrma),
        };
        assert_eq!(
            serde_json::to_value(&refused).unwrap(),
            serde_json::json!({"fileName": "clip.vrma", "error": "not_vrma"})
        );
        let imported = VrmaImportResult {
            file_name: "clip.vrma".to_string(),
            clip_id: Some("1e240".to_string()),
            dest_path: Some("/data/motions/1e240.vrma".to_string()),
            error: None,
        };
        assert_eq!(
            serde_json::to_value(&imported).unwrap(),
            serde_json::json!({
                "fileName": "clip.vrma",
                "clipId": "1e240",
                "destPath": "/data/motions/1e240.vrma"
            })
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
