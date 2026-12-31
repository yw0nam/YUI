//! Lists the Catalog and installs, updates, and removes plugins: download, sha256, unpack, switch.

use super::catalog::{self, CatalogEntry, Release};
use super::error::{ErrorCode, HostError};
use super::host::{listed, unknown, writable, Host};
use super::launch;
use super::manifest;
use super::store::{Source, StoredPlugin};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

impl Host {
    pub async fn catalog(&self) -> Result<Vec<CatalogEntry>, HostError> {
        catalog::list(&self.http, &self.catalog).await
    }

    /// Installs the Catalog version of the plugin, or switches an installed Catalog plugin to it.
    pub async fn install(self: &Arc<Self>, plugin_id: &str) -> Result<(), HostError> {
        let _installs = self.installs.lock().await;
        if writable(&self.lock().state)?
            .plugin(plugin_id)
            .is_some_and(|p| matches!(p.source, Source::Local | Source::Agent))
        {
            return Err(listed(plugin_id).into());
        }
        let release = catalog::resolve(&self.http, &self.catalog, plugin_id).await?;
        let current = self
            .lock()
            .live
            .get(plugin_id)
            .and_then(|live| live.manifest.as_ref().ok())
            .is_some_and(|m| m.version.as_ref() == Some(&release.version));
        if current {
            return Ok(());
        }
        let bytes = catalog::download(&self.http, &release.url).await?;
        if !format!("{:x}", Sha256::digest(&bytes)).eq_ignore_ascii_case(&release.sha256) {
            let asset = release.url.rsplit('/').next().unwrap_or(&release.url);
            return Err(HostError {
                code: Some(ErrorCode::ChecksumMismatch),
                message: format!("checksum mismatch: {asset}"),
            });
        }
        let stored_path = writable(&self.lock().state)?
            .plugin(plugin_id)
            .map(|plugin| plugin.path.clone());
        let path = unpack(
            &self.dir.join("installed").join(plugin_id),
            stored_path.as_deref(),
            &release,
            &bytes,
        )?;

        let (stopping, tickets, old) = {
            let mut inner = self.lock();
            let mut state = writable(&inner.state)?.clone();
            let Some(plugin) = state.plugin_mut(plugin_id) else {
                let plugin = StoredPlugin {
                    id: plugin_id.to_string(),
                    source: release.source,
                    path: path.clone(),
                    enabled: false,
                    approved_path: None,
                    enabled_seq: None,
                    secrets: BTreeMap::new(),
                    added_by: None,
                    generation: None,
                };
                let live = self.live(&plugin, manifest::read(&plugin.path));
                state.plugins.push(plugin);
                if let Err(error) = self.save(&mut inner, state) {
                    let _ = remove_dir(&path);
                    return Err(error.into());
                }
                inner.live.insert(plugin_id.to_string(), live);
                self.publish(&mut inner);
                return Ok(());
            };
            // An `add` or an agent's put ran while this one downloaded.
            if matches!(plugin.source, Source::Local | Source::Agent) {
                let _ = remove_dir(&path);
                return Err(listed(plugin_id).into());
            }
            let keeps_consent = release.source == Source::Official && plugin.consented();
            plugin.approved_path = keeps_consent.then(|| path.clone());
            plugin.source = release.source;
            let old = std::mem::replace(&mut plugin.path, path.clone());
            let run = plugin.enabled && plugin.consented();
            let live = self.live(plugin, manifest::read(&plugin.path));
            if let Err(error) = self.save(&mut inner, state) {
                if old != path {
                    let _ = remove_dir(&path);
                }
                return Err(error.into());
            }
            let stopping = inner.stop_servers(|id, _| id == plugin_id);
            inner.live.insert(plugin_id.to_string(), live);
            inner.updating.insert(plugin_id.to_string());
            let tickets = if run {
                inner.tickets(plugin_id, |_| true)
            } else {
                Vec::new()
            };
            self.publish(&mut inner);
            (stopping, tickets, old)
        };
        self.stop(stopping).await;
        self.lock().updating.remove(plugin_id);
        if old != path {
            if let Err(e) = remove_stopped_dir(&old).await {
                log::warn!(
                    "mcp_host_old_version_not_removed path={} error={e}",
                    old.display()
                );
            }
        }
        self.start(tickets).await;
        Ok(())
    }

