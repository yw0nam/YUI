//! Reads a plugin folder: `.claude-plugin/plugin.json`, `.mcp.json`, and `skills/*/SKILL.md`.

use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

#[derive(Debug)]
pub struct Manifest {
    pub id: String,
    pub version: Option<String>,
    pub description: Option<String>,
    /// In `.mcp.json` key order.
    pub servers: Vec<ServerSpec>,
    pub skills: Vec<Skill>,
}

#[derive(Debug, Clone)]
pub struct Skill {
    pub name: String,
    pub description: String,
    pub path: PathBuf,
    /// False when the frontmatter sets `disable-model-invocation: true`.
    pub model_invocable: bool,
    /// False when the frontmatter sets `user-invocable: false`.
    pub user_invocable: bool,
    pub argument_hint: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct ServerSpec {
    #[serde(skip)]
    pub name: String,
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub env: HashMap<String, String>,
}

#[derive(Deserialize)]
pub(super) struct PluginJson {
    name: String,
    pub(super) version: Option<String>,
    pub(super) description: Option<String>,
}

#[derive(Deserialize)]
struct McpJson {
    #[serde(rename = "mcpServers")]
    mcp_servers: IndexMap<String, ServerSpec>,
}

pub fn read(folder: &Path) -> Result<Manifest, String> {
    let plugin: PluginJson = read_json(&folder.join(".claude-plugin/plugin.json"))?;
    if !valid_id(&plugin.name) {
        return Err(format!("invalid plugin name: {}", plugin.name));
    }
    let mcp_path = folder.join(".mcp.json");
    let servers = if mcp_path.exists() {
        read_json::<McpJson>(&mcp_path)?
            .mcp_servers
            .into_iter()
            .map(|(name, spec)| ServerSpec { name, ..spec })
            .collect()
    } else {
        Vec::new()
    };
    Ok(Manifest {
        id: plugin.name,
        version: plugin.version,
        description: plugin.description,
        servers,
        skills: read_skills(folder),
    })
}

/// Lowercase letters, digits and `-`, starting with a letter or digit.
pub(super) fn valid_id(id: &str) -> bool {
    id.starts_with(|c: char| c.is_ascii_lowercase() || c.is_ascii_digit())
        && id
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

/// Skills in folder-name order; one without a `description` is skipped.
fn read_skills(folder: &Path) -> Vec<Skill> {
    let Ok(entries) = std::fs::read_dir(folder.join("skills")) else {
        return Vec::new();
    };
    let mut paths: Vec<PathBuf> = entries
        .flatten()
        .map(|e| e.path().join("SKILL.md"))
        .filter(|p| p.is_file())
        .collect();
    paths.sort();
    paths
        .into_iter()
        .filter_map(|path| {
            let text = std::fs::read_to_string(&path).ok()?;
            let folder_name = path.parent()?.file_name()?.to_string_lossy().into_owned();
            let Some((name, description)) = skill_fields(&text, &folder_name) else {
                log::warn!(
                    "mcp_host_skill_skipped path={} reason=no_description",
                    path.display()
                );
                return None;
            };
            let (front, _) = split_frontmatter(&text);
            let field = |key| front_field(&front, key);
            Some(Skill {
                name,
                description,
                model_invocable: field("disable-model-invocation").as_deref() != Some("true"),
                user_invocable: field("user-invocable").as_deref() != Some("false"),
                argument_hint: field("argument-hint"),
                path,
            })
        })
        .collect()
}

/// A `SKILL.md`'s name, else its folder's, and its description; `None` without a description.
pub(super) fn skill_fields(text: &str, folder_name: &str) -> Option<(String, String)> {
    let (front, _) = split_frontmatter(text);
    let description = front_field(&front, "description")?;
    Some((
        front_field(&front, "name").unwrap_or_else(|| folder_name.to_string()),
        description,
    ))
}

/// A `SKILL.md`'s `name`, when its frontmatter sets one.
pub(super) fn skill_name(text: &str) -> Option<String> {
    front_field(&split_frontmatter(text).0, "name")
}

/// The frontmatter field `key`, when set and not empty.
fn front_field(front: &[&str], key: &str) -> Option<String> {
    front.iter().find_map(|line| {
        let value = unquote(line.strip_prefix(key)?.strip_prefix(':')?);
        (!value.is_empty()).then_some(value)
    })
}

/// The lines between the first two `---` lines, and the text after them without leading blank lines.
pub(super) fn split_frontmatter(text: &str) -> (Vec<&str>, String) {
    let mut lines = text.lines();
    if lines.next().map(str::trim_end) != Some("---") {
        return (Vec::new(), text.to_string());
    }
    let front = lines
        .by_ref()
        .take_while(|l| l.trim_end() != "---")
        .collect();
    let body = lines
        .skip_while(|l| l.trim().is_empty())
        .collect::<Vec<_>>()
        .join("\n");
    (front, body)
}

fn unquote(value: &str) -> String {
    let value = value.trim();
    if value.starts_with('"') {
        return serde_json::from_str(value).unwrap_or_else(|_| value.to_string());
    }
    match value.strip_prefix('\'').and_then(|v| v.strip_suffix('\'')) {
        Some(inner) => inner.replace("''", "'"),
        None => value.to_string(),
    }
}

fn read_json<T: serde::de::DeserializeOwned>(path: &Path) -> Result<T, String> {
    let text = std::fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))?;
    serde_json::from_str(&text).map_err(|e| format!("{}: {e}", path.display()))
}
