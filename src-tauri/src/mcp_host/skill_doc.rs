//! Serves a skill's `SKILL.md` or a sibling `.md` file, with links to its siblings rewritten to
//! `help()` calls.

use super::manifest::split_frontmatter;
use std::io::{ErrorKind, Read};
use std::path::{Component, Path, PathBuf};

const MAX_BYTES: u64 = 256 * 1024;

enum Refusal {
    Invalid,
    Unknown,
}

/// The text after the frontmatter of `skill_md`, or of the sibling `rel` beside it.
pub fn serve(skill: &str, skill_md: &Path, rel: Option<&str>) -> Result<String, String> {
    let dir = skill_md.parent().unwrap_or(Path::new(""));
    let text = match rel {
        None => {
            std::fs::read_to_string(skill_md).map_err(|e| format!("{}: {e}", skill_md.display()))?
        }
        Some(rel) => read_sibling(skill, dir, rel)?,
    };
    let base = rel.and_then(|r| r.rsplit_once('/')).map(|(base, _)| base);
    let help = |target: &str| {
        let resolved = base.map_or_else(|| target.to_string(), |b| format!("{b}/{target}"));
        locate(dir, Path::new(&resolved)).ok()?;
        let topic = serde_json::Value::from(format!("plugin:{skill}/{resolved}"));
        Some(format!("help({topic})"))
    };
    Ok(rewrite_links(&split_frontmatter(&text).1, help))
}

fn read_sibling(skill: &str, dir: &Path, rel: &str) -> Result<String, String> {
    let invalid = || format!("invalid skill file: {rel}");
    let failed = |e: std::io::Error| format!("{skill}/{rel}: {e}");
    let path = locate(dir, Path::new(rel)).map_err(|refusal| match refusal {
        Refusal::Invalid => invalid(),
        Refusal::Unknown => format!("unknown skill file: {skill}/{rel}"),
    })?;
    let file = std::fs::File::open(path).map_err(failed)?;
    if !file.metadata().map_err(failed)?.is_file() {
        return Err(invalid());
    }
    let mut bytes = Vec::new();
    file.take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(failed)?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err(invalid());
    }
    String::from_utf8(bytes).map_err(|_| invalid())
}

/// `dir/rel` when `rel` is one or two plain components ending in `.md`, with a real folder
/// between and a regular file at the end, neither a symlink.
fn locate(dir: &Path, rel: &Path) -> Result<PathBuf, Refusal> {
    let parts: Vec<Component> = rel.components().collect();
    let plain = parts.iter().all(|c| matches!(c, Component::Normal(_)));
    if !plain || parts.len() > 2 || rel.extension() != Some("md".as_ref()) {
        return Err(Refusal::Invalid);
    }
    let mut path = dir.to_path_buf();
    for (i, part) in parts.iter().enumerate() {
        path.push(part);
        let meta = std::fs::symlink_metadata(&path).map_err(|e| match e.kind() {
            ErrorKind::NotFound => Refusal::Unknown,
            _ => Refusal::Invalid,
        })?;
        let fits = if i + 1 == parts.len() {
            meta.is_file()
        } else {
            meta.is_dir()
        };
        if !fits {
            return Err(Refusal::Invalid);
        }
    }
    Ok(path)
}

/// Replaces the target of each inline link outside code for which `help` answers a new one.
fn rewrite_links(text: &str, help: impl Fn(&str) -> Option<String>) -> String {
    let mut out = String::with_capacity(text.len());
    let mut prose = String::new();
    let mut fence: Option<(char, usize)> = None;
    for line in text.split_inclusive('\n') {
        let run = fence_run(line);
        match fence {
            Some((c, n)) => {
                out.push_str(line);
                if run.is_some_and(|(rc, rn, rest)| rc == c && rn >= n && rest.trim().is_empty()) {
                    fence = None;
                }
            }
            None if run.is_some() => {
                rewrite_inline(&prose, &help, &mut out);
                prose.clear();
                out.push_str(line);
                fence = run.map(|(c, n, _)| (c, n));
            }
            None => prose.push_str(line),
        }
    }
    rewrite_inline(&prose, &help, &mut out);
    out
}

/// The fence character, its run length and the rest, for a line opening or closing a fence.
fn fence_run(line: &str) -> Option<(char, usize, &str)> {
    let rest = line.trim_start_matches(' ');
    if line.len() - rest.len() > 3 {
        return None;
    }
    let c = rest.chars().next().filter(|c| *c == '`' || *c == '~')?;
    let n = rest.len() - rest.trim_start_matches(c).len();
    (n >= 3).then(|| (c, n, &rest[n..]))
}

fn rewrite_inline(text: &str, help: &impl Fn(&str) -> Option<String>, out: &mut String) {
    let mut rest = text;
    while let Some(i) = rest.find(['`', '[']) {
        out.push_str(&rest[..i]);
        rest = &rest[i..];
        let skip = if rest.starts_with('`') {
            let n = rest.len() - rest.trim_start_matches('`').len();
            closing_run(&rest[n..], n).map_or(n, |end| n + end + n)
        } else if let Some((label, target, len)) = link(rest).filter(|_| !out.ends_with('!')) {
            match help(target) {
                Some(call) => {
                    out.push_str(&format!("[{label}]({call})"));
                    rest = &rest[len..];
                    continue;
                }
                None => len,
            }
        } else {
            1
        };
        out.push_str(&rest[..skip]);
        rest = &rest[skip..];
    }
    out.push_str(rest);
}

/// The offset of the next run of exactly `n` backticks in `text`.
fn closing_run(text: &str, n: usize) -> Option<usize> {
    let mut from = 0;
    while let Some(i) = text[from..].find('`') {
        let start = from + i;
        let len = text[start..].len() - text[start..].trim_start_matches('`').len();
        if len == n {
            return Some(start);
        }
        from = start + len;
    }
    None
}

/// The label, the target and the length of a `[label](target)` at the start of `text`.
fn link(text: &str) -> Option<(&str, &str, usize)> {
    let close = text[1..].find(['[', ']']).map(|i| i + 1)?;
    if !text[close..].starts_with("](") {
        return None;
    }
    let start = close + 2;
    // Stopping at `[` keeps every scan inside the text before the next link start.
    let end = start + text[start..].find(|c: char| c == ')' || c == '[' || c.is_whitespace())?;
    let target = &text[start..end];
    (text[end..].starts_with(')') && !target.is_empty()).then(|| (&text[1..close], target, end + 1))
}
