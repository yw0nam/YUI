//! Serves a skill's `SKILL.md` or a sibling `.md` file, with sibling links rewritten to `help()`.

use super::manifest::{split_frontmatter, Skill};
use pulldown_cmark::{Event, LinkType, Options, Parser, Tag};
use std::fs::Metadata;
use std::io::{ErrorKind, Read};
use std::ops::Range;
use std::path::{Path, PathBuf};

const MAX_BYTES: u64 = 256 * 1024;

enum Refusal {
    Invalid,
    Unknown,
}

/// The skill named exactly `topic`, else the longest whose name and `/` start it, with the rest.
pub fn resolve<'s, 't>(
    skills: &[&'s Skill],
    topic: &'t str,
) -> Option<(&'s Skill, Option<&'t str>)> {
    if let Some(skill) = skills.iter().find(|s| s.name == topic) {
        return Some((skill, None));
    }
    skills
        .iter()
        .filter_map(|s| {
            let rel = topic.strip_prefix(s.name.as_str())?.strip_prefix('/')?;
            Some((*s, Some(rel)))
        })
        .max_by_key(|(s, _)| s.name.len())
}

/// The text after the frontmatter of the skill's `SKILL.md`, or of its sibling `rel`.
pub fn serve(skill: &Skill, rel: Option<&str>) -> Result<String, String> {
    let text = match rel {
        None => std::fs::read_to_string(&skill.path)
            .map_err(|e| format!("{}: {e}", skill.path.display()))?,
        Some(rel) => read_sibling(skill, rel)?,
    };
    // `rel` passed `sibling`, so its only separator is `/`.
    let folder = rel
        .and_then(|r| r.rsplit_once('/'))
        .map(|(folder, _)| folder);
    let help = |target: &str| {
        let resolved = folder.map_or_else(|| target.to_string(), |f| format!("{f}/{target}"));
        sibling(skill, &resolved).ok()?;
        let topic = serde_json::Value::from(format!("plugin:{}/{resolved}", skill.name));
        Some(format!("help({topic})"))
    };
    Ok(rewrite_links(&split_frontmatter(&text).1, help))
}

fn read_sibling(skill: &Skill, rel: &str) -> Result<String, String> {
    let named = format!("{}/{rel}", skill.name);
    let invalid = || format!("invalid skill file: {named}");
    let path = sibling(skill, rel).map_err(|refusal| match refusal {
        Refusal::Invalid => invalid(),
        Refusal::Unknown => format!("unknown skill file: {named}"),
    })?;
    let mut bytes = Vec::new();
    std::fs::File::open(path)
        .and_then(|file| file.take(MAX_BYTES + 1).read_to_end(&mut bytes))
        .map_err(|e| format!("{named}: {e}"))?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err(invalid());
    }
    String::from_utf8(bytes).map_err(|_| invalid())
}

/// The path of `rel` when one or two `[A-Za-z0-9._-]` parts name a regular `.md` file ≤ 256 KiB.
fn sibling(skill: &Skill, rel: &str) -> Result<PathBuf, Refusal> {
    let parts: Vec<&str> = rel.split('/').collect();
    let plain = |part: &&str| {
        !matches!(*part, "" | "." | "..")
            && part
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
    };
    if parts.len() > 2 || !parts.iter().all(plain) || !rel.ends_with(".md") {
        return Err(Refusal::Invalid);
    }
    if let [folder, _] = parts[..] {
        if !metadata(&skill.path.with_file_name(folder))?.is_dir() {
            return Err(Refusal::Invalid);
        }
    }
    let path = skill.path.with_file_name(rel);
    let file = metadata(&path)?;
    if !file.is_file() || file.len() > MAX_BYTES {
        return Err(Refusal::Invalid);
    }
    Ok(path)
}

/// The entry's own metadata, so a symlink reads as a symlink.
fn metadata(path: &Path) -> Result<Metadata, Refusal> {
    std::fs::symlink_metadata(path).map_err(|e| match e.kind() {
        ErrorKind::NotFound => Refusal::Unknown,
        _ => Refusal::Invalid,
    })
}

/// Replaces the destination of each inline link without a title for which `help` answers a call.
fn rewrite_links(text: &str, help: impl Fn(&str) -> Option<String>) -> String {
    let mut out = String::with_capacity(text.len());
    let mut copied = 0;
    for (event, range) in Parser::new_ext(text, Options::empty()).into_offset_iter() {
        let Event::Start(Tag::Link {
            link_type: LinkType::Inline,
            dest_url,
            title,
            ..
        }) = event
        else {
            continue;
        };
        let Some(dest) = destination(&text[range.clone()], &dest_url).filter(|_| title.is_empty())
        else {
            continue;
        };
        if let Some(call) = help(&dest_url) {
            out.push_str(&text[copied..range.start + dest.start]);
            out.push_str(&call);
            copied = range.start + dest.end;
        }
    }
    out.push_str(&text[copied..]);
    out
}

/// Where `dest`, bare or in `<>`, sits in the source of an inline link without a title.
fn destination(source: &str, dest: &str) -> Option<Range<usize>> {
    let inner = source.strip_suffix(')')?.trim_end();
    let token = [format!("<{dest}>"), dest.to_string()]
        .into_iter()
        .find(|token| inner.ends_with(token.as_str()))?;
    let start = inner.len() - token.len();
    inner[..start]
        .trim_end()
        .ends_with('(')
        .then_some(start..inner.len())
}
