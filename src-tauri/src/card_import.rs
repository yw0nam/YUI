//! Tavern card import (native half).
//!
//! Reads a picked or dropped `.json`, `.png` or `.yui` file: JSON passes through; a PNG's card
//! JSON sits in a `ccv3` or `chara` tEXt chunk (base64 of UTF-8 JSON, `ccv3` wins) and the image is
//! copied into `<app_data_dir>/cards/` as the preset's thumbnail; a `.yui` preset file is read
//! by `preset_file`. Also retains and removes the thumbnails and picks a preset's photo.

use crate::dropped_files::DroppedFiles;
use crate::import_fs::{
    app_data_subdir, claim_and_copy, ensure_within, open_and_import, sanitize_stem, sniff_ok,
    ClaimTarget, SniffKind,
};
use crate::preset_file::{read_preset_file, PresetDirs, PresetFileVoice, PresetFileVrm};
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use serde::Serialize;
use std::io::Read;
use std::path::{Path, PathBuf};
use tauri::{command, AppHandle, Manager, Window};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::FilePath;

/// Max accepted source size for a card JSON.
pub(crate) const MAX_JSON_BYTES: u64 = 16 * 1024 * 1024;

/// Max accepted source size for a card PNG.
pub(crate) const MAX_PNG_BYTES: u64 = 32 * 1024 * 1024;

/// Max accepted size for a drawn portrait PNG.
const MAX_PORTRAIT_BYTES: usize = 1024 * 1024;

pub(crate) const PNG_SIGNATURE: &[u8; 8] = b"\x89PNG\r\n\x1a\n";

/// The card file extensions the picker offers and a dropped file must have.
const CARD_EXTENSIONS: &[&str] = &["json", "png", "yui"];

/// Longest edge, in px, of a JPEG photo re-encoded as a preset's thumbnail.
const PHOTO_EDGE: u32 = 512;

/// Widest or tallest JPEG, in px, the photo decode accepts, and the most memory it may take.
const PHOTO_DECODE_MAX_EDGE: u32 = 8192;
const PHOTO_DECODE_MAX_ALLOC: u64 = 256 * 1024 * 1024;

/// Which kind of file a card came from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum CardSource {
    Json,
    Png,
    Yui,
}

/// Card file handed to the webview: the card JSON, the temp thumbnail id of a PNG or preset
/// file, and the assets a preset file carried.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedCardFile {
    pub source: CardSource,
    /// The card JSON, verbatim from the file or the tEXt chunk.
    pub json: String,
    /// Stem of the thumbnail copy under `cards/`, present for a PNG or preset-file source.
    pub thumbnail_temp_id: Option<String>,
    /// The preset file's crop, passed through unvalidated.
    pub crop: Option<serde_json::Value>,
    pub vrm: Option<PresetFileVrm>,
    pub voice: Option<PresetFileVoice>,
}

impl ImportedCardFile {
    /// A `.json` or `.png` card: no preset-file assets.
    fn plain(source: CardSource, json: String, thumbnail_temp_id: Option<String>) -> Self {
        Self {
            source,
            json,
            thumbnail_temp_id,
            crop: None,
            vrm: None,
            voice: None,
        }
    }
}

/// The length of the chunk at `offset`, when its full `len + type + data + crc` fits `bytes`.
pub(crate) fn chunk_len(bytes: &[u8], offset: usize) -> Option<usize> {
    let head = bytes.get(offset..offset + 4)?;
    let len = u32::from_be_bytes(head.try_into().ok()?) as usize;
    let end = offset.checked_add(12)?.checked_add(len)?;
    (end <= bytes.len()).then_some(len)
}

/// Split a tEXt chunk's `keyword\0text` payload.
pub(crate) fn text_chunk(data: &[u8]) -> Option<(&str, &str)> {
    let nul = data.iter().position(|&b| b == 0)?;
    Some((
        std::str::from_utf8(data.get(..nul)?).ok()?,
        std::str::from_utf8(data.get(nul + 1..)?).ok()?,
    ))
}

