//! The plugin an agent hands the host, and the limits it is checked against before any write.

use super::super::manifest::{skill_name, valid_id, ServerSpec};
use indexmap::IndexMap;
use serde::Deserialize;
use std::collections::BTreeMap;

const KIB: usize = 1024;
const MAX_NAME_BYTES: usize = 64;
const MAX_FILES: usize = 64;
const MAX_FILE_BYTES: usize = 256 * KIB;
const MAX_FILES_BYTES: usize = KIB * KIB;

/// What `yui.plugins.add` hands the host.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentSpec {
    pub name: String,
    pub description: String,
    #[serde(default)]
    pub mcp_servers: IndexMap<String, ServerSpec>,
    #[serde(default)]
    pub files: BTreeMap<String, String>,
    #[serde(default)]
    pub secrets: Vec<String>,
}

impl AgentSpec {
    /// `Err("invalid <field>: <why>")` for the first limit the spec breaks.
    pub fn check(&self) -> Result<(), String> {
        if !short_id(&self.name) {
            return Err(invalid(
                "name",
                "lowercase letters, digits and -, at most 64 bytes",
            ));
        }
        if !(1..=300).contains(&self.description.chars().count()) {
            return Err(invalid("description", "1 to 300 characters"));
        }
        check_servers(&self.mcp_servers)?;
        check_secret_names(&self.secrets)?;
        check_files(&self.files)
    }

    /// The declared secrets: a value given now, else the saved one; other names are dropped.
    pub fn secret_values(
        &self,
        given: &BTreeMap<String, String>,
        saved: Option<&BTreeMap<String, String>>,
    ) -> Result<BTreeMap<String, String>, String> {
        self.secrets
            .iter()
            .map(|name| {
                let value = given
                    .get(name)
                    .filter(|v| !v.is_empty())
                    .or_else(|| saved?.get(name))
                    .ok_or_else(|| invalid("secrets", format!("{name} has no value")))?;
                if value.len() > 4 * KIB {
                    return Err(invalid("secrets", format!("{name} is over 4 KiB")));
                }
                Ok((name.clone(), value.clone()))
            })
            .collect()
    }
}

fn invalid(field: &str, why: impl std::fmt::Display) -> String {
    format!("invalid {field}: {why}")
}

fn short_id(name: &str) -> bool {
    valid_id(name) && name.len() <= MAX_NAME_BYTES
}

fn check_servers(servers: &IndexMap<String, ServerSpec>) -> Result<(), String> {
    if !(1..=4).contains(&servers.len()) {
        return Err(invalid("mcpServers", "1 to 4 servers"));
    }
    for (name, server) in servers {
        let why = if !short_id(name) {
            "name uses lowercase letters, digits and -, at most 64 bytes"
        } else if !(1..=1024).contains(&server.command.chars().count()) {
            "command is 1 to 1024 characters"
        } else if server.args.len() > 32 || server.args.iter().any(|a| a.len() > 4 * KIB) {
            "at most 32 args of at most 4 KiB each"
        } else if server.env.len() > 32
            || server.env.iter().any(|(k, v)| k.len() + v.len() > 4 * KIB)
        {
            "at most 32 env entries of at most 4 KiB each"
        } else {
            continue;
        };
        return Err(invalid("mcpServers", format!("{name}: {why}")));
    }
    Ok(())
}

fn check_secret_names(names: &[String]) -> Result<(), String> {
    if names.len() > 16 {
        return Err(invalid("secrets", "at most 16 names"));
    }
    for (n, name) in names.iter().enumerate() {
        let shaped = name.len() <= MAX_NAME_BYTES
            && name.starts_with(|c: char| c.is_ascii_uppercase() || c == '_')
            && name
                .chars()
                .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_')
            && !name.eq_ignore_ascii_case("PATH");
        if !shaped {
            return Err(invalid(
                "secrets",
                format!(
                    "{name}: A-Z, 0-9 and _, not starting with a digit, at most 64 bytes, not PATH"
                ),
            ));
        }
        if names[..n].contains(name) {
            return Err(invalid("secrets", format!("{name}: declared twice")));
        }
    }
    Ok(())
}

fn check_files(files: &BTreeMap<String, String>) -> Result<(), String> {
    if files.len() > MAX_FILES {
        return Err(invalid("files", "at most 64 files"));
    }
    if files.values().map(String::len).sum::<usize>() > MAX_FILES_BYTES {
        return Err(invalid("files", "over 1 MiB in all"));
    }
    for (path, text) in files {
        if !allowed_path(path) {
            return Err(invalid("files", format!("{path}: not an allowed path")));
        }
        if text.len() > MAX_FILE_BYTES {
            return Err(invalid("files", format!("{path}: over 256 KiB")));
        }
        if let Some(why) = skill_refusal(path, text) {
            return Err(invalid("files", format!("{path}: {why}")));
        }
    }
    let paths: Vec<&String> = files.keys().collect();
    for (n, first) in paths.iter().enumerate() {
        for second in &paths[n + 1..] {
            let (a, b) = (first.to_ascii_lowercase(), second.to_ascii_lowercase());
            if a == b {
                return Err(invalid("files", format!("{second}: same name as {first}")));
            }
            if b.starts_with(&format!("{a}/")) || a.starts_with(&format!("{b}/")) {
                return Err(invalid(
                    "files",
                    format!("{second}: a file and a folder share {first}"),
                ));
            }
        }
    }
    Ok(())
}

/// The `<folder>` of `skills/<folder>/SKILL.md`, with `skills` and `SKILL.md` in any case, as a
/// case-insensitive file system loads it.
pub(super) fn skill_folder(path: &str) -> Option<&str> {
    match path.split('/').collect::<Vec<_>>()[..] {
        [skills, folder, file]
            if skills.eq_ignore_ascii_case("skills") && file.eq_ignore_ascii_case("SKILL.md") =>
        {
            Some(folder)
        }
        _ => None,
    }
}

/// Why a `skills/<folder>/SKILL.md` breaks the Agent Skills name rule; `None` for other paths.
fn skill_refusal(path: &str, text: &str) -> Option<&'static str> {
    let folder = skill_folder(path)?;
    let named = (1..=64).contains(&folder.len())
        && folder
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        && !folder.starts_with('-')
        && !folder.ends_with('-')
        && !folder.contains("--");
    if !named {
        return Some(
            "skill folder is 1 to 64 of a-z, 0-9 and -, without a leading, trailing or double -",
        );
    }
    skill_name(text)
        .is_some_and(|name| name != folder)
        .then_some("name must equal the folder name")
}

/// At most 4 `/`-separated `[A-Za-z0-9._-]` parts and 255 bytes that every platform writes as
/// given, outside the files the host generates.
fn allowed_path(path: &str) -> bool {
    let parts: Vec<&str> = path.split('/').collect();
    path.len() <= 255
        && parts.len() <= 4
        && parts.iter().all(|part| {
            !part.is_empty()
                && !part.ends_with('.')
                && part
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
                && !windows_reserved(part)
        })
        && !parts[0].eq_ignore_ascii_case(".claude-plugin")
        && !path.eq_ignore_ascii_case(".mcp.json")
}

/// A device name Windows reserves, with or without an extension.
fn windows_reserved(part: &str) -> bool {
    let stem = part.split('.').next().unwrap_or(part).to_ascii_uppercase();
    matches!(
        stem.as_bytes(),
        b"CON"
            | b"PRN"
            | b"AUX"
            | b"NUL"
            | [b'C', b'O', b'M', b'1'..=b'9']
            | [b'L', b'P', b'T', b'1'..=b'9']
    )
}
