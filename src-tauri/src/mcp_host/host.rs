//! The host: the listed plugins, the stored state, the published snapshot, and the commands'
//! entry points.

use super::agent;
use super::builtin_skill;
use super::calls::Calls;
use super::catalog;
use super::client::SignalsSink;
use super::launch;
use super::lifecycle::LiveServer;
use super::manifest::{self, Manifest};
use super::orphans::ProcessGroups;
use super::server::PluginLog;
use super::shell_path::LoginPath;
use super::skill_doc;
use super::snapshot::{self, PluginEntry, ServerView, Snapshot};
use super::store::{self, Source, State, StoredPlugin};
use crate::agent_ingress::SignalsPayload;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use time::UtcOffset;

type Emit = Box<dyn Fn(&Snapshot) + Send + Sync>;

pub struct Host {
    /// `<app_data>/plugins`.
    pub(super) dir: PathBuf,
    /// `<log dir>/plugins`.
    pub(super) log_dir: PathBuf,
    pub(super) offset: UtcOffset,
    pub(super) catalog: catalog::Config,
    pub(super) http: reqwest::Client,
    /// Held for a whole install or remove, so two never interleave.
    pub(super) installs: tokio::sync::Mutex<()>,
    emit: Emit,
    pub(super) signals: SignalsSink,
    inner: Mutex<Inner>,
    /// Woken by every published revision.
    pub(super) changed: tokio::sync::Notify,
    pub(super) calls: Calls,
    /// The running servers' process groups, in `groups.json`.
    pub(super) groups: Arc<ProcessGroups>,
    pub(super) login_path: LoginPath,
}

pub(super) struct Inner {
    /// `Err` while `state.json` is unreadable: nothing is listed and nothing is written.
    pub(super) state: Result<State, String>,
    pub(super) live: HashMap<String, Live>,
    pub(super) published: Snapshot,
    pub(super) next_epoch: u64,
    /// Plugins whose old servers stop during an update; enable and retry refuse them.
    pub(super) updating: HashSet<String>,
}

pub(super) struct Live {
    pub(super) manifest: Result<Manifest, String>,
    pub(super) log: Arc<PluginLog>,
    pub(super) servers: Vec<LiveServer>,
}

/// The skill a topic names: a declared one cloned out of the lock, or a built-in.
enum Selected {
    Declared(manifest::Skill),
    Builtin(&'static builtin_skill::Skill),
}

/// The declared skill with the longest name and `/` starting `topic`.
fn selected_declared<'t>(
    declared: &[&manifest::Skill],
    topic: &'t str,
) -> Result<(Selected, Option<&'t str>), String> {
    skill_doc::resolve(declared, topic)
        .map(|(skill, rel)| (Selected::Declared((*skill).clone()), rel))
        .ok_or_else(|| format!("unknown plugin skill: {topic}"))
}

impl Host {
    pub fn new(
        app_data: Result<PathBuf, String>,
        log_dir: &Path,
        offset: UtcOffset,
        catalog: catalog::Config,
        emit: impl Fn(&Snapshot) + Send + Sync + 'static,
        signals: impl Fn(SignalsPayload) + Send + Sync + 'static,
        login_path: LoginPath,
    ) -> Arc<Self> {
        // Without an app data dir the state is `Err`, so nothing ever reads or writes `dir`.
        let dir = app_data.as_deref().unwrap_or(Path::new("")).join("plugins");
        let log_dir = log_dir.join("plugins");
        // Windows records no groups: a server's job object ends its tree when the app dies.
        let groups =
            ProcessGroups::open((app_data.is_ok() && cfg!(unix)).then(|| dir.join("groups.json")));
        let state_path = dir.join("state.json");
        let state = app_data.and_then(|_| {
            let loaded = store::load(&state_path);
            if let Err(e) = &loaded {
                log::error!("mcp_host_state_unreadable error={e}");
            }
            loaded
        });
        // The file still exists only when it was there and parsed.
        if let Ok(state) = &state {
            if state_path.exists() {
                agent::sweep(&dir, state);
            }
        }
        let live = state
            .iter()
            .flat_map(|s| &s.plugins)
            .map(|p| {
                let live = Live::new(p, manifest::read(&p.path), &dir, &log_dir, offset);
                (p.id.clone(), live)
            })
            .collect();
        let mut inner = Inner {
            state,
            live,
            published: Snapshot {
                revision: 0,
                plugins: Vec::new(),
            },
            next_epoch: 0,
            updating: HashSet::new(),
        };
        inner.published.plugins = inner.entries();
        Arc::new(Self {
            dir,
            log_dir,
            offset,
            catalog,
            http: catalog::client(),
            installs: tokio::sync::Mutex::new(()),
            emit: Box::new(emit),
            signals: Arc::new(signals),
            inner: Mutex::new(inner),
            changed: tokio::sync::Notify::new(),
            calls: Calls::default(),
            groups,
            login_path,
        })
    }

