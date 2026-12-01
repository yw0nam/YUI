//! The PATH plugin servers start with and resolve their command against.

#[cfg(all(test, unix))]
mod tests {
    use super::super::server::Phase;
    use super::super::snapshot::Status;
    use super::super::test_support::{
        fixture_copy, host_with_login_path, require_python, temp_dir,
    };
    use serde_json::{json, Value};
    use std::os::unix::fs::PermissionsExt;
    use std::path::PathBuf;

    /// A new folder holding an executable `yui-fixture-server` that runs python3 with its arguments.
    fn bin_dir() -> PathBuf {
        let dir = temp_dir();
        let script = dir.join("yui-fixture-server");
        std::fs::write(&script, "#!/bin/sh\nexec python3 \"$@\"\n").unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
        dir
    }

    /// The status and failed phase of the fixture server launched as the bare `yui-fixture-server`.
    async fn start(login_path: &str, manifest_path: Option<&str>) -> (Status, Option<Phase>) {
        let folder = fixture_copy("yui-test");
        let mcp = folder.join(".mcp.json");
        let mut config: Value =
            serde_json::from_str(&std::fs::read_to_string(&mcp).unwrap()).unwrap();
        config["mcpServers"]["main"]["command"] = json!("yui-fixture-server");
        if let Some(path) = manifest_path {
            config["mcpServers"]["main"]["env"]["PATH"] = json!(path);
        }
        std::fs::write(&mcp, config.to_string()).unwrap();
        let host = host_with_login_path(&temp_dir(), login_path);
        host.add(folder).unwrap();
        host.enable("yui-test").await.unwrap();
        let server = host.snapshot().plugins[0].servers[0].clone();
        host.shutdown().await;
        (server.status, server.phase)
    }

    #[tokio::test]
    async fn a_bare_command_is_found_on_the_manifest_path_else_the_login_path() {
        require_python();
        let with_bin = format!("{}:/usr/bin:/bin", bin_dir().display());
        assert_eq!(start(&with_bin, None).await, (Status::Running, None));
        assert_eq!(
            start("/usr/bin:/bin", None).await,
            (Status::Failed, Some(Phase::Spawn))
        );
        assert_eq!(
            start("/usr/bin:/bin", Some(&with_bin)).await,
            (Status::Running, None)
        );
    }
}
