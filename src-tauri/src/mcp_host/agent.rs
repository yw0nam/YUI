//! Plugins a character's agent adds: write, start, update and remove.

mod preview;
mod spec;

use super::error::ErrorCode;
use super::host::{writable, Host, Inner};
use super::install::{remove_dir, remove_stopped_dir};
use super::lifecycle::{Stopping, Ticket};
use super::manifest::{self, Manifest};
use super::server::Phase;
use super::snapshot::Status;
use super::store::{Source, State, StoredPlugin};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tokio::time::Instant;

pub use preview::AgentPreview;
pub use spec::AgentSpec;

const TAKEN: &str = "id taken";
const CHANGED: &str = "changed while waiting";
const TIMED_OUT: &str = "timed out";

/// The generation the user allowed a change to; `None` when no plugin had the id.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Approval {
    pub id: String,
    pub generation: Option<u64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentOutcome {
    pub revision: u64,
    pub servers: Vec<ServerOutcome>,
    pub tools: Vec<String>,
    /// The plugin log's tail, only when a server is not running.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub log_tail: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct ServerOutcome {
    pub name: String,
    pub status: Status,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub phase: Option<Phase>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub code: Option<ErrorCode>,
}

/// What the switch to a new generation hands back to finish outside the host lock.
struct Switched {
    stopping: Stopping,
    tickets: Vec<Ticket>,
    old: Option<PathBuf>,
}

impl Host {
    /// The approval token for `plugin_id` as it is stored now.
    pub fn agent_token(&self, plugin_id: &str) -> Approval {
        token(self.lock().state.as_ref().ok(), plugin_id)
    }

    /// Writes the plugin into a new generation folder, saves it enabled and consented, stops
    /// the old generation, and waits until `deadline` for the new servers to leave `starting`.
    pub async fn agent_put(
        self: &Arc<Self>,
        spec: AgentSpec,
        secrets: BTreeMap<String, String>,
        added_by: String,
        approval: &Approval,
        deadline: Instant,
    ) -> Result<AgentOutcome, String> {
        spec.check()?;
        let installs = tokio::time::timeout_at(deadline, self.installs.lock())
            .await
            .map_err(|_| TIMED_OUT.to_string())?;
        let id = spec.name.clone();
        let (secrets, generation) = {
            let inner = self.lock();
            let state = writable(&inner.state)?;
            let current = state.plugin(&id);
            if current.is_some_and(|p| p.source != Source::Agent) {
                return Err(TAKEN.to_string());
            }
            if *approval != token(Some(state), &id) {
                return Err(CHANGED.to_string());
            }
            if Instant::now() >= deadline {
                return Err(TIMED_OUT.to_string());
            }
            let secrets = spec.secret_values(&secrets, current.map(|p| &p.secrets))?;
            (secrets, state.next_generation)
        };
        let (folder, generation) = new_folder(&self.agent_dir()?, &id, generation)?;
        let plugin = StoredPlugin {
            id: id.clone(),
            source: Source::Agent,
            path: folder.clone(),
            enabled: true,
            approved_path: Some(folder.clone()),
            enabled_seq: None,
            secrets,
            added_by: Some(added_by),
            generation: Some(generation),
        };
        let switched = write(&folder, &spec)
            .and_then(|()| manifest::read(&folder))
            .and_then(|manifest| self.switch(plugin, manifest, deadline));
        let switched = switched.inspect_err(|_| {
            let _ = remove_dir(&folder);
        })?;
        self.stop(switched.stopping).await;
        self.lock().updating.remove(&id);
        let host = self.clone();
        tokio::spawn(async move { host.start(switched.tickets).await });
        if let Some(old) = switched.old {
            if !self.agent_folder(&old) {
                kept_outside(&old);
            } else if let Err(e) = remove_stopped_dir(&old).await {
                log::warn!(
                    "mcp_host_old_generation_not_removed path={} error={e}",
                    old.display()
                );
            }
        }
        drop(installs);
        self.outcome_when_started(&id, generation, deadline).await
    }

    /// Removes an agent plugin, its folder and its data when `approval` still holds.
    pub async fn agent_remove(&self, approval: &Approval, deadline: Instant) -> Result<(), String> {
        let installs = tokio::time::timeout_at(deadline, self.installs.lock())
            .await
            .map_err(|_| TIMED_OUT.to_string())?;
        self.remove_entry(installs, &approval.id, |plugin| {
            if plugin.generation != approval.generation {
                return Err(CHANGED.to_string());
            }
            if Instant::now() >= deadline {
                return Err(TIMED_OUT.to_string());
            }
            if plugin.source != Source::Agent {
                return Err("not added by an agent".to_string());
            }
            Ok(())
        })
        .await
    }

    /// Whether the host made `path`: exactly `<dir>/agent/<name>`, a real folder (not a symlink)
    /// inside a real `<dir>/agent` folder.
    pub(super) fn agent_folder(&self, path: &Path) -> bool {
        let agent = self.dir.join("agent");
        let real_dir = |p: &Path| std::fs::symlink_metadata(p).is_ok_and(|m| m.is_dir());
        path.file_name()
            .is_some_and(|name| path.as_os_str() == agent.join(name).as_os_str())
            && real_dir(&agent)
            && real_dir(path)
    }