/// The card JSON inside a PNG's `ccv3`/`chara` tEXt chunks; `ccv3` wins over `chara` regardless
/// of chunk order. The chunk walk is bounds-checked: a truncated length is a malformed PNG.
pub(crate) fn card_json_from_png(bytes: &[u8]) -> Result<String, String> {
    if bytes.len() < 8 || &bytes[..8] != PNG_SIGNATURE {
        return Err("png malformed".to_string());
    }
    let mut preferred: Option<String> = None;
    let mut fallback: Option<String> = None;
    let mut offset = 8usize;
    loop {
        let Some(len) = chunk_len(bytes, offset) else {
            return Err("png malformed".to_string());
        };
        let kind = &bytes[offset + 4..offset + 8];
        if kind == b"tEXt" {
            let data = &bytes[offset + 8..offset + 8 + len];
            match text_chunk(data) {
                Some(("ccv3", text)) if preferred.is_none() => preferred = Some(text.to_string()),
                Some(("chara", text)) if fallback.is_none() => fallback = Some(text.to_string()),
                _ => {}
            }
        }
        if kind == b"IEND" {
            break;
        }
        offset += 12 + len;
    }
    let encoded = preferred.or(fallback).ok_or("no card in png".to_string())?;
    let decoded = B64
        .decode(encoded)
        .map_err(|_| "card unreadable".to_string())?;
    String::from_utf8(decoded).map_err(|_| "card unreadable".to_string())
}

/// Read the whole source, refusing anything over `cap` bytes.
pub(crate) fn read_bounded(source: impl Read, cap: u64) -> Result<Vec<u8>, String> {
    let mut buf = Vec::new();
    source
        .take(cap.saturating_add(1))
        .read_to_end(&mut buf)
        .map_err(|e| {
            log::warn!("card_source_read_failed error={e}");
            "source file not found".to_string()
        })?;
    if buf.len() as u64 > cap {
        return Err("source file too large".to_string());
    }
    Ok(buf)
}

/// Copy the PNG bytes into `cards/` under the first free stem and return its id.
pub(crate) fn claim_thumbnail(
    cards: &Path,
    name_stem: &str,
    identity: &str,
    bytes: &[u8],
) -> Result<String, String> {
    let empty: Vec<String> = Vec::new();
    let (id, _dest) = claim_and_copy(
        bytes,
        &ClaimTarget {
            dir: cards,
            name_stem,
            identity,
            ext: "png",
            kind: SniffKind::Png,
            cap: MAX_PNG_BYTES,
            reserved: &empty,
        },
    )?;
    Ok(id)
}

/// Rename `cards/<temp_id>.png` to `cards/<preset_id>.png` (sanitize_stem on both ids),
/// replacing an existing preset thumbnail, and return the dest path.
fn retain_thumbnail_at(cards: &Path, temp_id: &str, preset_id: &str) -> Result<String, String> {
    let src = cards.join(format!("{}.png", sanitize_stem(temp_id)));
    let dest = cards.join(format!("{}.png", sanitize_stem(preset_id)));
    ensure_within(cards, &src)?;
    ensure_within(cards, &dest)?;
    std::fs::rename(&src, &dest).map_err(|e| {
        log::error!("thumbnail_retain_failed error={e}");
        "thumbnail retain failed".to_string()
    })?;
    Ok(dest.to_string_lossy().into_owned())
}

/// A picked photo as PNG bytes: a PNG passes through, a JPEG is decoded and fitted to `PHOTO_EDGE`.
fn photo_as_png(bytes: Vec<u8>) -> Result<Vec<u8>, String> {
    if sniff_ok(&bytes, SniffKind::Png) {
        return Ok(bytes);
    }
    if !sniff_ok(&bytes, SniffKind::Jpeg) {
        return Err("unsupported file".to_string());
    }
    let unreadable = |e: image::ImageError| {
        log::warn!("photo_unreadable error={e}");
        "photo unreadable".to_string()
    };
    let mut reader =
        image::ImageReader::with_format(std::io::Cursor::new(&bytes), image::ImageFormat::Jpeg);
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(PHOTO_DECODE_MAX_EDGE);
    limits.max_image_height = Some(PHOTO_DECODE_MAX_EDGE);
    limits.max_alloc = Some(PHOTO_DECODE_MAX_ALLOC);
    reader.limits(limits);
    let photo = reader.decode().map_err(unreadable)?;
    let mut png = Vec::new();
    photo
        .thumbnail(PHOTO_EDGE, PHOTO_EDGE)
        .write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png)
        .map_err(unreadable)?;
    Ok(png)
}