    pub fn snapshot(&self) -> Snapshot {
        self.lock().published.clone()
    }

    pub fn log_tail(&self, plugin_id: &str) -> Result<Vec<String>, String> {
        let inner = self.lock();
        let live = inner
            .live
            .get(plugin_id)
            .ok_or_else(|| unknown(plugin_id))?;
        Ok(live.log.tail())
    }

    /// The live servers of one plugin, from the manifest it declares.
    pub(super) fn live(&self, plugin: &StoredPlugin, manifest: Result<Manifest, String>) -> Live {
        Live::new(plugin, manifest, &self.dir, &self.log_dir, self.offset)
    }

    /// Lists the plugin in `folder` as disabled and without consent.
    pub fn add(&self, folder: PathBuf) -> Result<String, String> {
        let mut inner = self.lock();
        let mut state = writable(&inner.state)?.clone();
        let manifest = manifest::read(&folder)?;
        let id = manifest.id.clone();
        if state.plugin(&id).is_some() {
            return Err(listed(&id));
        }
        let plugin = StoredPlugin {
            id: id.clone(),
            source: Source::Local,
            path: folder,
            enabled: false,
            approved_path: None,
            enabled_seq: None,
            secrets: BTreeMap::new(),
            added_by: None,
            generation: None,
        };
        let live = self.live(&plugin, Ok(manifest));
        state.plugins.push(plugin);
        self.save(&mut inner, state)?;
        inner.live.insert(id.clone(), live);
        self.publish(&mut inner);
        Ok(id)
    }

    /// Records consent to the plugin's current path, enables it, and starts its servers.
    pub async fn enable(self: &Arc<Self>, plugin_id: &str) -> Result<(), String> {
        let tickets = {
            let mut inner = self.lock();
            inner.not_updating(plugin_id)?;
            let mut state = writable(&inner.state)?.clone();
            let next_seq = state.next_seq;
            let plugin = state
                .plugin_mut(plugin_id)
                .ok_or_else(|| unknown(plugin_id))?;
            if plugin.enabled && plugin.consented() {
                return Ok(());
            }
            plugin.enabled = true;
            plugin.approved_path = Some(plugin.path.clone());
            plugin.enabled_seq = Some(next_seq);
            let live = self.live(plugin, manifest::read(&plugin.path));
            state.next_seq += 1;
            self.save(&mut inner, state)?;
            inner.live.insert(plugin_id.to_string(), live);
            let tickets = inner.tickets(plugin_id, |_| true);
            self.publish(&mut inner);
            tickets
        };
        self.start(tickets).await;
        Ok(())
    }

    pub async fn disable(&self, plugin_id: &str) -> Result<(), String> {
        let stopping = {
            let mut inner = self.lock();
            let mut state = writable(&inner.state)?.clone();
            state
                .plugin_mut(plugin_id)
                .ok_or_else(|| unknown(plugin_id))?
                .enabled = false;
            self.save(&mut inner, state)?;
            let stopping = inner.stop_servers(|id, _| id == plugin_id);
            self.publish(&mut inner);
            stopping
        };
        self.stop(stopping).await;
        Ok(())
    }

    /// Stops the server if it runs, then starts it again; its plugin must be enabled.
    pub async fn retry(self: &Arc<Self>, server_id: &str) -> Result<(), String> {
        let (stopping, tickets) = {
            let mut inner = self.lock();
            let plugin_id = server_id.split_once('/').map_or(server_id, |(id, _)| id);
            inner.not_updating(plugin_id)?;
            let active = writable(&inner.state)?
                .plugin(plugin_id)
                .is_some_and(|p| p.enabled && p.consented());
            let known = inner
                .live
                .get(plugin_id)
                .is_some_and(|live| live.servers.iter().any(|ls| ls.entry.id == server_id));
            if !known {
                return Err(format!("unknown plugin server: {server_id}"));
            }
            if !active {
                return Err(format!("plugin not enabled: {plugin_id}"));
            }
            let stopping = inner.stop_servers(|_, ls| ls.entry.id == server_id);
            let tickets = inner.tickets(plugin_id, |ls| ls.entry.id == server_id);
            self.publish(&mut inner);
            (stopping, tickets)
        };
        self.stop(stopping).await;
        self.start(tickets).await;
        Ok(())
    }