    /// Stops and unlists the plugin, deletes its data and, for a Catalog plugin, its versions.
    pub async fn remove(&self, plugin_id: &str) -> Result<(), String> {
        let installs = self.installs.lock().await;
        self.remove_entry(installs, plugin_id, |_| Ok(())).await
    }

    /// `remove` of a plugin `allow` accepts, under the held `installs` lock; an agent plugin's
    /// folder goes too.
    pub(super) async fn remove_entry(
        &self,
        _installs: tokio::sync::MutexGuard<'_, ()>,
        plugin_id: &str,
        allow: impl Fn(&StoredPlugin) -> Result<(), String>,
    ) -> Result<(), String> {
        let (stopping, removed) = {
            let mut inner = self.lock();
            let mut state = writable(&inner.state)?.clone();
            let index = state
                .plugins
                .iter()
                .position(|p| p.id == plugin_id)
                .ok_or_else(|| unknown(plugin_id))?;
            allow(&state.plugins[index])?;
            let removed = state.plugins.remove(index);
            self.save(&mut inner, state)?;
            let stopping = inner.stop_servers(|id, _| id == plugin_id);
            inner.live.remove(plugin_id);
            self.publish(&mut inner);
            (stopping, removed)
        };
        self.stop(stopping).await;
        let mut folders = vec![launch::data_dir(&self.dir, plugin_id)];
        match removed.source {
            Source::Local => {}
            Source::Agent if self.agent_folder(&removed.path) => folders.push(removed.path),
            Source::Agent => super::agent::kept_outside(&removed.path),
            Source::Official | Source::Community => {
                folders.push(self.dir.join("installed").join(plugin_id));
            }
        }
        let mut first = Ok(());
        for folder in folders {
            if let Err(e) = remove_stopped_dir(&folder).await {
                log::error!(
                    "mcp_host_remove_left_files path={} error={e}",
                    folder.display()
                );
                first = first.and(Err(format!("{}: {e}", folder.display())));
            }
        }
        first
    }
}

/// Unpacks via `<version>.partial` into `<versions>/<version>/`, sweeping other `*.partial` leftovers except the stored path; checks its plugin id and version.
fn unpack(
    versions: &Path,
    stored_path: Option<&Path>,
    release: &Release,
    bytes: &[u8],
) -> Result<PathBuf, String> {
    let partial = versions.join(format!("{}.partial", release.version));
    let target = versions.join(&release.version);
    fn at(path: &Path) -> impl FnOnce(std::io::Error) -> String + '_ {
        move |e| format!("{}: {e}", path.display())
    }
    remove_dir(&partial).map_err(at(&partial))?;
    if let Ok(entries) = std::fs::read_dir(versions) {
        for entry in entries.flatten() {
            let path = entry.path();
            if Some(path.as_path()) != stored_path
                && path
                    .extension()
                    .is_some_and(|extension| extension == "partial")
                && path.is_dir()
            {
                if let Err(e) = remove_dir(&path) {
                    log::warn!(
                        "mcp_host_partial_not_removed path={} error={e}",
                        path.display()
                    );
                }
            }
        }
    }
    let checked = zip::ZipArchive::new(std::io::Cursor::new(bytes))
        .and_then(|mut archive| archive.extract(&partial))
        .map_err(|e| format!("plugin unpack failed: {e}"))
        .and_then(|()| manifest::read(&partial))
        .and_then(|m| {
            if m.id == release.id && m.version.as_ref() == Some(&release.version) {
                return Ok(());
            }
            Err(format!(
                "plugin manifest mismatch: expected {} {}, found {} {}",
                release.id,
                release.version,
                m.id,
                m.version.as_deref().unwrap_or("none")
            ))
        });
    if let Err(e) = checked {
        let _ = remove_dir(&partial);
        return Err(e);
    }
    remove_dir(&target).map_err(at(&target))?;
    std::fs::rename(&partial, &target).map_err(at(&target))?;
    Ok(target)
}

