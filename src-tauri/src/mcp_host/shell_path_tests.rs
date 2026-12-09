//! The MCP host's login-PATH test: a bare server command found on the manifest PATH.

use super::server::Phase;
use super::snapshot::Status;
use super::test_support::{fixture_copy, host_with_login_source, require_python, temp_dir};
use serde_json::{json, Value};
use std::ffi::OsString;
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;

/// A new folder holding an executable `yui-fixture-server` with the shell `body`.
fn bin_dir(body: &str) -> PathBuf {
    let dir = temp_dir();
    let script = dir.join("yui-fixture-server");
    std::fs::write(&script, format!("#!/bin/sh\n{body}\n")).unwrap();
    std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
    dir
}

/// The status, failed phase and reason of the fixture server launched as the bare
/// `yui-fixture-server`.
async fn start(
    login_path: &str,
    manifest_path: Option<&str>,
) -> (Status, Option<Phase>, Option<String>) {
    let folder = fixture_copy("yui-test");
    let mcp = folder.join(".mcp.json");
    let mut config: Value = serde_json::from_str(&std::fs::read_to_string(&mcp).unwrap()).unwrap();
    config["mcpServers"]["main"]["command"] = json!("yui-fixture-server");
    if let Some(path) = manifest_path {
        config["mcpServers"]["main"]["env"]["PATH"] = json!(path);
    }
    std::fs::write(&mcp, config.to_string()).unwrap();
    let login_path = OsString::from(login_path);
    let host = host_with_login_source(&temp_dir(), move || Some(login_path.clone()));
    host.add(folder).unwrap();
    host.enable("yui-test").await.unwrap();
    let server = host.snapshot().plugins[0].servers[0].clone();
    host.shutdown().await;
    (server.status, server.phase, server.reason)
}

#[tokio::test]
async fn a_bare_command_is_found_on_the_manifest_path_else_the_login_path() {
    require_python();
    let server = format!("{}:/usr/bin:/bin", bin_dir("exec python3 \"$@\"").display());
    let failing = format!("{}:/usr/bin:/bin", bin_dir("exit 1").display());
    assert_eq!(start(&server, None).await, (Status::Running, None, None));
    assert_eq!(
        start("/usr/bin:/bin", None).await,
        (
            Status::Failed,
            Some(Phase::Spawn),
            Some("command not found: yui-fixture-server".to_string())
        )
    );
    assert_eq!(
        start(&failing, Some(&server)).await,
        (Status::Running, None, None)
    );
}