    /// Starts every enabled plugin whose consent holds.
    pub async fn start_enabled(self: &Arc<Self>) {
        let tickets = {
            let mut inner = self.lock();
            let ids: Vec<String> = inner
                .state
                .iter()
                .flat_map(|s| &s.plugins)
                .filter(|p| p.enabled && p.consented())
                .map(|p| p.id.clone())
                .collect();
            let tickets: Vec<_> = ids
                .iter()
                .flat_map(|id| inner.tickets(id, |_| true))
                .collect();
            self.publish(&mut inner);
            tickets
        };
        self.start_per_plugin(tickets).await;
    }

    /// Calls a declared tool; hidden and unknown names are refused.
    pub async fn call(
        &self,
        window: &str,
        call_id: &str,
        name: &str,
        arguments: serde_json::Value,
        preset_id: &str,
    ) -> Result<serde_json::Value, String> {
        // Registered under the host lock, so a stop that takes this server afterwards cancels it.
        let (call, peer, tool) = {
            let inner = self.lock();
            inner
                .published
                .plugins
                .iter()
                .flat_map(|p| p.tools.iter().map(move |t| (&p.id, t)))
                .find(|(_, t)| t.name == name)
                .and_then(|(plugin_id, tool)| {
                    let ls = inner.live.get(plugin_id)?.servers.iter();
                    let server = ls
                        .filter(|ls| ls.entry.id == tool.server)
                        .find_map(|ls| ls.running.as_ref())?;
                    Some((server.peer().clone(), tool.clone()))
                })
                .ok_or_else(|| format!("unknown plugin tool: {name}"))
                .and_then(|(peer, tool)| {
                    let call = self.calls.register(window, call_id, &tool.server)?;
                    Ok((call, peer, tool))
                })?
        };
        self.calls
            .call(call, &peer, &tool, arguments, preset_id)
            .await
    }

    pub fn cancel(&self, window: &str, call_id: &str) {
        self.calls.cancel(window, call_id);
    }

    /// Cancels every call the window started; runs when the window is destroyed.
    pub fn cancel_window(&self, window: &str) {
        self.calls.cancel_window(window);
    }

    /// A built-in or declared skill's body, or for `<skill>/<file>.md` its sibling's, read now.
    /// With `plugin_id`, any skill of that enabled and consented plugin, also one another
    /// plugin's skill of the same name hides. An exact declared name wins over a built-in prefix.
    pub fn skill(&self, plugin_id: Option<&str>, topic: &str) -> Result<String, String> {
        let (selected, rel) = {
            let inner = self.lock();
            let declared: Vec<&manifest::Skill> = inner
                .published
                .plugins
                .iter()
                .filter(|p| plugin_id.is_none_or(|id| p.id == id))
                .filter_map(|p| Some((p, inner.live.get(&p.id)?.manifest.as_ref().ok()?)))
                .flat_map(|(p, m)| {
                    m.skills.iter().filter(move |s| match plugin_id {
                        Some(_) => p.enabled && p.consented,
                        None => p.skills.iter().any(|e| e.name == s.name && !e.hidden),
                    })
                })
                .collect();
            if let Some(skill) = declared.iter().find(|s| s.name == topic) {
                (Selected::Declared((*skill).clone()), None)
            } else if plugin_id.is_none() {
                if let Some((skill, rel)) = skill_doc::resolve(builtin_skill::SKILLS, topic) {
                    (Selected::Builtin(skill), rel)
                } else {
                    selected_declared(&declared, topic)?
                }
            } else {
                selected_declared(&declared, topic)?
            }
        };
        match selected {
            Selected::Declared(skill) => skill_doc::serve(skill_doc::Source::Folder(&skill), rel),
            Selected::Builtin(skill) => skill_doc::serve(skill_doc::Source::Builtin(skill), rel),
        }
    }

    /// Stops every server without publishing.
    pub async fn shutdown(&self) {
        let stopping = self.lock().stop_servers(|_, _| true);
        self.stop(stopping).await;
    }

    pub(super) fn save(&self, inner: &mut Inner, state: State) -> Result<(), String> {
        store::save(&self.dir.join("state.json"), &state)
            .map_err(|e| format!("plugin state write failed: {e}"))?;
        inner.state = Ok(state);
        Ok(())
    }