/// Store a picked photo as `cards/<preset_id>.png`, replacing the preset's thumbnail, and
/// return the dest path.
fn store_preset_photo(
    cards: &Path,
    preset_id: &str,
    identity: &str,
    bytes: Vec<u8>,
) -> Result<String, String> {
    let png = photo_as_png(bytes)?;
    let temp_id = claim_thumbnail(cards, "photo", identity, &png)?;
    retain_thumbnail_at(cards, &temp_id, preset_id)
}

/// Delete `cards/<sanitized id>.png` if present. Idempotent — missing is Ok.
pub(crate) fn remove_thumbnail_at(cards: &Path, id: &str) -> Result<(), String> {
    if !cards.exists() {
        return Ok(());
    }
    let dest = cards.join(format!("{}.png", sanitize_stem(id)));
    ensure_within(cards, &dest)?;
    if dest.exists() {
        std::fs::remove_file(&dest).map_err(|e| {
            log::error!("remove_failed dest={} error={e}", dest.display());
            "remove failed".to_string()
        })?;
    }
    Ok(())
}

pub(crate) fn cards_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app_data_subdir(app, "cards")
}

/// Read a `.json`, `.png` or `.yui` card file at `src_path`.
async fn import_card_at(
    app: AppHandle,
    src_path: FilePath,
    reserved_vrm_ids: Vec<String>,
    voice_staging_id: String,
) -> Result<ImportedCardFile, String> {
    let dirs = PresetDirs::of(&app)?;
    open_and_import(app, src_path, move |name, identity, mut source| {
        let name = Path::new(name.as_deref().unwrap_or(""));
        let stem = name.file_stem().and_then(|s| s.to_str()).unwrap_or("card");
        let ext = name
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_ascii_lowercase())
            .unwrap_or_default();
        match ext.as_str() {
            "json" => {
                let bytes = read_bounded(&mut source, MAX_JSON_BYTES)?;
                let json = String::from_utf8(bytes).map_err(|_| "card unreadable".to_string())?;
                Ok(ImportedCardFile::plain(CardSource::Json, json, None))
            }
            "png" => {
                let bytes = read_bounded(&mut source, MAX_PNG_BYTES)?;
                let json = card_json_from_png(&bytes)?;
                let temp_id = claim_thumbnail(&dirs.cards, stem, &identity, &bytes)?;
                Ok(ImportedCardFile::plain(
                    CardSource::Png,
                    json,
                    Some(temp_id),
                ))
            }
            "yui" => read_preset_file(
                source,
                stem,
                &identity,
                &dirs,
                &reserved_vrm_ids,
                &voice_staging_id,
            ),
            _ => Err("unsupported file".to_string()),
        }
    })
    .await
}

/// Open the card picker here and read the picked file: a `.json`, a `.png` with its card JSON in
/// a tEXt chunk (copied into `cards/` under a temp id for the preset thumbnail), or a `.yui`
/// preset file (its thumbnail, VRM and voice clip claimed under `reserved_vrm_ids` and
/// `voice_staging_id`). `None` when the picker is dismissed.
#[command]
pub async fn import_card_file(
    app: AppHandle,
    reserved_vrm_ids: Vec<String>,
    voice_staging_id: String,
) -> Result<Option<ImportedCardFile>, String> {
    let Some(src_path) = app
        .dialog()
        .file()
        .add_filter("Card", CARD_EXTENSIONS)
        .blocking_pick_file()
    else {
        return Ok(None);
    };
    import_card_at(app, src_path, reserved_vrm_ids, voice_staging_id)
        .await
        .map(Some)
}