    /// `<dir>/agent`, created when missing; refused when it is not a real folder.
    fn agent_dir(&self) -> Result<PathBuf, String> {
        let agent = self.dir.join("agent");
        let at = |e: std::io::Error| format!("{}: {e}", agent.display());
        std::fs::create_dir_all(&agent).map_err(at)?;
        if !std::fs::symlink_metadata(&agent).map_err(at)?.is_dir() {
            return Err(format!("{}: not a folder", agent.display()));
        }
        Ok(agent)
    }

    /// Saves `plugin` over the stored entry, then swaps the live entry and marks its servers
    /// starting; the old servers keep running until the save succeeded.
    fn switch(
        &self,
        mut plugin: StoredPlugin,
        manifest: Manifest,
        deadline: Instant,
    ) -> Result<Switched, String> {
        let mut inner = self.lock();
        let mut state = writable(&inner.state)?.clone();
        let id = plugin.id.clone();
        let stored = state.plugin(&id);
        // An `add` ran while the folder was written.
        if stored.is_some_and(|p| p.source != Source::Agent) {
            return Err(TAKEN.to_string());
        }
        if Instant::now() >= deadline {
            return Err(TIMED_OUT.to_string());
        }
        let old = stored.map(|p| p.path.clone());
        plugin.enabled_seq = stored.and_then(|p| p.enabled_seq).or_else(|| {
            state.next_seq += 1;
            Some(state.next_seq - 1)
        });
        state.next_generation = plugin.generation.map_or(state.next_generation, |g| g + 1);
        let live = self.live(&plugin, Ok(manifest));
        match state.plugin_mut(&id) {
            Some(stored) => *stored = plugin,
            None => state.plugins.push(plugin),
        }
        self.save(&mut inner, state)?;
        let stopping = inner.stop_servers(|plugin_id, _| plugin_id == id);
        inner.live.insert(id.clone(), live);
        inner.updating.insert(id.clone());
        let tickets = inner.tickets(&id, |_| true);
        self.publish(&mut inner);
        Ok(Switched {
            stopping,
            tickets,
            old,
        })
    }

    /// The outcome once no server of the plugin is starting, or at `deadline`; refused when
    /// the stored plugin is no longer `generation`.
    async fn outcome_when_started(
        &self,
        plugin_id: &str,
        generation: u64,
        deadline: Instant,
    ) -> Result<AgentOutcome, String> {
        loop {
            let changed = self.changed.notified();
            {
                let inner = self.lock();
                if token(inner.state.as_ref().ok(), plugin_id).generation != Some(generation) {
                    return Err(CHANGED.to_string());
                }
                if !starting(&inner, plugin_id) || Instant::now() >= deadline {
                    return Ok(outcome(&inner, plugin_id));
                }
            }
            let _ = tokio::time::timeout_at(deadline, changed).await;
        }
    }
}

fn outcome(inner: &Inner, plugin_id: &str) -> AgentOutcome {
    let live = inner.live.get(plugin_id);
    let servers: Vec<ServerOutcome> = live
        .iter()
        .flat_map(|live| &live.servers)
        .map(|ls| ServerOutcome {
            name: ls.entry.name.clone(),
            status: ls.entry.status,
            phase: ls.entry.phase,
            reason: ls.entry.reason.clone(),
            code: ls.entry.code,
        })
        .collect();
    let tools = inner
        .published
        .plugins
        .iter()
        .filter(|p| p.id == plugin_id)
        .flat_map(|p| p.tools.iter().map(|t| t.name.clone()))
        .collect();
    let log_tail = match live {
        Some(live) if servers.iter().any(|s| s.status != Status::Running) => live.log.tail(),
        _ => Vec::new(),
    };
    AgentOutcome {
        revision: inner.published.revision,
        servers,
        tools,
        log_tail,
    }
}

/// Logs a stored agent folder that is not the host's, so it is not deleted.
pub(super) fn kept_outside(path: &Path) {
    log::warn!(
        "mcp_host_folder_kept path={} reason=outside_agent",
        path.display()
    );
}

fn token(state: Option<&State>, plugin_id: &str) -> Approval {
    Approval {
        id: plugin_id.to_string(),
        generation: state
            .and_then(|s| s.plugin(plugin_id))
            .and_then(|p| p.generation),
    }
}

fn starting(inner: &Inner, plugin_id: &str) -> bool {
    inner.live.get(plugin_id).is_some_and(|live| {
        live.servers
            .iter()
            .any(|ls| ls.entry.status == Status::Starting)
    })
}

/// Creates `<agent>/<id>-<generation>`, taking the next number while a folder holds the name.
fn new_folder(agent: &Path, id: &str, mut generation: u64) -> Result<(PathBuf, u64), String> {
    loop {
        let folder = agent.join(format!("{id}-{generation}"));
        match std::fs::create_dir(&folder) {
            Ok(()) => return Ok((folder, generation)),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => generation += 1,
            Err(e) => return Err(format!("{}: {e}", folder.display())),
        }
    }
}

