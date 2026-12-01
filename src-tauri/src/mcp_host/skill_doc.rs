//! Serves a skill's `SKILL.md` or a sibling `.md` file, with sibling links rewritten to `help()`.

use super::builtin_skill;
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

/// A skill's name, for the topic lookup.
pub trait Named {
    fn name(&self) -> &str;
}

impl Named for Skill {
    fn name(&self) -> &str {
        &self.name
    }
}

impl Named for builtin_skill::Skill {
    fn name(&self) -> &str {
        self.name
    }
}

/// A skill's documents: the folder it sits in, or the files YUI ships inside the app.
pub enum Source<'a> {
    Folder(&'a Skill),
    Builtin(&'a builtin_skill::Skill),
}

/// The skill named exactly `topic`, else the longest whose name and `/` start it, with the rest.
pub fn resolve<'s, 't, S: Named>(
    skills: &[&'s S],
    topic: &'t str,
) -> Option<(&'s S, Option<&'t str>)> {
    if let Some(skill) = skills.iter().find(|s| s.name() == topic) {
        return Some((skill, None));
    }
    skills
        .iter()
        .filter_map(|s| {
            let rel = topic.strip_prefix(s.name())?.strip_prefix('/')?;
            Some((*s, Some(rel)))
        })
        .max_by_key(|(s, _)| s.name().len())
}

/// The text after the frontmatter of the skill's `SKILL.md`, or of its sibling `rel`.
pub fn serve(source: Source<'_>, rel: Option<&str>) -> Result<String, String> {
    let text = source.read(rel)?;
    // `rel` passed the path rules, so its only separator is `/`.
    let folder = rel
        .and_then(|r| r.rsplit_once('/'))
        .map(|(folder, _)| folder);
    let help = |target: &str| {
        let resolved = folder.map_or_else(|| target.to_string(), |f| format!("{f}/{target}"));
        if !source.exists(&resolved) {
            return None;
        }
        let topic = serde_json::Value::from(format!("plugin:{}/{resolved}", source.name()));
        Some(format!("help({topic})"))
    };
    Ok(rewrite_links(&split_frontmatter(&text).1, help))
}

impl Source<'_> {
    /// The skill's name.
    fn name(&self) -> &str {
        match self {
            Self::Folder(skill) => &skill.name,
            Self::Builtin(skill) => skill.name,
        }
    }

    /// The skill's `SKILL.md`, or the document `rel` names.
    fn read(&self, rel: Option<&str>) -> Result<String, String> {
        match self {
            Self::Folder(skill) => match rel {
                None => std::fs::read_to_string(&skill.path)
                    .map_err(|e| format!("{}: {e}", skill.path.display())),
                Some(rel) => read_sibling(skill, rel),
            },
            Self::Builtin(skill) => read_builtin(skill, rel),
        }
    }

    /// Whether `rel` names one of the skill's documents under the path rules.
    fn exists(&self, rel: &str) -> bool {
        match self {
            Self::Folder(skill) => sibling(skill, rel).is_ok(),
            Self::Builtin(skill) => builtin_file(skill, rel).is_ok(),
        }
    }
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

/// A built-in skill's `SKILL.md`, or the document `rel` names.
fn read_builtin(skill: &builtin_skill::Skill, rel: Option<&str>) -> Result<String, String> {
    let Some(rel) = rel else {
        return skill
            .file(None)
            .map(str::to_string)
            .ok_or_else(|| format!("unknown skill file: {}", skill.name));
    };
    let named = format!("{}/{rel}", skill.name);
    builtin_file(skill, rel)
        .map(str::to_string)
        .map_err(|refusal| match refusal {
            Refusal::Invalid => format!("invalid skill file: {named}"),
            Refusal::Unknown => format!("unknown skill file: {named}"),
        })
}

/// The path of `rel` when one or two `[A-Za-z0-9._-]` parts name a regular `.md` file ≤ 256 KiB.
fn sibling(skill: &Skill, rel: &str) -> Result<PathBuf, Refusal> {
    let parts = parts(rel)?;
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

/// The text of a built-in document when `rel` names one under the path rules.
fn builtin_file(skill: &builtin_skill::Skill, rel: &str) -> Result<&'static str, Refusal> {
    let parts = parts(rel)?;
    if let [folder, _] = parts[..] {
        if !skill.holds_folder(folder) {
            return Err(Refusal::Invalid);
        }
    }
    let text = skill.file(Some(rel)).ok_or(Refusal::Unknown)?;
    if text.len() as u64 > MAX_BYTES {
        return Err(Refusal::Invalid);
    }
    Ok(text)
}

/// The parts of `rel` when one or two `[A-Za-z0-9._-]` parts name a `.md` file.
fn parts(rel: &str) -> Result<Vec<&str>, Refusal> {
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
    Ok(parts)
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