    /// Emits a new revision when the snapshot changed.
    pub(super) fn publish(&self, inner: &mut Inner) {
        let plugins = inner.entries();
        if plugins == inner.published.plugins {
            return;
        }
        inner.published = Snapshot {
            revision: inner.published.revision + 1,
            plugins,
        };
        (self.emit)(&inner.published);
        self.changed.notify_waiters();
    }

    pub(super) fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }
}

impl Inner {
    fn not_updating(&self, plugin_id: &str) -> Result<(), String> {
        if self.updating.contains(plugin_id) {
            return Err(format!("plugin update in progress: {plugin_id}"));
        }
        Ok(())
    }

    fn entries(&self) -> Vec<PluginEntry> {
        let Ok(state) = &self.state else {
            return Vec::new();
        };
        let mut entries: Vec<PluginEntry> = state
            .plugins
            .iter()
            .filter_map(|p| {
                let live = self.live.get(&p.id)?;
                let views: Vec<ServerView> = live
                    .servers
                    .iter()
                    .map(|ls| ServerView {
                        entry: &ls.entry,
                        tools: ls.running.as_ref().map_or(&[], |s| &s.tools),
                    })
                    .collect();
                Some(snapshot::plugin_entry(p, &live.manifest, &views))
            })
            .collect();
        snapshot::resolve(&mut entries);
        entries
    }
}

impl Live {
    fn new(
        plugin: &StoredPlugin,
        manifest: Result<Manifest, String>,
        dir: &Path,
        log_dir: &Path,
        offset: UtcOffset,
    ) -> Self {
        let data = launch::data_dir(dir, &plugin.id);
        let servers = manifest
            .iter()
            .flat_map(|m| &m.servers)
            .map(|spec| LiveServer::new(&plugin.id, spec, &plugin.path, &data))
            .collect();
        Self {
            manifest,
            log: Arc::new(PluginLog::new(
                log_dir.to_path_buf(),
                &plugin.id,
                offset,
                &plugin.secrets,
            )),
            servers,
        }
    }
}

pub(super) fn writable(state: &Result<State, String>) -> Result<&State, String> {
    state
        .as_ref()
        .map_err(|e| format!("plugin state unreadable: {e}"))
}

pub(super) fn unknown(plugin_id: &str) -> String {
    format!("unknown plugin: {plugin_id}")
}

pub(super) fn listed(plugin_id: &str) -> String {
    format!("plugin already listed: {plugin_id}")
}

#[cfg(all(test, unix))]
mod tests {
    use super::super::snapshot::{PluginEntry, Status};
    use super::super::test_support::{
        fixture_copy, host_at, no_catalog, require_python, running, temp_dir,
    };
    use super::*;
    use serde_json::{json, Value};