/// The one dropped card file, refused (and the refusal logged) unless it is a single file with
/// one of `CARD_EXTENSIONS`.
fn check_dropped_card(paths: &[PathBuf]) -> Result<&Path, String> {
    let refuse = |reason: &str, error: &str| {
        log::warn!("card_drop_refused reason={reason}");
        Err(error.to_string())
    };
    let path = match paths {
        [] => return refuse("none", "no dropped file"),
        [path] => path,
        _ => return refuse("multi", "multiple files"),
    };
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase());
    match ext {
        Some(e) if CARD_EXTENSIONS.contains(&e.as_str()) => Ok(path),
        _ => refuse("extension", "unsupported file"),
    }
}

/// Read the file just dropped onto this settings window, as `import_card_file` reads a picked one.
/// The path comes from the native drop event, never from the webview; one drop is read once.
#[command]
pub async fn import_dropped_card(
    app: AppHandle,
    window: Window,
    reserved_vrm_ids: Vec<String>,
    voice_staging_id: String,
) -> Result<ImportedCardFile, String> {
    let paths = app.state::<DroppedFiles>().take(window.label());
    let path = check_dropped_card(&paths)?;
    import_card_at(
        app,
        FilePath::from(path.to_path_buf()),
        reserved_vrm_ids,
        voice_staging_id,
    )
    .await
}

/// Move a PNG card's temp thumbnail to the importing preset's id, returning the dest path.
#[command]
pub fn retain_card_thumbnail(
    app: AppHandle,
    temp_id: String,
    preset_id: String,
) -> Result<String, String> {
    retain_thumbnail_at(&cards_dir(&app)?, &temp_id, &preset_id)
}

/// Open the photo picker here and store the picked PNG or JPEG as the preset's thumbnail,
/// returning the file path. A JPEG decodes within `PHOTO_DECODE_MAX_EDGE` and
/// `PHOTO_DECODE_MAX_ALLOC`, so a small file cannot expand to an unbounded bitmap. `None` when the picker is dismissed.
#[command]
pub async fn pick_preset_photo(
    app: AppHandle,
    preset_id: String,
) -> Result<Option<String>, String> {
    let Some(src_path) = app
        .dialog()
        .file()
        .add_filter("Photo", &["png", "jpg", "jpeg"])
        .blocking_pick_file()
    else {
        return Ok(None);
    };
    let cards = cards_dir(&app)?;
    open_and_import(app, src_path, move |_name, identity, mut source| {
        let bytes = read_bounded(&mut source, MAX_PNG_BYTES)?;
        store_preset_photo(&cards, &preset_id, &identity, bytes)
    })
    .await
    .map(Some)
}

/// Delete a thumbnail and portrait file by temp id or preset id. Idempotent — missing is Ok.
#[command]
pub fn remove_card_thumbnail(app: AppHandle, id: String) -> Result<(), String> {
    remove_card_files(&cards_dir(&app)?, &id)
}

fn portraits_dir(cards: &Path) -> PathBuf {
    cards.join("portraits")
}

/// Remove a preset's thumbnail and portrait files.
fn remove_card_files(cards: &Path, id: &str) -> Result<(), String> {
    remove_thumbnail_at(cards, id)?;
    remove_portrait_at(cards, id)
}

/// Delete `cards/portraits/<sanitized id>.png` if present. Idempotent — missing is Ok.
pub(crate) fn remove_portrait_at(cards: &Path, id: &str) -> Result<(), String> {
    if !cards.exists() {
        return Ok(());
    }
    let dest = portraits_dir(cards).join(format!("{}.png", sanitize_stem(id)));
    ensure_within(cards, &dest)?;
    if dest.exists() {
        std::fs::remove_file(&dest).map_err(|e| {
            log::error!("remove_failed dest={} error={e}", dest.display());
            "remove failed".to_string()
        })?;
    }
    Ok(())
}

