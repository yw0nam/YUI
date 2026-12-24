//! File-system operations (`read_file`, `write_file`, `edit_file`, `search_files`) anchored to a `cap_std::fs::Dir`.

use super::path_guard::{display_path, map_io_error};
use super::store::LocalAccessRequest;
use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use cap_fs_ext::{DirExt, FollowSymlinks, OpenOptionsFollowExt};
use cap_std::fs::{Dir, Metadata, OpenOptions, Permissions};
use regex::Regex;
use serde::Serialize;
use std::collections::VecDeque;
use std::ffi::OsStr;
use std::io::{BufRead, BufReader, Cursor, ErrorKind, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

const TEXT_CAP_BYTES: usize = 32 * 1024;
const MAX_LINE_READ_BYTES: u64 = (TEXT_CAP_BYTES + 1024) as u64;
const MAX_EDIT_SOURCE_BYTES: u64 = 1024 * 1024;
const DEFAULT_TEXT_LIMIT: usize = 200;
const MAX_TEXT_LIMIT: usize = 1000;
const MAX_DIR_LIMIT: usize = 200;
const MAX_IMAGE_BYTES: u64 = 2 * 1024 * 1024;
const MAX_IMAGE_PIXELS: u64 = 16_000_000;
const MAX_SEARCH_FILE_BYTES: u64 = 1024 * 1024;
const MAX_SEARCH_HITS: usize = 100;
const MAX_SEARCH_FILES: usize = 5_000;
const MAX_LINE_PREVIEW_CHARS: usize = 200;
const HIDDEN_LEFT_OUT: &str = " Hidden folders were left out; search one by giving it as path.";

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum LocalOpResponse {
    Ok {
        text: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        images: Option<Vec<String>>,
    },
    NeedsAccess {
        request: LocalAccessRequest,
    },
    OsPermissionDenied {
        path: String,
    },
    Error {
        message: String,
    },
}

fn is_symlink_escape(err: &std::io::Error) -> bool {
    err.kind() == std::io::ErrorKind::PermissionDenied
}

#[cfg(unix)]
fn is_symlink_refusal(error: &std::io::Error) -> bool {
    error.raw_os_error() == Some(nix::libc::ELOOP)
}

#[cfg(windows)]
fn is_symlink_refusal(error: &std::io::Error) -> bool {
    error.raw_os_error() == Some(windows::Win32::Foundation::ERROR_STOPPED_ON_SYMLINK.0 as i32)
}

/// Refuses a write or edit target that is a symlink, not a regular file, or read-only.
pub fn target_refusal(meta: &Metadata) -> Option<LocalOpResponse> {
    if meta.file_type().is_symlink() {
        Some(LocalOpResponse::Error {
            message: "error: refused to follow symlink".into(),
        })
    } else if !meta.is_file() {
        Some(LocalOpResponse::Error {
            message: "error: not a regular file".into(),
        })
    } else if meta.permissions().readonly() {
        Some(LocalOpResponse::Error {
            message: "error: file is read-only".into(),
        })
    } else {
        None
    }
}

/// Opens a regular file entry without following a symlink, returning it with its length.
pub fn open_regular(
    dir: &Dir,
    name: &OsStr,
    display_target: &Path,
) -> Result<(std::fs::File, u64), Box<LocalOpResponse>> {
    let meta = dir
        .symlink_metadata(name)
        .map_err(|e| Box::new(map_io_error(display_target, e)))?;
    if meta.file_type().is_symlink() {
        return Err(Box::new(LocalOpResponse::Error {
            message: "error: refused to follow symlink".into(),
        }));
    }
    if !meta.is_file() {
        return Err(Box::new(LocalOpResponse::Error {
            message: "error: unsupported file type".into(),
        }));
    }
    let mut options = OpenOptions::new();
    options.read(true).follow(FollowSymlinks::No);
    let file = match dir.open_with(name, &options) {
        Ok(file) => file,
        Err(e) if is_symlink_refusal(&e) => {
            return Err(Box::new(LocalOpResponse::Error {
                message: "error: refused to follow symlink".into(),
            }))
        }
        Err(e) => return Err(Box::new(map_io_error(display_target, e))),
    };
    let opened = match file.metadata() {
        Ok(meta) if meta.is_file() => meta,
        Ok(_) => {
            return Err(Box::new(LocalOpResponse::Error {
                message: "error: unsupported file type".into(),
            }))
        }
        Err(e) => return Err(Box::new(map_io_error(display_target, e))),
    };
    Ok((file.into_std(), opened.len()))
}

pub fn read_file(
    root: &Dir,
    rel: &Path,
    display_target: &Path,
    offset: Option<usize>,
    limit: Option<usize>,
) -> LocalOpResponse {
    if rel.as_os_str().is_empty() {
        return read_directory(root, display_target, offset, limit);
    }

    let sym_meta = match root.symlink_metadata(rel) {
        Ok(m) => m,
        Err(e) => return map_io_error(display_target, e),
    };
    let meta = if sym_meta.file_type().is_symlink() {
        match root.metadata(rel) {
            Ok(m) => m,
            Err(e) if is_symlink_escape(&e) => {
                return LocalOpResponse::Error {
                    message: "error: refused to follow symlink".into(),
                };
            }
            Err(e) => return map_io_error(display_target, e),
        }
    } else {
        sym_meta
    };

    if meta.is_dir() {
        let sub = match root.open_dir(rel) {
            Ok(d) => d,
            Err(e) => return map_io_error(display_target, e),
        };
        return read_directory(&sub, display_target, offset, limit);
    }
    if !meta.is_file() {
        return LocalOpResponse::Error {
            message: "error: unsupported file type".into(),
        };
    }
    let file = match root.open(rel) {
        Ok(file) => file,
        Err(e) => return map_io_error(display_target, e),
    };
    read_opened_file(file.into_std(), display_target, meta.len(), offset, limit)
}

fn read_directory(
    dir: &Dir,
    display_dir: &Path,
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

    let read_dir = match dir.entries() {
        Ok(rd) => rd,
        Err(e) => return map_io_error(display_dir, e),
    };

    let mut entries: Vec<(String, &'static str)> = Vec::new();
    for entry_res in read_dir {
        let entry = match entry_res {
            Ok(e) => e,
            Err(e) => return map_io_error(display_dir, e),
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
        let suffix_reserve = format!(
            "[truncated; use offset={} to continue ({} remaining)]",
            offset + shown + 1,
            total - (start + shown)
        )
        .len();
        if out.len() + line.len() + suffix_reserve > TEXT_CAP_BYTES {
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

pub fn read_opened_file(
    mut file: std::fs::File,
    display_target: &Path,
    file_len: u64,
    offset: Option<usize>,
    limit: Option<usize>,
) -> LocalOpResponse {
    let mut header = [0u8; 8];
    let n = match file.read(&mut header) {
        Ok(n) => n,
        Err(e) => return map_io_error(display_target, e),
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
            return map_io_error(display_target, e);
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

    if let Err(e) = file.seek(SeekFrom::Start(0)) {
        return map_io_error(display_target, e);
    }
    let mut reader = BufReader::new(file);
    let mut raw_buf = Vec::new();
    let mut line_no = 0usize;
    let mut out = String::new();
    let mut truncated = false;
    let mut shown = 0usize;

    loop {
        raw_buf.clear();
        let n = match (&mut reader)
            .take(MAX_LINE_READ_BYTES)
            .read_until(b'\n', &mut raw_buf)
        {
            Ok(n) => n,
            Err(e) => return map_io_error(display_target, e),
        };
        if n == 0 {
            break;
        }
        let hit_cap = raw_buf.len() as u64 == MAX_LINE_READ_BYTES && !raw_buf.ends_with(b"\n");
        if raw_buf.contains(&0) {
            return LocalOpResponse::Error {
                message: "error: unsupported file type".into(),
            };
        }
        let line_str = match std::str::from_utf8(&raw_buf) {
            Ok(s) => s,
            Err(e) if hit_cap && e.error_len().is_none() => {
                std::str::from_utf8(&raw_buf[..e.valid_up_to()]).unwrap_or("")
            }
            Err(_) => {
                return LocalOpResponse::Error {
                    message: "error: unsupported file type".into(),
                };
            }
        };

        line_no += 1;
        if line_no < offset {
            if hit_cap {
                if let Err(e) = reader.skip_until(b'\n') {
                    return map_io_error(display_target, e);
                }
            }
            continue;
        }
        if shown >= limit {
            truncated = true;
            break;
        }

        let trimmed = line_str.trim_end_matches(['\r', '\n']);
        let formatted = format!("{line_no}\t{trimmed}\n");
        let next_if_kept = offset + shown + 1;
        let suffix_reserve = format!("[truncated; use offset={next_if_kept} to continue]").len();

        if shown == 0 && formatted.len() + suffix_reserve > TEXT_CAP_BYTES {
            let line_prefix = format!("{line_no}\t");
            let cut_marker = "\n[line cut at 32 KiB]\n";
            let max_text = TEXT_CAP_BYTES
                .saturating_sub(line_prefix.len() + cut_marker.len() + suffix_reserve);
            let mut end = max_text.min(trimmed.len());
            while !trimmed.is_char_boundary(end) {
                end -= 1;
            }
            out.push_str(&line_prefix);
            out.push_str(&trimmed[..end]);
            out.push_str(cut_marker);
            shown = 1;
            truncated = true;
            break;
        }

        if out.len() + formatted.len() + suffix_reserve > TEXT_CAP_BYTES {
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

/// Refuses write content over the 32 KiB per-call cap.
pub fn content_refusal(content: &str) -> Option<LocalOpResponse> {
    if content.len() > TEXT_CAP_BYTES {
        return Some(LocalOpResponse::Error {
            message: "error: content is larger than 32 KiB".into(),
        });
    }
    None
}

/// Refuses edit strings over the 32 KiB per-call cap.
pub fn edit_strings_refusal(old_string: &str, new_string: &str) -> Option<LocalOpResponse> {
    if old_string.len() + new_string.len() > TEXT_CAP_BYTES {
        return Some(LocalOpResponse::Error {
            message: "error: edit strings are larger than 32 KiB".into(),
        });
    }
    None
}

/// Writes UTF-8 content to `rel`, replacing an existing regular file atomically. Missing folders of
/// `rel` are created inside `root`.
pub fn write_file(root: &Dir, rel: &Path, display_target: &Path, content: &str) -> LocalOpResponse {
    if let Some(resp) = content_refusal(content) {
        return resp;
    }
    let Some(leaf) = rel.file_name() else {
        return LocalOpResponse::Error {
            message: "error: not a regular file".into(),
        };
    };
    if let Some(folder) = rel.parent().filter(|p| !p.as_os_str().is_empty()) {
        if let Err(e) = root.create_dir_all(folder) {
            return map_io_error(display_target, e);
        }
    }
    let parent = match open_parent(root, rel, display_target) {
        Ok(parent) => parent,
        Err(resp) => return *resp,
    };
    let permissions = match parent.symlink_metadata(leaf) {
        Ok(meta) => match target_refusal(&meta) {
            Some(resp) => return resp,
            None => Some(meta.permissions()),
        },
        Err(e) if e.kind() == ErrorKind::NotFound => None,
        Err(e) => return map_io_error(display_target, e),
    };
    if let Err(e) = atomic_replace(&parent, leaf, content.as_bytes(), permissions) {
        return map_io_error(display_target, e);
    }
    LocalOpResponse::Ok {
        text: format!(
            "wrote {} bytes to {}",
            content.len(),
            display_path(display_target)
        ),
        images: None,
    }
}

/// Replaces one exact occurrence of `old_string` in `rel` through the same atomic commit.
pub fn edit_file(
    root: &Dir,
    rel: &Path,
    display_target: &Path,
    old_string: &str,
    new_string: &str,
) -> LocalOpResponse {
    if old_string.is_empty() {
        return LocalOpResponse::Error {
            message: "error: old_string must not be empty".into(),
        };
    }
    if let Some(resp) = edit_strings_refusal(old_string, new_string) {
        return resp;
    }
    let Some(leaf) = rel.file_name() else {
        return LocalOpResponse::Error {
            message: "error: not a regular file".into(),
        };
    };
    let parent = match open_parent(root, rel, display_target) {
        Ok(parent) => parent,
        Err(resp) => return *resp,
    };
    let (file, len) = match open_regular(&parent, leaf, display_target) {
        Ok(opened) => opened,
        Err(resp) => return *resp,
    };
    if len > MAX_EDIT_SOURCE_BYTES {
        return LocalOpResponse::Error {
            message: "error: file is larger than 1 MiB".into(),
        };
    }
    let permissions = match file.metadata() {
        Ok(meta) => Permissions::from_std(meta.permissions()),
        Err(e) => return map_io_error(display_target, e),
    };
    let mut bytes = Vec::with_capacity(len as usize);
    if let Err(e) = file.take(MAX_EDIT_SOURCE_BYTES + 1).read_to_end(&mut bytes) {
        return map_io_error(display_target, e);
    }
    if bytes.len() as u64 > MAX_EDIT_SOURCE_BYTES {
        return LocalOpResponse::Error {
            message: "error: file is larger than 1 MiB".into(),
        };
    }
    let Ok(text) = std::str::from_utf8(&bytes) else {
        return LocalOpResponse::Error {
            message: "error: unsupported file type".into(),
        };
    };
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
    if let Err(e) = atomic_replace(&parent, leaf, updated.as_bytes(), Some(permissions)) {
        return map_io_error(display_target, e);
    }
    LocalOpResponse::Ok {
        text: format!("edited {}", display_path(display_target)),
        images: None,
    }
}

/// Opens the granted folder that holds `rel`; a leaf directly in the root opens the root.
fn open_parent(root: &Dir, rel: &Path, display_target: &Path) -> Result<Dir, Box<LocalOpResponse>> {
    let parent = match rel.parent() {
        Some(parent) if !parent.as_os_str().is_empty() => parent,
        _ => Path::new("."),
    };
    root.open_dir(parent)
        .map_err(|e| Box::new(map_io_error(display_target, e)))
}

/// Writes `bytes` to a same-directory temporary file and renames it over `leaf`.
fn atomic_replace(
    parent: &Dir,
    leaf: &OsStr,
    bytes: &[u8],
    permissions: Option<Permissions>,
) -> std::io::Result<()> {
    let mut temp = cap_tempfile::TempFile::new(parent)?;
    temp.write_all(bytes)?;
    temp.as_file().sync_all()?;
    if let Some(permissions) = permissions {
        temp.as_file().set_permissions(permissions)?;
    }
    temp.replace(leaf)
}

/// Whether the system hides this folder whatever its name: `~/Library` on macOS, `AppData` on Windows.
fn is_flagged_hidden(dir: &Dir) -> bool {
    let Ok(meta) = dir
        .try_clone()
        .and_then(|dir| dir.into_std_file().metadata())
    else {
        return false;
    };
    #[cfg(target_os = "macos")]
    let hidden = std::os::macos::fs::MetadataExt::st_flags(&meta) & nix::libc::UF_HIDDEN != 0;
    // FILE_ATTRIBUTE_HIDDEN
    #[cfg(windows)]
    let hidden = std::os::windows::fs::MetadataExt::file_attributes(&meta) & 0x2 != 0;
    #[cfg(not(any(target_os = "macos", windows)))]
    let hidden = {
        let _ = meta;
        false
    };
    hidden
}

pub fn search_files(
    root: &Dir,
    rel: &Path,
    display_root: &Path,
    query: &str,
    regex: Option<bool>,
) -> LocalOpResponse {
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

    let start_dir = if rel.as_os_str().is_empty() {
        root.open_dir(".")
    } else {
        let is_symlink = root
            .symlink_metadata(rel)
            .map(|m| m.file_type().is_symlink())
            .unwrap_or(false);
        match root.open_dir(rel) {
            Ok(d) => Ok(d),
            Err(e) if is_symlink && is_symlink_escape(&e) => {
                return LocalOpResponse::Error {
                    message: "error: refused to follow symlink".into(),
                };
            }
            Err(e) => Err(e),
        }
    };
    let start_dir = match start_dir {
        Ok(d) => d,
        Err(e) => return map_io_error(display_root, e),
    };

    // Paths, not an open folder per waiting child: an app started from Finder may hold 256 files open.
    let mut queue = VecDeque::from([PathBuf::new()]);
    let mut left_hidden_out = false;
    let mut out = String::new();
    let mut hits = 0usize;
    let mut scanned_files = 0usize;
    let mut truncated = false;

    while let Some(rel_dir) = queue.pop_front() {
        let is_root = rel_dir.as_os_str().is_empty();
        let opened = if is_root {
            start_dir.try_clone()
        } else {
            start_dir.open_dir_nofollow(&rel_dir)
        };
        let (dir, entries) = match opened.and_then(|dir| dir.entries().map(|found| (dir, found))) {
            Ok(opened) => opened,
            Err(e) if is_root => return map_io_error(display_root, e),
            Err(_) => continue,
        };
        if !is_root && is_flagged_hidden(&dir) {
            left_hidden_out = true;
            continue;
        }
        let mut children: Vec<(std::ffi::OsString, String, bool)> = Vec::new();
        for entry_res in entries {
            let Ok(entry) = entry_res else { continue };
            let Ok(ft) = entry.file_type() else { continue };
            if ft.is_symlink() || (!ft.is_dir() && !ft.is_file()) {
                continue;
            }
            let name_os = entry.file_name();
            let name_str = name_os.to_string_lossy().into_owned();
            if ft.is_dir() && matches!(name_str.as_str(), "node_modules" | "target") {
                continue;
            }
            if ft.is_dir() && name_str.starts_with('.') {
                left_hidden_out = true;
                continue;
            }
            children.push((name_os, name_str, ft.is_dir()));
        }
        children.sort_by(|a, b| a.1.cmp(&b.1));

        for (name_os, name_str, is_dir) in children {
            let child_rel = rel_dir.join(&name_os);
            if is_dir {
                queue.push_back(child_rel);
                continue;
            }

            if scanned_files >= MAX_SEARCH_FILES {
                truncated = true;
                break;
            }
            scanned_files += 1;

            let rel_str = child_rel.to_string_lossy().replace('\\', "/");
            let quoted_rel =
                serde_json::to_string(&rel_str).unwrap_or_else(|_| format!("\"{rel_str}\""));

            if match_text(&name_str, query, compiled_regex.as_ref()) {
                let hit_line = format!("F\t{quoted_rel}\n");
                if !push_hit(&mut out, &mut hits, &hit_line) {
                    truncated = true;
                    break;
                }
            }

            let Ok(meta) = dir.symlink_metadata(&name_os) else {
                continue;
            };
            if !meta.is_file() || meta.len() > MAX_SEARCH_FILE_BYTES {
                continue;
            }
            let Ok(mut file) = dir.open(&name_os) else {
                continue;
            };
            let mut bytes = Vec::with_capacity(meta.len() as usize);
            if file.read_to_end(&mut bytes).is_err() {
                continue;
            }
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
        let mut text = if truncated {
            format!("No matches in first {MAX_SEARCH_FILES} scanned files (search truncated).")
        } else {
            "No matches.".into()
        };
        if left_hidden_out {
            text.push_str(HIDDEN_LEFT_OUT);
        }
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