    fn plugin<'a>(snapshot: &'a Snapshot, id: &str) -> &'a PluginEntry {
        snapshot
            .plugins
            .iter()
            .find(|p| p.id == id)
            .unwrap_or_else(|| panic!("{id} not listed: {snapshot:?}"))
    }

    fn tool_names(entry: &PluginEntry) -> Vec<&str> {
        entry.tools.iter().map(|t| t.name.as_str()).collect()
    }

    #[tokio::test]
    async fn enable_records_consent_that_a_new_host_honours_until_the_path_changes() {
        require_python();
        let app_data = temp_dir();
        let folder = fixture_copy("yui-test");
        let (host, _) = host_at(&app_data);
        assert_eq!(host.add(folder.clone()), Ok("yui-test".to_string()));
        host.enable("yui-test").await.unwrap();
        host.shutdown().await;
        let state_path = app_data.join("plugins/state.json");
        let stored: Value =
            serde_json::from_str(&std::fs::read_to_string(&state_path).unwrap()).unwrap();
        assert_eq!(
            stored,
            json!({"plugins": [{"id": "yui-test", "source": "local", "path": folder,
                "enabled": true, "approvedPath": folder, "enabledSeq": 0}], "nextSeq": 1,
                "nextGeneration": 1})
        );

        let (again, _) = host_at(&app_data);
        again.start_enabled().await;
        let entry = plugin(&again.snapshot(), "yui-test").clone();
        again.shutdown().await;
        assert!(entry.enabled && entry.consented);
        assert_eq!(entry.servers[0].status, Status::Running);

        let moved = fixture_copy("yui-test");
        let mut stored = stored;
        stored["plugins"][0]["path"] = json!(moved);
        std::fs::write(&state_path, stored.to_string()).unwrap();
        let (elsewhere, _) = host_at(&app_data);
        elsewhere.start_enabled().await;
        let entry = plugin(&elsewhere.snapshot(), "yui-test").clone();
        assert_eq!(entry.path, moved);
        assert!(entry.enabled && !entry.consented);
        assert_eq!(entry.servers[0].status, Status::Stopped);
    }

    #[tokio::test]
    async fn a_server_entry_names_its_expanded_launch_command() {
        let app_data = temp_dir();
        let (host, _) = host_at(&app_data);
        let root = fixture_copy("yui-test");
        let expected = format!("python3 {}/server.py literal;$(not-run)", root.display());
        host.add(root).unwrap();
        let snapshot = host.snapshot();
        let entry = plugin(&snapshot, "yui-test");
        let main = entry.servers.iter().find(|s| s.name == "main").unwrap();
        assert_eq!(
            serde_json::to_value(main).unwrap()["command"],
            json!(expected)
        );
    }

    #[tokio::test]
    async fn a_later_plugin_runs_but_its_colliding_names_stay_hidden_until_the_holder_turns_off() {
        require_python();
        let app_data = temp_dir();
        let (host, _) = host_at(&app_data);
        for id in ["yui-a", "yui-b"] {
            host.add(fixture_copy(id)).unwrap();
            host.enable(id).await.unwrap();
        }
        let snapshot = host.snapshot();
        let (a, b) = (plugin(&snapshot, "yui-a"), plugin(&snapshot, "yui-b"));
        assert_eq!(b.servers[0].status, Status::Running);
        assert_eq!(
            tool_names(a),
            ["echo_args", "echo_meta", "slow", "spawn_child", "notify"]
        );
        assert_eq!(
            serde_json::to_value(&a.hidden).unwrap(),
            json!([{"kind": "tool", "name": "body_action", "holder": "builtin"}])
        );
        assert!(b.tools.is_empty());
        let hidden: Vec<(&str, bool)> = b
            .skills
            .iter()
            .map(|s| (s.name.as_str(), s.hidden))
            .collect();
        assert_eq!(hidden, [("hello", true)]);
        assert_eq!(
            serde_json::to_value(&b.hidden).unwrap(),
            json!([
                {"kind": "tool", "name": "echo_args", "holder": "yui-a"},
                {"kind": "tool", "name": "echo_meta", "holder": "yui-a"},
                {"kind": "tool", "name": "slow", "holder": "yui-a"},
                {"kind": "tool", "name": "spawn_child", "holder": "yui-a"},
                {"kind": "tool", "name": "body_action", "holder": "builtin"},
                {"kind": "tool", "name": "notify", "holder": "yui-a"},
                {"kind": "skill", "name": "hello", "holder": "yui-a"}
            ])
        );

        host.disable("yui-a").await.unwrap();
        let after = host.snapshot();
        let b = plugin(&after, "yui-b");
        assert_eq!(
            tool_names(b),
            ["echo_args", "echo_meta", "slow", "spawn_child", "notify"]
        );
        assert_eq!(
            (b.skills[0].name.as_str(), b.skills[0].hidden),
            ("hello", false)
        );
        assert_eq!(
            serde_json::to_value(&b.hidden).unwrap(),
            json!([{"kind": "tool", "name": "body_action", "holder": "builtin"}])
        );
        host.shutdown().await;
    }

    #[tokio::test]
    async fn every_change_emits_one_snapshot_one_revision_higher() {
        require_python();
        let app_data = temp_dir();
        let (host, emitted) = host_at(&app_data);
        assert_eq!(host.snapshot().revision, 0);
        host.add(fixture_copy("yui-test")).unwrap();
        host.enable("yui-test").await.unwrap();
        host.disable("yui-test").await.unwrap();
        let emitted = emitted.lock().unwrap();
        let revisions: Vec<u64> = emitted.iter().map(|s| s.revision).collect();
        assert_eq!(revisions, [1, 2, 3, 4]);
        let statuses: Vec<Status> = emitted
            .iter()
            .map(|s| s.plugins[0].servers[0].status)
            .collect();
        assert_eq!(
            statuses,
            [
                Status::Stopped,
                Status::Starting,
                Status::Running,
                Status::Stopped
            ]
        );
        assert_eq!(host.snapshot(), emitted[3]);
    }

    #[test]
    fn invalid_state_json_moves_aside_and_the_host_starts_empty() {
        let app_data = temp_dir();
        let plugins = app_data.join("plugins");
        std::fs::create_dir_all(&plugins).unwrap();
        std::fs::write(plugins.join("state.json"), "{not json").unwrap();
        let (host, _) = host_at(&app_data);
        assert!(host.snapshot().plugins.is_empty());
        assert!(!plugins.join("state.json").exists());
        assert_eq!(
            std::fs::read_to_string(plugins.join("state.json.bad")).unwrap(),
            "{not json"
        );
        assert_eq!(
            host.add(fixture_copy("yui-test")),
            Ok("yui-test".to_string())
        );
    }

    #[tokio::test]
    async fn an_unreadable_state_file_lists_nothing_and_refuses_every_write() {
        let app_data = temp_dir();
        let state_path = app_data.join("plugins/state.json");
        std::fs::create_dir_all(&state_path).unwrap();
        let (host, _) = host_at(&app_data);
        assert!(host.snapshot().plugins.is_empty());
        let refused = host.enable("yui-test").await.unwrap_err();
        assert!(
            refused.starts_with("plugin state unreadable: "),
            "{refused}"
        );
        let refused = host.add(fixture_copy("yui-test")).unwrap_err();
        assert!(
            refused.starts_with("plugin state unreadable: "),
            "{refused}"
        );
        assert!(state_path.is_dir());
    }

    #[tokio::test]
    async fn skill_reads_a_body_and_an_unknown_skill_or_a_hidden_tool_is_refused() {
        require_python();
        let host = running("yui-test").await;
        assert_eq!(
            host.skill(None, "hello"),
            Ok("Say hello to the user.".to_string())
        );
        assert_eq!(
            host.skill(None, "nope"),
            Err("unknown plugin skill: nope".to_string())
        );
        assert_eq!(
            host.call("pet-a", "c1", "body_action", json!({}), "preset-1")
                .await,
            Err("unknown plugin tool: body_action".to_string())
        );
        host.shutdown().await;
    }

    #[test]
    fn the_built_in_add_plugin_skill_links_its_sibling_documents_through_help_calls() {
        let (host, _) = host_at(&temp_dir());
        assert_eq!(
            host.skill(None, "add-plugin"),
            Ok(r#"# Add a capability

The user approves every add, update and remove on a card that shows the launch command, the files and the key names.

1. Ask the user what the character should be able to do, and whether it is for YUI only or also for another channel, such as Telegram. Done when the user has answered both.

2. If it is for another channel, or it must run on this agent's own machine (its files, its GPU), or it is a remote MCP server reached by a URL: attach it in this agent's own runtime, as that runtime documents. Tell the user it is attached there, and stop. Done when the user has heard that.

3. Ask the user before installing anything. Choose [an existing server](help("plugin:add-plugin/attach-existing.md")) when a published one does the job, or [a small server you write](help("plugin:add-plugin/write-a-server.md")) when none does. Done when the user approves the package or the code, and names the keys it needs, or says there are none.

4. If the server needs a key, ask the user to have it ready before you add, because the card closes after 60 s. Done when the user says it is ready.

5. Add it with `yui.plugins.add` through `yui_run`; `help()` prints its arguments. Then act on the answer:
   - `running: <n> tools (<names>)`: go to step 6.
   - `starting: …`: call `yui.plugins.list()` again later until the tools appear, then go to step 6.
   - `failed: …`: follow [the failure](help("plugin:add-plugin/update-remove.md")).
   - `denied` or `denied: no answer in 60 s`: tell the user nothing was added, and stop. Add again only when the user asks.
   - `error: a request is already waiting`: wait for the open card to close, then add again.
   - `changed while waiting` or `timed out`: call `yui.plugins.list()` to see what runs, then add again if it is still missing.
   - `error: id taken`: ask the user which name to use.
   - `invalid <field>: <why>`: fix that field, then add again.

   Done when step 6 can run.

6. Prove the capability: call `yui.plugins.list()` to see the tool names, then `yui.plugins.call` once with a real request from the user. Done when a tool result answers that request.

7. Tell the user what the character can do now, and that an update or a removal asks for approval again ([update or remove](help("plugin:add-plugin/update-remove.md"))). Done when the user confirms the reply used the new tool."#
                .to_string())
        );
    }

    #[test]
    fn a_built_in_sibling_document_is_served_verbatim() {
        let (host, _) = host_at(&temp_dir());
        assert_eq!(
            host.skill(None, "add-plugin/attach-existing.md"),
            Ok(r#"# Attach an existing server

YUI starts the server on the user's computer, not where this agent runs.

1. Call `yui.info.read().os` and choose a launcher that runs on that OS: `npx -y <package>` for an npm package, or `uvx <package>` for a Python one. Done when you hold the launcher and the package name.

2. Split the command into argv entries, one argument per entry, such as `["-y", "<package>", "--flag", "value"]`. Use `${CLAUDE_PLUGIN_DATA}` for any path the server writes, because `~` is not expanded. Done when each entry is one argument and the command has no pipe, `&&` or other shell syntax.

3. Read the package's README for the key names it reads. Put each name in `secrets`; the user types each value on the card, and the value never reaches you. Done when every key the README names is listed in `secrets`, or the README names none.

4. Go to the add step of this skill with the command and its arguments. A first run may download the package, and then the answer is `starting`. Done when the add answers `running` or `starting`.
"#
                .to_string())
        );
    }

    #[tokio::test]
    async fn a_declared_skill_named_add_plugin_slash_x_is_read_exactly() {
        require_python();
        let folder = fixture_copy("yui-exact");
        let skill = folder.join("skills/add-plugin-x");
        std::fs::create_dir(&skill).unwrap();
        std::fs::write(
            skill.join("SKILL.md"),
            "---\nname: add-plugin/x\ndescription: A declared skill with the built-in's prefix.\n---\n\nDeclared text.",
        )
        .unwrap();
        let (host, _) = host_at(&temp_dir());
        host.add(folder).unwrap();
        host.enable("yui-exact").await.unwrap();
        assert_eq!(
            host.skill(None, "add-plugin/x"),
            Ok("Declared text.".to_string())
        );
        assert_eq!(
            host.skill(None, "add-plugin/attach-existing.md")
                .unwrap()
                .lines()
                .next(),
            Some("# Attach an existing server")
        );
        host.shutdown().await;
    }

    #[tokio::test]
    async fn a_plugin_skill_named_add_plugin_is_hidden_behind_the_builtin() {
        require_python();
        let folder = fixture_copy("yui-conflict");
        let skill = folder.join("skills/add-plugin");
        std::fs::create_dir(&skill).unwrap();
        std::fs::write(
            skill.join("SKILL.md"),
            "---\nname: add-plugin\ndescription: A plugin's own add-plugin.\n---\n\nPlugin text.",
        )
        .unwrap();
        let (host, _) = host_at(&temp_dir());
        host.add(folder).unwrap();
        host.enable("yui-conflict").await.unwrap();
        let snapshot = host.snapshot();
        let entry = plugin(&snapshot, "yui-conflict");
        let skills: Vec<(&str, bool)> = entry
            .skills
            .iter()
            .map(|s| (s.name.as_str(), s.hidden))
            .collect();
        assert_eq!(skills, [("add-plugin", true), ("hello", false)]);
        assert_eq!(
            host.skill(None, "add-plugin").unwrap().lines().next(),
            Some("# Add a capability")
        );
        assert_eq!(
            serde_json::to_value(&entry.hidden).unwrap(),
            json!([
                {"kind": "tool", "name": "body_action", "holder": "builtin"},
                {"kind": "skill", "name": "add-plugin", "holder": "builtin"}
            ])
        );
        host.shutdown().await;
    }

    #[tokio::test]
    async fn a_skill_states_its_invocation_flags_and_argument_hint_in_the_snapshot() {
        require_python();
        let folder = fixture_copy("yui-flags");
        let skill = folder.join("skills/notes");
        std::fs::create_dir(&skill).unwrap();
        std::fs::write(
            skill.join("SKILL.md"),
            "---\nname: notes\ndescription: Reads notes.\ndisable-model-invocation: true\nuser-invocable: false\nargument-hint: \"[date]\"\n---\n\nRead the notes.",
        )
        .unwrap();
        let (host, _) = host_at(&temp_dir());
        host.add(folder).unwrap();
        host.enable("yui-flags").await.unwrap();
        let snapshot = host.snapshot();
        assert_eq!(
            serde_json::to_value(&plugin(&snapshot, "yui-flags").skills).unwrap(),
            json!([
                {"name": "hello", "description": "Says hello.", "modelInvocable": true,
                    "userInvocable": true, "argumentHint": null, "hidden": false},
                {"name": "notes", "description": "Reads notes.", "modelInvocable": false,
                    "userInvocable": false, "argumentHint": "[date]", "hidden": false}
            ])
        );
        host.shutdown().await;
    }

    /// A running `yui-docs` whose `hello` skill links sibling documents, beside skills `a` and `a/b`.
    async fn skill_docs() -> Arc<Host> {
        require_python();
        let folder = fixture_copy("yui-docs");
        let hello = folder.join("skills/hello");
        let write = |path: &str, text: &str| std::fs::write(hello.join(path), text).unwrap();
        write(
            "SKILL.md",
            "---\nname: hello\ndescription: Says hello.\n---\n\nRead [ref](ref.md), [deep](refs/deep.md), [angle](<ref.md>) and `[ref](ref.md)`, not [web](https://x/y.md), [up](../x.md), [big](big.md), \\[x](ref.md) or ![x](ref.md).\n\n```md\n[ref](ref.md)\n```\n\n    [ref](ref.md)\n",
        );
        write("ref.md", "---\ntitle: ref\n---\n\nReference text.\n");
        std::fs::create_dir(hello.join("refs")).unwrap();
        write("refs/deep.md", "Deep: [peer](peer.md).\n");
        write("refs/peer.md", "Peer.\n");
        write("big.md", &"x".repeat(300 * 1024));
        std::os::unix::fs::symlink("../../server.py", hello.join("out.md")).unwrap();
        for (dir, name) in [("a", "a"), ("ab", "a/b")] {
            let skill = folder.join("skills").join(dir);
            std::fs::create_dir(&skill).unwrap();
            let front =
                format!("---\nname: {name}\ndescription: Skill {name}.\n---\n\nSkill {name}.");
            std::fs::write(skill.join("SKILL.md"), front).unwrap();
        }
        std::fs::write(folder.join("skills/ab/ref.md"), "B ref.").unwrap();
        let (host, _) = host_at(&temp_dir());
        host.add(folder).unwrap();
        host.enable("yui-docs").await.unwrap();
        host
    }

    #[tokio::test]
    async fn a_skill_body_links_its_sibling_documents_through_help_calls() {
        let host = skill_docs().await;
        assert_eq!(
            host.skill(None, "hello"),
            Ok("Read [ref](help(\"plugin:hello/ref.md\")), [deep](help(\"plugin:hello/refs/deep.md\")), [angle](help(\"plugin:hello/ref.md\")) and `[ref](ref.md)`, not [web](https://x/y.md), [up](../x.md), [big](big.md), \\[x](ref.md) or ![x](ref.md).\n\n```md\n[ref](ref.md)\n```\n\n    [ref](ref.md)".to_string())
        );
        host.shutdown().await;
    }

    #[tokio::test]
    async fn a_sibling_document_is_served_and_a_path_outside_the_rules_is_refused() {
        let host = skill_docs().await;
        assert_eq!(
            host.skill(None, "hello/ref.md"),
            Ok("Reference text.".to_string())
        );
        let refused = [
            "hello/out.md",
            "hello/../x.md",
            "hello/a.txt",
            "hello/a/b/c.md",
            "hello/big.md",
            "hello/a/C:x.md",
            "hello/a\\b.md",
        ];
        assert_eq!(
            refused.map(|topic| host.skill(None, topic)),
            refused.map(|topic| Err(format!("invalid skill file: {topic}")))
        );
        assert_eq!(
            host.skill(None, "hello/none.md"),
            Err("unknown skill file: hello/none.md".to_string())
        );
        host.shutdown().await;
    }

    #[tokio::test]
    async fn a_skill_name_holding_a_slash_resolves_exactly_and_by_its_longest_prefix() {
        let host = skill_docs().await;
        assert_eq!(host.skill(None, "a/b"), Ok("Skill a/b.".to_string()));
        assert_eq!(host.skill(None, "a/b/ref.md"), Ok("B ref.".to_string()));
        host.shutdown().await;
    }

    #[tokio::test]
    async fn a_link_in_a_nested_document_resolves_against_its_folder() {
        let host = skill_docs().await;
        assert_eq!(
            host.skill(None, "hello/refs/deep.md"),
            Ok("Deep: [peer](help(\"plugin:hello/refs/peer.md\")).\n".to_string())
        );
        host.shutdown().await;
    }

    #[tokio::test]
    async fn without_an_app_data_dir_the_host_lists_nothing_and_refuses_every_write() {
        let host = Host::new(
            Err("no home folder".into()),
            &temp_dir(),
            UtcOffset::UTC,
            no_catalog(),
            |_| {},
            |_| {},
            LoginPath::none(),
        );
        assert!(host.snapshot().plugins.is_empty());
        let refused = Err("plugin state unreadable: no home folder".to_string());
        assert_eq!(host.enable("yui-test").await, refused);
        assert_eq!(host.add(fixture_copy("yui-test")).map(|_| ()), refused);
    }
}