/// Store a portrait PNG under `cards/portraits/`, returning its path.
pub(crate) fn store_portrait_at(
    cards: &Path,
    preset_id: &str,
    png: &[u8],
) -> Result<String, String> {
    if png.len() > MAX_PORTRAIT_BYTES {
        return Err("portrait too large".to_string());
    }
    if !sniff_ok(png, SniffKind::Png) {
        return Err("unrecognized file type".to_string());
    }
    let dir = portraits_dir(cards);
    std::fs::create_dir_all(&dir).map_err(|e| {
        log::error!("create_dir_failed dest={} error={e}", dir.display());
        "storage unavailable".to_string()
    })?;
    let stem = sanitize_stem(preset_id);
    let dest = dir.join(format!("{stem}.png"));
    ensure_within(cards, &dest)?;
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|_| "storage unavailable".to_string())?
        .as_nanos();
    let tmp = dir.join(format!(".{stem}.{nanos}.tmp"));
    ensure_within(cards, &tmp)?;
    let fail = |e: std::io::Error| {
        log::error!("portrait_store_failed error={e}");
        "portrait store failed".to_string()
    };
    if let Err(e) = std::fs::write(&tmp, png) {
        let _ = std::fs::remove_file(&tmp);
        return Err(fail(e));
    }
    if let Err(e) = std::fs::rename(&tmp, &dest) {
        let _ = std::fs::remove_file(&tmp);
        return Err(fail(e));
    }
    Ok(dest.to_string_lossy().into_owned())
}

