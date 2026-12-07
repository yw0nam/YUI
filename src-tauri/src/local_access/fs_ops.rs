//! File-system operations (`read_file`, `write_file`, `edit_file`, `search_files`).

use super::path_guard::{
    canonicalize_existing, display_path, map_io_error, parent_folder_for_grant, validate_raw_path,
};
use super::store::LocalAccessStore;
use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use regex::Regex;
use serde::Serialize;
use std::io::{BufRead, BufReader, Cursor, Read, Write};
use std::path::{Path, PathBuf};
use tempfile::NamedTempFile;

const TEXT_CAP_BYTES: usize = 32 * 1024;
const DEFAULT_TEXT_LIMIT: usize = 200;
const MAX_TEXT_LIMIT: usize = 1000;
const MAX_DIR_LIMIT: usize = 200;
const MAX_IMAGE_BYTES: u64 = 2 * 1024 * 1024;
const MAX_IMAGE_PIXELS: u64 = 16_000_000;
const MAX_EDIT_FILE_BYTES: u64 = 1024 * 1024;
const MAX_SEARCH_HITS: usize = 100;
const MAX_SEARCH_FILES: usize = 5_000;
const MAX_LINE_PREVIEW_CHARS: usize = 200;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum LocalOpResponse {
    Ok {
        text: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        images: Option<Vec<String>>,
    },
    NeedsGrant {
        request_token: String,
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

fn needs_grant(
    store: &LocalAccessStore,
    preset_id: &str,
    kind: &str,
    canonical: &Path,
) -> LocalOpResponse {
    let (folder_path, disp) = parent_folder_for_grant(canonical);
    let scope = if kind == "folder_write" {
        super::store::GrantScope::ReadWrite
    } else {
        super::store::GrantScope::Read
    };
    let request_token = store.mint_folder_request(preset_id, PathBuf::from(&folder_path), scope);
    LocalOpResponse::NeedsGrant {
        request_token,
        kind: kind.into(),
        folder_path,
        display_path: disp,
    }
}

pub fn read_file(
    store: &LocalAccessStore,
    preset_id: &str,
    path: &str,
    offset: Option<usize>,
    limit: Option<usize>,
) -> LocalOpResponse {
    let canonical = match canonicalize_existing(path) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    if !store.check_read(preset_id, &canonical) {
        return needs_grant(store, preset_id, "folder_read", &canonical);
    }

    let meta = match std::fs::symlink_metadata(&canonical) {
        Ok(m) => m,
        Err(e) => return map_io_error(&canonical, e),
    };
    if meta.file_type().is_symlink() {
        return LocalOpResponse::Error {
            message: "error: refused to follow symlink".into(),
        };
    }

    if meta.is_dir() {
        return read_directory(&canonical, offset, limit);
    }
    read_regular_file(&canonical, meta.len(), offset, limit)
}

fn read_directory(
    canonical: &Path,
    offset: Option<usize>,
    limit: Option<usize>,
) -> LocalOpResponse {
    let offset = offset.unwrap_or(1);
    if offset == 0 {
        return LocalOpResponse::Error {
            message: "error: offset must be >= 1".into(),
        };
    }
    let limit = limit.unwrap_or(MAX_DIR_LIMIT).min(MAX_DIR_LIMIT);

    let read_dir = match std::fs::read_dir(canonical) {
        Ok(rd) => rd,
        Err(e) => return map_io_error(canonical, e),
    };

    let mut entries: Vec<(String, &'static str)> = Vec::new();
    for entry_res in read_dir {
        let entry = match entry_res {
            Ok(e) => e,
            Err(e) => return map_io_error(canonical, e),
        };
        let name = entry.file_name().to_string_lossy().into_owned();
        let tag = match entry.file_type() {
            Ok(ft) if ft.is_symlink() => "[link]",
            Ok(ft) if ft.is_dir() => "[dir]",
            _ => "[file]",
        };
        entries.push((name, tag));
    }
    entries.sort_by(|a, b| a.0.cmp(&b.0));

    let total = entries.len();
    let start = offset.saturating_sub(1);
    if start >= total {
        return LocalOpResponse::Ok {
            text: if total == 0 {
                "(empty directory)".into()
            } else {
                format!("(offset {offset} is past end of directory; {total} entries)")
            },
            images: None,
        };
    }

    let mut out = String::new();
    let mut shown = 0usize;
    for (name, tag) in entries.iter().skip(start).take(limit) {
        let quoted = serde_json::to_string(name).unwrap_or_else(|_| format!("\"{name}\""));
        let line = format!("{tag} {quoted}\n");
        if out.len() + line.len() > TEXT_CAP_BYTES {
            break;
        }
        out.push_str(&line);
        shown += 1;
    }

    let next_offset = offset + shown;
    if start + shown < total {
        out.push_str(&format!(
            "[truncated; use offset={next_offset} to continue ({} remaining)]",
            total - (start + shown)
        ));
    } else if out.ends_with('\n') {
        out.pop();
    }

    LocalOpResponse::Ok {
        text: out,
        images: None,
    }
}

fn detect_image_format(header: &[u8]) -> Option<(image::ImageFormat, &'static str)> {
    if header.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        Some((image::ImageFormat::Png, "image/png"))
    } else if header.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some((image::ImageFormat::Jpeg, "image/jpeg"))
    } else {
        None
    }
}

fn read_regular_file(
    canonical: &Path,
    file_len: u64,
    offset: Option<usize>,
    limit: Option<usize>,
) -> LocalOpResponse {
    let mut file = match std::fs::File::open(canonical) {
        Ok(f) => f,
        Err(e) => return map_io_error(canonical, e),
    };

    let mut header = [0u8; 8];
    let n = match file.read(&mut header) {
        Ok(n) => n,
        Err(e) => return map_io_error(canonical, e),
    };

    if let Some((fmt, mime)) = detect_image_format(&header[..n]) {
        if offset.is_some() || limit.is_some() {
            return LocalOpResponse::Error {
                message: "error: offset and limit are not supported for image files".into(),
            };
        }
        if file_len > MAX_IMAGE_BYTES {
            return LocalOpResponse::Error {
                message: "error: image exceeds 2 MiB limit".into(),
            };
        }
        let mut bytes = Vec::with_capacity(file_len as usize);
        bytes.extend_from_slice(&header[..n]);
        if let Err(e) = file.read_to_end(&mut bytes) {
            return map_io_error(canonical, e);
        }
        let dims = image::ImageReader::with_format(Cursor::new(&bytes), fmt).into_dimensions();
        let (w, h) = match dims {
            Ok(d) => d,
            Err(_) => {
                return LocalOpResponse::Error {
                    message: "error: unsupported file type".into(),
                };
            }
        };
        if u64::from(w) * u64::from(h) > MAX_IMAGE_PIXELS {
            return LocalOpResponse::Error {
                message: "error: image exceeds 16 MP limit".into(),
            };
        }
        let b64 = BASE64_STANDARD.encode(&bytes);
        return LocalOpResponse::Ok {
            text: format!("Image ({mime}, {w}x{h}, {} bytes)", bytes.len()),
            images: Some(vec![format!("data:{mime};base64,{b64}")]),
        };
    }

    let offset = offset.unwrap_or(1);
    if offset == 0 {
        return LocalOpResponse::Error {
            message: "error: offset must be >= 1".into(),
        };
    }
    let limit = limit.unwrap_or(DEFAULT_TEXT_LIMIT).min(MAX_TEXT_LIMIT);

    // Rewind to read text line by line.
    let file = match std::fs::File::open(canonical) {
        Ok(f) => f,
        Err(e) => return map_io_error(canonical, e),
    };
    let mut reader = BufReader::new(file);
    let mut line_buf = String::new();
    let mut line_no = 0usize;
    let mut out = String::new();
    let mut truncated = false;
    let mut shown = 0usize;

    loop {
        line_buf.clear();
        match reader.read_line(&mut line_buf) {
            Ok(0) => break,
            Ok(_) => {}
            Err(e) if e.kind() == std::io::ErrorKind::InvalidData => {
                return LocalOpResponse::Error {
                    message: "error: unsupported file type".into(),
                };
            }
            Err(e) => return map_io_error(canonical, e),
        }
        if line_buf.contains('\0') {
            return LocalOpResponse::Error {
                message: "error: unsupported file type".into(),
            };
        }

        line_no += 1;
        if line_no < offset {
            continue;
        }
        if shown >= limit {
            truncated = true;
            break;
        }

        let trimmed = line_buf.trim_end_matches(['\r', '\n']);
        let formatted = format!("{line_no}\t{trimmed}\n");
        if out.len() + formatted.len() > TEXT_CAP_BYTES {
            truncated = true;
            break;
        }
        out.push_str(&formatted);
        shown += 1;
    }

    if truncated {
        let next = offset + shown;
        out.push_str(&format!("[truncated; use offset={next} to continue]"));
    } else if out.ends_with('\n') {
        out.pop();
    }

    LocalOpResponse::Ok {
        text: out,
        images: None,
    }
}

pub fn write_file(
    store: &LocalAccessStore,
    preset_id: &str,
    path: &str,
    content: &str,
) -> LocalOpResponse {
    if content.len() > TEXT_CAP_BYTES {
        return LocalOpResponse::Error {
            message: "error: content exceeds 32 KiB limit".into(),
        };
    }

    let raw_path = match validate_raw_path(path) {
        Ok(p) => p,
        Err(message) => return LocalOpResponse::Error { message },
    };
    let Some(parent) = raw_path.parent() else {
        return LocalOpResponse::Error {
            message: "error: parent directory does not exist".into(),
        };
    };
    if !parent.exists() {
        return LocalOpResponse::Error {
            message: "error: parent directory does not exist".into(),
        };
    }
    let canonical_parent = match std::fs::canonicalize(parent) {
        Ok(p) => p,
        Err(e) => return map_io_error(parent, e),
    };
    if !canonical_parent.is_dir() {
        return LocalOpResponse::Error {
            message: "error: parent directory does not exist".into(),
        };
    }
    let Some(file_name) = raw_path.file_name() else {
        return LocalOpResponse::Error {
            message: "error: invalid file name".into(),
        };
    };

    let candidate_target = canonical_parent.join(file_name);
    let mut existing_perms = None;

    let write_target = match std::fs::symlink_metadata(&candidate_target) {
        Ok(meta) => {
            if meta.is_dir() {
                return LocalOpResponse::Error {
                    message: "error: target path is a directory".into(),
                };
            }
            let canonical_target = match std::fs::canonicalize(&candidate_target) {
                Ok(p) => p,
                Err(e) => return map_io_error(&candidate_target, e),
            };
            if !store.check_write(preset_id, &canonical_target) {
                return needs_grant(store, preset_id, "folder_write", &canonical_parent);
            }
            if meta.permissions().readonly() {
                return LocalOpResponse::Error {
                    message: "error: target file is read-only".into(),
                };
            }
            existing_perms = Some(meta.permissions());
            canonical_target
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            if !store.check_write(preset_id, &candidate_target) {
                return needs_grant(store, preset_id, "folder_write", &canonical_parent);
            }
            candidate_target
        }
        Err(e) => return map_io_error(&candidate_target, e),
    };

    let target_parent = write_target.parent().unwrap_or(&canonical_parent);
    if let Err(resp) = atomic_write(
        target_parent,
        &write_target,
        content.as_bytes(),
        existing_perms,
    ) {
        return resp;
    }

    LocalOpResponse::Ok {
        text: format!("wrote {} bytes", content.len()),
        images: None,
    }
}

fn atomic_write(
    parent_dir: &Path,
    target: &Path,
    bytes: &[u8],
    perms: Option<std::fs::Permissions>,
) -> Result<(), LocalOpResponse> {
    let mut tmp = NamedTempFile::new_in(parent_dir).map_err(|e| map_io_error(target, e))?;
    tmp.write_all(bytes).map_err(|e| map_io_error(target, e))?;
    tmp.flush().map_err(|e| map_io_error(target, e))?;
    if let Some(p) = perms {
        tmp.as_file()
            .set_permissions(p)
            .map_err(|e| map_io_error(target, e))?;
    }
    tmp.persist(target)
        .map_err(|e| map_io_error(target, e.error))?;
    Ok(())
}

pub fn edit_file(
    store: &LocalAccessStore,
    preset_id: &str,
    path: &str,
    old_string: &str,
    new_string: &str,
) -> LocalOpResponse {
    if old_string.is_empty() {
        return LocalOpResponse::Error {
            message: "error: old_string must not be empty".into(),
        };
    }
    if old_string.len() + new_string.len() > TEXT_CAP_BYTES {
        return LocalOpResponse::Error {
            message: "error: edit strings exceed 32 KiB limit".into(),
        };
    }

    let canonical = match canonicalize_existing(path) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    if !store.check_write(preset_id, &canonical) {
        return needs_grant(store, preset_id, "folder_write", &canonical);
    }

    let meta = match std::fs::symlink_metadata(&canonical) {
        Ok(m) => m,
        Err(e) => return map_io_error(&canonical, e),
    };
    if meta.is_dir() {
        return LocalOpResponse::Error {
            message: "error: target path is a directory".into(),
        };
    }
    if meta.file_type().is_symlink() {
        return LocalOpResponse::Error {
            message: "error: refused to follow symlink".into(),
        };
    }
    if meta.permissions().readonly() {
        return LocalOpResponse::Error {
            message: "error: target file is read-only".into(),
        };
    }
    if meta.len() > MAX_EDIT_FILE_BYTES {
        return LocalOpResponse::Error {
            message: "error: file exceeds 1 MiB limit".into(),
        };
    }

    let bytes = match std::fs::read(&canonical) {
        Ok(b) => b,
        Err(e) => return map_io_error(&canonical, e),
    };
    let Ok(text) = std::str::from_utf8(&bytes) else {
        return LocalOpResponse::Error {
            message: "error: unsupported file type".into(),
        };
    };
    if text.contains('\0') {
        return LocalOpResponse::Error {
            message: "error: unsupported file type".into(),
        };
    }

    let count = text.matches(old_string).count();
    if count == 0 {
        return LocalOpResponse::Error {
            message: "error: old_string not found".into(),
        };
    }
    if count > 1 {
        return LocalOpResponse::Error {
            message: format!("error: old_string matched {count} times; provide more context"),
        };
    }

    let updated = text.replacen(old_string, new_string, 1);
    let parent = canonical.parent().unwrap_or(&canonical);
    if let Err(resp) = atomic_write(
        parent,
        &canonical,
        updated.as_bytes(),
        Some(meta.permissions()),
    ) {
        return resp;
    }

    LocalOpResponse::Ok {
        text: format!("edited {}", display_path(&canonical)),
        images: None,
    }
}

pub fn search_files(
    store: &LocalAccessStore,
    preset_id: &str,
    path: &str,
    query: &str,
    regex: Option<bool>,
) -> LocalOpResponse {
    if query.is_empty() {
        return LocalOpResponse::Error {
            message: "error: query must not be empty".into(),
        };
    }
    let canonical = match canonicalize_existing(path) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    if !store.check_read(preset_id, &canonical) {
        return needs_grant(store, preset_id, "folder_read", &canonical);
    }

    let compiled_regex = if regex.unwrap_or(false) {
        match Regex::new(query) {
            Ok(r) => Some(r),
            Err(_) => {
                return LocalOpResponse::Error {
                    message: "error: invalid regex".into(),
                };
            }
        }
    } else {
        None
    };

    let mut stack: Vec<PathBuf> = vec![canonical.clone()];
    let mut out = String::new();
    let mut hits = 0usize;
    let mut scanned_files = 0usize;
    let mut truncated = false;

    while let Some(dir) = stack.pop() {
        let entries = match std::fs::read_dir(&dir) {
            Ok(rd) => rd,
            Err(_) => continue,
        };
        let mut children: Vec<(PathBuf, bool)> = Vec::new();
        for entry_res in entries {
            let Ok(entry) = entry_res else { continue };
            let Ok(ft) = entry.file_type() else { continue };
            if ft.is_symlink() {
                continue;
            }
            let name = entry.file_name();
            let name_str = name.to_string_lossy();
            if ft.is_dir() && matches!(name_str.as_ref(), ".git" | "node_modules" | "target") {
                continue;
            }
            children.push((entry.path(), ft.is_dir()));
        }
        children.sort_by(|a, b| a.0.cmp(&b.0));

        // Push in reverse so pop() visits in sorted order.
        for (child_path, is_dir) in children.into_iter().rev() {
            if is_dir {
                stack.push(child_path);
                continue;
            }

            if scanned_files >= MAX_SEARCH_FILES {
                truncated = true;
                break;
            }
            scanned_files += 1;

            let rel = child_path
                .strip_prefix(&canonical)
                .unwrap_or(&child_path)
                .to_string_lossy()
                .replace('\\', "/");
            let quoted_rel = serde_json::to_string(&rel).unwrap_or_else(|_| format!("\"{rel}\""));

            let file_name_match = child_path
                .file_name()
                .map(|n| n.to_string_lossy())
                .is_some_and(|n| match_text(&n, query, compiled_regex.as_ref()));

            if file_name_match {
                let hit_line = format!("F\t{quoted_rel}\n");
                if !push_hit(&mut out, &mut hits, &hit_line) {
                    truncated = true;
                    break;
                }
            }

            let Ok(meta) = std::fs::symlink_metadata(&child_path) else {
                continue;
            };
            if meta.len() > MAX_EDIT_FILE_BYTES {
                continue;
            }
            let Ok(bytes) = std::fs::read(&child_path) else {
                continue;
            };
            let Ok(content) = std::str::from_utf8(&bytes) else {
                continue;
            };
            if content.contains('\0') {
                continue;
            }

            for (idx, line) in content.lines().enumerate() {
                if match_text(line, query, compiled_regex.as_ref()) {
                    let preview: String = line.chars().take(MAX_LINE_PREVIEW_CHARS).collect();
                    let line_no = idx + 1;
                    let hit_line = format!("L\t{quoted_rel}\t{line_no}\t{preview}\n");
                    if !push_hit(&mut out, &mut hits, &hit_line) {
                        truncated = true;
                        break;
                    }
                }
            }
            if truncated {
                break;
            }
        }
        if truncated {
            break;
        }
    }

    if hits == 0 {
        let text = if truncated {
            format!("No matches in first {MAX_SEARCH_FILES} scanned files (search truncated).")
        } else {
            "No matches.".into()
        };
        return LocalOpResponse::Ok { text, images: None };
    }

    if truncated {
        out.push_str("[results truncated; refine your query]");
    } else if out.ends_with('\n') {
        out.pop();
    }

    LocalOpResponse::Ok {
        text: out,
        images: None,
    }
}

fn match_text(haystack: &str, query: &str, compiled_regex: Option<&Regex>) -> bool {
    match compiled_regex {
        Some(re) => re.is_match(haystack),
        None => haystack.contains(query),
    }
}

fn push_hit(out: &mut String, hits: &mut usize, line: &str) -> bool {
    if *hits >= MAX_SEARCH_HITS || out.len() + line.len() > TEXT_CAP_BYTES {
        return false;
    }
    out.push_str(line);
    *hits += 1;
    true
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
        match r {
            LocalOpResponse::NeedsGrant {
                kind,
                folder_path,
                display_path,
                request_token,
            } => {
                assert_eq!(kind, "folder_read");
                assert_eq!(folder_path, canonical_dir.to_string_lossy());
                assert_eq!(display_path, canonical_dir.to_string_lossy());
                assert!(request_token.starts_with("req-"));
            }
            other => panic!("expected folder_read NeedsGrant, got {other:?}"),
        }

        let w = write_file(&store, "p1", &file.to_string_lossy(), "new");
        match w {
            LocalOpResponse::NeedsGrant {
                kind,
                folder_path,
                display_path,
                request_token,
            } => {
                assert_eq!(kind, "folder_write");
                assert_eq!(folder_path, canonical_dir.to_string_lossy());
                assert_eq!(display_path, canonical_dir.to_string_lossy());
                assert!(request_token.starts_with("req-"));
            }
            other => panic!("expected folder_write NeedsGrant, got {other:?}"),
        }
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
            .grant_folder("p1", &dir.path().to_string_lossy(), GrantScope::ReadWrite)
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
            .grant_folder("p1", &dir.path().to_string_lossy(), GrantScope::ReadWrite)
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
            edit_file(
                &store,
                "p1",
                &file.to_string_lossy(),
                "let a = 1;",
                "let a = 42;"
            ),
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
