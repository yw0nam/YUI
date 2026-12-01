//! Plugins a character's agent adds: write, start, update and remove.

use super::host::Host;
use super::manifest::ServerSpec;
use super::server::Phase;
use super::snapshot::Status;
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::sync::Arc;
use tokio::time::Instant;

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
}

impl Host {
    pub fn agent_token(&self, plugin_id: &str) -> Approval {
        Approval {
            id: plugin_id.to_string(),
            generation: None,
        }
    }

    pub async fn agent_put(
        self: &Arc<Self>,
        _spec: AgentSpec,
        _secrets: BTreeMap<String, String>,
        _added_by: String,
        _approval: &Approval,
        _deadline: Instant,
    ) -> Result<AgentOutcome, String> {
        Err("unimplemented".to_string())
    }

    pub async fn agent_remove(
        &self,
        _approval: &Approval,
        _deadline: Instant,
    ) -> Result<(), String> {
        Err("unimplemented".to_string())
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
        assert!(!outcome.log_tail.is_empty());
        assert!(in_tail, "{:?}", host.log_tail("leaky"));
        let text = text.unwrap_or_default();
        assert!(text.contains(&format!("{logged}\n")), "{text}");
        assert!(!text.contains("sk-test-4242"), "{text}");
        assert!(!value.to_string().contains("sk-test-4242"), "{value}");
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
        let puts: [(&[&str], &[(&str, &str)]); 3] = [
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
        let refused = host.install("notes").await;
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
        let status = host.snapshot().plugins[0].servers[0].status;
        host.shutdown().await;
        let (changed, late) = (
            Err("changed while waiting".to_string()),
            Err("timed out".to_string()),
        );
        assert_eq!(results, [changed.clone(), late.clone(), changed, late]);
        assert_eq!(std::fs::read(&state_path).unwrap(), before);
        assert_eq!(status, Status::Running);
        assert!(!app_data.join("plugins/agent/notes-2").exists());
    }
}