/// Writes the agent's files and the generated `.claude-plugin/plugin.json` and `.mcp.json`.
fn write(folder: &Path, spec: &AgentSpec) -> Result<(), String> {
    let plugin = serde_json::json!({"name": spec.name, "description": spec.description});
    let servers = serde_json::json!({"mcpServers": spec.mcp_servers});
    let generated = [
        (".claude-plugin/plugin.json".to_string(), plugin.to_string()),
        (".mcp.json".to_string(), servers.to_string()),
    ];
    for (rel, text) in spec
        .files
        .iter()
        .chain(generated.iter().map(|(r, t)| (r, t)))
    {
        let path = folder.join(rel);
        let written = path
            .parent()
            .map_or(Ok(()), std::fs::create_dir_all)
            .and_then(|()| {
                std::fs::OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(&path)
            })
            .and_then(|mut file| file.write_all(text.as_bytes()));
        written.map_err(|e| format!("{}: {e}", path.display()))?;
    }
    Ok(())
}

/// Deletes the folders under `<dir>/agent/` no stored plugin names: ones a crash left.
pub(super) fn sweep(dir: &Path, state: &State) {
    let agent = dir.join("agent");
    if !std::fs::symlink_metadata(&agent).is_ok_and(|m| m.is_dir()) {
        return;
    }
    let Ok(entries) = std::fs::read_dir(&agent) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let named = state
            .plugins
            .iter()
            .any(|p| p.path.file_name() == Some(entry.file_name().as_os_str()));
        if named || !entry.file_type().is_ok_and(|t| t.is_dir()) {
            continue;
        }
        match remove_dir(&path) {
            Ok(()) => log::info!("mcp_host_orphan_removed path={}", path.display()),
            Err(e) => log::warn!(
                "mcp_host_orphan_not_removed path={} error={e}",
                path.display()
            ),
        }
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::super::test_support::{
        eventually, fixture, fixture_copy, gone, host_at, read_json, require_python, temp_dir,
    };
    use super::*;
    use serde_json::{json, Value};
    use std::time::Duration;

    const ALLOWED_FOR: Duration = Duration::from_secs(45);

    /// The secret names one put declares and the values it gives.
    type Secrets<'a> = (&'a [&'a str], &'a [(&'a str, &'a str)]);

    /// An agent plugin whose one server `main` is the fixture in `FIXTURE_MODE` `mode`.
    fn spec_json(name: &str, mode: &str, secrets: &[&str]) -> Value {
        let server = std::fs::read_to_string(fixture().join("server.py")).unwrap();
        json!({"name": name, "description": "Agent test plugin.",
            "mcpServers": {"main": {"command": "python3",
                "args": ["${CLAUDE_PLUGIN_ROOT}/server.py"], "env": {"FIXTURE_MODE": mode}}},
            "files": {"server.py": server}, "secrets": secrets})
    }

    /// Puts `spec` with the current approval token and a deadline 45 s away.
    async fn put_json(
        host: &Arc<Host>,
        spec: Value,
        secrets: &[(&str, &str)],
    ) -> Result<AgentOutcome, String> {
        let spec: AgentSpec = serde_json::from_value(spec).unwrap();
        let approval = host.agent_token(&spec.name);
        let secrets = secrets
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
        host.agent_put(
            spec,
            secrets,
            "preset-1".to_string(),
            &approval,
            Instant::now() + ALLOWED_FOR,
        )
        .await
    }

    async fn put(
        host: &Arc<Host>,
        name: &str,
        mode: &str,
        declared: &[&str],
        given: &[(&str, &str)],
    ) -> Result<AgentOutcome, String> {
        put_json(host, spec_json(name, mode, declared), given).await
    }

    /// The JSON text a tool answered with, parsed.
    async fn tool_json(host: &Host, call_id: &str, name: &str, arguments: Value) -> Value {
        let result = host
            .call("pet-a", call_id, name, arguments, "preset-1")
            .await
            .unwrap();
        serde_json::from_str(result["content"][0]["text"].as_str().unwrap()).unwrap()
    }

    #[tokio::test]
    async fn an_added_plugin_runs_consented_from_its_first_generation_folder() {
        require_python();
        let app_data = temp_dir();
        let (host, emitted) = host_at(&app_data);
        let outcome = put(&host, "notes", "env", &[], &[]).await.unwrap();
        let with_tools = emitted
            .lock()
            .unwrap()
            .iter()
            .find(|s| s.plugins.iter().any(|p| !p.tools.is_empty()))
            .map(|s| s.revision);
        let entry = serde_json::to_value(&host.snapshot().plugins[0]).unwrap();
        host.shutdown().await;
        let mut shown = serde_json::to_value(&outcome).unwrap();
        shown.as_object_mut().unwrap().remove("revision");
        assert_eq!(
            shown,
            json!({"servers": [{"name": "main", "status": "running"}],
                "tools": ["echo_args", "echo_meta", "slow", "spawn_child", "notify", "echo_env"]})
        );
        assert!(
            with_tools.is_some_and(|revision| outcome.revision >= revision),
            "tools published at {with_tools:?}, outcome at {}",
            outcome.revision
        );
        assert_eq!(
            [&entry["source"], &entry["consented"], &entry["addedBy"]],
            [&json!("agent"), &json!(true), &json!("preset-1")]
        );
        let folder = app_data.join("plugins/agent/notes-1");
        assert_eq!(
            read_json(&app_data.join("plugins/state.json")),
            json!({"plugins": [{"id": "notes", "source": "agent", "path": folder,
                "enabled": true, "approvedPath": folder, "enabledSeq": 0,
                "addedBy": "preset-1", "generation": 1}],
                "nextSeq": 1, "nextGeneration": 2})
        );
        assert!(folder.join("server.py").is_file());
    }

    #[tokio::test]
    async fn a_failed_server_answers_with_its_log_and_never_its_secret() {
        require_python();
        let app_data = temp_dir();
        let (host, _) = host_at(&app_data);
        let given = [("API_KEY", "sk-test-4242")];
        let outcome = put(&host, "leaky", "leak", &["API_KEY"], &given).await;
        let logged = "[main] key=[secret]".to_string();
        let in_tail = eventually(|| {
            host.log_tail("leaky")
                .is_ok_and(|tail| tail.contains(&logged))
        })
        .await;
        let log_file = std::fs::read_dir(app_data.join("logs/plugins"))
            .ok()
            .and_then(|mut d| d.next())
            .map(|e| e.unwrap().path());
        let text = log_file.map(|f| std::fs::read_to_string(f).unwrap());
        let outcome = outcome.unwrap();
        let value = serde_json::to_value(&outcome).unwrap();
        assert_eq!(
            [
                &value["servers"][0]["status"],
                &value["servers"][0]["phase"]
            ],
            [&json!("failed"), &json!("initialize")]
        );
        // The fixture exits at once: the reason is a closed connection or a broken pipe, by timing.
        assert!(
            outcome
                .log_tail
                .iter()
                .any(|line| line.starts_with("[main] failed (initialize): ")),
            "{:?}",
            outcome.log_tail
        );
        assert!(in_tail, "{:?}", host.log_tail("leaky"));
        let text = text.unwrap_or_default();
        assert!(text.contains(&format!("{logged}\n")), "{text}");
        assert!(!text.contains("sk-test-4242"), "{text}");
        assert!(!value.to_string().contains("sk-test-4242"), "{value}");
    }

    #[tokio::test(start_paused = true)]
    async fn a_server_that_hangs_gives_start_timeout_to_the_snapshot_and_the_outcome() {
        require_python();
        let (host, _) = host_at(&temp_dir());
        let outcome = put(&host, "slow", "hang", &[], &[]).await.unwrap();
        let snapshot = host.snapshot();
        host.shutdown().await;
        assert_eq!(
            (outcome.servers[0].code, snapshot.plugins[0].servers[0].code),
            (Some(ErrorCode::StartTimeout), Some(ErrorCode::StartTimeout))
        );
    }

    #[tokio::test]
    async fn an_id_a_local_plugin_holds_is_taken_and_nothing_is_written() {
        let app_data = temp_dir();
        let (host, _) = host_at(&app_data);
        host.add(fixture_copy("yui-test")).unwrap();
        let state_path = app_data.join("plugins/state.json");
        let before = std::fs::read(&state_path).unwrap();
        let refused = put(&host, "yui-test", "env", &[], &[]).await.map(|_| ());
        assert_eq!(refused, Err("id taken".to_string()));
        assert!(!app_data.join("plugins/agent").exists());
        assert_eq!(std::fs::read(&state_path).unwrap(), before);
    }

    #[tokio::test]
    async fn secrets_are_kept_overwritten_and_dropped_across_updates() {
        require_python();
        let app_data = temp_dir();
        let (host, _) = host_at(&app_data);
        let puts: [Secrets; 3] = [
            (
                &["A_KEY", "B_KEY"],
                &[("A_KEY", "alpha-secret-1"), ("B_KEY", "beta-secret-1")],
            ),
            (&["A_KEY", "B_KEY"], &[("B_KEY", "beta-secret-2")]),
            (&["A_KEY"], &[]),
        ];
        let mut seen = Vec::new();
        for (n, (declared, given)) in puts.into_iter().enumerate() {
            put(&host, "keys", "env", declared, given).await.unwrap();
            let a = tool_json(
                &host,
                &format!("a{n}"),
                "echo_env",
                json!({"name": "A_KEY"}),
            )
            .await;
            let b = tool_json(
                &host,
                &format!("b{n}"),
                "echo_env",
                json!({"name": "B_KEY"}),
            )
            .await;
            seen.push((a, b));
        }
        let debug = format!("{:?}", host.lock().state);
        host.shutdown().await;
        assert_eq!(
            seen,
            [
                (json!("alpha-secret-1"), json!("beta-secret-1")),
                (json!("alpha-secret-1"), json!("beta-secret-2")),
                (json!("alpha-secret-1"), Value::Null),
            ]
        );
        assert_eq!(
            read_json(&app_data.join("plugins/state.json"))["plugins"][0]["secrets"],
            json!({"A_KEY": "alpha-secret-1"})
        );
        assert!(
            debug.contains("A_KEY") && !debug.contains("alpha-secret-1"),
            "{debug}"
        );
    }

    #[tokio::test]
    async fn an_invalid_payload_is_refused_before_anything_is_written() {
        let app_data = temp_dir();
        let (host, _) = host_at(&app_data);
        let with = |key: &str, value: Value| {
            let mut spec = spec_json("bad", "", &[]);
            spec[key] = value;
            spec
        };
        let five: serde_json::Map<String, Value> = (1..=5)
            .map(|n| (format!("s{n}"), json!({"command": "python3"})))
            .collect();
        let rows = [
            (
                with("files", json!({"../x": "x"})),
                "invalid files: ../x: not an allowed path",
            ),
            (
                with("files", json!({".mcp.json": "{}"})),
                "invalid files: .mcp.json: not an allowed path",
            ),
            (
                with("files", json!({"CON.txt": "x"})),
                "invalid files: CON.txt: not an allowed path",
            ),
            (
                with("files", json!({"A.md": "x", "a.md": "x"})),
                "invalid files: a.md: same name as A.md",
            ),
            (
                with("files", json!({"big.txt": "x".repeat(300 * 1024)})),
                "invalid files: big.txt: over 256 KiB",
            ),
            (
                with("mcpServers", Value::Object(five)),
                "invalid mcpServers: 1 to 4 servers",
            ),
        ];
        let skill = "---\ndescription: Notes.\n---\nBody";
        let folder_rule =
            "skill folder is 1 to 64 of a-z, 0-9 and -, without a leading, trailing or double -";
        let long = "a".repeat(65);
        let mut rows: Vec<(Value, String)> = rows
            .into_iter()
            .map(|(spec, refusal)| (spec, refusal.to_string()))
            .collect();
        for folder in ["Notes", "-a", "a--b", long.as_str()] {
            let path = format!("skills/{folder}/SKILL.md");
            rows.push((
                with("files", json!({&path: skill})),
                format!("invalid files: {path}: {folder_rule}"),
            ));
        }
        rows.push((
            with(
                "files",
                json!({"skills/notes/SKILL.md": "---\nname: other\ndescription: Notes.\n---\nBody"}),
            ),
            "invalid files: skills/notes/SKILL.md: name must equal the folder name".to_string(),
        ));
        rows.push((
            with(
                "files",
                json!({"skills/Notes/skill.md": "---\nname: Bad Name\ndescription: Notes.\n---\nBody"}),
            ),
            format!("invalid files: skills/Notes/skill.md: {folder_rule}"),
        ));
        rows.push((
            with(
                "files",
                json!({"Skills/other/SKILL.md": "---\nname: other2\ndescription: Notes.\n---\nBody"}),
            ),
            "invalid files: Skills/other/SKILL.md: name must equal the folder name".to_string(),
        ));
        let mut refused = Vec::new();
        let mut expected = Vec::new();
        for (spec, refusal) in rows {
            refused.push(put_json(&host, spec, &[]).await.map(|_| ()));
            expected.push(Err(refusal.to_string()));
        }
        assert_eq!(refused, expected);
        assert!(!app_data.join("plugins/agent").exists());
        assert!(!app_data.join("plugins/state.json").exists());
    }

    #[tokio::test]
    async fn a_failed_save_keeps_the_old_generation_running() {
        require_python();
        let app_data = temp_dir();
        let (host, _) = host_at(&app_data);
        put(&host, "notes", "env", &[], &[]).await.unwrap();
        let state_path = app_data.join("plugins/state.json");
        let before = std::fs::read(&state_path).unwrap();
        std::fs::create_dir(app_data.join("plugins/state.json.tmp")).unwrap();
        let error = put(&host, "notes", "env", &[], &[]).await.map(|_| ());
        let status = host.snapshot().plugins[0].servers[0].status;
        host.shutdown().await;
        assert!(
            error
                .as_ref()
                .is_err_and(|e| e.starts_with("plugin state write failed: ")),
            "{error:?}"
        );
        assert_eq!(std::fs::read(&state_path).unwrap(), before);
        assert_eq!(status, Status::Running);
        let agent = app_data.join("plugins/agent");
        assert!(agent.join("notes-1/server.py").is_file());
        assert!(!agent.join("notes-2").exists());
    }

    #[tokio::test]
    async fn an_update_starts_the_next_generation_and_deletes_the_old_one() {
        require_python();
        let app_data = temp_dir();
        let (host, _) = host_at(&app_data);
        put(&host, "notes", "env", &[], &[]).await.unwrap();
        let child = tool_json(&host, "c1", "spawn_child", json!({})).await;
        let child = child.as_i64().unwrap() as i32;
        let outcome = put(&host, "notes", "env", &[], &[]).await.unwrap();
        let old_gone = eventually(|| gone(child)).await;
        host.shutdown().await;
        let agent = app_data.join("plugins/agent");
        assert_eq!(
            serde_json::to_value(&outcome.servers).unwrap(),
            json!([{"name": "main", "status": "running"}])
        );
        assert!(agent.join("notes-2/server.py").is_file());
        assert!(!agent.join("notes-1").exists());
        assert!(old_gone, "the old server's child {child} still runs");
    }

    #[test]
    fn a_new_host_deletes_agent_folders_no_stored_plugin_names_once_its_state_loads() {
        let app_data = temp_dir();
        let agent = app_data.join("plugins/agent");
        for folder in ["x-1", "x-9"] {
            std::fs::create_dir_all(agent.join(folder)).unwrap();
        }
        drop(host_at(&app_data));
        let kept_without_state = agent.join("x-9").is_dir();
        let local = fixture_copy("yui-test");
        let stored = json!({"plugins": [
            {"id": "yui-test", "source": "local", "path": local, "enabled": false,
                "approvedPath": null, "enabledSeq": null},
            {"id": "x", "source": "agent", "path": agent.join("x-1"), "enabled": false,
                "approvedPath": null, "enabledSeq": null, "generation": 1}],
            "nextSeq": 0});
        std::fs::write(app_data.join("plugins/state.json"), stored.to_string()).unwrap();
        let (host, _) = host_at(&app_data);
        let listed: Vec<String> = host.snapshot().plugins.into_iter().map(|p| p.id).collect();
        assert!(kept_without_state);
        assert!(!agent.join("x-9").exists());
        assert!(agent.join("x-1").is_dir());
        assert_eq!(listed, ["yui-test", "x"]);
    }

    #[tokio::test]
    async fn remove_deletes_an_agent_plugin_and_refuses_a_local_one() {
        require_python();
        let app_data = temp_dir();
        let (host, _) = host_at(&app_data);
        host.add(fixture_copy("yui-test")).unwrap();
        put(&host, "notes", "env", &[], &[]).await.unwrap();
        let deadline = Instant::now() + ALLOWED_FOR;
        let local = host
            .agent_remove(&host.agent_token("yui-test"), deadline)
            .await;
        let removed = host
            .agent_remove(&host.agent_token("notes"), deadline)
            .await;
        let listed: Vec<String> = host.snapshot().plugins.into_iter().map(|p| p.id).collect();
        assert_eq!(local, Err("not added by an agent".to_string()));
        assert_eq!(removed, Ok(()));
        assert_eq!(listed, ["yui-test"]);
        assert!(!app_data.join("plugins/agent/notes-1").exists());
        assert!(!app_data.join("plugins/data/notes").exists());
    }

    #[tokio::test]
    async fn a_catalog_install_of_an_agent_plugin_id_is_refused() {
        require_python();
        let (host, _) = host_at(&temp_dir());
        put(&host, "notes", "env", &[], &[]).await.unwrap();
        let refused = host.install("notes").await.map_err(|e| e.message);
        host.shutdown().await;
        assert_eq!(refused, Err("plugin already listed: notes".to_string()));
    }

    #[tokio::test]
    async fn a_stale_or_late_approval_changes_nothing() {
        require_python();
        let app_data = temp_dir();
        let (host, _) = host_at(&app_data);
        put(&host, "notes", "env", &[], &[]).await.unwrap();
        let state_path = app_data.join("plugins/state.json");
        let before = std::fs::read(&state_path).unwrap();
        let stale = Approval {
            id: "notes".to_string(),
            generation: None,
        };
        let current = host.agent_token("notes");
        let spec = || serde_json::from_value(spec_json("notes", "env", &[])).unwrap();
        let (later, past) = (Instant::now() + ALLOWED_FOR, Instant::now());
        let added_by = || "preset-1".to_string();
        let results = [
            host.agent_put(spec(), BTreeMap::new(), added_by(), &stale, later)
                .await
                .map(|_| ()),
            host.agent_put(spec(), BTreeMap::new(), added_by(), &current, past)
                .await
                .map(|_| ()),
            host.agent_remove(&stale, later).await,
            host.agent_remove(&current, past).await,
        ];
        let status = host.snapshot().plugins.first().map(|p| p.servers[0].status);
        host.shutdown().await;
        let (changed, late) = (
            Err("changed while waiting".to_string()),
            Err("timed out".to_string()),
        );
        assert_eq!(results, [changed.clone(), late.clone(), changed, late]);
        assert_eq!(std::fs::read(&state_path).unwrap(), before);
        assert_eq!(status, Some(Status::Running));
        assert!(!app_data.join("plugins/agent/notes-2").exists());
    }

    #[tokio::test]
    async fn a_failure_reason_names_a_secret_as_secret() {
        let app_data = temp_dir();
        let (host, _) = host_at(&app_data);
        let missing = "yui-no-such-command-4242";
        let mut spec = spec_json("ghost", "env", &["API_KEY"]);
        spec["mcpServers"]["main"]["command"] = json!(missing);
        let outcome = put_json(&host, spec, &[("API_KEY", missing)])
            .await
            .unwrap();
        let stored = host.snapshot().plugins[0].servers[0].reason.clone();
        let reason = "command not found: [secret]".to_string();
        assert_eq!(outcome.servers[0].reason, Some(reason.clone()));
        assert_eq!(stored, Some(reason.clone()));
        assert_eq!(
            outcome.log_tail,
            [format!("[main] failed (spawn): {reason}")]
        );
    }

    #[tokio::test]
    async fn a_preview_shows_what_an_add_or_an_update_changes_and_skips_server_caches() {
        require_python();
        let app_data = temp_dir();
        let (host, _) = host_at(&app_data);
        let spec = |arg: &str, readme: bool| {
            let mut spec = spec_json("notes", "env", &["API_KEY"]);
            spec["mcpServers"]["main"]["args"]
                .as_array_mut()
                .unwrap()
                .push(json!(arg));
            if readme {
                spec["files"]["README.md"] = json!("Notes.");
            }
            spec
        };
        let preview = |spec: Value| {
            let spec: AgentSpec = serde_json::from_value(spec).unwrap();
            let preview = serde_json::to_value(host.agent_preview(&spec).unwrap()).unwrap();
            [
                preview["servers"][0]["was"].clone(),
                preview["filesChanged"].clone(),
                preview["secrets"].clone(),
            ]
        };
        let added = preview(spec("a", false));
        put_json(&host, spec("a", false), &[("API_KEY", "sk-1")])
            .await
            .unwrap();
        let folder = app_data.join("plugins/agent/notes-1");
        for cache in [".venv/lib/site.py", "cache/state.json"] {
            std::fs::create_dir_all(folder.join(cache).parent().unwrap()).unwrap();
            std::fs::write(folder.join(cache), "cache").unwrap();
        }
        let updated = preview(spec("b", true));
        let unchanged = preview(spec("a", false));
        host.shutdown().await;
        let old = format!("python3 {} a", folder.join("server.py").display());
        assert_eq!(
            added,
            [
                Value::Null,
                Value::Null,
                json!([{"name": "API_KEY", "saved": false}])
            ]
        );
        assert_eq!(
            updated,
            [
                json!(old),
                json!(["README.md"]),
                json!([{"name": "API_KEY", "saved": true}])
            ]
        );
        assert_eq!(unchanged[1], json!([]));
    }

    #[tokio::test]
    async fn a_skill_read_by_its_plugin_returns_one_another_plugin_hides() {
        require_python();
        let (host, _) = host_at(&temp_dir());
        host.add(fixture_copy("yui-test")).unwrap();
        host.enable("yui-test").await.unwrap();
        let mut spec = spec_json("notes", "env", &[]);
        spec["files"]["skills/hello/SKILL.md"] =
            json!("---\nname: hello\ndescription: Agent hello.\n---\n\nAgent body.\n");
        put_json(&host, spec, &[]).await.unwrap();
        let read = [
            host.skill(None, "hello"),
            host.skill(Some("notes"), "hello"),
        ];
        host.shutdown().await;
        assert_eq!(
            read,
            [
                Ok("Say hello to the user.".to_string()),
                Ok("Agent body.".to_string())
            ]
        );
    }

    #[tokio::test]
    async fn a_token_from_before_a_remove_is_refused_after_the_id_is_added_again() {
        require_python();
        let (host, _) = host_at(&temp_dir());
        put(&host, "notes", "env", &[], &[]).await.unwrap();
        let first = host.agent_token("notes");
        let later = Instant::now() + ALLOWED_FOR;
        host.agent_remove(&first, later).await.unwrap();
        put(&host, "notes", "env", &[], &[]).await.unwrap();
        let spec = serde_json::from_value(spec_json("notes", "env", &[])).unwrap();
        let results = [
            host.agent_remove(&first, later).await,
            host.agent_put(spec, BTreeMap::new(), "preset-1".to_string(), &first, later)
                .await
                .map(|_| ()),
        ];
        let generation = host.agent_token("notes").generation;
        host.shutdown().await;
        let changed = Err("changed while waiting".to_string());
        assert_eq!(generation, Some(2));
        assert_eq!(results, [changed.clone(), changed]);
    }

    #[tokio::test]
    async fn remove_keeps_a_stored_folder_outside_the_agent_folder() {
        let app_data = temp_dir();
        let outside = temp_dir().join("elsewhere");
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(outside.join("keep.txt"), "keep").unwrap();
        std::fs::create_dir_all(app_data.join("plugins")).unwrap();
        let stored = json!({"plugins": [
            {"id": "x", "source": "agent", "path": outside, "enabled": false,
                "approvedPath": null, "enabledSeq": null, "generation": 1}],
            "nextSeq": 0});
        std::fs::write(app_data.join("plugins/state.json"), stored.to_string()).unwrap();
        let (host, _) = host_at(&app_data);
        let removed = host
            .agent_remove(&host.agent_token("x"), Instant::now() + ALLOWED_FOR)
            .await;
        assert_eq!(removed, Ok(()));
        assert!(host.snapshot().plugins.is_empty());
        assert!(outside.join("keep.txt").is_file());
    }

    #[test]
    fn a_new_host_leaves_the_folders_under_a_symlinked_agent_folder() {
        let app_data = temp_dir();
        let target = temp_dir().join("target");
        std::fs::create_dir_all(target.join("y-1")).unwrap();
        std::fs::create_dir_all(app_data.join("plugins")).unwrap();
        std::os::unix::fs::symlink(&target, app_data.join("plugins/agent")).unwrap();
        let stored = json!({"plugins": [], "nextSeq": 0});
        std::fs::write(app_data.join("plugins/state.json"), stored.to_string()).unwrap();
        drop(host_at(&app_data));
        assert!(target.join("y-1").is_dir());
    }

    #[tokio::test]
    async fn a_remove_waiting_for_another_change_ends_at_its_deadline() {
        let (host, _) = host_at(&temp_dir());
        let _held = host.installs.lock().await;
        let deadline = Instant::now() + Duration::from_millis(100);
        let removed = tokio::time::timeout(
            Duration::from_secs(5),
            host.agent_remove(&host.agent_token("x"), deadline),
        )
        .await;
        assert_eq!(removed, Ok(Err("timed out".to_string())));
    }

    #[tokio::test]
    async fn a_put_waiting_for_its_server_to_start_does_not_hold_up_a_remove() {
        require_python();
        let (host, _) = host_at(&temp_dir());
        let putting = {
            let host = host.clone();
            tokio::spawn(async move {
                put(&host, "slow", "hang", &[], &[])
                    .await
                    .map(|outcome| serde_json::to_value(outcome).unwrap())
            })
        };
        let listed = eventually(|| host.snapshot().plugins.iter().any(|p| p.id == "slow")).await;
        let removed = tokio::time::timeout(
            Duration::from_secs(5),
            host.agent_remove(&host.agent_token("slow"), Instant::now() + ALLOWED_FOR),
        )
        .await;
        let put = tokio::time::timeout(Duration::from_secs(5), putting)
            .await
            .map(|joined| joined.map_err(|e| e.to_string()));
        host.shutdown().await;
        assert!(listed);
        assert_eq!(removed, Ok(Ok(())));
        assert_eq!(put, Ok(Ok(Err("changed while waiting".to_string()))));
    }

    /// Removes the agent plugin `x` stored at `path` from a host on `app_data`.
    async fn remove_stored_at(app_data: &Path, path: &Path) -> Result<(), String> {
        let stored = json!({"plugins": [
            {"id": "x", "source": "agent", "path": path, "enabled": false,
                "approvedPath": null, "enabledSeq": null, "generation": 1}],
            "nextSeq": 0});
        std::fs::write(app_data.join("plugins/state.json"), stored.to_string()).unwrap();
        let (host, _) = host_at(app_data);
        host.agent_remove(&host.agent_token("x"), Instant::now() + ALLOWED_FOR)
            .await
    }

    #[tokio::test]
    async fn remove_keeps_what_a_stored_path_reaches_through_dot_dot_or_a_symlinked_agent_folder() {
        let up = temp_dir();
        std::fs::create_dir_all(up.join("plugins/agent")).unwrap();
        std::fs::write(up.join("plugins/keep.txt"), "keep").unwrap();
        let linked = temp_dir();
        let target = temp_dir().join("target");
        std::fs::create_dir_all(target.join("y-1")).unwrap();
        std::fs::write(target.join("y-1/keep.txt"), "keep").unwrap();
        std::fs::create_dir_all(linked.join("plugins")).unwrap();
        std::os::unix::fs::symlink(&target, linked.join("plugins/agent")).unwrap();
        let removed = [
            remove_stored_at(&up, &up.join("plugins/agent/..")).await,
            remove_stored_at(&linked, &linked.join("plugins/agent/y-1")).await,
        ];
        assert_eq!(removed, [Ok(()), Ok(())]);
        assert!(target.join("y-1/keep.txt").is_file());
        assert!(up.join("plugins/keep.txt").is_file());
    }

    #[test]
    fn a_skill_folder_by_the_name_rule_is_accepted_with_or_without_a_matching_name() {
        let (host, _) = host_at(&temp_dir());
        let previewed = [
            json!({"skills/notes/SKILL.md": "---\ndescription: Notes.\n---\nBody"}),
            json!({"skills/notes/SKILL.md": "---\nname: notes\ndescription: Notes.\n---\nBody",
                "skills/notes/references/x.md": "More."}),
        ]
        .map(|files| {
            let mut spec = spec_json("notes", "env", &[]);
            spec["files"] = files;
            let spec: AgentSpec = serde_json::from_value(spec).unwrap();
            host.agent_preview(&spec).map(|_| ())
        });
        assert_eq!(previewed, [Ok(()), Ok(())]);
    }

    #[tokio::test]
    async fn remove_keeps_the_target_of_a_stored_path_with_a_trailing_slash() {
        let app_data = temp_dir();
        let target = temp_dir().join("target");
        std::fs::create_dir_all(&target).unwrap();
        std::fs::write(target.join("keep.txt"), "keep").unwrap();
        std::fs::create_dir_all(app_data.join("plugins/agent")).unwrap();
        std::os::unix::fs::symlink(&target, app_data.join("plugins/agent/y-1")).unwrap();
        let stored = PathBuf::from(format!("{}/", app_data.join("plugins/agent/y-1").display()));
        let removed = remove_stored_at(&app_data, &stored).await;
        assert_eq!(removed, Ok(()));
        assert!(target.join("keep.txt").is_file());
    }

    #[tokio::test]
    async fn a_symlinked_agent_folder_is_neither_read_by_a_preview_nor_deleted_by_remove() {
        let app_data = temp_dir();
        let target = temp_dir().join("target");
        std::fs::create_dir_all(&target).unwrap();
        std::fs::write(target.join("keep.txt"), "keep").unwrap();
        let link = app_data.join("plugins/agent/x-1");
        std::fs::create_dir_all(link.parent().unwrap()).unwrap();
        std::os::unix::fs::symlink(&target, &link).unwrap();
        let stored = json!({"plugins": [
            {"id": "x", "source": "agent", "path": link, "enabled": false,
                "approvedPath": null, "enabledSeq": null, "generation": 1}],
            "nextSeq": 0});
        std::fs::write(app_data.join("plugins/state.json"), stored.to_string()).unwrap();
        let (host, _) = host_at(&app_data);
        let mut spec = spec_json("x", "env", &[]);
        spec["files"] = json!({"keep.txt": "keep"});
        let spec: AgentSpec = serde_json::from_value(spec).unwrap();
        let changed = host.agent_preview(&spec).map(|p| p.files_changed);
        let removed = host
            .agent_remove(&host.agent_token("x"), Instant::now() + ALLOWED_FOR)
            .await;
        assert_eq!(changed, Ok(Some(vec!["keep.txt".to_string()])));
        assert_eq!(removed, Ok(()));
        assert!(target.join("keep.txt").is_file());
    }
}