/// Deletes the folder and what it holds; a missing folder is fine.
pub(super) fn remove_dir(path: &Path) -> std::io::Result<()> {
    match std::fs::remove_dir_all(path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

/// How often and for how long a stopped server's folder is deleted again on Windows.
#[cfg(windows)]
const DELETE_RETRY: std::time::Duration = std::time::Duration::from_millis(50);
#[cfg(windows)]
const DELETE_RETRY_FOR: std::time::Duration = std::time::Duration::from_secs(1);

/// `remove_dir` for a folder of a server just stopped. Windows holds a stopped server's
/// executable for a moment after its process ends, so a failed delete is tried again.
pub(super) async fn remove_stopped_dir(path: &Path) -> std::io::Result<()> {
    #[cfg(windows)]
    {
        let end = tokio::time::Instant::now() + DELETE_RETRY_FOR;
        loop {
            match remove_dir(path) {
                Err(_) if tokio::time::Instant::now() < end => {
                    tokio::time::sleep(DELETE_RETRY).await;
                }
                result => return result,
            }
        }
    }
    #[cfg(not(windows))]
    remove_dir(path)
}

#[cfg(all(test, unix))]
mod tests {
    use super::super::error::ErrorCode;
    use super::super::snapshot::{PluginEntry, Status};
    use super::super::test_support::{
        cut_short_server, eventually, fixture_copy, host_with, plugin_zip, require_python,
        temp_dir, TestServer,
    };
    use super::*;
    use serde_json::json;

    fn sha256(bytes: &[u8]) -> String {
        format!("{:x}", Sha256::digest(bytes))
    }

    /// Serves `yui-test` `version` as an official plugin with `sha`, or else the zip's own hash.
    fn publish_official(server: &TestServer, version: &str, mode: Option<&str>, sha: Option<&str>) {
        let zip = plugin_zip("yui-test", version, mode);
        let path = format!("/yui-test-{version}.zip");
        let catalog = json!({"schema": 1, "official": [{"id": "yui-test", "version": version,
            "summary": "MCP host test plugin.", "assets": {"test-platform": {
                "url": format!("{}{path}", server.url),
                "sha256": sha.map_or_else(|| sha256(&zip), str::to_string)}}}],
            "community": []});
        server.put("/catalog.json", catalog.to_string());
        server.put(&path, zip);
    }

    /// Serves `yui-test` `version` as a community plugin from the repo `owner/yui-test`, its
    /// folder at `path` when given.
    fn publish_community(server: &TestServer, version: &str, path: Option<&str>) {
        let zip = plugin_zip("yui-test", version, None);
        let asset = format!("yui-test-{version}-test-platform.zip");
        let release = format!("/owner/yui-test/releases/download/v{version}");
        server.put(
            "/catalog.json",
            json!({"schema": 1, "official": [], "community": [
                {"id": "yui-test", "repo": "owner/yui-test", "path": path,
                    "platforms": ["test-platform"]}]})
            .to_string(),
        );
        let folder = path.map(|p| format!("{p}/")).unwrap_or_default();
        server.put(
            &format!("/owner/yui-test/HEAD/{folder}.claude-plugin/plugin.json"),
            json!({"name": "yui-test", "version": version}).to_string(),
        );
        server.put(
            &format!("{release}/checksums.txt"),
            format!("{}  {asset}\n", sha256(&zip)),
        );
        server.put(&format!("{release}/{asset}"), zip);
    }

    fn only(host: &Host) -> PluginEntry {
        let snapshot = host.snapshot();
        assert_eq!(snapshot.plugins.len(), 1, "{snapshot:?}");
        snapshot.plugins[0].clone()
    }

    #[tokio::test]
    async fn official_install_update_and_remove_follow_the_catalog() {
        require_python();
        let (app_data, server) = (temp_dir(), TestServer::start());
        let (host, _) = host_with(&app_data, server.config());
        let installed = app_data.join("plugins/installed/yui-test");

        publish_official(&server, "0.1.0", None, None);
        host.install("yui-test").await.unwrap();
        let entry = only(&host);
        assert_eq!(
            (entry.source, entry.enabled, entry.consented, entry.path),
            (Source::Official, false, false, installed.join("0.1.0"))
        );
        host.enable("yui-test").await.unwrap();
        assert_eq!(only(&host).servers[0].status, Status::Running);

        publish_official(&server, "0.1.1", None, None);
        host.install("yui-test").await.unwrap();
        let entry = only(&host);
        assert_eq!(
            (entry.consented, entry.path, entry.servers[0].status),
            (true, installed.join("0.1.1"), Status::Running)
        );
        assert!(!installed.join("0.1.0").exists());

        server.requests.lock().unwrap().clear();
        host.install("yui-test").await.unwrap();
        let requests = server.requests.lock().unwrap().clone();
        assert_eq!(requests, ["/catalog.json"]);

        host.remove("yui-test").await.unwrap();
        assert!(host.snapshot().plugins.is_empty());
        assert!(!installed.exists());
        assert!(!app_data.join("plugins/data/yui-test").exists());
    }

    async fn failed_save(previous: Option<&str>) {
        let (app_data, server) = (temp_dir(), TestServer::start());
        let (host, _) = host_with(&app_data, server.config());
        let versions = app_data.join("plugins/installed/yui-test");
        if let Some(version) = previous {
            publish_official(&server, version, None, None);
            host.install("yui-test").await.unwrap();
            host.lock().live.remove("yui-test");
        }
        let state_path = app_data.join("plugins/state.json");
        let before = std::fs::read(&state_path).ok();
        std::fs::create_dir_all(app_data.join("plugins/state.json.tmp")).unwrap();
        publish_official(&server, "0.1.0", None, None);

        let error = host.install("yui-test").await.unwrap_err();
        assert!(
            error.message.starts_with("plugin state write failed: "),
            "{error:?}"
        );
        assert_eq!(std::fs::read(&state_path).ok(), before);
        let stored = host
            .lock()
            .state
            .as_ref()
            .unwrap()
            .plugin("yui-test")
            .map(|p| p.path.clone());
        assert_eq!(stored, previous.map(|version| versions.join(version)));
        if let Some(version) = previous {
            assert!(versions.join(version).is_dir());
        }
        assert_eq!(
            versions.join("0.1.0").exists(),
            previous == Some("0.1.0"),
            "previous={previous:?}"
        );
    }

    #[tokio::test]
    async fn failed_new_install_save_removes_the_version() {
        failed_save(None).await;
    }

    #[tokio::test]
    async fn failed_update_save_keeps_old_state_and_removes_the_new_version() {
        failed_save(Some("0.0.9")).await;
    }

    #[tokio::test]
    async fn failed_same_version_save_keeps_the_stored_folder() {
        failed_save(Some("0.1.0")).await;
    }

    #[tokio::test]
    async fn install_sweeps_other_partial_folders_and_keeps_the_stored_version() {
        let (app_data, server) = (temp_dir(), TestServer::start());
        let (host, _) = host_with(&app_data, server.config());
        publish_official(&server, "0.0.8.partial", None, None);
        host.install("yui-test").await.unwrap();
        let versions = app_data.join("plugins/installed/yui-test");
        std::fs::create_dir(versions.join("0.0.9.partial")).unwrap();
        std::fs::create_dir(app_data.join("plugins/state.json.tmp")).unwrap();
        publish_official(&server, "0.1.0", None, None);

        host.install("yui-test").await.unwrap_err();

        assert!(versions
            .join("0.0.8.partial/.claude-plugin/plugin.json")
            .is_file());
        assert!(!versions.join("0.0.9.partial").exists());
        std::fs::remove_dir(app_data.join("plugins/state.json.tmp")).unwrap();
        std::fs::create_dir(versions.join("0.0.9.partial")).unwrap();
        host.install("yui-test").await.unwrap();
        assert_eq!(only(&host).path, versions.join("0.1.0"));
        assert!(!versions.join("0.0.9.partial").exists());
    }

    #[tokio::test]
    async fn a_checksum_mismatch_installs_nothing() {
        let (app_data, server) = (temp_dir(), TestServer::start());
        let (host, _) = host_with(&app_data, server.config());
        publish_official(&server, "0.1.0", None, Some(&"0".repeat(64)));
        let before = host.snapshot();
        let refused = host.install("yui-test").await.unwrap_err();
        assert!(
            refused.message.starts_with("checksum mismatch: "),
            "{refused:?}"
        );
        assert_eq!(refused.code, Some(ErrorCode::ChecksumMismatch));
        assert_eq!(host.snapshot(), before);
        let folders =
            std::fs::read_dir(app_data.join("plugins/installed/yui-test")).map_or(0, |d| d.count());
        assert_eq!(folders, 0);
    }

    #[tokio::test]
    async fn catalog_and_install_failures_carry_the_code_of_their_cause() {
        #[derive(Clone, Copy)]
        enum Call {
            Catalog,
            Install,
        }
        fn catalog_at(catalog_url: String) -> catalog::Config {
            catalog::Config {
                catalog_url,
                github: String::new(),
                raw: String::new(),
                platform: Some("test-platform"),
            }
        }
        fn serve_official(server: &TestServer, url: &str) {
            server.put(
                "/catalog.json",
                json!({"schema": 1, "official": [{"id": "yui-test", "version": "0.1.0",
                    "summary": "MCP host test plugin.", "assets": {"test-platform": {
                        "url": url, "sha256": "0".repeat(64)}}}], "community": []})
                .to_string(),
            );
        }
        let refused = {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            format!("http://{}", listener.local_addr().unwrap())
        };
        let cut_short = cut_short_server(b"truncated");
        let mut servers = Vec::new();
        let mut server_config = |setup: &dyn Fn(&TestServer)| {
            let server = TestServer::start();
            setup(&server);
            let config = server.config();
            servers.push(server);
            config
        };
        let rows: Vec<(&str, Call, Option<ErrorCode>, &str, catalog::Config)> = vec![
            (
                "refused connection in the catalog fetch",
                Call::Catalog,
                Some(ErrorCode::NetworkError),
                "plugin catalog unavailable: ",
                catalog_at(format!("{refused}/catalog.json")),
            ),
            (
                "refused connection in the download",
                Call::Install,
                Some(ErrorCode::NetworkError),
                "plugin download failed: ",
                server_config(&|server| {
                    serve_official(server, &format!("{refused}/yui-test-0.1.0.zip"));
                }),
            ),
            (
                "cut-short body in the catalog fetch",
                Call::Catalog,
                Some(ErrorCode::NetworkError),
                "plugin catalog unavailable: ",
                catalog_at(format!("{cut_short}/catalog.json")),
            ),
            (
                "cut-short body in the download",
                Call::Install,
                Some(ErrorCode::NetworkError),
                "plugin download failed: ",
                server_config(&|server| {
                    serve_official(server, &format!("{cut_short}/yui-test-0.1.0.zip"));
                }),
            ),
            (
                "HTTP 404 in the catalog fetch",
                Call::Catalog,
                None,
                "plugin catalog unavailable: ",
                server_config(&|_| {}),
            ),
            (
                "HTTP 404 in the download",
                Call::Install,
                None,
                "plugin download failed: ",
                server_config(&|server| {
                    let url = format!("{}/missing.zip", server.url);
                    serve_official(server, &url);
                }),
            ),
            (
                "unreadable catalog in the catalog fetch",
                Call::Catalog,
                None,
                "plugin catalog unavailable: ",
                server_config(&|server| server.put("/catalog.json", "not json")),
            ),
            (
                "unreadable catalog in the install",
                Call::Install,
                None,
                "plugin catalog unavailable: ",
                server_config(&|server| server.put("/catalog.json", "not json")),
            ),
            (
                "invalid asset URL in the install",
                Call::Install,
                None,
                "plugin download failed: ",
                server_config(&|server| serve_official(server, "not a url")),
            ),
            (
                "official plugin with no build here",
                Call::Install,
                Some(ErrorCode::IncompatiblePlatform),
                "no plugin build for this platform: ",
                server_config(&|server| {
                    server.put(
                        "/catalog.json",
                        json!({"schema": 1, "official": [{"id": "yui-test", "version": "0.1.0",
                            "summary": "MCP host test plugin.", "assets": {"other-platform": {
                                "url": "unused", "sha256": "unused"}}}],
                            "community": []})
                        .to_string(),
                    );
                }),
            ),
            (
                "community plugin with no build here",
                Call::Install,
                Some(ErrorCode::IncompatiblePlatform),
                "no plugin build for this platform: ",
                server_config(&|server| {
                    server.put(
                        "/catalog.json",
                        json!({"schema": 1, "official": [], "community": [{"id": "yui-test",
                            "repo": "owner/yui-test", "platforms": ["other-platform"]}]})
                        .to_string(),
                    );
                }),
            ),
            (
                "missing checksum in the install",
                Call::Install,
                None,
                "checksum missing: ",
                server_config(&|server| {
                    server.put(
                        "/catalog.json",
                        json!({"schema": 1, "official": [], "community": [{"id": "yui-test",
                            "repo": "owner/yui-test", "platforms": ["test-platform"]}]})
                        .to_string(),
                    );
                    server.put(
                        "/owner/yui-test/HEAD/.claude-plugin/plugin.json",
                        json!({"name": "yui-test", "version": "0.1.0"}).to_string(),
                    );
                    server.put(
                        "/owner/yui-test/releases/download/v0.1.0/checksums.txt",
                        "unrelated\n",
                    );
                }),
            ),
        ];
        for (name, call, expected, prefix, config) in rows {
            let app_data = temp_dir();
            let (host, _) = host_with(&app_data, config);
            let result = match call {
                Call::Catalog => host.catalog().await.map(|_| ()),
                Call::Install => host.install("yui-test").await,
            };
            let error = result.expect_err(name);
            assert_eq!(error.code, expected, "{name}: {error:?}");
            assert!(error.message.starts_with(prefix), "{name}: {error:?}");
        }
        drop(servers);
    }

    #[tokio::test]
    async fn a_community_update_waits_for_new_consent() {
        require_python();
        let (app_data, server) = (temp_dir(), TestServer::start());
        let (host, _) = host_with(&app_data, server.config());
        publish_community(&server, "0.1.0", None);
        host.install("yui-test").await.unwrap();
        host.enable("yui-test").await.unwrap();
        assert_eq!(only(&host).servers[0].status, Status::Running);

        publish_community(&server, "0.1.1", None);
        host.install("yui-test").await.unwrap();
        let entry = only(&host);
        assert_eq!(
            (
                entry.source,
                entry.enabled,
                entry.consented,
                entry.servers[0].status
            ),
            (Source::Community, true, false, Status::Stopped)
        );
    }

    #[tokio::test]
    async fn a_community_plugin_in_a_repo_subfolder_installs_from_the_catalog() {
        let (app_data, server) = (temp_dir(), TestServer::start());
        let (host, _) = host_with(&app_data, server.config());
        publish_community(&server, "0.1.0", Some("plugin"));

        let listed = host.catalog().await.unwrap();
        let entry = &listed[0];
        assert_eq!(
            (
                entry.id.as_str(),
                entry.version.as_deref(),
                entry.error.as_deref()
            ),
            ("yui-test", Some("0.1.0"), None)
        );

        host.install("yui-test").await.unwrap();
        assert_eq!(
            only(&host).path,
            app_data.join("plugins/installed/yui-test/0.1.0")
        );
    }

    #[tokio::test]
    async fn a_community_plugin_path_outside_the_repo_is_refused() {
        let (app_data, server) = (temp_dir(), TestServer::start());
        let (host, _) = host_with(&app_data, server.config());
        publish_community(&server, "0.1.0", Some("../other"));

        let error = host.install("yui-test").await.unwrap_err();
        assert!(error.message.contains("invalid plugin path"), "{error:?}");
        assert_eq!(*server.requests.lock().unwrap(), ["/catalog.json"]);
    }

    #[tokio::test]
    async fn catalog_lists_this_platform_and_refuses_an_unknown_schema() {
        let (app_data, server) = (temp_dir(), TestServer::start());
        let refused = {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            format!("http://{}", listener.local_addr().unwrap())
        };
        let mut config = server.config();
        config.raw = refused;
        let (host, _) = host_with(&app_data, config);
        let asset = |platform: &str| json!({platform: {"url": "unused", "sha256": "unused"}});
        server.put(
            "/catalog.json",
            json!({"schema": 1,
                "official": [
                    {"id": "here", "version": "1.0.0", "summary": "Built here.",
                        "assets": asset("test-platform")},
                    {"id": "elsewhere", "version": "1.0.0", "summary": "Built elsewhere.",
                        "assets": asset("other-platform")}],
                "community": [
                    {"id": "gone", "repo": "owner/gone", "platforms": ["test-platform"]}]})
            .to_string(),
        );
        let mut listed = serde_json::to_value(host.catalog().await.unwrap()).unwrap();
        let error = listed[1]["error"].take();
        let code = listed[1].as_object_mut().unwrap().remove("code");
        assert!(
            error
                .as_str()
                .is_some_and(|e| e.starts_with("plugin download failed: ")),
            "{error}"
        );
        assert_eq!(code, Some(json!("network_error")));
        assert_eq!(
            listed,
            json!([
                {"id": "here", "source": "official", "version": "1.0.0", "summary": "Built here.",
                    "error": null},
                {"id": "gone", "source": "community", "version": null, "summary": null,
                    "error": null}
            ])
        );

        server.put(
            "/catalog.json",
            json!({"schema": 2, "official": [], "community": []}).to_string(),
        );
        assert_eq!(
            host.catalog().await.map(|_| ()).map_err(|e| e.message),
            Err("unsupported plugin catalog schema: 2".to_string())
        );
    }

    #[tokio::test]
    async fn removing_a_local_plugin_keeps_its_folder() {
        require_python();
        let app_data = temp_dir();
        let (host, _) = host_with(&app_data, TestServer::start().config());
        let folder = fixture_copy("yui-test");
        host.add(folder.clone()).unwrap();
        host.enable("yui-test").await.unwrap();
        host.remove("yui-test").await.unwrap();
        assert!(folder.join(".claude-plugin/plugin.json").is_file());
        assert!(!app_data.join("plugins/data/yui-test").exists());
        assert!(host.snapshot().plugins.is_empty());
    }

    #[tokio::test]
    async fn retry_while_the_old_server_stops_is_refused() {
        require_python();
        let (app_data, server) = (temp_dir(), TestServer::start());
        let (host, _) = host_with(&app_data, server.config());
        publish_official(&server, "0.1.0", Some("linger"), None);
        host.install("yui-test").await.unwrap();
        host.enable("yui-test").await.unwrap();

        publish_official(&server, "0.1.1", None, None);
        let installing = tokio::spawn({
            let host = host.clone();
            async move { host.install("yui-test").await }
        });
        let new_path = app_data.join("plugins/installed/yui-test/0.1.1");
        assert!(
            eventually(|| host
                .snapshot()
                .plugins
                .first()
                .is_some_and(|p| p.path == new_path))
            .await
        );
        assert_eq!(
            host.retry("yui-test/main").await,
            Err("plugin update in progress: yui-test".to_string())
        );
        assert_eq!(installing.await.unwrap(), Ok(()));
        assert_eq!(host.retry("yui-test/main").await, Ok(()));
        host.shutdown().await;
    }
}

#[cfg(all(test, windows))]
mod windows_tests {
    use super::super::client::HostClient;
    use super::super::manifest::ServerSpec;
    use super::super::orphans::ProcessGroups;
    use super::super::server::{connect, spawn, PluginLog};
    use super::*;
    use std::collections::{BTreeMap, HashMap};
    use std::sync::Arc;
    use std::time::{Duration, SystemTime, UNIX_EPOCH};
    use time::UtcOffset;

    /// Removes its folder on drop, also when an assert fails.
    struct Cleanup(PathBuf);

    impl Drop for Cleanup {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    /// A new empty folder in the temp dir, named by pid and time.
    fn temp_dir() -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_nanos());
        let dir = std::env::temp_dir().join(format!("yui-mcp-stop-{}-{nanos}", std::process::id()));
        std::fs::create_dir(&dir).unwrap();
        dir
    }

    #[tokio::test]
    async fn a_server_stopped_while_starting_frees_its_executable_at_once() {
        let base = Cleanup(temp_dir());
        let base = &base.0;
        let bin = base.join("bin");
        std::fs::create_dir(&bin).unwrap();
        let system = std::env::var_os("SystemRoot").expect("SystemRoot");
        let exe = bin.join("ping.exe");
        std::fs::copy(Path::new(&system).join("System32").join("PING.EXE"), &exe).unwrap();
        let spec = ServerSpec {
            name: "main".to_string(),
            command: exe.to_string_lossy().into_owned(),
            args: vec!["-n".into(), "30".into(), "127.0.0.1".into()],
            env: HashMap::new(),
        };
        let log = Arc::new(PluginLog::new(
            base.join("logs"),
            "yui-test",
            UtcOffset::UTC,
            &BTreeMap::new(),
        ));
        let spawned = spawn(
            &spec,
            base,
            &base.join("data"),
            &BTreeMap::new(),
            None,
            log.clone(),
            &ProcessGroups::open(None),
        )
        .expect("spawn");
        let stopper = spawned.stopper();
        let handler = HostClient {
            plugin_id: "yui-test".into(),
            server: spec.name.clone(),
            server_id: "yui-test/main".into(),
            epoch: 0,
            log,
            host: std::sync::Weak::new(),
            signals: Arc::new(|_| {}),
        };
        let start = tokio::spawn(connect(spawned, Duration::from_secs(30), handler, |_| {}));
        tokio::time::sleep(Duration::from_millis(500)).await;

        stopper.stop();
        let freed = remove_stopped_dir(&bin).await;

        assert!(freed.is_ok(), "the executable is still held: {freed:?}");
        let ended = tokio::time::timeout(Duration::from_secs(3), start).await;
        assert!(ended.is_ok(), "the start outlived the stop");
    }
}