/// Store a base64 PNG portrait drawn by the webview as the preset's portrait, returning its path.
#[command]
pub fn store_portrait(
    app: AppHandle,
    preset_id: String,
    png_base64: String,
) -> Result<String, String> {
    let png = B64
        .decode(&png_base64)
        .map_err(|_| "portrait unreadable".to_string())?;
    store_portrait_at(&cards_dir(&app)?, &preset_id, &png)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unique_dir(tag: &str) -> PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("yui_card_test_{tag}_{}", nanos as u32));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// One PNG chunk with a zero CRC — the walker skips CRCs.
    fn chunk(kind: &[u8; 4], data: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend_from_slice(&(data.len() as u32).to_be_bytes());
        out.extend_from_slice(kind);
        out.extend_from_slice(data);
        out.extend_from_slice(&[0, 0, 0, 0]);
        out
    }

    fn card_png(text_chunks: &[(&str, &str)]) -> Vec<u8> {
        let mut png = PNG_SIGNATURE.to_vec();
        for (keyword, text) in text_chunks {
            png.extend(chunk(b"tEXt", format!("{keyword}\0{text}").as_bytes()));
        }
        png.extend(chunk(b"IEND", b""));
        png
    }

    fn b64(json: &str) -> String {
        B64.encode(json)
    }

    #[test]
    fn reads_the_card_json_from_a_chara_chunk() {
        let png = card_png(&[("chara", &b64(r#"{"name":"Mio"}"#))]);
        assert_eq!(card_json_from_png(&png).unwrap(), r#"{"name":"Mio"}"#);
    }

    #[test]
    fn a_late_ccv3_chunk_wins_over_an_earlier_chara_chunk() {
        let png = card_png(&[
            ("chara", &b64(r#"{"name":"V2"}"#)),
            ("ccv3", &b64(r#"{"name":"V3"}"#)),
        ]);
        assert_eq!(card_json_from_png(&png).unwrap(), r#"{"name":"V3"}"#);
    }

    #[test]
    fn a_png_without_a_card_chunk_is_rejected() {
        let png = card_png(&[("Comment", &b64("hello"))]);
        assert_eq!(
            card_json_from_png(&png).unwrap_err(),
            "no card in png".to_string()
        );
    }

    #[test]
    fn a_truncated_chunk_length_is_a_malformed_png() {
        let mut png = PNG_SIGNATURE.to_vec();
        png.extend(chunk(b"tEXt", b"chara\0not json"));
        png.truncate(png.len() - 8); // cut into the chunk's own bytes
        assert_eq!(
            card_json_from_png(&png).unwrap_err(),
            "png malformed".to_string()
        );
    }

    #[test]
    fn an_undecodable_card_payload_is_unreadable() {
        let png = card_png(&[("chara", "!!!not base64!!!")]);
        assert_eq!(
            card_json_from_png(&png).unwrap_err(),
            "card unreadable".to_string()
        );
    }

    #[test]
    fn a_dropped_card_is_one_json_png_or_yui_file() {
        let one = [PathBuf::from("a/Mio.YUI")];
        assert_eq!(check_dropped_card(&one), Ok(Path::new("a/Mio.YUI")));
        for (paths, err) in [
            (vec![], "no dropped file"),
            (
                vec![PathBuf::from("a.png"), PathBuf::from("b.png")],
                "multiple files",
            ),
            (vec![PathBuf::from("notes.txt")], "unsupported file"),
        ] {
            assert_eq!(check_dropped_card(&paths), Err(err.to_string()));
        }
    }

    #[test]
    fn retain_then_remove_leaves_no_file() {
        let cards = unique_dir("retain_remove");
        std::fs::write(cards.join("temp-1.png"), b"png bytes").unwrap();

        let dest = retain_thumbnail_at(&cards, "temp-1", "abcd1234").unwrap();

        assert_eq!(
            dest,
            cards.join("abcd1234.png").to_string_lossy().into_owned()
        );
        assert!(cards.join("abcd1234.png").exists());
        assert!(!cards.join("temp-1.png").exists());

        remove_thumbnail_at(&cards, "abcd1234").unwrap();
        assert!(!cards.join("abcd1234.png").exists());
        remove_thumbnail_at(&cards, "abcd1234").unwrap(); // idempotent
        std::fs::remove_dir_all(&cards).ok();
    }

    fn encoded(w: u32, h: u32, format: image::ImageFormat) -> Vec<u8> {
        let mut out = Vec::new();
        image::DynamicImage::new_rgb8(w, h)
            .write_to(&mut std::io::Cursor::new(&mut out), format)
            .unwrap();
        out
    }

    #[test]
    fn a_picked_png_is_stored_as_the_presets_thumbnail() {
        let cards = unique_dir("photo_png");
        let png = encoded(8, 8, image::ImageFormat::Png);

        let dest = store_preset_photo(&cards, "abcd1234", "file:///me.png", png.clone()).unwrap();

        assert_eq!(
            dest,
            cards.join("abcd1234.png").to_string_lossy().into_owned()
        );
        assert_eq!(std::fs::read(cards.join("abcd1234.png")).unwrap(), png);
        assert_eq!(std::fs::read_dir(&cards).unwrap().count(), 1); // no temp copy left behind
        std::fs::remove_dir_all(&cards).ok();
    }

    #[test]
    fn a_second_pick_replaces_the_first() {
        let cards = unique_dir("photo_twice");
        let first = encoded(8, 8, image::ImageFormat::Png);
        let second = encoded(9, 9, image::ImageFormat::Png);

        store_preset_photo(&cards, "abcd1234", "file:///a.png", first).unwrap();
        store_preset_photo(&cards, "abcd1234", "file:///b.png", second.clone()).unwrap();

        assert_eq!(std::fs::read(cards.join("abcd1234.png")).unwrap(), second);
        assert_eq!(std::fs::read_dir(&cards).unwrap().count(), 1);
        std::fs::remove_dir_all(&cards).ok();
    }

    #[test]
    fn a_jpeg_is_stored_as_a_png_fitted_to_the_photo_edge() {
        let cards = unique_dir("photo_jpeg");
        let jpeg = encoded(1024, 512, image::ImageFormat::Jpeg);

        store_preset_photo(&cards, "abcd1234", "file:///me.jpg", jpeg).unwrap();

        let stored = std::fs::read(cards.join("abcd1234.png")).unwrap();
        assert!(stored.starts_with(PNG_SIGNATURE));
        let (w, h) = image::load_from_memory(&stored)
            .map(|i| (i.width(), i.height()))
            .unwrap();
        assert_eq!((w, h), (PHOTO_EDGE, PHOTO_EDGE / 2));
        std::fs::remove_dir_all(&cards).ok();
    }

    #[test]
    fn a_jpeg_wider_than_the_decode_limit_is_refused_and_stores_nothing() {
        let cards = unique_dir("photo_huge");
        let jpeg = encoded(PHOTO_DECODE_MAX_EDGE + 1, 1, image::ImageFormat::Jpeg);

        let err = store_preset_photo(&cards, "abcd1234", "file:///huge.jpg", jpeg).unwrap_err();

        assert_eq!(err, "photo unreadable".to_string());
        assert!(!cards.join("abcd1234.png").exists());
        std::fs::remove_dir_all(&cards).ok();
    }

    #[test]
    fn a_file_that_is_no_png_or_jpeg_is_refused_and_stores_nothing() {
        let cards = unique_dir("photo_refused");

        let err = store_preset_photo(&cards, "abcd1234", "file:///me.txt", b"hello".to_vec())
            .unwrap_err();

        assert_eq!(err, "unsupported file".to_string());
        assert!(!cards.join("abcd1234.png").exists());
        std::fs::remove_dir_all(&cards).ok();
    }

    #[test]
    fn a_portrait_is_stored_under_its_preset_and_replaced() {
        let cards = unique_dir("portrait_store");
        let first = encoded(8, 8, image::ImageFormat::Png);
        let second = encoded(9, 9, image::ImageFormat::Png);

        let dest = store_portrait_at(&cards, "abcd1234", &first).unwrap();
        assert_eq!(
            dest,
            cards
                .join("portraits")
                .join("abcd1234.png")
                .to_string_lossy()
                .into_owned()
        );
        assert_eq!(
            std::fs::read(cards.join("portraits").join("abcd1234.png")).unwrap(),
            first
        );

        store_portrait_at(&cards, "abcd1234", &second).unwrap();
        assert_eq!(
            std::fs::read(cards.join("portraits").join("abcd1234.png")).unwrap(),
            second
        );
        assert_eq!(
            std::fs::read_dir(cards.join("portraits")).unwrap().count(),
            1
        );
        std::fs::remove_dir_all(&cards).ok();
    }

    #[test]
    fn a_portrait_that_is_no_png_is_refused_and_stores_nothing() {
        let cards = unique_dir("portrait_bad");

        let err = store_portrait_at(&cards, "abcd1234", b"not a png").unwrap_err();

        assert_eq!(err, "unrecognized file type".to_string());
        assert!(!cards.join("portraits").join("abcd1234.png").exists());
        std::fs::remove_dir_all(&cards).ok();
    }

    #[test]
    fn a_portrait_over_one_mib_is_refused_and_stores_nothing() {
        let cards = unique_dir("portrait_huge");
        let mut png = PNG_SIGNATURE.to_vec();
        png.resize(1024 * 1024 + 1, 0);

        let err = store_portrait_at(&cards, "abcd1234", &png).unwrap_err();

        assert_eq!(err, "portrait too large".to_string());
        assert!(!cards.join("portraits").join("abcd1234.png").exists());
        std::fs::remove_dir_all(&cards).ok();
    }

    #[test]
    fn removing_a_preset_removes_its_portrait_with_its_thumbnail() {
        let cards = unique_dir("portrait_remove");
        std::fs::create_dir_all(cards.join("portraits")).unwrap();
        std::fs::write(cards.join("abcd1234.png"), b"photo").unwrap();
        std::fs::write(cards.join("portraits").join("abcd1234.png"), b"head").unwrap();

        remove_card_files(&cards, "abcd1234").unwrap();

        assert!(!cards.join("abcd1234.png").exists());
        assert!(!cards.join("portraits").join("abcd1234.png").exists());
        std::fs::remove_dir_all(&cards).ok();
    }
}
