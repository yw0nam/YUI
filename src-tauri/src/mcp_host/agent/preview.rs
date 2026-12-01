//! What the Plugin request card shows before the user allows a put: launch commands, files,
//! env and secret names, skills, and what an update changes.

use super::super::host::{writable, Host};
use super::super::launch;
use super::super::manifest::{skill_fields, ServerSpec};
use super::super::store::Source;
use super::{token, AgentSpec, Approval, TAKEN};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentPreview {
    pub approval: Approval,
    pub servers: Vec<PreviewServer>,
    pub files: Vec<PreviewFile>,
    /// For an update, the files of the spec that are new or changed, all of them when the stored
    /// folder is not the host's; `None` for an add.
    pub files_changed: Option<Vec<String>>,
    pub env: Vec<String>,
    pub secrets: Vec<PreviewSecret>,
    pub skills: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct PreviewServer {
    pub name: String,
    pub command: String,
    /// For an update, the old command of a server of this name whose command or args change.
    pub was: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct PreviewFile {
    pub path: String,
    pub bytes: usize,
}

#[derive(Debug, Serialize)]
pub struct PreviewSecret {
    pub name: String,
    pub saved: bool,
}

impl Host {
    /// Checks `spec` and describes the put it asks for; the approval token is read now.
    pub fn agent_preview(&self, spec: &AgentSpec) -> Result<AgentPreview, String> {
        spec.check()?;
        let (approval, next_generation, stored, old_servers) = {
            let inner = self.lock();
            let state = writable(&inner.state)?;
            let stored = state.plugin(&spec.name).cloned();
            if stored.as_ref().is_some_and(|p| p.source != Source::Agent) {
                return Err(TAKEN.to_string());
            }
            let old_servers = inner
                .live
                .get(&spec.name)
                .and_then(|live| live.manifest.as_ref().ok())
                .map_or_else(Vec::new, |m| m.servers.clone());
            let approval = token(Some(state), &spec.name);
            (approval, state.next_generation, stored, old_servers)
        };
        let root = self
            .dir
            .join("agent")
            .join(format!("{}-{next_generation}", spec.name));
        let data = launch::data_dir(&self.dir, &spec.name);
        let servers = spec
            .mcp_servers
            .iter()
            .map(|(name, server)| {
                let server = ServerSpec {
                    name: name.clone(),
                    ..server.clone()
                };
                let was = stored.as_ref().and_then(|p| {
                    let old = old_servers.iter().find(|s| s.name == *name)?;
                    let same = old.command == server.command && old.args == server.args;
                    (!same).then(|| launch::display(old, &p.path, &data))
                });
                PreviewServer {
                    name: name.clone(),
                    command: launch::display(&server, &root, &data),
                    was,
                }
            })
            .collect();
        let env: BTreeSet<String> = spec
            .mcp_servers
            .values()
            .flat_map(|s| s.env.keys().cloned())
            .collect();
        let skills = spec
            .files
            .iter()
            .filter_map(|(path, text)| {
                let folder = path.strip_prefix("skills/")?.strip_suffix("/SKILL.md")?;
                let (name, _) = skill_fields(text, folder).filter(|_| !folder.contains('/'))?;
                Some(name)
            })
            .collect();
        Ok(AgentPreview {
            approval,
            servers,
            files: spec
                .files
                .iter()
                .map(|(path, text)| PreviewFile {
                    path: path.clone(),
                    bytes: text.len(),
                })
                .collect(),
            files_changed: stored.as_ref().map(|p| {
                if self.agent_folder(&p.path) {
                    changed_files(&p.path, &spec.files)
                } else {
                    spec.files.keys().cloned().collect()
                }
            }),
            env: env.into_iter().collect(),
            secrets: spec
                .secrets
                .iter()
                .map(|name| PreviewSecret {
                    name: name.clone(),
                    saved: stored
                        .as_ref()
                        .is_some_and(|p| p.secrets.contains_key(name)),
                })
                .collect(),
            skills,
        })
    }
}

/// The paths in `files` that the stored folder lacks or holds with other bytes. Only those
/// paths are read, and a file whose size differs is not read at all.
fn changed_files(folder: &Path, files: &BTreeMap<String, String>) -> Vec<String> {
    files
        .iter()
        .filter(|(path, text)| {
            let old = folder.join(path);
            let same = std::fs::symlink_metadata(&old)
                .is_ok_and(|m| m.is_file() && m.len() == text.len() as u64)
                && std::fs::read(&old).is_ok_and(|bytes| bytes == text.as_bytes());
            !same
        })
        .map(|(path, _)| path.clone())
        .collect()
}
